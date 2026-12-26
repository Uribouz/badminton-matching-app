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
    billService = jasmine.createSpyObj('BillService', ['getBill', 'getQrUrl']);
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

  it('warns not to pay while the session is open, and still shows amounts', async () => {
    billService.getBill.and.resolveTo(bill(false));
    await show();
    expect(billService.getBill).toHaveBeenCalledWith('root-event:2026-12-26');
    expect(text()).toContain("Please don't pay yet");
    expect(text()).toContain('25.00');
    expect(text()).toContain('75.00');
    expect(text()).toContain('No QR code added yet');
  });

  it('says guests can pay once concluded, with the QR', async () => {
    billService.getBill.and.resolveTo(bill(true));
    billService.getQrUrl.and.resolveTo('data:image/gif;base64,R0lGODlhAQABAAAAACw=');
    await show();
    expect(text()).toContain('You can pay now');
    expect(text()).not.toContain("on't pay yet");
    expect(fixture.nativeElement.querySelector('.qr-image')).toBeTruthy();
  });

  it('shows a message when there is no bill', async () => {
    billService.getBill.and.resolveTo(null);
    await show();
    expect(text()).toContain('No payment details for this session');
  });

  it('keeps match data visible when payment fails to load', async () => {
    billService.getBill.and.rejectWith(new Error('offline'));
    await show();
    expect(text()).toContain('Could not load payment details');
    expect(text()).toContain('Match History');
  });
});
