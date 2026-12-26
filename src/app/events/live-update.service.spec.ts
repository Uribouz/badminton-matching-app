import { LiveUpdateService } from './live-update.service';

describe('LiveUpdateService', () => {
  let channel: any;
  let client: any;
  let service: LiveUpdateService;

  beforeEach(() => {
    channel = jasmine.createSpyObj('channel', ['httpSend', 'on', 'subscribe']);
    channel.httpSend.and.resolveTo({ success: true });
    channel.on.and.returnValue(channel);
    channel.subscribe.and.returnValue(channel);
    client = jasmine.createSpyObj('client', ['channel', 'removeChannel']);
    client.channel.and.returnValue(channel);
    service = new LiveUpdateService({ getClient: () => client } as any);
  });

  it('sends a refresh on the channel of that day', async () => {
    await service.notifyGuests('day');
    expect(client.channel).toHaveBeenCalledWith('guest:day');
    expect(channel.httpSend).toHaveBeenCalledWith('refresh', {});
  });

  it('never throws when sending fails', async () => {
    spyOn(console, 'error');
    channel.httpSend.and.rejectWith(new Error('offline'));
    await expectAsync(service.notifyGuests('day')).toBeResolved();
    channel.httpSend.and.resolveTo({ success: false, status: 500, error: 'down' });
    await expectAsync(service.notifyGuests('day')).toBeResolved();
    expect(console.error).toHaveBeenCalledTimes(2);
  });

  it('refreshes on a message and on every (re)connect, until stopped', () => {
    const onRefresh = jasmine.createSpy('onRefresh');
    const stop = service.listen('day', onRefresh);
    channel.on.calls.mostRecent().args[2]({});
    expect(onRefresh).toHaveBeenCalledTimes(1);
    const onStatus = channel.subscribe.calls.mostRecent().args[0];
    onStatus('CHANNEL_ERROR');
    expect(onRefresh).toHaveBeenCalledTimes(1);
    onStatus('SUBSCRIBED');
    expect(onRefresh).toHaveBeenCalledTimes(2);
    stop();
    expect(client.removeChannel).toHaveBeenCalledWith(channel);
  });
});
