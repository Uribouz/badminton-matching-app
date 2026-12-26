import { BillService, BillInput } from './bill.service';

describe('BillService.saveBill', () => {
  const bill: BillInput = { totalCourts: 1, courtPrice: 2, totalShuttleUsed: 3, shuttlePrice: 4, playerGames: [] };
  let upsert: jasmine.Spy;
  let service: BillService;

  beforeEach(() => {
    upsert = jasmine.createSpy('upsert').and.resolveTo({ error: null });
    const auth = {
      getClient: () => ({ from: () => ({ upsert }) }),
      getSession: async () => ({ user: { id: 'admin' } }),
    };
    service = new BillService(auth as any, { ensureEventExists: async () => {} } as any);
  });

  it('leaves the concluded fields out of ordinary saves', async () => {
    await service.saveBill('day', bill);
    const row = upsert.calls.mostRecent().args[0];
    expect('is_concluded' in row).toBeFalse();
    expect('concluded_at' in row).toBeFalse();
  });

  it('sets and clears the concluded fields when asked', async () => {
    await service.saveBill('day', bill, true);
    expect(upsert.calls.mostRecent().args[0].is_concluded).toBeTrue();
    expect(upsert.calls.mostRecent().args[0].concluded_at).toBeTruthy();
    await service.saveBill('day', bill, false);
    expect(upsert.calls.mostRecent().args[0].concluded_at).toBeNull();
  });

  it('writes in order, and carries on after a failure', async () => {
    let finishFirst!: (result: unknown) => void;
    upsert.and.returnValues(new Promise(resolve => (finishFirst = resolve)), Promise.resolve({ error: null }));
    const first = service.saveBill('day', bill);
    const second = service.saveBill('day', bill);
    await new Promise(resolve => setTimeout(resolve));
    expect(upsert).toHaveBeenCalledTimes(1);
    finishFirst({ error: new Error('offline') });
    await expectAsync(first).toBeRejected();
    await expectAsync(second).toBeResolved();
    expect(upsert).toHaveBeenCalledTimes(2);
  });
});
