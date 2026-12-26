import { ComponentFixture, TestBed } from '@angular/core/testing';

import { SettingComponent } from './setting.component';
import { SettingService } from '../setting.service';
import { PlayerService } from '../../players/player.service';
import { MatchService } from '../../matches/match.service';
import { EventService } from '../../events/event.service';
import { BillService } from '../../bill/bill.service';

describe('SettingComponent', () => {
  let component: SettingComponent;
  let fixture: ComponentFixture<SettingComponent>;
  let billService: jasmine.SpyObj<BillService>;

  beforeEach(async () => {
    billService = jasmine.createSpyObj('BillService', ['getMyQrUrl', 'uploadQr', 'removeQr', 'validateQr', 'whenIdle']);
    billService.getMyQrUrl.and.resolveTo(null);
    billService.whenIdle.and.resolveTo();
    await TestBed.configureTestingModule({
      imports: [SettingComponent],
      providers: [{ provide: BillService, useValue: billService }],
    })
    .compileComponents();
    
    fixture = TestBed.createComponent(SettingComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  // Auto rolls tiered/spread/mixed only, so the panel offers no novel weight and the
  // three percentages on screen are the ones the shuffle actually rolls.
  describe('auto mix weights — novel excluded', () => {
    function createWith(weights: {tiered: number, spread: number, mixed: number, novel: number}) {
      localStorage.setItem('shuffle-mode-weights', JSON.stringify(weights));
      const created = TestBed.createComponent(SettingComponent);
      created.detectChanges();
      return created.componentInstance;
    }
    function stored() {
      return JSON.parse(localStorage.getItem('shuffle-mode-weights')!);
    }

    afterEach(() => localStorage.removeItem('shuffle-mode-weights'));

    it('derives mixed from tiered and spread alone', () => {
      const setting = createWith({ tiered: 40, spread: 20, mixed: 40, novel: 0 });
      expect(setting.mixedPct).toBe(40);

      setting.tieredPct = 50;
      setting.spreadPct = 10;
      expect(setting.mixedPct).toBe(40);
    });

    it('persists a zero novel weight, with the three modes totalling 100', () => {
      const setting = createWith({ tiered: 40, spread: 20, mixed: 40, novel: 0 });
      setting.tieredPct = 50;
      setting.onTieredPctChange();

      expect(stored().novel).toBe(0);
      expect(stored().tiered + stored().spread + stored().mixed).toBe(100);
    });

    it('folds a legacy novel weight into mixed on load', () => {
      // Saved before novel left the auto roll: mixed was 30 with 10 held back for novel.
      const setting = createWith({ tiered: 40, spread: 20, mixed: 30, novel: 10 });

      expect(setting.mixedPct).toBe(40);
      expect(stored().novel).toBe(0);
      expect(stored().mixed).toBe(40);
    });

    it('never lets tiered and spread exceed 100 between them', () => {
      const setting = createWith({ tiered: 40, spread: 20, mixed: 40, novel: 0 });
      setting.tieredPct = 90;
      setting.onTieredPctChange();

      expect(setting.spreadPct).toBe(10);
      expect(setting.mixedPct).toBe(0);
    });
  });

  describe('reset popup', () => {
    let clearEvent: jasmine.Spy;
    let clearDevice: jasmine.Spy;
    const dialog = () => fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;

    beforeEach(() => {
      clearEvent = spyOn(TestBed.inject(EventService), 'clearEvent').and.resolveTo(true);
      clearDevice = spyOn(component, 'clearAllData');
      fixture.nativeElement.querySelector('.btnClearAllData').click();
      fixture.detectChanges();
    });

    it('opens without resetting anything, and cancel changes nothing', () => {
      expect(dialog().open).toBeTrue();
      component.closeResetDialog();
      expect(dialog().open).toBeFalse();
      expect(clearDevice).not.toHaveBeenCalled();
      expect(clearEvent).not.toHaveBeenCalled();
    });

    it('device only never touches the cloud', () => {
      component.resetDeviceOnly();
      expect(clearDevice).toHaveBeenCalledTimes(1);
      expect(clearEvent).not.toHaveBeenCalled();
      expect(dialog().open).toBeFalse();
    });

    it('device and cloud clears the cloud first, then the device', async () => {
      await component.resetDeviceAndCloud();
      expect(clearEvent).toHaveBeenCalledOnceWith(component.resetEventKey);
      expect(clearEvent).toHaveBeenCalledBefore(clearDevice);
      expect(dialog().open).toBeFalse();
    });

    it('keeps device data and stays open when the cloud fails', async () => {
      clearEvent.and.rejectWith(new Error('offline'));
      await component.resetDeviceAndCloud();
      expect(clearDevice).not.toHaveBeenCalled();
      expect(component.resetError).not.toBe('');
      expect(component.resetting).toBeFalse();
      expect(dialog().open).toBeTrue();
    });

    it('explains when the event remains', async () => {
      clearEvent.and.resolveTo(false);
      await component.resetDeviceAndCloud();
      expect(clearDevice).toHaveBeenCalled();
      expect(component.resetMessage).toContain('another admin');
    });
  });

  describe('clearAllData', () => {
    afterEach(() => localStorage.removeItem('bill-settings'));

    it('resets only total shuttle used in cached bill settings', () => {
      const settingService = TestBed.inject(SettingService);
      spyOn(TestBed.inject(PlayerService), 'clearAllData');
      spyOn(TestBed.inject(MatchService), 'clearAllData');
      spyOn(settingService, 'saveForceTeamates');
      spyOn(settingService, 'saveNemesisTeamates');
      localStorage.setItem('bill-settings', JSON.stringify({
        totalCourts: 9, courtPrice: 300, totalShuttleUsed: 12, shuttlePrice: 85,
      }));

      component.clearAllData();

      expect(JSON.parse(localStorage.getItem('bill-settings')!)).toEqual({
        totalCourts: 9, courtPrice: 300, totalShuttleUsed: 0, shuttlePrice: 85,
      });
    });
  });
});
