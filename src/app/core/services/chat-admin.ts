import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { API_BASE_URL } from '../config/api-config';

// ══ Modelos ═══════════════════════════════════════════════════════════════

export interface EntityRoom {
  id: string;
  displayName: string; // Backend: displayName
  level: 'LEVEL_1' | 'LEVEL_2' | 'LEVEL_3'; // Backend: level
  type: string; // Backend: type
  category: string | null; // Backend: category
  district: string | null; // Backend: district
  description: string | null; // Backend: description
  icon: string | null;
  color: string | null;
  totalEntities: number; // Backend: totalEntities
  totalMessages: number; // Backend: totalMessages
  lastMessageAt: string | null; // Backend: lastMessageAt
  isActive: boolean; // Backend: active
  createdAt: string; // Backend: createdAt
  updatedAt: string; // Backend: updatedAt
  mensajesNoLeidos?: number; // Para vista de entidad (calculado en frontend)
  isMuted?: boolean; // Para vista de entidad (calculado en frontend)
}

export interface RoomParticipant {
  id: string;
  roomId: string; // Backend: roomId
  entityId: string; // Backend: entityId
  entityName: string; // Backend: entityName
  entityCategory: string; // Backend: entityCategory
  entityDistrict: string; // Backend: entityDistrict
  isActive: boolean; // Backend: active (no activo)
  role: string;
  isMuted: boolean;
  unreadMessages: number; // Backend: unreadMessages
  joinedAt: string; // Backend: joinedAt
  lastActivity: string; // Backend: lastActivity
  deactivatedAt: string | null; // Backend: deactivatedAt
  updatedAt: string;
}

export interface EntityMessage {
  id: string;
  roomId: string; // Backend: roomId
  roomLevel: string; // Backend: roomLevel
  senderEntityId: string; // Backend: senderEntityId
  senderCategory: string; // Backend: senderCategory
  senderDistrict: string; // Backend: senderDistrict
  senderName: string; // Backend: senderName
  senderAvatarUrl: string | null; // Backend: senderAvatarUrl
  message: string; // Backend: message
  type: string; // Backend: type (MessageType enum)
  priority: string; // Backend: priority (Priority enum)
  metadata: Record<string, unknown>;
  readBy: unknown[];
  totalReads: number;
  replyTo: string | null;
  hasReplies: boolean;
  totalReplies: number;
  state: string; // Backend: state (MessageState enum)
  editedAt: string | null; // Backend: editedAt
  originalMessage: string | null; // Backend: originalMessage
  editionHistory: unknown[]; // Backend: editionHistory
  deletedByEntityId: string | null;
  deletedByName: string | null;
  deletedAt: string | null;
  deletionReason: string | null;
  createdAt: string; // Backend: createdAt
  updatedAt: string;
}

// ══ Servicio ══════════════════════════════════════════════════════════════

const ROOMS_BASE = `${API_BASE_URL}/api/entity-chat/rooms`;
const MESSAGES_BASE = `${API_BASE_URL}/api/entity-chat/messages`;

@Injectable({ providedIn: 'root' })
export class ChatAdminService {
  private readonly http = inject(HttpClient);

  // ══ Salas ═════════════════════════════════════════════════════════════════

  /** Lista todas las salas del sistema */
  getRooms(): Observable<EntityRoom[]> {
    return this.http
      .get<Record<string, unknown>[]>(`${ROOMS_BASE}`)
      .pipe(map((rooms) => rooms.map((r) => this.mapRoom(r))));
  }

  /** Salas filtradas por nivel */
  getRoomsByLevel(level: string): Observable<EntityRoom[]> {
    return this.http
      .get<Record<string, unknown>[]>(`${ROOMS_BASE}/level/${level}`)
      .pipe(map((rooms) => rooms.map((r) => this.mapRoom(r))));
  }

  /** Salas filtradas por categoría */
  getRoomsByCategory(category: string): Observable<EntityRoom[]> {
    return this.http
      .get<Record<string, unknown>[]>(`${ROOMS_BASE}/category/${category}`)
      .pipe(map((rooms) => rooms.map((r) => this.mapRoom(r))));
  }

