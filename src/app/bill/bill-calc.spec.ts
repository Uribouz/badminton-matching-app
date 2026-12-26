import { amountToPay, billTotal, courtTotal, shuttleTotal, totalGames } from './bill-calc';

describe('bill-calc', () => {
  it('totals courts and shuttles', () => {
    const bill = { totalCourts: 4, courtPrice: 279, totalShuttleUsed: 3, shuttlePrice: 80 };
    expect(courtTotal(bill)).toBe(1116);
    expect(shuttleTotal(bill)).toBe(240);
    expect(billTotal(bill)).toBe(1356);
  });

  it('rounds decimals to 2 places', () => {
    const bill = { totalCourts: 1.5, courtPrice: 100.33, totalShuttleUsed: 3, shuttlePrice: 0.1 };
    expect(shuttleTotal(bill)).toBe(0.3);
    expect(billTotal(bill)).toBe(150.8);
  });

  it('splits by games played', () => {
    const players = [{ name: 'Ann', games: 1 }, { name: 'Bob', games: 3 }];
    expect(totalGames(players)).toBe(4);
    expect(amountToPay(100, 1, 4)).toBe('25.00');
    expect(amountToPay(100, 3, 4)).toBe('75.00');
  });

  it('returns 0.00 when nobody has played', () => {
    expect(amountToPay(100, 0, 0)).toBe('0.00');
  });
});
