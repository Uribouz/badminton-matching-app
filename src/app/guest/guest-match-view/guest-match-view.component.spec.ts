import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { GuestMatchViewComponent } from './guest-match-view.component';
import { LiveUpdateService } from '../../events/live-update.service';
import { GuestService } from '../guest.service';
import { BillService, OnlineBill } from '../../bill/bill.service';
import { ShareService } from '../../shared/share/share.service';

describe('GuestMatchViewComponent', () => {
  let fixture: ComponentFixture<GuestMatchViewComponent>;
  let billService: jasmine.SpyObj<BillService>;
  let guestService: jasmine.SpyObj<GuestService>;
  let liveUpdate: jasmine.SpyObj<LiveUpdateService>;
  let shareService: jasmine.SpyObj<ShareService>;
  let stopListening: jasmine.Spy;

  const bill = (isConcluded: boolean): OnlineBill => ({
    userId: 'admin', totalCourts: 1, courtPrice: 100, totalShuttleUsed: 0, shuttlePrice: 80,
    playerGames: [{ name: 'Ann', games: 1 }, { name: 'Bob', games: 3 }],
    isConcluded, updatedAt: '2026-12-26T12:00:00Z',
  });
  const text = () => (fixture.nativeElement as HTMLElement).textContent!;

  beforeEach(() => {
    billService = jasmine.createSpyObj('BillService', ['getBill', 'getQrUrl', 'getEventOwnerId']);
    billService.getEventOwnerId.and.resolveTo('admin');
    billService.getQrUrl.and.resolveTo(null);
    guestService = jasmine.createSpyObj('GuestService', ['formatEventLabel', 'getMatchHistory', 'getPlayers']);
    guestService.formatEventLabel.and.returnValue('2026-12-26');
    guestService.getMatchHistory.and.resolveTo([]);
    guestService.getPlayers.and.resolveTo([]);
    stopListening = jasmine.createSpy('stopListening');
    liveUpdate = jasmine.createSpyObj('LiveUpdateService', ['listen']);
    liveUpdate.listen.and.returnValue(stopListening);
    shareService = jasmine.createSpyObj('ShareService', ['sharePayment', 'shareCourts'], { preparingPayment: signal(false) });
    TestBed.configureTestingModule({
      imports: [GuestMatchViewComponent],
      providers: [
        { provide: BillService, useValue: billService },
        { provide: LiveUpdateService, useValue: liveUpdate },
        { provide: ShareService, useValue: shareService },
        { provide: GuestService, useValue: guestService },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ eventKey: 'root-event%3A2026-12-26' }) } } },
      ],
    });
  });

  afterEach(() => fixture.destroy()); // stops the refresh timer

  async function show() {
    fixture = TestBed.createComponent(GuestMatchViewComponent);
    await settle();
  }

  async function settle() {
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  }

  const player = (name: string) => ({
    name, totalRoundsPlayed: 0, actualTotalRoundsPlayed: 0, teamateHistory: [], roundsWon: 0,
  });
  const sendLiveUpdate = () => liveUpdate.listen.calls.mostRecent().args[1]();

  const shareButton = (label: string) =>
    Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('button')).find(b => b.textContent!.includes(label));

  it('shares the payment only once concluded', async () => {
    billService.getBill.and.resolveTo(bill(false));
    await show();
    expect(shareButton('Share Payment')).toBeUndefined();
    billService.getBill.and.resolveTo(bill(true));
    sendLiveUpdate();
    await settle();
    shareButton('Share Payment')!.click();
    const [element, day, shared, players] = shareService.sharePayment.calls.mostRecent().args;
    expect(element.textContent).toContain('75.00');
    expect(element.textContent).toContain('2026-12-26');
    expect(day).toBe('2026-12-26');
    expect(shared).toEqual(bill(true));
    expect(players).toEqual(bill(true).playerGames);
  });

  it('shares the courts being played, with this event', async () => {
    billService.getBill.and.resolveTo(null);
    const match = (courtNo: number, status: string, names: string[]) => ({
      courtNo, status, matchTime: '2026-12-26T12:00:00Z', whoWon: '',
      teamAPlayer1: names[0], teamAPlayer2: names[1], teamBPlayer1: names[2], teamBPlayer2: names[3],
    });
    guestService.getMatchHistory.and.resolveTo([
      match(2, 'playing', ['e', '', 'f', '']), match(1, 'playing', ['a', 'b', 'c', 'd']), match(3, 'done', ['g', 'h', 'i', 'j']),
    ]);
    await show();
    shareButton('Share Courts')!.click();
    expect(shareService.shareCourts).toHaveBeenCalledOnceWith('root-event:2026-12-26', [
      { courtNo: 1, teamA: ['a', 'b'], teamB: ['c', 'd'] },
      { courtNo: 2, teamA: ['e'], teamB: ['f'] },
    ]);
  });

  it('loads matches and the bill again on a live update', async () => {
    billService.getBill.and.resolveTo(bill(false));
    await show();
    expect(liveUpdate.listen.calls.mostRecent().args[0]).toBe('root-event:2026-12-26');
    guestService.getPlayers.and.resolveTo([player('Cat')]);
    billService.getBill.and.resolveTo(bill(true));
    sendLiveUpdate();
    await settle();
    expect(text()).toContain('Cat');
    expect(text()).toContain('You can pay now');
  });

  it('loads once more when updates arrive during a load', async () => {
    billService.getBill.and.resolveTo(null);
    await show();
    guestService.getPlayers.calls.reset();
    let finish!: (players: any[]) => void;
    guestService.getPlayers.and.returnValues(
      new Promise(resolve => (finish = resolve)), Promise.resolve([player('New')]));
    sendLiveUpdate();
    sendLiveUpdate();
    sendLiveUpdate();
    expect(guestService.getPlayers).toHaveBeenCalledTimes(1);
    finish([player('Old')]);
    await settle();
    expect(guestService.getPlayers).toHaveBeenCalledTimes(2);
    expect(text()).toContain('New');
  });

  it('keeps match data on screen when a later load fails', async () => {
    billService.getBill.and.resolveTo(null);
    guestService.getPlayers.and.resolveTo([player('Cat')]);
    await show();
    guestService.getPlayers.and.rejectWith(new Error('offline'));
    sendLiveUpdate();
    await settle();
    expect(text()).toContain('Cat');
    expect(text()).not.toContain('Failed to load match data');
  });

  it('recovers after the first load fails', async () => {
    billService.getBill.and.resolveTo(null);
    guestService.getPlayers.and.rejectWith(new Error('offline'));
    await show();
    expect(text()).toContain('Failed to load match data');
    guestService.getPlayers.and.resolveTo([player('Cat')]);
    sendLiveUpdate();
    await settle();
    expect(text()).toContain('Cat');
    expect(text()).not.toContain('Failed to load match data');
  });

  it('stops listening when leaving the page', async () => {
    billService.getBill.and.resolveTo(null);
    await show();
    fixture.destroy();
    expect(stopListening).toHaveBeenCalledTimes(1);
  });

  it('hides amounts and QR until the session is concluded', async () => {
    billService.getBill.and.resolveTo(bill(false));
    await show();
    expect(billService.getBill).toHaveBeenCalledWith('root-event:2026-12-26');
    expect(text()).toContain('once the session is concluded');
    expect(text()).not.toContain('How much to pay for each');
    expect(text()).not.toContain('25.00');
    expect(fixture.nativeElement.querySelector('.qr-card')).toBeNull();
    expect(billService.getQrUrl).not.toHaveBeenCalled();
  });

  it('shows, then hides again, as the admin concludes and reopens', async () => {
    billService.getBill.and.resolveTo(bill(false));
    await show();
    billService.getBill.and.resolveTo(bill(true));
    await fixture.componentInstance.refreshBill();
    fixture.detectChanges();
    expect(text()).toContain('25.00');
    billService.getBill.and.resolveTo(bill(false));
    await fixture.componentInstance.refreshBill();
    fixture.detectChanges();
    expect(text()).not.toContain('25.00');
  });

  it('says guests can pay once concluded, with the QR', async () => {
    billService.getBill.and.resolveTo(bill(true));
    billService.getQrUrl.and.resolveTo('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
    await show();
    expect(text()).toContain('You can pay now');
    expect(text()).toContain('25.00');
    expect(text()).toContain('75.00');
    expect(fixture.nativeElement.querySelector('.qr-image')).toBeTruthy();
  });

  for (const owner of ['someone-else', null]) {
    it(`hides the QR when the event owner is ${owner}`, async () => {
      billService.getBill.and.resolveTo(bill(true));
      billService.getEventOwnerId.and.resolveTo(owner);
      await show();
      expect(billService.getEventOwnerId).toHaveBeenCalledWith('root-event:2026-12-26');
      expect(billService.getQrUrl).not.toHaveBeenCalled();
      expect(fixture.nativeElement.querySelector('.qr-image')).toBeNull();
      expect(text()).toContain('QR hidden');
      expect(text()).not.toContain('You can pay now');
    });
  }

  it('removes a QR already on screen when the owner stops matching', async () => {
    billService.getBill.and.resolveTo(bill(true));
    billService.getQrUrl.and.resolveTo('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
    await show();
    expect(fixture.nativeElement.querySelector('.qr-image')).toBeTruthy();
    billService.getEventOwnerId.and.resolveTo('someone-else');
    await fixture.componentInstance.refreshBill();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.qr-image')).toBeNull();
  });

  it('does not show a QR when the owner check fails', async () => {
    billService.getBill.and.resolveTo(bill(true));
    billService.getEventOwnerId.and.rejectWith(new Error('offline'));
    await show();
    expect(billService.getQrUrl).not.toHaveBeenCalled();
    expect(text()).toContain('Could not load the QR code');
  });

  it('shows a message when there is no bill', async () => {
    billService.getBill.and.resolveTo(null);
    await show();
    expect(text()).toContain('once the session is concluded');
  });

  it('keeps match data visible when payment fails to load', async () => {
    billService.getBill.and.rejectWith(new Error('offline'));
    await show();
    expect(text()).toContain('Could not load payment details');
    expect(text()).toContain('Match History');
  });
});
