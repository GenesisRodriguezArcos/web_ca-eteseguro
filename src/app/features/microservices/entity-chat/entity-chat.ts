import {
  Component,
  OnInit,
  OnDestroy,
  signal,
  computed,
  ViewChild,
  ElementRef,
  inject,
  ChangeDetectionStrategy,
  DestroyRef
} from '@angular/core';
import { takeUntilDestroyed, toObservable } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  ChatAdminService,
  EntityRoom,
  RoomParticipant,
  EntityMessage
} from '../../../core/services/chat-admin';
import { ChatWebSocketService, ChatEvent } from '../../../core/services/chat-websocket.service';
import { ActivatedRoute } from '@angular/router';
import { AuthService } from '../../../core/auth/auth.service';
import { NotificationStoreService } from '../../../core/services/notification-store.service';
import { debounceTime, skip, Subscription } from 'rxjs';
import { TabListDirective } from '../../../shared/directives/tab-list-directive';

type LevelPanelFilter = 'TODOS' | 'LEVEL_1' | 'LEVEL_2' | 'LEVEL_3';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isEntityMessage(value: unknown): value is EntityMessage {
  return (
    isRecord(value) &&
    typeof value['id'] === 'string' &&
    typeof value['roomId'] === 'string' &&
    typeof value['message'] === 'string'
  );
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-entity-chat',
  imports: [FormsModule, TabListDirective],
  templateUrl: './entity-chat.html',
  styleUrl: './entity-chat.scss'
})
export class EntityChatPageComponent implements OnInit, OnDestroy {
  // ══ Estado de salas ═══════════════════════════════════════════════════════
  private readonly destroyRef = inject(DestroyRef);
  rooms = signal<EntityRoom[]>([]);
  isLoadingRooms = signal(false);
  roomsError = signal('');
  levelFilter = signal<LevelPanelFilter>('TODOS');
  search = signal('');

  readonly filteredRooms = computed(() => {
    const text = this.search().trim().toLowerCase();
    const level = this.levelFilter();
    return this.rooms().filter((s) => {
      const isLevelMatch = level === 'TODOS' || s.level === level;
      const content = [s.id, s.displayName, s.category ?? '', s.district ?? '']
        .join(' ')
        .toLowerCase();
      const isTextMatch = !text || content.includes(text);
      return isLevelMatch && isTextMatch;
    });
  });

  // ══ Estado de sala seleccionada y mensajes ════════════════════════════════
  selectedRoom = signal<EntityRoom | null>(null);
  messages = signal<EntityMessage[]>([]);
  isLoadingMessages = signal(false);
  newMessage = signal('');
  isSendingMessage = signal(false);

  // ══ Participantes ═════════════════════════════════════════════════════════
  participants = signal<RoomParticipant[]>([]);
  isLoadingParticipants = signal(false);

  readonly activeParticipants = computed(
    () => this.participants().filter((p) => p.isActive).length
  );

  readonly inactiveParticipants = computed(
    () => this.participants().filter((p) => !p.isActive).length
  );

  // ══ WebSocket ═════════════════════════════════════════════════════════════
  typingUsers = signal<string[]>([]);

  // Subject para debounce del evento "escribiendo"
  /** Each keystroke bumps it; the typing notice goes out 500 ms after the last one. */
  private readonly typingTick = signal(0);
  private readonly typingTick$ = toObservable(this.typingTick);

  // ══ Referencias DOM ═══════════════════════════════════════════════════════
  @ViewChild('chatScroll') private chatScrollContainer?: ElementRef;

  // ══ Resumen ═══════════════════════════════════════════════════════════════
  readonly totalRooms = computed(() => this.rooms().length);
  readonly level1Total = computed(() => this.rooms().filter((s) => s.level === 'LEVEL_1').length);
  readonly level2Total = computed(() => this.rooms().filter((s) => s.level === 'LEVEL_2').length);
  readonly level3Total = computed(() => this.rooms().filter((s) => s.level === 'LEVEL_3').length);
  readonly totalSyncedEntities = computed(() =>
    this.rooms().reduce((acc, s) => acc + s.totalEntities, 0)
  );

