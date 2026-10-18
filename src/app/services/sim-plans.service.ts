import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';

export type SimPlanType = 'Voice' | 'Data' | 'Voice & Data';

export const SIM_PLAN_TYPES: SimPlanType[] = ['Voice', 'Data', 'Voice & Data'];

export interface SimPlan {
  id: number;
  name: string;
  carrier: string;
  planType: SimPlanType;
  details: string | null;
  isActive: boolean;
  createdAt: string;
  /** SIM Line devices that use this plan. */
  simLinesCount: number;
}

export interface SaveSimPlan {
  name: string;
  carrier: string;
  planType: string;
  details: string | null;
  /** On update, null keeps the current state. */
  isActive: boolean | null;
}

/** Dropdown text for a plan: "Name — Type". */
export function simPlanLabel(plan: Pick<SimPlan, 'name' | 'planType'>): string {
  return `${plan.name} — ${plan.planType}`;
}

@Injectable({ providedIn: 'root' })
export class SimPlansService {
  private readonly api = environment.apiUrl;

  constructor(private readonly http: HttpClient) {}

  /** All plans, or only one carrier's. */
  getSimPlans(carrier?: string): Observable<SimPlan[]> {
    const params = carrier ? new HttpParams().set('carrier', carrier) : undefined;
    return this.http.get<SimPlan[]>(`${this.api}/SimPlans`, { params });
  }

  createSimPlan(data: SaveSimPlan): Observable<SimPlan> {
    return this.http.post<SimPlan>(`${this.api}/SimPlans`, data);
  }

  updateSimPlan(id: number, data: SaveSimPlan): Observable<unknown> {
    return this.http.put(`${this.api}/SimPlans/${id}`, data);
  }

  deleteSimPlan(id: number): Observable<unknown> {
    return this.http.delete(`${this.api}/SimPlans/${id}`);
  }
}
