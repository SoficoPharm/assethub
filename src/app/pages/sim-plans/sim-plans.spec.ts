import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';

import { SimPlans } from './sim-plans';
import { NotificationService } from '../../core/notification.service';
import { SimPlan } from '../../services/sim-plans.service';
import { environment } from '../../../environments/environment';

const PLANS_URL = `${environment.apiUrl}/SimPlans`;

const PLANS: SimPlan[] = [
  { id: 1, name: 'Red 500', carrier: 'Vodafone', planType: 'Voice & Data', details: '500 min, 10 GB', isActive: true, createdAt: '', simLinesCount: 3 },
  { id: 2, name: 'Old Data', carrier: 'Orange', planType: 'Data', details: null, isActive: false, createdAt: '', simLinesCount: 0 }
];

describe('SimPlans page', () => {
  let fixture: ComponentFixture<SimPlans>;
  let http: HttpTestingController;
  let notify: NotificationService;
  let el: HTMLElement;

  const rows = () => Array.from(el.querySelectorAll<HTMLElement>('.plan-row'));
  const button = (row: HTMLElement, text: string) =>
    Array.from(row.querySelectorAll<HTMLButtonElement>('button')).find(b => b.textContent!.trim() === text || b.title === text);

  async function setup(role: string) {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role }));

    await TestBed.configureTestingModule({
      imports: [SimPlans],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();

    fixture = TestBed.createComponent(SimPlans);
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    notify = TestBed.inject(NotificationService);

    fixture.detectChanges();
    http.expectOne(PLANS_URL).flush(PLANS);
    await fixture.whenStable();
  }

  function type(input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement, value: string) {
    input.value = value;
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input'));
  }

  afterEach(() => {
    http.verify();
    localStorage.removeItem('currentUser');
    vi.restoreAllMocks();
  });

  it('lists name, carrier, type, details, SIM lines count and an Active badge', async () => {
    await setup('Admin');

    const first = rows()[0];
    expect(first.querySelector('.plan-name')!.textContent).toContain('Red 500');
    expect(Array.from(first.querySelectorAll('.plan-meta-line span')).map(s => s.textContent!.trim())).toEqual(['Vodafone', '·', 'Voice & Data']);
    expect(first.querySelector('.plan-details')!.textContent).toBe('500 min, 10 GB');
    expect(first.querySelector('.count-value')!.textContent!.trim()).toBe('3');
    expect(first.querySelector('.status-badge')!.textContent!.trim()).toBe('Active');
    expect(rows()[1].querySelector('.status-badge')!.textContent!.trim()).toBe('Inactive');
    expect(rows()[1].classList).toContain('inactive');
  });

  it('creates a plan with the form', async () => {
    await setup('Admin');

    type(el.querySelector<HTMLInputElement>('input[name="name"]')!, ' Flex 100 ');
    type(el.querySelectorAll<HTMLSelectElement>('select')[0], 'WE');
    type(el.querySelectorAll<HTMLSelectElement>('select')[1], 'Data');
    type(el.querySelector<HTMLTextAreaElement>('textarea')!, '100 GB');
    await fixture.whenStable();
    el.querySelector<HTMLButtonElement>('button.primary-btn')!.click();

    const req = http.expectOne(r => r.method === 'POST' && r.url === PLANS_URL);
    expect(req.request.body).toEqual({ name: 'Flex 100', carrier: 'WE', planType: 'Data', details: '100 GB', isActive: true });
    req.flush({ ...PLANS[0], id: 3 });
    http.expectOne(PLANS_URL).flush(PLANS);
    expect(notify.toast()?.message).toBe('SIM plan created successfully');
  });

  it('requires name, carrier and type before sending', async () => {
    await setup('Admin');

    type(el.querySelector<HTMLInputElement>('input[name="name"]')!, 'Only a name');
    el.querySelector<HTMLButtonElement>('button.primary-btn')!.click();

    http.expectNone(r => r.method === 'POST');
    expect(notify.toast()?.message).toBe('Please choose the carrier and the plan type.');
  });

  it('deactivates and activates a plan, keeping its other values', async () => {
    await setup('SupportIT');

    button(rows()[0], 'Deactivate')!.click();
    const req = http.expectOne(`${PLANS_URL}/1`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ name: 'Red 500', carrier: 'Vodafone', planType: 'Voice & Data', details: '500 min, 10 GB', isActive: false });
    req.flush({});
    http.expectOne(PLANS_URL).flush(PLANS);

    await fixture.whenStable();
    button(rows()[1], 'Activate')!.click();
    const activate = http.expectOne(`${PLANS_URL}/2`);
    expect(activate.request.body.isActive).toBe(true);
    activate.flush({});
    http.expectOne(PLANS_URL).flush(PLANS);
  });

  it('shows Delete for Admin and shows the 409 when the plan is in use', async () => {
    await setup('Admin');
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    button(rows()[0], 'Delete')!.click();
    http.expectOne(r => r.method === 'DELETE' && r.url === `${PLANS_URL}/1`).flush(
      { message: 'This plan is used by 3 SIM lines. Deactivate it instead.' },
      { status: 409, statusText: 'Conflict' }
    );

    expect(notify.toast()?.message).toBe('This plan is used by 3 SIM lines. Deactivate it instead.');
  });

  it('hides Delete for SupportIT, but lets them edit', async () => {
    await setup('SupportIT');

    expect(button(rows()[0], 'Delete')).toBeUndefined();
    expect(button(rows()[0], 'Edit')).toBeDefined();
    expect(el.querySelector('button.primary-btn')).not.toBeNull();
  });

  it('is read-only for a Viewer', async () => {
    await setup('Viewer');

    expect(el.querySelector('button.primary-btn')).toBeNull();
    expect(rows()[0].querySelectorAll('button').length).toBe(0);
  });
});