  private readonly chatAdminService = inject(ChatAdminService);
  private readonly wsService = inject(ChatWebSocketService);
  private readonly authService = inject(AuthService);
  private readonly notificationStore = inject(NotificationStoreService);
  private readonly route = inject(ActivatedRoute);
  private pendingRoomId: string | null = null;

  ngOnInit(): void {
    this.pendingRoomId = this.route.snapshot.queryParamMap.get('roomId');
    this.onLoadRooms();
    this.connectWebsocket();
    this.configureDebounceTyping();
  }

  ngOnDestroy(): void {
    this.notificationStore.setActiveEntityRoom(null);
    this.disconnectWebsocket();
  }

  // ══ Carga de datos ════════════════════════════════════════════════════════

  onLoadRooms(): void {
    this.isLoadingRooms.set(true);
    this.roomsError.set('');

    const isSuperAdmin = this.authService.isAdmin();
    const entityId = this.authService.getEntityId();

    if (!isSuperAdmin && !entityId) {
      this.rooms.set([]);
      this.selectedRoom.set(null);
      this.messages.set([]);
      this.participants.set([]);
      this.isLoadingRooms.set(false);
      this.roomsError.set('No tienes una entidad asociada para acceder a las salas de chat.');
      return;
    }

    const source$ = isSuperAdmin
      ? this.chatAdminService.getRooms()
      : this.chatAdminService.getEntityRooms(entityId!);

    source$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (rooms) => {
        this.rooms.set(rooms);
        const current = this.selectedRoom();
        if (current && !rooms.some((s) => s.id === current.id)) {
          this.clearSelectedRoom();
        }
        if (this.pendingRoomId) {
          const target = rooms.find((s) => s.id === this.pendingRoomId);
          this.pendingRoomId = null;
          if (target) {
            this.onSelectRoom(target);
          }
        }
        this.isLoadingRooms.set(false);
      },
      error: (err) => {
        console.error('Error cargando salas:', err);
        this.roomsError.set('No se pudieron cargar las salas de chat.');
        this.isLoadingRooms.set(false);
      }
    });
  }

  canAccessRoom(room: EntityRoom): boolean {
    if (this.authService.isAdmin()) return true;
    const entityId = this.authService.getEntityId();
    if (!entityId) return false;
    return this.rooms().some((s) => s.id === room.id);
  }

  private clearSelectedRoom(): void {
    const current = this.selectedRoom();
    if (current) {
      this.wsService.disconnectRoom(current.id);
    }
    this.notificationStore.setActiveEntityRoom(null);
    this.selectedRoom.set(null);
    this.messages.set([]);
    this.participants.set([]);
  }

  onSelectRoom(room: EntityRoom): void {
    if (!this.canAccessRoom(room)) {
      this.clearSelectedRoom();
      this.roomsError.set('No tienes autorización para acceder a esta sala.');
      return;
    }

    this.roomsError.set('');
    this.selectedRoom.set(room);
    this.notificationStore.setActiveEntityRoom(room.id);
    this.loadMessages(room.id);
    this.loadParticipants(room.id);
    this.markAsRead(room.id);

    // Conectar WebSocket a esta sala específica
    this.wsService.connectRoom(room.id);
  }

  loadMessages(roomId: string): void {
    this.isLoadingMessages.set(true);
    this.messages.set([]);

    this.chatAdminService
      .getMessagesWithAudit(roomId, 100)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (messages) => {
          this.messages.set(messages);
          this.isLoadingMessages.set(false);
          setTimeout(() => this.scrollToBottom(), 100);
        },
        error: (err) => {
          console.error('Error cargando mensajes:', err);
          this.isLoadingMessages.set(false);
        }
      });
  }

  loadParticipants(roomId: string): void {
    this.isLoadingParticipants.set(true);

    this.chatAdminService
      .getParticipants(roomId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (participants) => {
          const isSuperAdmin = this.authService.isAdmin();
          const entityId = this.authService.getEntityId();
          if (!isSuperAdmin && entityId && participants.length > 0) {
            const isMember = participants.some((p) => p.entityId === entityId && p.isActive);
            if (!isMember) {
              this.clearSelectedRoom();
              this.isLoadingParticipants.set(false);
              this.roomsError.set('Tu entidad no participa activamente en esta sala.');
              return;
            }
          }
          this.participants.set(participants);
          this.isLoadingParticipants.set(false);
        },
        error: (err) => {
          console.error('Error cargando participantes:', err);
          this.isLoadingParticipants.set(false);
        }
      });
  }

  // ══ Envío de mensajes ═════════════════════════════════════════════════════

  onSendMessage(): void {
    const content = this.newMessage().trim();
    const room = this.selectedRoom();
    const entityId = this.authService.getEntityId();

    if (!content || !room || !entityId || !this.canAccessRoom(room) || this.isSendingMessage())
      return;

    this.isSendingMessage.set(true);

    this.chatAdminService
      .sendMessage(room.id, content, entityId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          // El mensaje se agregará automáticamente vía WebSocket
          this.newMessage.set('');
          this.isSendingMessage.set(false);
          this.scrollToBottom();
        },
        error: (err) => {
          console.error('Error enviando mensaje:', err);
          this.isSendingMessage.set(false);
        }
      });
  }

  onEnterPress(event: KeyboardEvent): void {
    if (!event.shiftKey) {
      event.preventDefault();
      this.onSendMessage();
    }
    // Si shiftKey está presionado, permite el salto de línea por defecto
  }

  markAsRead(roomId: string): void {
    this.chatAdminService
      .markAsRead(roomId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          // Actualizar contador de la sala
          const currentRooms = this.rooms();
          const roomIndex = currentRooms.findIndex((s) => s.id === roomId);
          if (roomIndex >= 0) {
            const updatedRoom = { ...currentRooms[roomIndex], mensajesNoLeidos: 0 };
            const newRooms = [...currentRooms];
            newRooms[roomIndex] = updatedRoom;
            this.rooms.set(newRooms);
          }
        },
        error: (err) => console.error('Error marcando como leído:', err)
      });
  }

  // ══ WebSocket ═════════════════════════════════════════════════════════════

  private configureDebounceTyping(): void {
    this.typingTick$
      .pipe(skip(1), debounceTime(500), takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        const room = this.selectedRoom();
        const entityId = this.authService.getEntityId();
        const session = this.authService.session();

        // Obtener nombre de la entidad o del usuario
        const entityName =
          session?.entidad?.razonSocial ||
          (session?.profile ? `${session.profile.firstName} ${session.profile.lastName}` : null) ||
          'Usuario';

        if (room && entityId) {
          this.wsService.notifyTyping(room.id, entityId, entityName);
        }
      });
  }

  onInputChange(): void {
    // Notificar que el usuario está escribiendo (con debounce)
    if (this.newMessage().trim()) {
      this.typingTick.update((n) => n + 1);
    }
  }

  private socketEvents?: Subscription;

  private connectWebsocket(): void {
    this.socketEvents?.unsubscribe();
    this.socketEvents = this.wsService
      .connectSocket()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (event: ChatEvent) => {
          this.handleEventWebsocket(event);
        },
        error: (err) => console.error('[Chat] Error WebSocket:', err)
      });
  }

  private disconnectWebsocket(): void {
    this.socketEvents?.unsubscribe();
    this.wsService.disconnectSocket();
  }

  private handleEventWebsocket(event: ChatEvent): void {
    switch (event.tipo) {
      case 'MENSAJE_NUEVO':
        this.addNewMessage(event);
        break;
      case 'MENSAJE_EDITADO':
        this.updateEditedMessage(event);
        break;
      case 'MENSAJE_ELIMINADO':
        this.removeMessage(event);
        break;
      case 'USUARIO_ESCRIBIENDO':
        this.showTypingUser(event);
        break;
    }
  }

  private addNewMessage(event: ChatEvent): void {
    if (!isEntityMessage(event.payload)) {
      console.warn('Se recibió un mensaje WebSocket con formato inválido.');
      return;
    }

    const currentRoom = this.selectedRoom();

    if (currentRoom && event.salaId === currentRoom.id) {
      // Agregar mensaje a la sala actual
      this.messages.set([...this.messages(), event.payload]);
      setTimeout(() => this.scrollToBottom(), 50);
    } else {
      // Incrementar contador de mensajes no leídos
      const currentRooms = this.rooms();
      const roomIndex = currentRooms.findIndex((s) => s.id === event.salaId);
      if (roomIndex >= 0) {
        const updatedRoom = {
          ...currentRooms[roomIndex],
          mensajesNoLeidos: (currentRooms[roomIndex].mensajesNoLeidos || 0) + 1
        };
        const newRooms = [...currentRooms];
        newRooms[roomIndex] = updatedRoom;
        this.rooms.set(newRooms);
      }
    }
  }

  private updateEditedMessage(event: ChatEvent): void {
    const payload = event.payload;
    if (!isEntityMessage(payload)) {
      console.warn('Se recibió una actualización WebSocket con formato inválido.');
      return;
    }

    const currentMessages = this.messages();
    const index = currentMessages.findIndex((m) => m.id === payload.id);
    if (index >= 0) {
      const newMessages = [...currentMessages];
      newMessages[index] = payload;
      this.messages.set(newMessages);
    }
  }

  private removeMessage(event: ChatEvent): void {
    const payload = event.payload;
    if (!isRecord(payload) || typeof payload['mensajeId'] !== 'string') {
      console.warn('Se recibió una eliminación WebSocket con formato inválido.');
      return;
    }

    this.messages.set(this.messages().filter((m) => m.id !== payload['mensajeId']));
  }

  private showTypingUser(event: ChatEvent): void {
    const data = event.payload;
    if (
      !isRecord(data) ||
      typeof data['entidadId'] !== 'string' ||
      typeof data['entidadNombre'] !== 'string'
    ) {
      console.warn('Se recibió un evento de escritura con formato inválido.');
      return;
    }
    const entityId = data['entidadId'];
    const entityName = data['entidadNombre'];

    if (!entityName || !entityId) return;

    // No mostrar si es el propio usuario escribiendo
    const myEntityId = this.authService.getEntityId();
    if (entityId === myEntityId) return;

    // Agregar usuario a la lista si no está
    const currentUsers = this.typingUsers();
    if (!currentUsers.includes(entityName)) {
      this.typingUsers.set([...currentUsers, entityName]);
    }

    // Quitar después de 3 segundos
    setTimeout(() => {
      this.typingUsers.set(this.typingUsers().filter((u) => u !== entityName));
    }, 3000);
  }

  // ══ Utilidades ════════════════════════════════════════════════════════════

  private scrollToBottom(): void {
    if (this.chatScrollContainer) {
      const element = this.chatScrollContainer.nativeElement;
      element.scrollTop = element.scrollHeight;
    }
  }

  formatMessageTime(dateIso: string): string {
    if (!dateIso) return '';
    const d = new Date(dateIso);
    return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  }

  formatDate(dateIso: string): string {
    if (!dateIso) return '';
    const d = new Date(dateIso);
    return d.toLocaleDateString('es-PE', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  onSelectFilter(filter: LevelPanelFilter): void {
    this.levelFilter.set(filter);
  }

  onUpdateSearch(text: string): void {
    this.search.set(text);
  }

  onMessageInput(text: string): void {
    this.newMessage.set(text);
    this.onInputChange();
  }
}
