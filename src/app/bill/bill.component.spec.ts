import { ComponentFixture, TestBed } from '@angular/core/testing';

import { BillComponent } from './bill.component';
import * as defaults from './constant';
import { AuthService } from '../auth/auth.service';
import { BillService } from './bill.service';
import { LiveUpdateService } from '../events/live-update.service';
import { Player } from '../players/player';

const KEY = 'bill-settings';

describe('BillComponent', () => {
  let component: BillComponent;
  let fixture: ComponentFixture<BillComponent>;
  let billService: jasmine.SpyObj<BillService>;
  let liveUpdate: jasmine.SpyObj<LiveUpdateService>;

  function create() {
    fixture = TestBed.createComponent(BillComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  function cached() {
    return JSON.parse(localStorage.getItem(KEY)!);
  }

  beforeEach(async () => {
    localStorage.removeItem(KEY);
    billService = jasmine.createSpyObj('BillService', ['saveBill', 'getBill']);
    billService.saveBill.and.resolveTo();
    billService.getBill.and.resolveTo(null);
    liveUpdate = jasmine.createSpyObj('LiveUpdateService', ['notifyGuests']);
    liveUpdate.notifyGuests.and.resolveTo();
    await TestBed.configureTestingModule({
      imports: [BillComponent],
      providers: [
        { provide: AuthService, useValue: {} },
        { provide: BillService, useValue: billService },
        { provide: LiveUpdateService, useValue: liveUpdate },
      ],
    })
    .compileComponents();
  });

  afterEach(() => localStorage.removeItem(KEY));

  it('should create', () => {
    create();
    expect(component).toBeTruthy();
  });

  describe('online bill', () => {
    function player(name: string, games: number): Player {
      const p = new Player(name);
      p.actualTotalRoundsPlayed = games;
      return p;
    }

    beforeEach(() => jasmine.clock().install());
    afterEach(() => jasmine.clock().uninstall());

    it('does not save just because the page opened', () => {
      create();
      fixture.componentRef.setInput('players', []);
      fixture.detectChanges();
      jasmine.clock().tick(5000);
      expect(billService.saveBill).not.toHaveBeenCalled();
    });

    it('saves once after a burst of edits, as numbers, without touching the status', () => {
      create();
      component.updateCourtPrice('30' as any);
      fixture.detectChanges();
      component.updateCourtPrice('300' as any);
      fixture.detectChanges();
      jasmine.clock().tick(5000);

      expect(billService.saveBill).toHaveBeenCalledTimes(1);
      const [, bill, concluded] = billService.saveBill.calls.mostRecent().args;
      expect(bill.courtPrice).toBe(300);
      expect(concluded).toBeUndefined();
      expect(liveUpdate.notifyGuests).not.toHaveBeenCalled();
    });

    it('saves when a game count changes, but not for an identical new array', () => {
      create();
      fixture.componentRef.setInput('players', [player('Ann', 1)]);
      fixture.detectChanges();
      jasmine.clock().tick(5000);
      fixture.componentRef.setInput('players', [player('Ann', 1)]);
      fixture.detectChanges();
      jasmine.clock().tick(5000);

      expect(billService.saveBill).toHaveBeenCalledTimes(1);
      expect(billService.saveBill.calls.mostRecent().args[1].playerGames).toEqual([{ name: 'Ann', games: 1 }]);
    });

    it('sends a pending save when leaving the page', () => {
      create();
      component.updateCourts(3);
      fixture.detectChanges();
      fixture.destroy();
      expect(billService.saveBill).toHaveBeenCalledTimes(1);
    });

    it('does not save invalid numbers', () => {
      create();
      component.updateCourts('abc' as any);
      fixture.detectChanges();
      jasmine.clock().tick(5000);
      expect(billService.saveBill).not.toHaveBeenCalled();
      expect(component.syncError()).toContain('zero or more');
    });

    it('concludes and reopens', async () => {
      create();
      await component.loadStatus();
      await component.toggleConcluded();
      expect(billService.saveBill.calls.mostRecent().args[2]).toBeTrue();
      expect(component.isConcluded()).toBeTrue();
      expect(liveUpdate.notifyGuests).toHaveBeenCalledTimes(1);
      await component.toggleConcluded();
      expect(billService.saveBill.calls.mostRecent().args[2]).toBeFalse();
      expect(component.isConcluded()).toBeFalse();
      expect(liveUpdate.notifyGuests).toHaveBeenCalledTimes(2);
    });

    it('keeps the old status and shows an error when concluding fails', async () => {
      create();
      await component.loadStatus();
      billService.saveBill.and.rejectWith(new Error('offline'));
      await component.toggleConcluded();
      expect(component.isConcluded()).toBeFalse();
      expect(component.syncError()).not.toBe('');
      expect(liveUpdate.notifyGuests).not.toHaveBeenCalled();
    });
  });

  describe('settings cache', () => {
    it('uses constants when nothing is cached', () => {
      create();
      expect(component.totalCourts()).toBe(defaults.DEFAULT_TOTAL_COURTS);
      expect(component.courtPrice()).toBe(defaults.DEFAULT_COURT_PRICE);
      expect(component.totalShuttleUsed()).toBe(defaults.DEFAULT_TOTAL_SHUTTLE_USED);
      expect(component.shuttlePrice()).toBe(defaults.DEFAULT_SHUTTLE_PRICE);
    });

    it('loads values from cache', () => {
      localStorage.setItem(KEY, JSON.stringify({
        totalCourts: 6, courtPrice: 300, totalShuttleUsed: 12, shuttlePrice: 85.5,
      }));
      create();
      expect(component.totalCourts()).toBe(6);
      expect(component.courtPrice()).toBe(300);
      expect(component.totalShuttleUsed()).toBe(12);
      expect(component.shuttlePrice()).toBe(85.5);
    });

    it('coerces string values from cache to numbers', () => {
      localStorage.setItem(KEY, JSON.stringify({
        totalCourts: '5', courtPrice: '250', totalShuttleUsed: '3', shuttlePrice: '70.5',
      }));
      create();
      expect(component.totalCourts()).toBe(5);
      expect(component.shuttlePrice()).toBe(70.5);
    });

    it('falls back per-field for missing or invalid cached values', () => {
      localStorage.setItem(KEY, JSON.stringify({
        totalCourts: 7, courtPrice: 'abc', shuttlePrice: '',
      }));
      create();
      expect(component.totalCourts()).toBe(7);
      expect(component.courtPrice()).toBe(defaults.DEFAULT_COURT_PRICE);
      expect(component.totalShuttleUsed()).toBe(defaults.DEFAULT_TOTAL_SHUTTLE_USED);
      expect(component.shuttlePrice()).toBe(defaults.DEFAULT_SHUTTLE_PRICE);
    });

    it('falls back to constants on corrupt JSON', () => {
      localStorage.setItem(KEY, '{not json');
      create();
      expect(component.totalCourts()).toBe(defaults.DEFAULT_TOTAL_COURTS);
      expect(component.courtPrice()).toBe(defaults.DEFAULT_COURT_PRICE);
    });

    it('saves to cache when values change', () => {
      create();
      component.updateCourts(3);
      component.updateCourtPrice(199);
      component.updateShuttleUsed(8);
      component.updateShuttlePrice(65);
      fixture.detectChanges();
      expect(cached()).toEqual({
        totalCourts: 3, courtPrice: 199, totalShuttleUsed: 8, shuttlePrice: 65,
      });
    });

    it('persists across component instances', () => {
      create();
      component.updateCourtPrice(321);
      fixture.detectChanges();
      fixture.destroy();

      create();
      expect(component.courtPrice()).toBe(321);
    });
  });
});
