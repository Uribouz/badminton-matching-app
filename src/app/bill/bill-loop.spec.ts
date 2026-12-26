import { Component, ApplicationRef, NgZone, createComponent } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BillComponent } from './bill.component';
import { BillService } from './bill.service';
import { AuthService } from '../auth/auth.service';
import { Player } from '../players/player';

let renders = 0;
const LIMIT = 200;

// Like MatchListComponent: a new array on every change detection. Stops itself at LIMIT.
@Component({ standalone: true, imports: [BillComponent], template: '<app-bill [players]="list()"></app-bill>' })
class HostComponent {
  private readonly player = new Player('Ann');
  private last: Player[] = [];
  list() {
    renders++;
    if (renders < LIMIT) this.last = [this.player];
    return this.last;
  }
}

describe('BillComponent inside a real app loop', () => {
  it('settles instead of rendering forever', async () => {
    const billService = jasmine.createSpyObj('BillService', ['saveBill', 'getBill']);
    billService.getBill.and.resolveTo(null);
    TestBed.configureTestingModule({ providers: [
      { provide: AuthService, useValue: {} }, { provide: BillService, useValue: billService },
    ] });
    renders = 0;
    const app = TestBed.inject(ApplicationRef);
    const zone = TestBed.inject(NgZone);
    const sub = zone.onMicrotaskEmpty.subscribe(() => zone.run(() => app.tick()));
    const ref = zone.run(() => {
      const created = createComponent(HostComponent, { environmentInjector: app.injector });
      app.attachView(created.hostView);
      return created;
    });
    await new Promise(resolve => setTimeout(resolve, 100));
    sub.unsubscribe();
    ref.destroy();
    expect(renders).toBeLessThan(50);
  });
});
