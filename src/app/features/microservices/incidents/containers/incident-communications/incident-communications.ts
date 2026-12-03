import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  ElementRef,
  NgZone,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  ViewChild,
  inject,
  input,
  output,
  DestroyRef,
  Signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { EmergencyType, IncidentWithEntities } from '../../../../../core/models/incident';
import { CommunicationMessage } from '../../../../../core/models/communication-message';
import { CommunicationsService, ChatRoomType } from '../../../../../core/services/communications';
import { getEmergencyTypeIcon } from '../../../../../core/utils/emergency-type-ui';
import { CivicToastService } from '../../../../../shared/services/civic-toast.service';
import { CrisisRoomPdfService } from '../../../../../core/reports/crisis-room/crisis-room-pdf';
import { CrisisRoomExcelService } from '../../../../../core/reports/crisis-room/crisis-room-excel';
import { ReportBrandingService } from '../../../../../core/reports/template/report-branding';

export interface FormattedCommunicationMessage extends CommunicationMessage {
  formattedTime?: string;
}

export interface ActiveChatNotification {
  incidentId: string | null;
  roomType: ChatRoomType | null;
}

/** Contenedor de la sala de crisis: coordina servicios y el flujo en vivo del chat.
 *  Los permisos llegan como inputs calculados por IncidentsComponent. */
