import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { GuestService, GuestMatch, GuestPlayer } from '../guest.service';
import { BillService, OnlineBill } from '../../bill/bill.service';
import { amountToPay, billTotal, courtTotal, shuttleTotal, totalGames } from '../../bill/bill-calc';

const BILL_REFRESH_MS = 30_000;

enum COURT_STATUS {
  AVAILABLE = 'available',
  PLAYING = 'playing',
  DONE = 'done',
}

@Component({
  selector: 'app-guest-match-view',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './guest-match-view.component.html',
  styleUrl: './guest-match-view.component.css',
})
export class GuestMatchViewComponent implements OnInit, OnDestroy {
  eventKey = '';
  eventLabel = '';
  loading = true;
  error = '';

  matchHistory: GuestMatch[] = [];
  players: GuestPlayer[] = [];

  bill: OnlineBill | null = null;
  billLoaded = false;
  billError = false;
  qrUrl: string | null = null;
  qrError = false;
  qrOwnerMismatch = false;
  private billRefreshing = false;
  private billTimer?: ReturnType<typeof setInterval>;

  constructor(private route: ActivatedRoute, private guestService: GuestService, private billService: BillService) {}

  async ngOnInit() {
    const raw = this.route.snapshot.paramMap.get('eventKey') ?? '';
    this.eventKey = decodeURIComponent(raw);
    this.eventLabel = this.guestService.formatEventLabel(this.eventKey);

    // Not awaited: a payment problem must not hold up or hide the match data.
    this.refreshBill();
    this.billTimer = setInterval(() => {
      if (!document.hidden) this.refreshBill();
    }, BILL_REFRESH_MS);

    try {
      [this.matchHistory, this.players] = await Promise.all([
        this.guestService.getMatchHistory(this.eventKey),
        this.guestService.getPlayers(this.eventKey),
      ]);
    } catch {
      this.error = 'Failed to load match data.';
    } finally {
      this.loading = false;
    }
  }

  ngOnDestroy() {
    clearInterval(this.billTimer);
  }

  @HostListener('document:visibilitychange')
  onVisibilityChange() {
    if (!document.hidden) this.refreshBill();
  }

  // On failure the last loaded bill stays on screen, next to an error message.
  async refreshBill() {
    if (this.billRefreshing) return;
    this.billRefreshing = true;
    try {
      this.bill = await this.billService.getBill(this.eventKey);
      this.billLoaded = true;
      this.billError = false;
      if (this.concludedBill) await this.refreshQr(this.concludedBill.userId);
    } catch (e) {
      console.error('Error loading bill:', e);
      this.billError = true;
    } finally {
      this.billRefreshing = false;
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