  /** Salas filtradas por distrito */
  getRoomsByDistrict(district: string): Observable<EntityRoom[]> {
    return this.http
      .get<Record<string, unknown>[]>(`${ROOMS_BASE}/district/${district}`)
      .pipe(map((rooms) => rooms.map((r) => this.mapRoom(r))));
  }

  // ══ Participantes ═════════════════════════════════════════════════════════

  /** Participantes de una sala */
  getParticipants(roomId: string): Observable<RoomParticipant[]> {
    return this.http
      .get<Record<string, unknown>[]>(`${ROOMS_BASE}/${roomId}/participants`)
      .pipe(map((items) => items.map((p) => this.mapParticipant(p))));
  }

  /** Salas en las que participa una entidad */
  getEntityRooms(entityId: string): Observable<EntityRoom[]> {
    return this.http.get<Record<string, unknown>[]>(`${ROOMS_BASE}/entity/${entityId}`).pipe(
      map((response) =>
        response.reduce<EntityRoom[]>((acc, raw) => {
          const roomRaw = (raw['room'] ?? raw['sala']) as Record<string, unknown> | undefined;
          if (roomRaw) {
            acc.push({
              ...this.mapRoom(roomRaw),
              mensajesNoLeidos: Number(raw['unreadMessages'] ?? raw['mensajesNoLeidos'] ?? 0),
              isMuted: Boolean(raw['muted'] ?? raw['silenciado'] ?? false)
            });
          }
          return acc;
        }, [])
      )
    );
  }

  private mapRoom(raw: Record<string, unknown>): EntityRoom {
    return {
      ...(raw as unknown as EntityRoom),
      isActive: Boolean(raw['isActive'] ?? raw['active'] ?? false)
    };
  }

  private mapParticipant(raw: Record<string, unknown>): RoomParticipant {
    return {
      ...(raw as unknown as RoomParticipant),
      isActive: Boolean(raw['isActive'] ?? raw['active'] ?? false),
      isMuted: Boolean(raw['isMuted'] ?? raw['muted'] ?? false)
    };
  }

  // ══ Mensajes ══════════════════════════════════════════════════════════════

  /** Mensajes de una sala */
  getMessagesWithAudit(roomId: string, limit = 50): Observable<EntityMessage[]> {
    const params = new HttpParams().set('limit', limit.toString());
    return this.http.get<EntityMessage[]>(`${MESSAGES_BASE}/room/${roomId}`, { params });
  }

  /** Enviar mensaje a una sala */
  sendMessage(
    roomId: string,
    message: string,
    issuerEntityId: string,
    priority = 'MEDIUM'
  ): Observable<EntityMessage> {
    return this.http.post<EntityMessage>(`${MESSAGES_BASE}`, {
      roomId: roomId,
      senderEntityId: issuerEntityId,
      message: message,
      type: 'TEXT',
      priority: priority
    });
  }

  /** Editar mensaje */
  editMessage(
    messageId: string,
    newText: string,
    issuerEntityId: string
  ): Observable<EntityMessage> {
    return this.http.put<EntityMessage>(`${MESSAGES_BASE}/${messageId}`, {
      message: newText,
      entityId: issuerEntityId
    });
  }

  /** Eliminar mensaje (soft delete) */
  removeMessage(messageId: string, issuerEntityId: string): Observable<void> {
    const params = new HttpParams().set('entityId', issuerEntityId);
    return this.http.delete<void>(`${MESSAGES_BASE}/${messageId}`, {
      params
    });
  }

  // ══ Acciones de sala ══════════════════════════════════════════════════════

  /** Silenciar/desilenciar notificaciones de una sala */
  toggleMute(roomId: string, shouldMute: boolean): Observable<void> {
    return this.http.patch<void>(`${ROOMS_BASE}/${roomId}/silenciar`, {
      silenciar: shouldMute
    });
  }

  /** Marcar mensajes como leídos */
  markAsRead(roomId: string): Observable<void> {
    return this.http.patch<void>(`${ROOMS_BASE}/${roomId}/mark-as-read`, {});
  }
}
