import { Injectable } from '@angular/core';
import { AuthService } from '../auth/auth.service';

@Injectable({
  providedIn: 'root'
})
export class EventService {

  constructor(private authService: AuthService) { }

  async ensureEventExists(eventKey: string): Promise<void> {
    const supabase = this.authService.getClient();
    const { error } = await supabase
      .from('events')
      .upsert({ event_key: eventKey }, { onConflict: 'event_key' });
    if (error) {
      console.error('Error ensuring event exists:', error);
    }
  }

  // Deletes that day's matches, players, bill and event online. Throws on failure.
  // False means the event itself is still there because another admin has a part in it.
  async clearEvent(eventKey: string): Promise<boolean> {
    const { data, error } = await this.authService.getClient()
      .rpc('clear_event', { p_event_key: eventKey });
    if (error) throw error;
    return data === true;
  }
}
