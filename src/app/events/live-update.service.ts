import { Injectable } from '@angular/core';
import { AuthService } from '../auth/auth.service';

const REFRESH_EVENT = 'refresh';

// Tells open guest pages to load their data again. Messages carry no data, because guests are
// not logged in and the channel is public.
@Injectable({
  providedIn: 'root',
})
export class LiveUpdateService {
  constructor(private authService: AuthService) {}

  // Call after the data is saved. Never throws: guests also re-check on a timer.
  async notifyGuests(eventKey: string): Promise<void> {
    try {
      const result = await this.channel(eventKey).httpSend(REFRESH_EVENT, {});
      if (!result.success) console.error('Error notifying guests:', result.error);
    } catch (e) {
      console.error('Error notifying guests:', e);
    }
  }

  // Returns a function that stops listening.
  listen(eventKey: string, onRefresh: () => void): () => void {
    const channel = this.channel(eventKey)
      .on('broadcast', { event: REFRESH_EVENT }, () => onRefresh())
      .subscribe(status => {
        // Also after a reconnect, to catch up on messages missed while offline.
        if (status === 'SUBSCRIBED') onRefresh();
      });
    return () => {
      this.authService.getClient().removeChannel(channel);
    };
  }

  private channel(eventKey: string) {
    return this.authService.getClient().channel(`guest:${eventKey}`);
  }
}
