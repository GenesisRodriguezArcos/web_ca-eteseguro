import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpDownloadProgressEvent, HttpEventType } from '@angular/common/http';
import { Observable, concatMap, defer, throwError } from 'rxjs';
import { CommunicationMessage, SendMessageRequest } from '../models/communication-message';
import { API_PATHS, buildApiUrl } from '../config/api-config';
import { AuthService } from '../auth/auth.service';

export type ChatRoomType = 'GENERAL' | 'TACTICAL';

@Injectable({ providedIn: 'root' })
export class CommunicationsService {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly incidentsBaseUrl = buildApiUrl(API_PATHS.incident);

  private buildRoomPath(incidentId: string, roomType: ChatRoomType = 'GENERAL'): string {
    return roomType === 'TACTICAL'
      ? `${this.incidentsBaseUrl}/${incidentId}/chat/tactical`
      : `${this.incidentsBaseUrl}/${incidentId}/chat`;
  }

  /** Obtiene el historial de mensajes de comunicaciones de un incidente (general o táctico) */
  getChatHistory(
    incidentId: string,
    roomType: ChatRoomType = 'GENERAL'
  ): Observable<CommunicationMessage[]> {
    const url = this.buildRoomPath(incidentId, roomType);
    return this.http.get<CommunicationMessage[]>(url);
  }

  /** Envía un nuevo mensaje a la sala de comunicaciones del incidente (general o táctico) */
  sendMessage(
    incidentId: string,
    message: SendMessageRequest,
    roomType: ChatRoomType = 'GENERAL'
  ): Observable<CommunicationMessage> {
    const url = this.buildRoomPath(incidentId, roomType);
    return this.http.post<CommunicationMessage>(url, message);
  }

  /**
   * Abre un túnel en vivo (SSE) para recibir mensajes en tiempo real (general o táctico).
   * Va por HttpClient para que los interceptores pongan el token y el tenant (STD-129).
   */
  listenLiveMessages(
    incidentId: string,
    roomType: ChatRoomType = 'GENERAL'
  ): Observable<CommunicationMessage> {
    if (!this.authService.getToken()) {
      return throwError(
        () => new Error('No hay una sesión activa para abrir el canal de comunicaciones.')
      );
    }

    const streamUrl = `${this.buildRoomPath(incidentId, roomType)}/stream`;
    return defer(() => {
      // shortcut: partialText conserva todo lo recibido hasta cerrar la sala; si los chats crecen, reabrir el flujo cada cierto tamaño.
      let processedLength = 0;
      return this.http
        .get(streamUrl, {
          observe: 'events',
          reportProgress: true,
          responseType: 'text',
          headers: { Accept: 'text/event-stream' }
        })
        .pipe(
          concatMap((event) => {
            if (event.type !== HttpEventType.DownloadProgress) return [];
            const text = (event as HttpDownloadProgressEvent).partialText ?? '';
            const end = text.lastIndexOf('\n\n');
            if (end < processedLength) return [];
            const frames = text.slice(processedLength, end).split('\n\n');
            processedLength = end + 2;
            return frames.flatMap((frame) => this.parseFrame(frame));
          })
        );
    });
  }

  private parseFrame(frame: string): CommunicationMessage[] {
    const data = frame.replace('data:', '').trim();
    if (!data) return [];
    try {
      return [JSON.parse(data) as CommunicationMessage];
    } catch (e) {
      console.error('Error parseando JSON de SSE:', e);
      return [];
    }
  }
}
