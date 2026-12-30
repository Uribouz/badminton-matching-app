import { Injectable, signal } from '@angular/core';
import html2canvas from 'html2canvas';
import { BillAmounts, PlayerGames, amountToPay, billTotal, courtTotal, shuttleTotal, totalGames } from '../../bill/bill-calc';

export interface CourtLineup {
  courtNo: number;
  teamA: string[];
  teamB: string[];
}

export function buildPaymentText(day: string, bill: BillAmounts, players: PlayerGames[]): string {
  const total = billTotal(bill);
  const allGames = totalGames(players);
  return [
    `💳 Payment Summary ${day}`,
    `Court: ${bill.courtPrice} × ${bill.totalCourts} = ${courtTotal(bill)}`,
    `Shuttle: ${bill.shuttlePrice} × ${bill.totalShuttleUsed} = ${shuttleTotal(bill)}`,
    `Total: ${total}`,
    ``,
    ...players.map(p => `${p.name} [G:${p.games}]: ${amountToPay(total, p.games, allGames)}`),
  ].join('\n');
}

// Sharing used by both the admin and guest views, so both send the same content.
@Injectable({ providedIn: 'root' })
export class ShareService {
  // True while the payment image is being made.
  readonly preparingPayment = signal(false);
  // An image the browser refused to share because making it took too long after the tap.
  private readyImage: { text: string; file: File } | null = null;

  // Shares the element as an image with a text summary, or only the text where images can't be shared.
  async sharePayment(element: HTMLElement, day: string, bill: BillAmounts, players: PlayerGames[]): Promise<void> {
    if (this.preparingPayment()) return;
    const title = `Payment Summary ${day}`;
    const text = buildPaymentText(day, bill, players);
    const file = this.readyImage?.text === text ? this.readyImage.file : await this.makeImage(element);
    this.readyImage = null;
    if (!file) return;
    const data = navigator.canShare?.({ files: [file] }) ? { files: [file], title, text } : { title, text };
    try {
      await this.shareOrCopy(data, text, 'Payment summary copied to clipboard!');
    } catch (e) {
      if ((e as DOMException)?.name !== 'NotAllowedError') throw e;
      // Browsers only allow sharing shortly after a tap. The next tap shares this image at once.
      this.readyImage = { text, file };
      alert('The payment image is ready. Tap Share Payment again to send it.');
    }
  }

  private async makeImage(element: HTMLElement): Promise<File | null> {
    this.preparingPayment.set(true);
    try {
      const canvas = await html2canvas(element, { backgroundColor: '#ffffff', scale: 2 });
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
      return blob && new File([blob], 'payment.png', { type: 'image/png' });
    } finally {
      this.preparingPayment.set(false);
    }
  }

  // Shares who plays on which court, with a link to the event's guest page.
  async shareCourts(eventKey: string, courts: CourtLineup[]): Promise<void> {
    const url = `${window.location.origin}/guest/event/${encodeURIComponent(eventKey)}/matches`;
    const lines = courts.map(c => `Court ${c.courtNo}: ${c.teamA.join(' & ')} vs ${c.teamB.join(' & ')}`);
    const title = lines.length ? `🏸 ${lines.join(' | ')}` : '🏸 Badminton Match';
    const text = lines.length ? lines.join('\n') : 'Badminton Match';
    await this.shareOrCopy({ title, text, url }, `${text}\n${url}`, 'Link copied!');
  }

  private async shareOrCopy(data: ShareData, copyText: string, copiedMessage: string): Promise<void> {
    if (!navigator.share) {
      await navigator.clipboard.writeText(copyText);
      alert(copiedMessage);
      return;
    }
    try {
      await navigator.share(data);
    } catch (e) {
      // Closing the share sheet is not an error.
      if ((e as DOMException)?.name !== 'AbortError') throw e;
    }
  }
}
