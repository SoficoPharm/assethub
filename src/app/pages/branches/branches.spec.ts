import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { vi } from 'vitest';

import { Branches } from './branches';
import { NotificationService } from '../../core/notification.service';
import { BRANCHES_URL } from '../../testing/http-helpers';

const BRANCHES = [
  { id: 1, name: 'Giza', code: 'GIZA', address: '12 Pyramids St', isActive: true, createdAt: '', devicesCount: 14, employeesCount: 9 },
  { id: 2, name: 'Old Site', code: 'OLD', address: null, isActive: false, createdAt: '', devicesCount: 0, employeesCount: 0 }
];

describe('Branches page (Phase 6)', () => {
  let fixture: ComponentFixture<Branches>;
  let component: Branches;
  let http: HttpTestingController;
  let el: HTMLElement;

  const buttons = (text: string) => Array.from(el.querySelectorAll<HTMLButtonElement>('button')).filter(b => b.textContent!.trim() === text);

  async function setup(role: string) {
    localStorage.setItem('currentUser', JSON.stringify({ id: 1, fullName: 'Test', userName: 'test', role }));

    await TestBed.configureTestingModule({
      imports: [Branches],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    }).compileComponents();

    fixture = TestBed.createComponent(Branches);
    component = fixture.componentInstance;
    el = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    http.expectOne(BRANCHES_URL).flush(BRANCHES);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    http.verify();
    localStorage.removeItem('currentUser');
  });

  it('lists each branch with its code, address and device and employee counts', async () => {
    await setup('Admin');

    const first = el.querySelector('.branch-row')!;
    expect(first.querySelector('.branch-name')!.textContent).toContain('Giza');
    expect(first.querySelector('.code')!.textContent!.trim()).toBe('GIZA');
    expect(first.querySelector('.branch-address')!.textContent!.trim()).toBe('12 Pyramids St');
    expect(Array.from(first.querySelectorAll('.count-value')).map(c => c.textContent!.trim())).toEqual(['14', '9']);
  });

  it('creates a branch with the code upper-cased', async () => {
    await setup('Admin');
    component.name = ' Nasr City ';
    component.code = 'nag';
    component.saveBranch();

    const req = http.expectOne(BRANCHES_URL);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ name: 'Nasr City', code: 'NAG', address: null, isActive: true });
    req.flush({});
    http.expectOne(BRANCHES_URL).flush(BRANCHES);
  });

  it('blocks a code with other characters', async () => {
    await setup('Admin');
    const notify = TestBed.inject(NotificationService);
    component.name = 'X';
    component.code = 'HQ-1';
    fixture.changeDetectorRef.detectChanges();
    await fixture.whenStable();

    expect(el.querySelector('.field-error')!.textContent!.trim()).toBe('Letters and digits only, e.g. HQ or GIZA.');
    component.saveBranch();
    http.expectNone(BRANCHES_URL);
    expect(notify.toast()?.message).toBe('Branch code: Letters and digits only, e.g. HQ or GIZA.');
  });

  it('deactivates with a PUT that keeps the other values', async () => {
    await setup('Admin');

    buttons('Deactivate')[0].click();
    const req = http.expectOne(`${BRANCHES_URL}/1`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ name: 'Giza', code: 'GIZA', address: '12 Pyramids St', isActive: false });
    req.flush({});
    http.expectOne(BRANCHES_URL).flush(BRANCHES);
  });

  it('shows the API refusal when a used branch is deleted', async () => {
    await setup('Admin');
    const notify = TestBed.inject(NotificationService);
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    el.querySelector<HTMLButtonElement>('.icon-btn.delete')!.click();
    http.expectOne(`${BRANCHES_URL}/1`).flush(
      { message: 'This branch is used by 14 devices and 9 employees. Deactivate it instead.' },
      { status: 409, statusText: 'Conflict' }
    );

    expect(notify.toast()?.message).toBe('This branch is used by 14 devices and 9 employees. Deactivate it instead.');
  });

  it('hides Delete from SupportIT and the form from Viewers', async () => {
    await setup('SupportIT');
    expect(el.querySelector('.icon-btn.delete')).toBeNull();
    expect(el.textContent).toContain('Add Branch');
  });

  it('shows Viewers the list only', async () => {
    await setup('Viewer');
    expect(el.textContent).not.toContain('Add Branch');
    expect(el.querySelector('.branch-actions')).toBeNull();
  });
});