@Component({
  selector: 'app-incident-communications',
  imports: [CommonModule, FormsModule],
  templateUrl: './incident-communications.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IncidentCommunicationsContainerComponent implements OnChanges, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly communicationsService = inject(CommunicationsService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);
  private readonly civicToast = inject(CivicToastService);
  private readonly crisisRoomPdf = inject(CrisisRoomPdfService);
  private readonly crisisRoomExcel = inject(CrisisRoomExcelService);
  readonly canExport = inject(ReportBrandingService).canExport();

  /** Permiso calculado por el padre: si el usuario puede atender emergencias. */
  readonly canHandle = input<Signal<boolean> | (() => boolean)>(() => false);
  /** Permiso calculado por el padre: si el usuario puede acceder al incidente actual. */
  readonly canAccess = input<boolean>(true);
  /** Permiso calculado por el padre: si el usuario puede escribir en el chat. */
  readonly canOperate = input<boolean>(false);

  isExportingReport = false;
  isExportMenuOpen = false;

  onToggleExportMenu(): void {
    this.isExportMenuOpen = !this.isExportMenuOpen;
  }

  onCloseExportMenu(): void {
    this.isExportMenuOpen = false;
  }

  async onExportChat(format: 'pdf' | 'excel'): Promise<void> {
    this.isExportMenuOpen = false;
    const currentIncident = this.incident();
    if (!currentIncident || !this.messages.length || this.isExportingReport) return;

    this.isExportingReport = true;
    this.cdr.markForCheck();
    try {
      if (format === 'pdf') {
        await this.crisisRoomPdf.generateCrisisRoomPdf(
          currentIncident,
          this.messages,
          this.roomType
        );
      } else {
        await this.crisisRoomExcel.generateCrisisRoomExcel(
          currentIncident,
          this.messages,
          this.roomType
        );
      }
      this.civicToast.showSuccess('Reporte de sala de crisis generado correctamente.');
    } catch (err) {
      console.error('Error exportando sala de crisis:', err);
      this.civicToast.showError('No se pudo generar el reporte de la sala de crisis.');
    } finally {
      this.isExportingReport = false;
      this.cdr.markForCheck();
    }
  }

  // Signal Inputs y Outputs
  readonly isOpen = input<boolean>(false);
  readonly incident = input<IncidentWithEntities | null>(null);
  readonly closed = output<void>();
  /** Notifica al padre cuándo cambia el incidente/sala activa para actualizar el store de notificaciones. */
  readonly activeChatChanged = output<ActiveChatNotification>();

  @ViewChild('chatScroll') private chatScrollContainer?: ElementRef<HTMLDivElement>;

  private streamSub: Subscription | null = null;

  messages: FormattedCommunicationMessage[] = [];
  isLoadingChat = false;
  chatError: string | null = null;
  isSendingMessage = false;
  newMessageText = '';
  activeTab: 'GENERAL' | 'PRIVADO' = 'GENERAL';

  get roomType(): ChatRoomType {
    return this.activeTab === 'PRIVADO' ? 'TACTICAL' : 'GENERAL';
  }

  onSwitchTab(tab: 'GENERAL' | 'PRIVADO'): void {
    if (this.activeTab === tab) return;
    this.activeTab = tab;
    const currentIncident = this.incident();
    if (currentIncident?.id && this.isOpen()) {
      this.activeChatChanged.emit({ incidentId: currentIncident.id, roomType: this.roomType });
      this.loadChatHistory(currentIncident);
    }
  }

  getInitials(msg: FormattedCommunicationMessage): string {
    if (msg.senderRole !== 'OPERADOR_ENTIDAD') return 'CI';
    const name = msg.senderName || 'OP';
    return name.substring(0, 2).toUpperCase();
  }

  getRoleBadgeClasses(msg: FormattedCommunicationMessage): string {
    if (msg.senderRole !== 'OPERADOR_ENTIDAD')
      return 'bg-gray-100 text-gray-600 border border-gray-200';

    const name = (msg.senderName || '').toLowerCase();
    if (name.includes('polic') || name.includes('pnp')) return 'bg-blue-600 text-white';
    if (name.includes('salud') || name.includes('samu') || name.includes('medic'))
      return 'bg-emerald-700 text-white';
    if (name.includes('bomb')) return 'bg-red-600 text-white';

    return 'bg-slate-700 text-white';
  }

  ngOnChanges(changes: SimpleChanges): void {
    const openChange = changes['isOpen'] || changes['abierto'];
    const incidentChange = changes['incident'] || changes['incidente'];

    const isCurrentOpen = this.isOpen();
    const currentIncident = this.incident();

    if (isCurrentOpen && currentIncident?.id && (openChange || incidentChange)) {
      this.activeChatChanged.emit({ incidentId: currentIncident.id, roomType: this.roomType });
      this.loadChatHistory(currentIncident);
    }

    if (!isCurrentOpen && openChange) {
      this.activeChatChanged.emit({ incidentId: null, roomType: null });
      this.clearState();
    }
  }

  ngOnDestroy(): void {
    this.activeChatChanged.emit({ incidentId: null, roomType: null });
    this.clearState();
  }

  onClose(): void {
    this.clearState();
    this.closed.emit();
  }

  onRetryLoad(): void {
    const inc = this.incident();
    if (inc) {
      this.loadChatHistory(inc);
    }
  }

  private formatMessage(
    msg: CommunicationMessage | FormattedCommunicationMessage
  ): FormattedCommunicationMessage {
    const formatted = msg as FormattedCommunicationMessage;
    if (!formatted.formattedTime) {
      formatted.formattedTime = this.formatMessageTime(formatted.sentAt);
    }
    return formatted;
  }

  async onSendMessage(): Promise<void> {
    const currentIncident = this.incident();
    if (!this.newMessageText.trim() || !currentIncident || !this.canOperate()) return;
    this.isSendingMessage = true;

    const rawContent = this.newMessageText;
    const tempId = `temp_${Date.now()}`;

    const optimisticMessage: FormattedCommunicationMessage = {
      id: tempId,
      incidentId: currentIncident.id,
      senderRole: 'OPERADOR_ENTIDAD',
      senderId: 'yo',
      senderName: 'Yo',
      messageType: 'TEXTO',
      content: rawContent,
      sentAt: new Date().toISOString()
    };

    this.messages.push(this.formatMessage(optimisticMessage));
    this.newMessageText = '';
    this.scrollToBottom();

    const trimmedContent = rawContent.trim();
    const targetRoom = this.roomType;

    this.communicationsService
      .sendMessage(
        currentIncident.id,
        {
          messageType: 'TEXTO',
          content: trimmedContent
        },
        targetRoom
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (realMessage) => {
          this.ngZone.run(() => {
            const index = this.messages.findIndex((m) => m.id === tempId);
            if (index !== -1) {
              this.messages[index] = this.formatMessage(realMessage);
            }
            this.isSendingMessage = false;
            this.refreshView();
          });
        },
        error: (err) => {
          this.ngZone.run(() => {
            console.error('Error al enviar mensaje de comunicación:', err);
            this.isSendingMessage = false;
            this.messages = this.messages.filter((m) => m.id !== tempId);
            this.civicToast.showError(
              'No se pudo enviar el mensaje a la sala de crisis. Inténtalo nuevamente.'
            );
            this.refreshView();
          });
        }
      });
  }

  formatMessageTime(isoDate: string): string {
    if (!isoDate) return '';
    const d = new Date(isoDate);
    return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  }

  getEmergencyTypeIcon(type: EmergencyType): string {
    return getEmergencyTypeIcon(type);
  }

  private loadChatHistory(inc: IncidentWithEntities): void {
    this.clearStream();
    this.messages = [];
    this.newMessageText = '';
    this.chatError = null;

    if (!this.canAccess()) {
      this.isLoadingChat = false;
      this.chatError =
        'No tienes autorización para acceder a las comunicaciones de este incidente.';
      this.refreshView();
      return;
    }

    this.isLoadingChat = true;
    this.refreshView();

    const targetRoom = this.roomType;

    this.communicationsService
      .getChatHistory(inc.id, targetRoom)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.ngZone.run(() => {
            this.messages = (data || []).map((m) => this.formatMessage(m));
            this.isLoadingChat = false;
            this.refreshView();
            this.scrollToBottom();
            this.listenLiveMessages(inc.id, targetRoom);
          });
        },
        error: (err) => {
          this.ngZone.run(() => {
            console.error('Error al cargar historial de comunicaciones:', err);
            this.isLoadingChat = false;
            this.chatError =
              'No se pudo sincronizar los mensajes de la sala de crisis. Verifica tu conexión.';
            this.refreshView();
          });
        }
      });
  }

  private listenLiveMessages(incidentId: string, targetRoom: ChatRoomType = this.roomType): void {
    this.clearStream();
    this.streamSub = this.communicationsService
      .listenLiveMessages(incidentId, targetRoom)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (incomingMsg) => {
          this.ngZone.run(() => {
            const isExisting = this.messages.some((m) => m.id === incomingMsg.id);
            if (isExisting) return;

            const tempIndex = this.messages.findIndex(
              (m) => m.id.startsWith('temp_') && m.content === incomingMsg.content
            );

            if (tempIndex !== -1) {
              this.messages[tempIndex] = this.formatMessage(incomingMsg);
            } else {
              this.messages.push(this.formatMessage(incomingMsg));
            }

            this.refreshView();
            this.scrollToBottom();
          });
        }
      });
  }

  private clearState(): void {
    this.clearStream();
    this.messages = [];
    this.newMessageText = '';
    this.chatError = null;
    this.isLoadingChat = false;
    this.isSendingMessage = false;
  }

  private clearStream(): void {
    if (this.streamSub) {
      this.streamSub.unsubscribe();
      this.streamSub = null;
    }
  }

  private scrollToBottom(): void {
    setTimeout(() => {
      try {
        if (this.chatScrollContainer) {
          this.chatScrollContainer.nativeElement.scrollTop =
            this.chatScrollContainer.nativeElement.scrollHeight;
        }
      } catch {
        // Contenedor cerrado o ausente
      }
    }, 100);
  }

  private refreshView(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      /* noop */
    }
  }

  onSubmitMessage(event: Event): void {
    event.preventDefault();
    this.onSendMessage();
  }
}
