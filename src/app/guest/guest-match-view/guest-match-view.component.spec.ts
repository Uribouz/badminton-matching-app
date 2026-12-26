import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { GuestMatchViewComponent } from './guest-match-view.component';
import { GuestService } from '../guest.service';
import { BillService, OnlineBill } from '../../bill/bill.service';

describe('GuestMatchViewComponent payment', () => {
  let fixture: ComponentFixture<GuestMatchViewComponent>;
  let billService: jasmine.SpyObj<BillService>;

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
    const guestService = jasmine.createSpyObj('GuestService', ['formatEventLabel', 'getMatchHistory', 'getPlayers']);
    guestService.formatEventLabel.and.returnValue('2026-12-26');
    guestService.getMatchHistory.and.resolveTo([]);
    guestService.getPlayers.and.resolveTo([]);
    TestBed.configureTestingModule({
      imports: [GuestMatchViewComponent],
      providers: [
        { provide: BillService, useValue: billService },
        { provide: GuestService, useValue: guestService },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap({ eventKey: 'root-event%3A2026-12-26' }) } } },
      ],
    });
  });

  afterEach(() => fixture.destroy()); // stops the refresh timer

  async function show() {
    fixture = TestBed.createComponent(GuestMatchViewComponent);
    fixture.detectChanges();
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();
  }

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
