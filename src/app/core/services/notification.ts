import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, map } from 'rxjs';
import { API_PATHS, buildApiUrl } from '../config/api-config';

export interface NotificationDto {
  id: string;
  type:
    | 'INCIDENT_CREATED'
    | 'INCIDENT_TAKEN'
    | 'INCIDENT_UPDATED'
    | 'INCIDENT_TRANSFERRED'
    | 'INCIDENT_SUPPORT_REQUESTED'
    | 'INCIDENT_DERIVED'
    | 'INCIDENT_SPLIT'
    | 'INCIDENT_MERGED'
    | 'INCIDENT_CLOSED'
    | 'UNIT_DISPATCHED'
    | 'UNIT_STATUS_UPDATED'
    | 'INCIDENT_CHAT_MESSAGE'
    | 'ENTITY_CHAT_MESSAGE'
    | string;
  title: string;
  message?: string;
  incidentId?: string;
  trackingCode?: string;
  emergencyType?: string;
  severity?: string;
  alertsCount?: number;
  roomType?: string;
  senderId?: string;
  senderName?: string;
  senderRole?: string;
  metadata?: Record<string, unknown>;
  isRead: boolean;
  createdAt?: string;
}

/** Notification as vg-ms-notifications sends it: `read` is the backend field. */
export type NotificationPayload = Omit<NotificationDto, 'isRead'> & { read?: boolean };

export function toNotification(raw: NotificationPayload): NotificationDto {
  const { read, ...rest } = raw;
  return { ...rest, isRead: Boolean(read) };
}

@Injectable({ providedIn: 'root' })
export class NotificationService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = buildApiUrl(API_PATHS.notifications);

  list(): Observable<NotificationDto[]> {
    return this.http
      .get<NotificationPayload[]>(this.baseUrl)
      .pipe(map((list) => (Array.isArray(list) ? list.map(toNotification) : [])));
  }

  markAsRead(id: string): Observable<NotificationDto> {
    return this.http
      .patch<NotificationPayload>(`${this.baseUrl}/${id}/read`, {})
      .pipe(map(toNotification));
  }

  markAllAsRead(): Observable<void> {
    return this.http.patch<void>(`${this.baseUrl}/read-all`, {});
  }
}
