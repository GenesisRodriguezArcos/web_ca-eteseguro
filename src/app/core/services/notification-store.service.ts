import { DestroyRef, Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { takeUntil } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { API_PATHS, buildApiUrl } from '../config/api-config';
import {
  NotificationDto,
  NotificationPayload,
  NotificationService,
  toNotification
} from './notification';
import { EventStream } from '../utils/event-stream';

interface WindowWithWebkitAudio extends Window {
  webkitAudioContext?: typeof AudioContext;
}

/**
 * Global root-scoped real-time notification store.
 * Maintains a single SSE stream across all authenticated routes with exponential
 * backoff auto-reconnect, unread badges, active-chat suppression, and deep-link navigation.
 */
@Injectable({ providedIn: 'root' })
export class NotificationStoreService {
  private readonly notificationService = inject(NotificationService);
  private readonly authService = inject(AuthService);
  private readonly ngZone = inject(NgZone);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  readonly notifications = signal<NotificationDto[]>([]);
  readonly activeToast = signal<NotificationDto | null>(null);
  readonly isConnected = signal(false);

  readonly unreadCount = computed(() => this.notifications().filter((n) => !n.isRead).length);

  readonly entityChatUnreadCount = computed(
    () => this.notifications().filter((n) => !n.isRead && n.type === 'ENTITY_CHAT_MESSAGE').length
  );

  private readonly incoming = new EventStream<NotificationDto>();
  /** Each notification pushed by the server, as it arrives. */
  readonly events$ = this.incoming.events$;

  private eventSource: EventSource | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectDelayMs = 2000;
  private isRunning = false;
  private audioCtx: AudioContext | null = null;

  /** Fires on `stop()` to cancel the requests of the session that ended. */
  private readonly sessionEnd = new EventStream<void>();
  private activeIncidentId: string | null = null;
  private activeIncidentRoomType: string | null = null;
  private activeEntityRoomId: string | null = null;

  start(): void {
    if (typeof window === 'undefined' || this.isRunning) return;
    if (!this.authService.isAuthenticated()) return;
    this.isRunning = true;
    this.loadHistory();
    this.connectSse();
  }

  stop(): void {
    this.sessionEnd.emit();
    this.notifications.set([]); // la siguiente sesión no debe ver los avisos de esta
    this.isRunning = false;
    this.isConnected.set(false);
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }
    this.activeToast.set(null);
  }

  setActiveIncidentChat(incidentId: string | null, roomType: string | null): void {
    this.activeIncidentId = incidentId;
    this.activeIncidentRoomType = roomType ? roomType.toUpperCase() : null;
  }

  setActiveEntityRoom(roomId: string | null): void {
    this.activeEntityRoomId = roomId;
    if (roomId) {
      const toMark = this.notifications().filter(
        (n) =>
          !n.isRead &&
          n.type === 'ENTITY_CHAT_MESSAGE' &&
          String(n.metadata?.['roomId'] ?? '') === roomId
      );
      toMark.forEach((n) => this.markAsRead(n.id));
    }
  }

  loadHistory(): void {
    if (!this.authService.isAuthenticated()) return;
    this.notificationService
      .list()
      .pipe(takeUntil(this.sessionEnd.events$), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (items) => {
          if (!Array.isArray(items)) return;
          this.ngZone.run(() => {
            this.notifications.set(items.slice(0, 50));
          });
        },
        error: () => {
          // Non-blocking: SSE reconnect will retry
        }
      });
  }

  markAsRead(id: string): void {
    if (!id) return;
    this.notifications.update((list) =>
      list.map((n) => (n.id === id ? { ...n, isRead: true } : n))
    );
    this.notificationService
      .markAsRead(id)
      .pipe(takeUntil(this.sessionEnd.events$), takeUntilDestroyed(this.destroyRef))
      .subscribe({ error: () => undefined });
  }

  markAllAsRead(): void {
    this.notifications.update((list) => list.map((n) => ({ ...n, isRead: true })));
    this.notificationService
      .markAllAsRead()
      .pipe(takeUntil(this.sessionEnd.events$), takeUntilDestroyed(this.destroyRef))
      .subscribe({ error: () => undefined });
  }

  dismissToast(): void {
    this.activeToast.set(null);
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
      this.toastTimer = null;
    }
  }

  openNotification(noti: NotificationDto): void {
    if (noti.id && !noti.isRead) {
      this.markAsRead(noti.id);
    }
    this.dismissToast();

    if (noti.type === 'ENTITY_CHAT_MESSAGE') {
      const roomId =
        typeof noti.metadata?.['roomId'] === 'string' ? noti.metadata['roomId'] : undefined;
      this.router.navigate(['/chat-entidades'], roomId ? { queryParams: { roomId } } : undefined);
      return;
    }

    if (noti.incidentId) {
      this.router.navigate(['/emergencias'], {
        queryParams: {
          incidentId: noti.incidentId,
          ...(noti.type === 'INCIDENT_CHAT_MESSAGE'
            ? { openChat: '1', roomType: noti.roomType || 'GENERAL' }
            : {})
        }
      });
    }
  }

  private connectSse(): void {
    if (!this.isRunning || typeof window === 'undefined' || typeof EventSource === 'undefined')
      return;
    const token = this.authService.getToken();
    if (!token) {
      this.scheduleReconnect();
      return;
    }

    if (this.eventSource) {
      this.eventSource.close();
      this.eventSource = null;
    }

    const url = buildApiUrl(
      `${API_PATHS.notifications}/stream?access_token=${encodeURIComponent(token)}`
    );
    const eventSource = new EventSource(url);
    this.eventSource = eventSource;

    eventSource.onopen = () => {
      this.ngZone.run(() => {
        this.isConnected.set(true);
        this.reconnectDelayMs = 2000;
      });
    };

    eventSource.addEventListener('notification-event', (event: MessageEvent) => {
      this.ngZone.run(() => {
        try {
          const payload = JSON.parse(event.data) as NotificationPayload | null;
          if (!payload) return;
          this.handleIncomingNotification(toNotification(payload));
        } catch {
          // Ignore malformed SSE frame
        }
      });
    });

    eventSource.onerror = () => {
      this.ngZone.run(() => {
        this.isConnected.set(false);
        eventSource.close();
        if (this.eventSource === eventSource) {
          this.eventSource = null;
        }
        this.scheduleReconnect();
      });
    };
  }

  private scheduleReconnect(): void {
    if (!this.isRunning) return;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    const delay = this.reconnectDelayMs;
    this.reconnectDelayMs = Math.min(this.reconnectDelayMs * 2, 30000);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connectSse();
    }, delay);
  }

  private handleIncomingNotification(data: NotificationDto): void {
    const normalized: NotificationDto = {
      ...data,
      createdAt: data.createdAt || new Date().toISOString()
    };

    const isSuppressed = this.isSuppressedByActiveView(normalized);

    this.notifications.update((current) =>
      [
        { ...normalized, isRead: isSuppressed || normalized.isRead },
        ...current.filter((item) => item.id !== normalized.id)
      ].slice(0, 50)
    );

    this.incoming.emit(normalized);

    if (isSuppressed) {
      if (normalized.id) {
        this.notificationService
          .markAsRead(normalized.id)
          .pipe(takeUntil(this.sessionEnd.events$), takeUntilDestroyed(this.destroyRef))
          .subscribe({ error: () => undefined });
      }
      return;
    }

    this.showStatusToast(normalized);
    this.playChime();
  }

  private isSuppressedByActiveView(noti: NotificationDto): boolean {
    if (noti.type === 'INCIDENT_CHAT_MESSAGE') {
      const incomingRoom = (noti.roomType || 'GENERAL').toUpperCase();
      return (
        Boolean(this.activeIncidentId) &&
        this.activeIncidentId === noti.incidentId &&
        this.activeIncidentRoomType === incomingRoom
      );
    }
    if (noti.type === 'ENTITY_CHAT_MESSAGE') {
      const roomId = typeof noti.metadata?.['roomId'] === 'string' ? noti.metadata['roomId'] : null;
      return Boolean(this.activeEntityRoomId) && this.activeEntityRoomId === roomId;
    }
    return false;
  }

  private showStatusToast(noti: NotificationDto): void {
    this.activeToast.set(noti);
    if (this.toastTimer) {
      clearTimeout(this.toastTimer);
    }
    this.toastTimer = setTimeout(() => {
      this.activeToast.set(null);
      this.toastTimer = null;
    }, 5500);
  }

  private playChime(): void {
    try {
      if (typeof window === 'undefined') return;
      if (!this.audioCtx) {
        const AudioCtx =
          window.AudioContext || (window as WindowWithWebkitAudio).webkitAudioContext;
        if (AudioCtx) {
          this.audioCtx = new AudioCtx();
        }
      }
      if (!this.audioCtx) return;
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => undefined);
      }
      const now = this.audioCtx.currentTime;
      const isDarkMap = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      isDarkMap.type = 'sine';
      isDarkMap.frequency.setValueAtTime(784, now);
      isDarkMap.frequency.setValueAtTime(1046.5, now + 0.14);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      isDarkMap.connect(gain);
      gain.connect(this.audioCtx.destination);
      isDarkMap.start(now);
      isDarkMap.stop(now + 0.42);
    } catch {
      // Ignore autoplay restrictions
    }
  }
}
