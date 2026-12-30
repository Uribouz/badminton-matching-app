import { ShareService, buildPaymentText } from './share.service';

const DAY = '2026-12-26';
const BILL = { totalCourts: 2, courtPrice: 100, totalShuttleUsed: 1, shuttlePrice: 80 };
const PLAYERS = [{ name: 'Ann', games: 1 }, { name: 'Bob', games: 3 }];
const PAYMENT_TEXT = [
  '💳 Payment Summary 2026-12-26', 'Court: 100 × 2 = 200', 'Shuttle: 80 × 1 = 80', 'Total: 280', '',
  'Ann [G:1]: 70.00', 'Bob [G:3]: 210.00',
].join('\n');

describe('ShareService', () => {
  let service: ShareService;
  const url = `${window.location.origin}/guest/event/root-event%3A2026-12-26/matches`;
  let share: jasmine.Spy;
  let element: HTMLElement;

  // Own properties hide the browser's versions; deleting them restores those.
  const setNavigator = (name: string, value: unknown) =>
    Object.defineProperty(navigator, name, { value, configurable: true });

  beforeEach(() => {
    service = new ShareService();
    share = jasmine.createSpy('share').and.resolveTo();
    setNavigator('share', share);
    setNavigator('canShare', () => true);
    element = document.createElement('div');
    element.textContent = 'Total 280';
    document.body.appendChild(element);
  });

  afterEach(() => {
    for (const name of ['share', 'canShare', 'clipboard']) delete (navigator as any)[name];
    element.remove();
  });

  it('builds the payment text', () => {
    expect(buildPaymentText(DAY, BILL, PLAYERS)).toBe(PAYMENT_TEXT);
  });

  it('shares the payment as an image with text', async () => {
    await service.sharePayment(element, DAY, BILL, PLAYERS);
    const data = share.calls.mostRecent().args[0];
    expect(data.text).toBe(PAYMENT_TEXT);
    expect(data.files[0].name).toBe('payment.png');
    expect(data.files[0].size).toBeGreaterThan(0);
  });

  it('shares only text where files are not supported', async () => {
    setNavigator('canShare', () => false);
    await service.sharePayment(element, DAY, BILL, PLAYERS);
    expect(share).toHaveBeenCalledOnceWith({ title: 'Payment Summary 2026-12-26', text: PAYMENT_TEXT });
  });

  it('ignores a second tap while the image is being made', async () => {
    const first = service.sharePayment(element, DAY, BILL, PLAYERS);
    expect(service.preparingPayment()).toBeTrue();
    await service.sharePayment(element, DAY, BILL, PLAYERS);
    expect(share).not.toHaveBeenCalled();
    await first;
    expect(share).toHaveBeenCalledTimes(1);
    expect(service.preparingPayment()).toBeFalse();
  });

  it('shares the ready image at once on the tap after a refusal', async () => {
    const alert = spyOn(window, 'alert');
    share.and.rejectWith(new DOMException('too late', 'NotAllowedError'));
    await service.sharePayment(element, DAY, BILL, PLAYERS);
    expect(alert).toHaveBeenCalledTimes(1);
    const file = share.calls.mostRecent().args[0].files[0];
    share.and.resolveTo();
    const retry = service.sharePayment(element, DAY, BILL, PLAYERS);
    expect(service.preparingPayment()).toBeFalse();
    await retry;
    expect(share.calls.mostRecent().args[0].files[0]).toBe(file);
  });

  it('shares courts with the guest link', async () => {
    await service.shareCourts('root-event:2026-12-26', [
      { courtNo: 1, teamA: ['a', 'b'], teamB: ['c', 'd'] },
      { courtNo: 2, teamA: ['e'], teamB: ['f'] },
    ]);
    expect(share).toHaveBeenCalledOnceWith({
      title: '🏸 Court 1: a & b vs c & d | Court 2: e vs f',
      text: 'Court 1: a & b vs c & d\nCourt 2: e vs f',
      url,
    });
  });

  it('copies instead when sharing is not supported', async () => {
    setNavigator('share', undefined);
    const writeText = jasmine.createSpy('writeText').and.resolveTo();
    setNavigator('clipboard', { writeText });
    const alert = spyOn(window, 'alert');
    await service.shareCourts('root-event:2026-12-26', []);
    expect(writeText).toHaveBeenCalledOnceWith(`Badminton Match\n${url}`);
    expect(alert).toHaveBeenCalledTimes(1);
  });

  it('ignores a closed share sheet but not real errors', async () => {
    share.and.rejectWith(new DOMException('closed', 'AbortError'));
    await expectAsync(service.shareCourts('day', [])).toBeResolved();
    share.and.rejectWith(new DOMException('blocked', 'NotAllowedError'));
    await expectAsync(service.shareCourts('day', [])).toBeRejected();
  });
});
