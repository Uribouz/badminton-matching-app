import { Component, ElementRef, OnInit, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { PlayerService } from '../../players/player.service';
import { MatchService } from '../../matches/match.service';
import { SettingService } from '../../settings/setting.service';
import { AuthService } from '../../auth/auth.service';
import { EventService } from '../../events/event.service';
import { BillService } from '../../bill/bill.service';
import { Constants } from '../../shared/constants';

@Component({
  selector: 'app-setting',
  standalone: true,
  imports: [CommonModule,FormsModule],
  templateUrl: './setting.component.html',
  styleUrl: './setting.component.css'
})
export class SettingComponent implements OnInit {
  @ViewChild('resetDialog') resetDialog!: ElementRef<HTMLDialogElement>;
  public forceTeamates: {player1:string, player2: string}[] = [];
  public nemesisTeamates: {player1:string, player2: string}[] = [];
  forceTeamatePlayer1: string = "";
  forceTeamatePlayer2: string = "";
  nemesisTeamatePlayer1: string = "";
  nemesisTeamatePlayer2: string = "";

  courtFormat: 'single' | 'double' = 'double';
  shuffleMode: 'tiered' | 'spread' | 'mixed' | 'novel' | 'auto' = 'auto';
  tieredPct = 40;
  spreadPct = 20;
  // Auto rolls tiered/spread/mixed only — see resolveMode in MatchListComponent. Mixed is
  // whatever the other two leave behind, so the three always add up to 100.
  get mixedPct() { return 100 - this.tieredPct - this.spreadPct; }
  playerNames: string[] = [];

  qrUrl: string | null = null;
  qrState: 'loading' | 'ready' | 'failed' | 'saving' = 'loading';
  qrError = '';

  // The day the reset popup was opened for, so passing midnight cannot change what is cleared.
  resetEventKey = '';
  resetting = false;
  resetError = '';
  resetMessage = '';

  constructor(private playerService: PlayerService, private matchService: MatchService, private settingService: SettingService, private authService: AuthService, private router: Router, private eventService: EventService, private billService: BillService) {
      this.forceTeamates = this.settingService.loadForceTeamates();
      this.nemesisTeamates = this.settingService.loadNemesisTeamates();
      this.courtFormat = this.settingService.loadCourtFormat();
      this.shuffleMode = this.settingService.loadShuffleMode();
      const weights = this.settingService.loadShuffleModeWeights();
      this.tieredPct = weights.tiered;
      this.spreadPct = weights.spread;
      // Settings saved before novel left the auto roll still carry a novel weight. Fold it
      // into mixed once, so what is stored matches the percentages shown on the sliders.
      if (weights.novel !== 0) {
        this.saveWeights();
      }
      this.playerNames = Array.from(this.playerService.loadPlayerList().keys());
  }

  ngOnInit() {
    this.loadQr();
  }

  async loadQr() {
    this.qrState = 'loading';
    this.qrError = '';
    try {
      this.qrUrl = await this.billService.getMyQrUrl();
      this.qrState = 'ready';
    } catch (e) {
      console.error('Error loading QR:', e);
      this.qrError = 'Could not load the QR image.';
      this.qrState = 'failed';
    }
  }

  async onQrSelected(event: Event) {
    const fileInput = event.target as HTMLInputElement;
    const file = fileInput.files?.[0];
    fileInput.value = ''; // lets the same file be picked again after an error
    if (!file) return;

    this.qrError = this.billService.validateQr(file) ?? '';
    if (this.qrError) return;

    this.qrState = 'saving';
    try {
      this.qrUrl = await this.billService.uploadQr(file);
    } catch (e) {
      console.error('Error uploading QR:', e);
      this.qrError = 'Could not save the QR image. Please try again.';
    }
    this.qrState = 'ready';
  }

  async removeQr() {
    this.qrError = '';
    this.qrState = 'saving';
    try {
      await this.billService.removeQr();
      this.qrUrl = null;
    } catch (e) {
      console.error('Error removing QR:', e);
      this.qrError = 'Could not remove the QR image. Please try again.';
    }
    this.qrState = 'ready';
  }

  setCourtFormat(format: 'single' | 'double') {
    this.courtFormat = format;
    this.settingService.saveCourtFormat(format);
  }

  setShuffleMode(mode: 'tiered' | 'spread' | 'mixed' | 'novel' | 'auto') {
    this.shuffleMode = mode;
    this.settingService.saveShuffleMode(mode);
  }

  onTieredPctChange() {
    this.clampOthers(['spreadPct']);
    this.saveWeights();
  }
  onSpreadPctChange() {
    this.clampOthers(['tieredPct']);
    this.saveWeights();
  }
  // Reduces the listed sliders (in order) so tiered+spread never exceeds 100;
  // mixed is always the remainder.
  private clampOthers(others: Array<'tieredPct' | 'spreadPct'>) {
    let excess = this.tieredPct + this.spreadPct - 100;
    for (const key of others) {
      if (excess <= 0) break;
      const reduce = Math.min(this[key], excess);
      this[key] -= reduce;
      excess -= reduce;
    }
  }
  private saveWeights() {
    // novel: 0 — auto never rolls it, so leaving a weight here would only make the stored
    // numbers disagree with the sliders. Picking Novel explicitly ignores weights entirely.
    this.settingService.saveShuffleModeWeights({ tiered: this.tieredPct, spread: this.spreadPct, mixed: this.mixedPct, novel: 0 });
  }

  onSelectForcePlayer(name: string) {
    if (!this.forceTeamatePlayer1) {
      this.forceTeamatePlayer1 = name;
    } else if (!this.forceTeamatePlayer2 && this.forceTeamatePlayer1 !== name) {
      this.forceTeamatePlayer2 = name;
    }
  }

  onSelectNemesisPlayer(name: string) {
    if (!this.nemesisTeamatePlayer1) {
      this.nemesisTeamatePlayer1 = name;
    } else if (!this.nemesisTeamatePlayer2 && this.nemesisTeamatePlayer1 !== name) {
      this.nemesisTeamatePlayer2 = name;
    }
  }

  onSubmitForceTeamate() {
    this.settingService.addForceTeamate({player1: this.forceTeamatePlayer1, player2: this.forceTeamatePlayer2});
    this.clearForceTeamateInputs();
    this.forceTeamates = this.settingService.loadForceTeamates();
  }
  private clearForceTeamateInputs(): void {
    this.forceTeamatePlayer1 = '';
    this.forceTeamatePlayer2 = '';
  }
  onClickDeleteForceTeamate(forceTeamate: {player1: string, player2: string}) {
    this.settingService.deleteForceTeamate(forceTeamate)
    this.forceTeamates = this.settingService.loadForceTeamates();
  }
  onSubmitNemesisTeamate() {
    this.settingService.addNemesisTeamate({player1: this.nemesisTeamatePlayer1, player2: this.nemesisTeamatePlayer2});
    this.clearNemesisTeamateInputs();
    this.nemesisTeamates = this.settingService.loadNemesisTeamates();
  }
  private clearNemesisTeamateInputs(): void {
    this.nemesisTeamatePlayer1 = '';
    this.nemesisTeamatePlayer2 = '';
  }
  onClickDeleteNemesis(nemesis: {player1: string, player2: string}) {
    this.settingService.deleteNemesisTeamate(nemesis)
    this.nemesisTeamates = this.settingService.loadNemesisTeamates();
  }
  get resetDateLabel(): string {
    return this.resetEventKey.split(':')[1] ?? '';
  }

  openResetDialog() {
    this.resetEventKey = Constants.todayEventKey();
    this.resetError = '';
    this.resetMessage = '';
    this.resetDialog.nativeElement.showModal();
  }

  closeResetDialog() {
    this.resetDialog.nativeElement.close();
  }

  // Escape closes a dialog by default; keep it open while a reset is running.
  onResetDialogCancel(event: Event) {
    if (this.resetting) event.preventDefault();
  }

  resetDeviceOnly() {
    this.clearAllData();
    this.resetMessage = 'Data on this device was reset. Cloud data was kept.';
    this.closeResetDialog();
  }

  // Cloud first: if it fails, the device still has everything and the admin can retry.
  async resetDeviceAndCloud() {
    this.resetting = true;
    this.resetError = '';
    try {
      await this.billService.whenIdle(); // a late bill save would bring the day back
      const eventGone = await this.eventService.clearEvent(this.resetEventKey);
      this.clearAllData();
      this.resetMessage = eventGone
        ? `Data on this device and cloud data for ${this.resetDateLabel} were cleared.`
        : 'Your data was cleared, but the event remains because another admin created it or has data in it.';
      this.closeResetDialog();
    } catch (e) {
      console.error('Error clearing cloud data:', e);
      this.resetError = 'Could not clear the cloud data. Nothing on this device was reset. Please try again.';
    } finally {
      this.resetting = false;
    }
  }

  clearAllData() {
    this.playerService.clearAllData();
    this.matchService.clearAllData();
    this.settingService.saveForceTeamates([]);
    this.settingService.saveNemesisTeamates([]);
    this.settingService.resetBillShuttleUsed();
    this.forceTeamates = [];
    this.nemesisTeamates = [];
    this.forceTeamatePlayer1 = '';
    this.forceTeamatePlayer2 = '';
    this.nemesisTeamatePlayer1 = '';
    this.nemesisTeamatePlayer2 = '';
    this.playerNames = [];
  }
  async logout() {
    await this.authService.signOut();
    this.router.navigate(['/login']);
  }
}
