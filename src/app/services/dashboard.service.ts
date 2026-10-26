import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { environment } from '../../environments/environment';
import { Observable } from 'rxjs';

export interface StatCard {
  label: string;
  value: string;
  icon: string;
  iconClass: string;
}

export interface ChartItem {
  name: string;
  value: number;
  className?: string;
}

export interface ActivityItem {
  title: string;
  user: string;
  /** ISO 8601 UTC */
  timestamp: string;
  color: string;
}

export interface DashboardResponse {
  statCards: StatCard[];
  devicesByType: ChartItem[];
  devicesByPlatform: ChartItem[];
  recentActivity: ActivityItem[];
}

@Injectable({
  providedIn: 'root'
})
export class DashboardService {
  private readonly api = environment.apiUrl;

  constructor(private readonly http: HttpClient) {}

  /** branchId: null for all branches, NO_BRANCH (0) for records without one. */
  getDashboard(branchId: number | null = null): Observable<DashboardResponse> {
    const params = branchId === null ? undefined : new HttpParams().set('branchId', branchId);
    return this.http.get<DashboardResponse>(`${this.api}/Dashboard`, { params });
  }
}