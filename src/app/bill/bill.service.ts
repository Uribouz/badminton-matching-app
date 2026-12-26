import { Injectable } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { EventService } from '../events/event.service';
import { BillAmounts, PlayerGames } from './bill-calc';

const QR_BUCKET = 'payment-qr';
const QR_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};
const QR_MAX_BYTES = 2 * 1024 * 1024;

export interface BillInput extends BillAmounts {
  playerGames: PlayerGames[];
}

export interface OnlineBill extends BillInput {
  userId: string;
  isConcluded: boolean;
  updatedAt: string;
}

// Every method throws on failure, so callers can tell "failed" from "nothing there".
@Injectable({
  providedIn: 'root',
})
export class BillService {
  private lastWrite: Promise<void> = Promise.resolve();

  constructor(private authService: AuthService, private eventService: EventService) {}

  // Writes run one at a time so an older save can never land after a newer one.
  // Leave `concluded` out to keep whatever status is already stored.
  saveBill(eventKey: string, bill: BillInput, concluded?: boolean): Promise<void> {
    const write = this.lastWrite.then(() => this.writeBill(eventKey, bill, concluded));
    this.lastWrite = write.catch(() => {});
    return write;
  }

  // Resolves once no bill save is in flight.
  whenIdle(): Promise<void> {
    return this.lastWrite;
  }

  private async writeBill(eventKey: string, bill: BillInput, concluded?: boolean): Promise<void> {
    const userId = await this.requireUserId();
    await this.eventService.ensureEventExists(eventKey);

    const now = new Date().toISOString();
    const row: Record<string, unknown> = {
      event_key: eventKey,
      user_id: userId,
      total_courts: bill.totalCourts,
      court_price: bill.courtPrice,
      total_shuttle_used: bill.totalShuttleUsed,
      shuttle_price: bill.shuttlePrice,
      player_games: bill.playerGames,
      updated_at: now,
    };
    if (concluded !== undefined) {
      row['is_concluded'] = concluded;
      row['concluded_at'] = concluded ? now : null;
    }

    const { error } = await this.authService.getClient()
      .from('event_bills')
      .upsert(row, { onConflict: 'event_key' });
    if (error) throw error;
  }

  async getBill(eventKey: string): Promise<OnlineBill | null> {
    const { data, error } = await this.authService.getClient()
      .from('event_bills')
      .select('user_id, total_courts, court_price, total_shuttle_used, shuttle_price, player_games, is_concluded, updated_at')
      .eq('event_key', eventKey)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    return {
      userId: data.user_id,
      totalCourts: Number(data.total_courts),
      courtPrice: Number(data.court_price),
      totalShuttleUsed: Number(data.total_shuttle_used),
      shuttlePrice: Number(data.shuttle_price),
      playerGames: data.player_games ?? [],
      isConcluded: data.is_concluded,
      updatedAt: data.updated_at,
    };
  }

  // Null when the event is missing or has no recorded owner.
  async getEventOwnerId(eventKey: string): Promise<string | null> {
    const { data, error } = await this.authService.getClient()
      .from('events')
      .select('user_id')
      .eq('event_key', eventKey)
      .maybeSingle();
    if (error) throw error;
    return data?.user_id ?? null;
  }

  // Null when that admin has not added a QR yet.
  async getQrUrl(userId: string): Promise<string | null> {
    const path = await this.getQrPath(userId);
    return path ? this.publicUrl(path) : null;
  }

  async getMyQrUrl(): Promise<string | null> {
    return this.getQrUrl(await this.requireUserId());
  }

  // Returns a message when the file cannot be used as a QR image, otherwise null.
  validateQr(file: File): string | null {
    if (!QR_EXTENSIONS[file.type]) return 'Please choose a PNG, JPG or WebP image.';
    if (file.size > QR_MAX_BYTES) return 'The image must be 2 MB or smaller.';
    return null;
  }

  async uploadQr(file: File): Promise<string> {
    const userId = await this.requireUserId();
    const oldPath = await this.getQrPath(userId);
    // A new name every time: reusing one would keep serving the old image from cache.
    const path = `${userId}/qr-${Date.now()}.${QR_EXTENSIONS[file.type]}`;

    const { error } = await this.authService.getClient()
      .storage.from(QR_BUCKET)
      .upload(path, file, { contentType: file.type });
    if (error) throw error;

    try {
      await this.saveQrPath(userId, path);
    } catch (e) {
      await this.deleteQrFile(path);
      throw e;
    }
    if (oldPath) await this.deleteQrFile(oldPath);
    return this.publicUrl(path);
  }

  async removeQr(): Promise<void> {
    const userId = await this.requireUserId();
    const oldPath = await this.getQrPath(userId);
    await this.saveQrPath(userId, null);
    if (oldPath) await this.deleteQrFile(oldPath);
  }

  private async getQrPath(userId: string): Promise<string | null> {
    const { data, error } = await this.authService.getClient()
      .from('payment_profiles')
      .select('qr_path')
      .eq('user_id', userId)
      .maybeSingle();
    if (error) throw error;
    return data?.qr_path ?? null;
  }

  private async saveQrPath(userId: string, path: string | null): Promise<void> {
    const { error } = await this.authService.getClient()
      .from('payment_profiles')
      .upsert(
        { user_id: userId, qr_path: path, updated_at: new Date().toISOString() },
        { onConflict: 'user_id' }
      );
    if (error) throw error;
  }

  // Best effort: a leftover file is no longer shown anywhere, so it must not fail the action.
  private async deleteQrFile(path: string): Promise<void> {
    const { error } = await this.authService.getClient().storage.from(QR_BUCKET).remove([path]);
    if (error) console.error('Error deleting QR image:', error);
  }

  private publicUrl(path: string): string {
    return this.authService.getClient().storage.from(QR_BUCKET).getPublicUrl(path).data.publicUrl;
  }

  private async requireUserId(): Promise<string> {
    const session = await this.authService.getSession();
    if (!session) throw new Error('Not logged in');
    return session.user.id;
  }
}
