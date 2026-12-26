import { Component, DoCheck, OnDestroy, input, computed, signal, effect, inject, ViewChild, ElementRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Player } from '../players/player';
import { CommonModule } from '@angular/common';
import { SettingService } from '../settings/setting.service';
import { BillService, BillInput } from './bill.service';
import { BillAmounts, PlayerGames, amountToPay, billTotal, courtTotal, shuttleTotal, totalGames } from './bill-calc';
import { LiveUpdateService } from '../events/live-update.service';
import { Constants } from '../shared/constants';
import html2canvas from 'html2canvas';

const SYNC_DELAY_MS = 800;

@Component({
  selector: 'app-bill',
  standalone: true,
  imports: [FormsModule, CommonModule],
  templateUrl: './bill.component.html',
  styleUrl: './bill.component.css',
})
export class BillComponent implements DoCheck, OnDestroy {
  @ViewChild('captureRef') captureRef!: ElementRef;
  players = input<Player[]>([]);
  private readonly settingService = inject(SettingService);
  private readonly billService = inject(BillService);
  private readonly liveUpdateService = inject(LiveUpdateService);
  private readonly cachedSettings = this.settingService.loadBillSettings();
  totalCourts = signal<number>(this.cachedSettings.totalCourts);
  courtPrice = signal<number>(this.cachedSettings.courtPrice);
  totalShuttleUsed = signal<number>(this.cachedSettings.totalShuttleUsed);
  shuttlePrice = signal<number>(this.cachedSettings.shuttlePrice);

  // Online status of today's session. Null until it has been read from the cloud.
  isConcluded = signal<boolean | null>(null);
  statusError = signal('');
  syncError = signal('');
  savingStatus = signal(false);
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  // The inputs hold strings once edited, so convert before calculating or saving.
  private amounts = computed<BillAmounts>(() => ({
    totalCourts: Number(this.totalCourts()),
    courtPrice: Number(this.courtPrice()),
    totalShuttleUsed: Number(this.totalShuttleUsed()),
    shuttlePrice: Number(this.shuttlePrice()),
  }));
  private playerGames = computed<PlayerGames[]>(() =>
    this.players().map(p => ({ name: p.name, games: p.actualTotalRoundsPlayed }))
  );
  private lastContent: string | null = null;

  constructor() {
    this.loadStatus();

    // Persist whenever any value changes (covers both ngModel and the update* handlers).
    effect(() => {
      this.settingService.saveBillSettings({
        totalCourts: this.totalCourts(),
        courtPrice: this.courtPrice(),
        totalShuttleUsed: this.totalShuttleUsed(),
        shuttlePrice: this.shuttlePrice(),
      });
    });
  }

  // Not an effect on purpose: the parent passes a new players array on every change detection,
  // so an effect reading it would trigger another change detection, forever.
  ngDoCheck() {
    const content = JSON.stringify([this.amounts(), this.playerGames()]);
    if (content === this.lastContent) return;
    // The first check is only the page opening. Saving then would put a day back online
    // right after it was cleared, or create one on a day nobody plays.
    const opening = this.lastContent === null;
    this.lastContent = content;
    if (!opening) this.scheduleSync();
  }

  ngOnDestroy() {
    if (this.syncTimer) this.syncNow();
  }

  get todayLabel(): string {
    return Constants.todayLabel();
  }

  async loadStatus() {
    this.statusError.set('');
    try {
      const bill = await this.billService.getBill(Constants.todayEventKey());
      this.isConcluded.set(bill?.isConcluded ?? false);
    } catch (e) {
      console.error('Error loading bill status:', e);
      this.statusError.set('Could not load the session status.');
    }
  }

  private scheduleSync() {
    this.cancelScheduledSync();
    this.syncTimer = setTimeout(() => this.syncNow(), SYNC_DELAY_MS);
  }

  private cancelScheduledSync() {
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = null;
  }

  // Saves the current bill online. Resolves to whether it worked.
  async syncNow(concluded?: boolean): Promise<boolean> {
    this.cancelScheduledSync();
    const amounts = this.amounts();
    if (Object.values(amounts).some(value => !Number.isFinite(value) || value < 0)) {
      this.syncError.set('Guests still see the previous bill: prices and quantities must be numbers of zero or more.');
      return false;
    }
    const bill: BillInput = { ...amounts, playerGames: this.playerGames() };
    try {
      await this.billService.saveBill(Constants.todayEventKey(), bill, concluded);
      this.syncError.set('');
      return true;
    } catch (e) {
      console.error('Error saving bill:', e);
      this.syncError.set('Could not save the bill online. Guests may see old amounts.');
      return false;
    }
  }

  async toggleConcluded() {
    const next = !this.isConcluded();
    this.savingStatus.set(true);
    const eventKey = Constants.todayEventKey();
    if (await this.syncNow(next)) {
      this.isConcluded.set(next);
      this.liveUpdateService.notifyGuests(eventKey); // not awaited: the bill is already saved
    }
    this.savingStatus.set(false);
  }

  totalCourtPrice = computed(() => courtTotal(this.amounts()));
  totalShuttlePrice = computed(() => shuttleTotal(this.amounts()));
  totalPrice = computed(() => billTotal(this.amounts()));
  totalGamesPlayedFromAllPlayer = computed(() => totalGames(this.playerGames()));
  updateCourts(newValue: number) {
    this.totalCourts.set(newValue);
  }
  updateCourtPrice(newValue: number) {
    this.courtPrice.set(newValue);
  }
  updateShuttleUsed(newValue: number) {
    this.totalShuttleUsed.set(newValue);
  }
  updateShuttlePrice(newValue: number) {
    this.shuttlePrice.set(newValue);
  }
  getPlayerList(): Player[] {
    return Array.from(this.players());
  }
  getWhatPlayerHaveToPay(player: Player) {
    return amountToPay(this.totalPrice(), player.actualTotalRoundsPlayed, this.totalGamesPlayedFromAllPlayer());
  }

  buildPaymentText(): string {
    const lines = [
      `💳 Payment Summary`,
      `Court: ${this.courtPrice()} × ${this.totalCourts()} = ${this.totalCourtPrice()}`,
      `Shuttle: ${this.shuttlePrice()} × ${this.totalShuttleUsed()} = ${this.totalShuttlePrice()}`,
      `Total: ${this.totalPrice()}`,
      ``,
    ];
    this.getPlayerList().forEach(p => {
      lines.push(`${p.name} [G:${p.actualTotalRoundsPlayed}]: ${this.getWhatPlayerHaveToPay(p)}`);
    });
    return lines.join('\n');
  }

  async shareScreenshot() {
    const text = this.buildPaymentText();
    const el = this.captureRef.nativeElement;
    const canvas = await html2canvas(el, { backgroundColor: '#ffffff', scale: 2 });
    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const file = new File([blob], 'payment.png', { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: 'Payment Summary', text });
      } else if (navigator.share) {
        await navigator.share({ title: 'Payment Summary', text });
      } else {
        await navigator.clipboard.writeText(text);
        alert('Payment summary copied to clipboard!');
      }
    }, 'image/png');
  }
}
