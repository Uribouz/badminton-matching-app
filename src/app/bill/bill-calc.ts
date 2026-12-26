// Bill formulas shared by the admin and guest views, so both always show the same amounts.

export interface BillAmounts {
  totalCourts: number;
  courtPrice: number;
  totalShuttleUsed: number;
  shuttlePrice: number;
}

export interface PlayerGames {
  name: string;
  games: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

export function courtTotal(bill: BillAmounts): number {
  return round2(bill.courtPrice * bill.totalCourts);
}

export function shuttleTotal(bill: BillAmounts): number {
  return round2(bill.totalShuttleUsed * bill.shuttlePrice);
}

export function billTotal(bill: BillAmounts): number {
  return round2(courtTotal(bill) + shuttleTotal(bill));
}

export function totalGames(players: PlayerGames[]): number {
  return players.reduce((sum, player) => sum + player.games, 0);
}

// Each player pays in proportion to the games they played.
export function amountToPay(total: number, games: number, allGames: number): string {
  if (allGames <= 0) return '0.00';
  return ((total * games) / allGames).toFixed(2);
}
