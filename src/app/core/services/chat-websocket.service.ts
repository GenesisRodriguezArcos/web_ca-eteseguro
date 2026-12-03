import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../config/api-config';
import { AuthService } from '../auth/auth.service';
import { EventStream } from '../utils/event-stream';

export interface ChatEvent {
  tipo:
    | 'MENSAJE_NUEVO'
    | 'MENSAJE_EDITADO'
    | 'MENSAJE_ELIMINADO'
    | 'USUARIO_ESCRIBIENDO'
    | 'CONEXION'
    | 'ERROR';
  salaId: string;
  payload: unknown; // Backend usa 'payload', no 'datos'
  timestamp?: string;
}

@Injectable({ providedIn: 'root' })
export class ChatWebSocketService {
  private readonly authService = inject(AuthService);
  private sockets = new Map<string, WebSocket>();
  private readonly events = new EventStream<ChatEvent>();
  private reconnectTimeouts = new Map<string, ReturnType<typeof setTimeout>>();
  private reconnectAttempts = new Map<string, number>();
  private readonly MAX_RECONNECT_ATTEMPTS = 5;

  /**
   * Conecta al WebSocket para una sala específica
   */
  connectRoom(roomId: string): Observable<ChatEvent> {
    if (!this.authService.isAuthenticated()) {
      this.events.emit({
        tipo: 'ERROR',
        salaId: roomId,
        payload: { error: 'Sesión no autenticada para conectar al chat.' },
        timestamp: new Date().toISOString()
      });
      return this.events.events$;
    }

    if (this.sockets.has(roomId)) {
      const socket = this.sockets.get(roomId)!;
      if (socket.readyState === WebSocket.OPEN) {
        return this.events.events$;
      }
    }

    const token = this.authService.getToken();
    if (!token) {
      this.events.emit({
        tipo: 'ERROR',
        salaId: roomId,
        payload: { error: 'Token de sesión no disponible para conectar al chat.' },
        timestamp: new Date().toISOString()
      });
      return this.events.events$;
    }

    // Determinar URL del WebSocket basado en API_BASE_URL
    const apiUrl = new URL(API_BASE_URL);
    const protocol = apiUrl.protocol === 'https:' ? 'wss:' : 'ws:';
    const baseWsUrl = `${protocol}//${apiUrl.host}/api/entity-chat/ws?roomId=${encodeURIComponent(roomId)}`;
    const wsUrl = `${baseWsUrl}&access_token=${encodeURIComponent(token)}`;

    console.log('[ChatWS] Conectando a sala:', roomId, baseWsUrl);

    try {
      const socket = new WebSocket(wsUrl);
      this.sockets.set(roomId, socket);

      socket.onopen = () => {
        console.log('[ChatWS] Conectado a sala:', roomId);
        this.reconnectAttempts.set(roomId, 0);
        this.events.emit({
          tipo: 'CONEXION',
          salaId: roomId,
          payload: { estado: 'conectado' },
          timestamp: new Date().toISOString()
        });
      };

      socket.onmessage = (event) => {
        try {
          const chatEvent: ChatEvent = JSON.parse(event.data);
          this.events.emit(chatEvent);
        } catch (e) {
          console.error('[ChatWS] Error parseando mensaje:', e);
        }
      };

      socket.onerror = (error) => {
        console.error('[ChatWS] Error en sala', roomId, ':', error);
        this.events.emit({
          tipo: 'ERROR',
          salaId: roomId,
          payload: { error: 'Error de conexión' },
          timestamp: new Date().toISOString()
        });
      };

      socket.onclose = () => {
        console.log('[ChatWS] Conexión cerrada para sala:', roomId);
        this.sockets.delete(roomId);
        this.tryReconnect(roomId);
      };
    } catch (error) {
      console.error('[ChatWS] Error creando WebSocket para sala', roomId, ':', error);
    }

    return this.events.events$;
  }

  /**
   * Conecta a todas las salas del usuario (llama a conectarSala por cada una)
   */
  connectSocket(): Observable<ChatEvent> {
    // Por ahora retorna el observable general
    // Las salas individuales se conectan cuando el usuario las selecciona
    return this.events.events$;
  }

  /**
   * Envía un evento a una sala específica
   */
  sendEvent(roomId: string, chatEvent: Partial<ChatEvent>): void {
    const socket = this.sockets.get(roomId);
    if (socket && socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify(chatEvent));
    }
  }

  /**
   * Notifica que el usuario está escribiendo en una sala
   */
  notifyTyping(roomId: string, entityId: string, entityName: string): void {
    this.sendEvent(roomId, {
      tipo: 'USUARIO_ESCRIBIENDO',
      salaId: roomId,
      payload: {
        entidadId: entityId,
        entidadNombre: entityName,
        escribiendo: true
      }
    });
  }

  /**
   * Desconecta de una sala específica
   */
  disconnectRoom(roomId: string): void {
    const timeout = this.reconnectTimeouts.get(roomId);
    if (timeout) {
      clearTimeout(timeout);
      this.reconnectTimeouts.delete(roomId);
    }

    const socket = this.sockets.get(roomId);
    if (socket) {
      socket.close();
      this.sockets.delete(roomId);
    }

    this.reconnectAttempts.delete(roomId);
  }

  /**
   * Desconecta de todas las salas
   */
  disconnectSocket(): void {
    this.sockets.forEach((_, roomId) => {
      this.disconnectRoom(roomId);
    });
  }

  /**
   * Intenta reconectar a una sala con backoff exponencial
   */
  private tryReconnect(roomId: string): void {
    const attempts = this.reconnectAttempts.get(roomId) || 0;

    if (attempts >= this.MAX_RECONNECT_ATTEMPTS) {
      console.error('[ChatWS] Máximo de intentos de reconexión alcanzado para sala:', roomId);
      return;
    }

    const delay = Math.min(1000 * Math.pow(2, attempts), 30000);
    this.reconnectAttempts.set(roomId, attempts + 1);

    console.log(`[ChatWS] Reconectando sala ${roomId} en ${delay}ms (intento ${attempts + 1})`);

    const timeout = setTimeout(() => {
      this.connectRoom(roomId);
    }, delay);

    this.reconnectTimeouts.set(roomId, timeout);
  }
}
