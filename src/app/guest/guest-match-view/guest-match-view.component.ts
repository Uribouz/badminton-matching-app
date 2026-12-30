import { Component, ElementRef, HostListener, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { GuestService, GuestMatch, GuestPlayer } from '../guest.service';
import { BillService, OnlineBill } from '../../bill/bill.service';
import { LiveUpdateService } from '../../events/live-update.service';
import { amountToPay, billTotal, courtTotal, shuttleTotal, totalGames } from '../../bill/bill-calc';
import { ShareService } from '../../shared/share/share.service';
import { ShareButtonComponent } from '../../shared/share/share-button.component';

// Covers changes that send no live update, and live updates that got lost.
const REFRESH_MS = 30_000;

// Runs one at a time. A call during a run makes it run once more, so the newest data is never missed.
function oneAtATime(work: () => Promise<void>): () => Promise<void> {
  let running = false;
  let again = false;
  return async () => {
    again = true;
    if (running) return;
    running = true;
    try {
      while (again) {
        again = false;
        await work();
      }
    } finally {
      running = false;
    }
  };
}

enum COURT_STATUS {
  AVAILABLE = 'available',
  PLAYING = 'playing',
  DONE = 'done',
}

@Component({
  selector: 'app-guest-match-view',
  standalone: true,
  imports: [CommonModule, ShareButtonComponent],
  templateUrl: './guest-match-view.component.html',
  styleUrl: './guest-match-view.component.css',
})
export class GuestMatchViewComponent implements OnInit, OnDestroy {
  @ViewChild('captureRef') captureRef?: ElementRef<HTMLElement>;
  eventKey = '';
  eventLabel = '';
  loading = true;
  error = '';

  private matchesLoaded = false;
  matchHistory: GuestMatch[] = [];
  players: GuestPlayer[] = [];

  bill: OnlineBill | null = null;
  billLoaded = false;
  billError = false;
  qrUrl: string | null = null;
  qrError = false;
  qrOwnerMismatch = false;
  private refreshTimer?: ReturnType<typeof setInterval>;
  private stopListening?: () => void;

  constructor(
    private route: ActivatedRoute,
    private guestService: GuestService,
    private billService: BillService,
    private liveUpdateService: LiveUpdateService,
    private shareService: ShareService,
  ) {}

  ngOnInit() {
    const raw = this.route.snapshot.paramMap.get('eventKey') ?? '';
    this.eventKey = decodeURIComponent(raw);
    this.eventLabel = this.guestService.formatEventLabel(this.eventKey);

    this.refreshAll();
    this.refreshTimer = setInterval(() => {
      if (!document.hidden) this.refreshAll();
    }, REFRESH_MS);
    this.stopListening = this.liveUpdateService.listen(this.eventKey, () => this.refreshAll());
  }

  ngOnDestroy() {
    clearInterval(this.refreshTimer);
    this.stopListening?.();
  }

  @HostListener('document:visibilitychange')
  onVisibilityChange() {
    if (!document.hidden) this.refreshAll();
  }

  // Separate on purpose: a payment problem must not hold up or hide the match data.
  refreshAll() {
    this.refreshMatches();
    this.refreshBill();
  }

  readonly refreshMatches = oneAtATime(() => this.loadMatches());
  readonly refreshBill = oneAtATime(() => this.loadBill());

  // On failure the last loaded matches stay on screen.
  private async loadMatches() {
    try {
      [this.matchHistory, this.players] = await Promise.all([
        this.guestService.getMatchHistory(this.eventKey),
        this.guestService.getPlayers(this.eventKey),
      ]);
      this.matchesLoaded = true;
      this.error = '';
    } catch (e) {
      console.error('Error loading match data:', e);
      if (!this.matchesLoaded) this.error = 'Failed to load match data.';
    } finally {
      this.loading = false;
    }
  }

  // On failure the last loaded bill stays on screen, next to an error message.
  private async loadBill() {
    try {
      this.bill = await this.billService.getBill(this.eventKey);
      this.billLoaded = true;
      this.billError = false;
      if (this.concludedBill) await this.refreshQr(this.concludedBill.userId);
    } catch (e) {
      console.error('Error loading bill:', e);
      this.billError = true;
    }
  }

  // Only the event owner's QR is shown, so nobody else can attach theirs to this event.
  private async refreshQr(userId: string) {
    try {
      this.qrOwnerMismatch = (await this.billService.getEventOwnerId(this.eventKey)) !== userId;
      if (this.qrOwnerMismatch) {
        this.qrUrl = null;
        this.qrError = false;
        return;
      }
      this.qrUrl = await this.billService.getQrUrl(userId);
      this.qrError = false;
    } catch (e) {
      console.error('Error loading QR:', e);
      this.qrError = true;
    }
  }

  // Guests only see amounts and the QR once the admin concludes, so nobody pays too early.
  get concludedBill(): OnlineBill | null {
    return this.bill?.isConcluded ? this.bill : null;
  }

  courtTotal = courtTotal;
  shuttleTotal = shuttleTotal;
  billTotal = billTotal;

  amountFor(bill: OnlineBill, games: number): string {
    return amountToPay(billTotal(bill), games, totalGames(bill.playerGames));
  }

  get activeCourts(): GuestMatch[] {
    const latest = new Map<number, GuestMatch>();
    for (const match of this.matchHistory) {
      if (match.status != COURT_STATUS.PLAYING) continue;
      const existing = latest.get(match.courtNo);
      if (!existing || new Date(match.matchTime) > new Date(existing.matchTime)) {
        latest.set(match.courtNo, match);
      }
    }
    return Array.from(latest.values()).sort((a, b) => a.courtNo - b.courtNo);
  }

  get preparingPayment(): boolean {
    return this.shareService.preparingPayment();
  }

  async sharePayment(bill: OnlineBill) {
    if (!this.captureRef) return;
    await this.shareService.sharePayment(this.captureRef.nativeElement, this.eventLabel, bill, bill.playerGames);
  }

  shareCourts() {
    const courts = this.activeCourts.map(match => ({
      courtNo: match.courtNo,
      teamA: [match.teamAPlayer1, match.teamAPlayer2].filter(Boolean),
      teamB: [match.teamBPlayer1, match.teamBPlayer2].filter(Boolean),
    }));
    return this.shareService.shareCourts(this.eventKey, courts);
  }

  getMatchTime(match: GuestMatch): string {
    if (!match.matchTime) return '';
    const d = new Date(match.matchTime);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  winPercentage(player: GuestPlayer): string {
    if (!player.actualTotalRoundsPlayed) return 'N/A';
    return ((player.roundsWon / player.actualTotalRoundsPlayed) * 100).toFixed(1) + '%';
  }
}
