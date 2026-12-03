import { CommonModule, DOCUMENT } from '@angular/common';
import { firstValueFrom } from 'rxjs';

import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  HostListener,
  Component,
  NgZone,
  OnInit,
  inject,
  DestroyRef,
  signal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { FormsModule } from '@angular/forms';

import { AuthService, ROLES } from '../../../core/auth/auth.service';

import { TenantContextService } from '../../../core/services/tenant-context.service';

import { IncidentAccessService } from '../../../core/services/incident-access.service';

import {
  Evidence,
  LinkedAlertDTO,
  EntityDetail,
  IncidentStatus,
  Incident,
  IncidentWithEntities,
  IncidentSeverity,
  EmergencyType,
  CitizenProfile,
  GroupedReporter,
  isIncidentInEntityScope,
  upsertIncident
} from '../../../core/models/incident';

import { concatMap, catchError } from 'rxjs/operators';

import { ActivatedRoute } from '@angular/router';
import { of, forkJoin } from 'rxjs';

import { IncidentService } from '../../../core/services/incident';
import { CommunicationsService } from '../../../core/services/communications';
import { NotificationService, NotificationDto } from '../../../core/services/notification';
import { NotificationStoreService } from '../../../core/services/notification-store.service';

import { OperationalResourceService } from '../../../core/services/operational-resource';

import { EntityService, toEntityDetail } from '../../../core/services/entity';

import { UserAdminService } from '../../../core/services/user-admin';

import { IncidentExcelService } from '../../../core/reports/incidents/incident-excel';

import { IncidentPdfService } from '../../../core/reports/incidents/incident-pdf';

import { ReportBrandingService } from '../../../core/reports/template/report-branding';

import { CivicToastService } from '../../../shared/services/civic-toast.service';

import {
  PenaltySystem,
  toPenaltySystem,
  PenaltyHistoryEntry,
  getPenaltyLevelLabel
} from '../../../core/models/user';

import { MapService } from '../../../core/services/map';
import { PenaltyChipComponent } from './components/penalty-chip/penalty-chip';

import { OperationalResource } from '../../../core/models/operational-resource';

interface WindowWithWebkitAudioContext extends Window {
  webkitAudioContext?: typeof AudioContext;
}

interface IncidentToast {
  gravedad?: string;
  titulo?: string;
  mensaje?: string;
  codigo?: string;
}

interface AssignedUnitView {
  id: string;
  identifier: string;
  currentStatus: string;
  distanceKm?: number | null;
  estimatedMinutes?: number | null;
  etaSource?: string | null;
}

interface LogbookItem {
  date?: string;
  timestamp?: string;
  action: string;
  detail: string;
  detalle?: string;
  origin?: string;
  origen?: string;
  iconData: IconData;
  formattedDate: string;
  formattedTime: string;
  formattedAction: string;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error) return error.message || fallback;
  if (typeof error !== 'object' || error === null) return fallback;

  if ('error' in error) {
    const payload = error.error;
    if (
      typeof payload === 'object' &&
      payload !== null &&
      'message' in payload &&
      typeof payload.message === 'string'
    ) {
      return payload.message;
    }
  }

  if ('message' in error && typeof error.message === 'string') return error.message;
  return fallback;
}

import {
  OsmMapComponent,
  GeoPoint,
  MapLine,
  MapMarker
} from '../../../shared/components/osm-map/osm-map';

import { IncidentCommunicationsContainerComponent } from './containers/incident-communications/incident-communications';

import { IncidentEscalationContainerComponent } from './containers/incident-escalation/incident-escalation';

import {
  IncidentCreateComponent,
  CreateIncidentPayload,
  CreateIncidentFormState,
  INITIAL_CREATE_INCIDENT_FORM_STATE
} from './components/incident-create/incident-create';

import { IncidentHistoryComponent } from './components/incident-history/incident-history';

import { lockPageScroll, unlockPageScroll } from '../../../shared/utils/modal-scroll-lock';

import { getEmergencyTypeLabel, getEmergencyTypeIcon } from '../../../core/utils/emergency-type-ui';
import { KeyClickDirective } from '../../../shared/directives/key-click-directive';

type SeverityFilter = IncidentSeverity | 'TODOS';

/** Tipos de entidad conocidos para el filtro (mantener sincronizado con el panel de entidades). */

const KNOWN_ENTITY_TYPES: readonly { value: string; label: string }[] = [
  { value: 'TODOS', label: 'Todos' },

  { value: 'POLICIA', label: 'Policia' },

  { value: 'BOMBEROS', label: 'Bomberos' },

  { value: 'SALUD', label: 'Salud' },

  { value: 'SEGURIDAD', label: 'Seguridad' },

  { value: 'RESCATE', label: 'Rescate' },

  { value: 'MUNICIPALIDAD', label: 'Municipalidad' }
];

// Arreglo real que el HTML si­ puede recorrer

// Opcional: Puedes definir esta interfaz para mayor tipado

interface IconData {
  icon: string;

  color: string;
}

/** Clave del buzón de notificaciones en localStorage (se prefija por tenant). */
const NOTIFICATION_STORAGE_KEY = 'prs_buzon_notificaciones';

/** Ventana en la que no se repite el toast de un mismo evento de incidente. */
const INCIDENT_TOAST_DEDUP_MS = 5000;

@Component({
  selector: 'app-incidents',

  imports: [
    KeyClickDirective,
    CommonModule,

    FormsModule,

    OsmMapComponent,

    IncidentCommunicationsContainerComponent,

    IncidentCreateComponent,

    IncidentEscalationContainerComponent,

    IncidentHistoryComponent,

    PenaltyChipComponent
  ],

  templateUrl: './incidents.html',

  styleUrl: './incidents.scss',

  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IncidentsComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly mapService = inject(MapService);
  private readonly entityService = inject(EntityService);

  private readonly operationalResourceService = inject(OperationalResourceService);

  private readonly emergencyService = inject(IncidentService);
  private readonly communicationsService = inject(CommunicationsService);
  private readonly notificationService = inject(NotificationService);
  private readonly notificationStore = inject(NotificationStoreService);
  private readonly tenantContext = inject(TenantContextService);
  private readonly route = inject(ActivatedRoute);
  private pendingDeepLinkIncidentId: string | null = null;
  private shouldOpenDeepLinkChat = false;

  private readonly authService = inject(AuthService);

  private readonly incidentAccess = inject(IncidentAccessService);

  private readonly userAdminService = inject(UserAdminService);

  private readonly incidentPdf = inject(IncidentPdfService);

  private readonly incidentExcel = inject(IncidentExcelService);

  isExportingReport = false;

  readonly canExport = inject(ReportBrandingService).canExport();

  private readonly civicToast = inject(CivicToastService);

  private readonly cdr = inject(ChangeDetectorRef);

  private readonly ngZone = inject(NgZone);

  private readonly document = inject(DOCUMENT);

  /** Estado de la sesion actual (lo lee la vista para ocultar/mostrar columnas). */

  get isAdmin(): boolean {
    return this.authService.isAdmin();
  }

  /** Personal municipal y analistas solo leen: se ocultan las acciones operativas. */

  readonly canAttend = this.authService.canAttend;

  readonly currentEntityType = this.authService.getEntityType();

  get myEntityId(): string {
    return this.authService.getEntityId() || '';
  }

  get operatorId(): string | null {
    return this.authService.getUserId();
  }

  /** catalogos de UI (vienen del servicio). */

  readonly emergencyTypes = this.emergencyService.emergencyTypes;

  readonly incidentStatuses = this.emergencyService.incidentStatuses;

  readonly entityTypes = KNOWN_ENTITY_TYPES;

  readonly severities: readonly { value: SeverityFilter; label: string }[] = [
    { value: 'TODOS', label: 'Todas' },

    { value: 'ALTA', label: 'Alta' },

    { value: 'MEDIA', label: 'Media' },

    { value: 'BAJA', label: 'Baja' }
  ];

  // Variables de configuracion del mapa

  mapCenter: GeoPoint = { lat: -12.046374, lng: -77.042793 }; // Centro inicial por defecto (ej. Lima)

  mapZoom = 13;

  isDragging = false;

  resourcesInMap: { id: string; position: GeoPoint; identifier: string }[] = [];

  /** Rutas unidad → emergencia (OSRM); si el servicio de rutas falla, línea recta discontinua. */

  dispatchRoutes: MapLine[] = [];

  get mapMarkers(): MapMarker[] {
    const incident: MapMarker[] = this.incidentBaseSelected?.location
      ? [
          {
            ...this.mapCenter,
            title: this.incidentBaseSelected.trackingCode ?? 'Punto de emergencia',
            color: '#dc2626',
            label: '!'
          }
        ]
      : [];

    return [
      ...incident,
      ...this.resourcesInMap.map((r) => ({
        ...r.position,
        id: r.id,
        title: r.identifier,
        popup: r.identifier,
        color: '#2563eb',
        label: '🚑'
      }))
    ];
  }

  /** Ruta en auto por calles (OSRM a través del gateway). */

  private async traceRoute(origin: GeoPoint, destination: GeoPoint): Promise<void> {
    let points: GeoPoint[] = [origin, destination];

    let isDashed = true;

    try {
      const data = await firstValueFrom(this.mapService.getDrivingRoute(origin, destination));

      const coords: [number, number][] | undefined = data?.routes?.[0]?.geometry?.coordinates;

      if (coords?.length) {
        points = coords.map(([lng, lat]) => ({ lat, lng }));
        isDashed = false;
      }
    } catch {
      /* sin ruta por calles: queda la línea recta */
    }

    this.dispatchRoutes = [
      ...this.dispatchRoutes,
      { points, color: '#2563eb', thickness: 5, isDashed }
    ];

    this.cdr.detectChanges();
  }

  // VARIABLES DE pestañas Y DESPACHO

  activeTab:
    | 'LOBBY'
    | 'DETALLE'
    | 'DESPACHO'
    | 'BITACORA'
    | 'EVIDENCIAS'
    | 'ESCALAMIENTO'
    | 'ALERTAS'
    | 'CASTIGOS' = 'LOBBY';

  onChangeTab(
    tab:
      | 'LOBBY'
      | 'DETALLE'
      | 'DESPACHO'
      | 'BITACORA'
      | 'EVIDENCIAS'
      | 'ESCALAMIENTO'
      | 'ALERTAS'
      | 'CASTIGOS'
  ) {
    this.activeTab = tab;

    this.isHelpBannerVisible = true; // reactivamos el banner al cambiar pestaña

    if (tab === 'DESPACHO') {
      this.loadAvailableResources();
    } else if (tab === 'ESCALAMIENTO') {
      this.loadEntitiesForReferral();
    } else if (tab === 'CASTIGOS') {
      this.initializePenaltyTab();
    }
  }

  linkedAlerts: LinkedAlertDTO[] = [];

  penaltiesByReporterId: Record<string, PenaltySystem> = {};

  emergencyTypesList: { value: EmergencyType; label: string; icon: string }[] = [
    { value: 'INCENDIO', label: 'Incendio', icon: '🔥' },

    { value: 'SALUD', label: 'Salud', icon: '⚕️' },

    { value: 'SEGURIDAD', label: 'Seguridad', icon: '👮' }
  ];

  // VARIABLES PARA DERIVAR Y SOLICITAR APOYO

  emergencyTypeOptions = this.emergencyService.emergencyTypes;

  availableEntityList: EntityDetail[] = [];

  readonly entitiesMap = new Map<string, string>();

  /** Datos. */

  availableResources: (OperationalResource & {
    metricasCache?: { distancia: string; eta: string };
    etaSource?: string | null;
    distanceKm?: number | null;
    estimatedMinutes?: number | null;
  })[] = [];

  readonly incidents = signal<IncidentWithEntities[]>([]);

  // --- LOBBY & FILTER STATE ---

  filteredIncidents: IncidentWithEntities[] = [];

  currentFilter: 'verificar' | 'atencion' | 'cerrado' | null = null;

  lobbySearch = '';

  toVerifyCount = 0;

  attendingCount = 0;

  closedCount = 0;
  canOperateIncident(inc: IncidentWithEntities | null = this.selectedIncident): boolean {
    return this.incidentAccess.canOperateIncident(inc);
  }

  isPendingSupportForMyEntity(inc: IncidentWithEntities | null | undefined): boolean {
    return this.incidentAccess.isPendingSupportForMyEntity(inc);
  }

  onApplyLobbyFilters(): void {
    const q = this.lobbySearch.trim().toLowerCase();

    const visibleIncidents = this.incidents().filter((inc) =>
      this.incidentAccess.isVisibleForUser(inc)
    );

    console.log(
      `[LOBBY] Incidentes recibidos: ${this.incidents().length}, visibles para usuario: ${visibleIncidents.length}, filtroActual: ${this.currentFilter || 'TODOS'}`
    );

    this.filteredIncidents = visibleIncidents
      .filter((inc) => {
        const g = this.incidentAccess.getLobbyGroup(inc);

        const isFilterMatch = !this.currentFilter || g === this.currentFilter;

        const code = (inc.trackingCode ?? '').toLowerCase();

        const dir = (inc.location?.address ?? '').toString().toLowerCase();

        const op = (inc.assignedOperator?.fullName ?? '').toLowerCase();

        const isSearchMatch = !q || code.includes(q) || dir.includes(q) || op.includes(q);

        return isFilterMatch && isSearchMatch;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

      .map((inc) => ({
        ...inc,

        _typeIcon: this.getTypeIcon(inc.emergencyType),

        _typeLabel: this.getTypeLabel(inc.emergencyType),

        _visualSeverityClassName: this.getVisualSeverityClassName(inc),

        _visualSeverityLabel: this.getVisualSeverityLabel(inc),

        _statusClassName: this.getStatusClassName(inc.currentStatus),

        _statusLabel: this.getStatusLabel(inc.currentStatus),

        _formattedDate: this.formatDate(inc.createdAt),

        _isPendingSupport: this.isPendingSupportForMyEntity(inc),

        _lobbyGroup: this.incidentAccess.getLobbyGroup(inc)
      }));

    this.toVerifyCount = visibleIncidents.filter(
      (i) => this.incidentAccess.getLobbyGroup(i) === 'verificar'
    ).length;

    this.attendingCount = visibleIncidents.filter(
      (i) => this.incidentAccess.getLobbyGroup(i) === 'atencion'
    ).length;

    this.closedCount = visibleIncidents.filter(
      (i) => this.incidentAccess.getLobbyGroup(i) === 'cerrado'
    ).length;
  }

  onSetFilter(filter: 'verificar' | 'atencion' | 'cerrado' | null): void {
    this.currentFilter = this.currentFilter === filter ? null : filter;

    this.onApplyLobbyFilters();
  }

  readonly isLoading = signal(false);

  hasLoadError = false;

  isOpeningDetail = false;

  /** Modal crear incidencia. */

  isCreateModalOpen = false;

  isSavingIncident = false;

  createFormState: CreateIncidentFormState = { ...INITIAL_CREATE_INCIDENT_FORM_STATE };

  /** Modal de detalle. */

  private _selectedIncident: IncidentWithEntities | null = null;

  get selectedIncident(): IncidentWithEntities | null {
    return this._selectedIncident;
  }

  set selectedIncident(val: IncidentWithEntities | null) {
    if (val) {
      this._selectedIncident = {
        ...val,

        _typeIcon: this.getTypeIcon(val.emergencyType),

        _typeLabel: this.getTypeLabel(val.emergencyType),

        _visualSeverityClassName: this.getVisualSeverityClassName(val),

        _visualSeverityLabel: this.getVisualSeverityLabel(val),

        _statusClassName: this.getStatusClassName(val.currentStatus),

        _statusLabel: this.getStatusLabel(val.currentStatus),

        _formattedDate: this.formatDate(val.createdAt)
      };
    } else {
      this._selectedIncident = null;
    }
  }

  private _incidentBaseSelected: Incident | null = null;

  get incidentBaseSelected(): Incident | null {
    return this._incidentBaseSelected;
  }

  set incidentBaseSelected(val: Incident | null) {
    if (val) {
      const rawEvents = val.logEvents ?? val.eventLog ?? val.bitacoraEventos ?? [];

      const normalizedEvents = rawEvents.map((e) => {
        const date = e.date || e.timestamp || e.fecha || e.createdAt || '';

        const detail = e.detail || e.detalle || '';

        const origin = e.origin || e.origen || e.source || 'SISTEMA';

        const operator = e.operatorId || e.operadorId || e.userUid || null;

        return {
          ...e,

          date: date,

          timestamp: date,

          action: e.action || e.accion || '',

          detail: detail,

          detalle: detail,

          origin: origin,

          source: origin,

          origen: origin,

          operatorId: operator,

          operadorId: operator
        };
      });

      this._incidentBaseSelected = {
        ...val,

        logEvents: normalizedEvents,

        consolidatedEvidence: val.consolidatedEvidence?.map((e) => ({
          ...e,

          _formattedDate: this.formatDate(e.creadoEn || e.createdAt),

          _alertCode: this.getAlertCode(e.sourceAlertId || e.originAlertId || e.alertaOrigenId)
        }))
      };
    } else {
      this._incidentBaseSelected = null;
    }

    this.updateDerivedLists();
  }

  activeUnitsList: AssignedUnitView[] = [];

  sortedLogbookList: LogbookItem[] = [];

  private updateDerivedLists() {
    if (!this._incidentBaseSelected) {
      this.activeUnitsList = [];

      this.sortedLogbookList = [];

      return;
    }

    if (this._incidentBaseSelected.assignedUnits) {
      const events = this._incidentBaseSelected.logEvents || [];

      this.activeUnitsList = this._incidentBaseSelected.assignedUnits.map((unit) => {
        const event = [...events]
          .reverse()
          .find(
            (e) => e.action === 'DESPACHO_UNIDAD' && e.metadata?.['unidadId'] === unit.resourceId
          );

        const resourceIdentifier = unit.identifier || event?.metadata?.['identificador'];
        return {
          id: unit.resourceId,
          identifier:
            typeof resourceIdentifier === 'string'
              ? resourceIdentifier
              : 'Unidad ' + (this._incidentBaseSelected?.trackingCode || ''),

          currentStatus: unit.currentStatus,
          distanceKm: unit.distanceKm ?? null,
          estimatedMinutes: unit.estimatedMinutes ?? null,
          etaSource: unit.etaSource ?? null
        };
      });
    } else {
      this.activeUnitsList = [];
    }

    if (this._incidentBaseSelected.logEvents) {
      this.sortedLogbookList = [...this._incidentBaseSelected.logEvents]

        .sort((a, b) => {
          const dateA = a.date ?? a.timestamp;
          const tA = dateA ? new Date(dateA).getTime() : 0;

          const dateB = b.date ?? b.timestamp;
          const tB = dateB ? new Date(dateB).getTime() : 0;

          return tB - tA;
        })

        .map((event) => {
          const dateValue = event.date || event.timestamp;

          return {
            ...event,

            iconData: this.getLogbookData(event.action),

            formattedDate: this.formatDate(dateValue),

            detail: this.replaceIdsInText(event.detail || event.detalle || ''),
            detalle: this.replaceIdsInText(event.detail || event.detalle || ''),
            formattedTime: this.formatMessageTime(dateValue ?? ''),

            formattedAction: event.action ? event.action.replace(/_/g, ' ') : ''
          };
        });
    } else {
      this.sortedLogbookList = [];
    }
  }

  isChatOpen = false;

  incidentChat: IncidentWithEntities | null = null;

  isProcessingAction = false;

  isVerifying = false;

  isClosing = false;

  operatorNote = '';

  closureResolution = '';

  reopeningReason = '';

  selectedSeverity: IncidentSeverity = 'ALTA';

  // --- NOTIFICACIONES ---

  readonly notifications = signal<Record<string, unknown>[]>([]);

  isHistoryOpen = false;

  toastCurrent: IncidentToast | null = null;

  toastTimeout: ReturnType<typeof setTimeout> | undefined;

  // TUTORIAL / GUIA

  isTutorialOpen = false;

  isHelpBannerVisible = true;

  readonly tipsByTab: Record<string, { short: string; full: [string, string][] }> = {
    LOBBY: {
      short:
        'Aquí ves los incidentes nuevos de toda la entidad y únicamente los incidentes que tú estás atendiendo o cerraste.',

      full: [
        [
          'Por verificar',
          'Son emergencias nuevas que acaban de entrar y que cualquier operador de tu entidad puede tomar. ¡Sé rápido!'
        ],

        [
          'En atención (Míos)',
          'Una vez verificas o tomas un incidente, se te asigna. Nadie más en tu entidad lo verá en su lista, es tu responsabilidad.'
        ],

        ['Cerrados (Míos)', 'Historial de los incidentes que tú mismo cerraste o finalizaste.']
      ]
    },

    DETALLE: {
      short:
        'Aquí ves el resumen del caso: estado, gravedad, ubicación y las acciones que puedes tomar ahora mismo.',

      full: [
        [
          'Estado y gravedad',
          'Los badges de arriba muestran en qué fase está el caso y qué tan crítico es. Cámbialos desde "Acciones operativas", nunca editando directamente.'
        ],

        [
          'Mapa de contexto',
          'Es una vista rápida de la ubicación. Para mover unidades o confirmar despacho, usa la pestaña Despacho.'
        ],

        [
          'Acciones operativas',
          'Verifica la gravedad real, registra novedades en la bitácora o cierra el incidente cuando el caso termine.'
        ]
      ]
    },

    DESPACHO: {
      short:
        'Arrastra unidades desde la lista lateral hacia el mapa para asignarlas al incidente en tiempo real.',

      full: [
        [
          'Mapa interactivo',
          'El punto rojo es el incidente. Arrastra un ícono de unidad hasta ahí para proponer su asignación.'
        ],

        [
          'Unidades disponibles',
          'Filtra por distancia y estado. Solo puedes asignar unidades marcadas como "Disponible".'
        ],

        [
          'Confirmar despacho',
          'Nada se notifica a la unidad hasta que presiones "Confirmar despacho".'
        ]
      ]
    },

    ESCALAMIENTO: {
      short:
        'Usa esta pestaña cuando el caso necesita ser atendido por otra institución, no por tu entidad.',

      full: [
        [
          'Entidad receptora',
          'Selecciona la institución competente: Bomberos, PNP, MINSA o Defensa Civil.'
        ],

        [
          'Motivo',
          'Explica brevemente por qué se deriva; queda registrado en la bitácora del caso.'
        ],

        [
          'Datos adjuntos',
          'Las alertas y evidencias viajan automáticamente, no necesitas volver a cargarlas.'
        ]
      ]
    },

    BITACORA: {
      short:
        'Línea de tiempo con todo lo que ha pasado en el incidente: acciones humanas y eventos automáticos del sistema.',

      full: [
        ['Puntos azules', 'Acciones realizadas por un operador (tú u otro miembro del equipo).'],

        [
          'Puntos grises',
          'Eventos generados automáticamente por el sistema, como la creación del caso.'
        ],

        [
          'Uso recomendado',
          'Revisa la bitácora antes de escalar o cerrar un caso para no repetir pasos ya hechos.'
        ]
      ]
    },

    EVIDENCIAS: {
      short:
        'Galería con fotos, audios, videos o textos enviados por el ciudadano que reportó la emergencia.',

      full: [
        [
          'Tipos de archivo',
          'Cada tarjeta indica si es imagen, audio, video o transcripción de texto.'
        ],

        [
          'Uso en reportes',
          'Estas evidencias se incluyen automáticamente en el PDF/Excel exportado desde el encabezado.'
        ]
      ]
    },

    ALERTAS: {
      short:
        'Muestra las alertas ciudadanas originales que dieron pie a este incidente y qué tan confiable es cada alertante.',

      full: [
        [
          'Datos del alertante',
          'Nombre, DNI, teléfono y correo del ciudadano, cuando están disponibles.'
        ],

        [
          'Confiabilidad del perfil',
          'Verde: sin advertencias. Ámbar: advertencias previas. Rojo: perfil bloqueado por abuso del sistema.'
        ],

        [
          'Alertas anónimas',
          'Algunas alertas no tienen datos de usuario; aun así son válidas para la atención.'
        ]
      ]
    },

    CASTIGOS: {
      short:
        'Aplica sanciones o bloqueos a alertantes por reportes falsos, mal uso de la plataforma o conducta inapropiada en el chat.',

      full: [
        [
          'Graduación de faltas',
          'El sistema aplica una escala progresiva: Aviso → Bloqueo temporal → Bloqueo permanente.'
        ],

        [
          'Tipos de infracción',
          'Registra si la sanción corresponde a falsa alarma, mal uso o conducta en el chat.'
        ],

        [
          'Historial del ciudadano',
          'Revisa las infracciones y sanciones previas acumuladas por el usuario.'
        ]
      ]
    }
  };

  onToggleTutorial(): void {
    this.isTutorialOpen = !this.isTutorialOpen;
  }

  onCloseHelpBanner(): void {
    this.isHelpBannerVisible = false;
  }

  onToggleHistory(): void {
    this.isHistoryOpen = !this.isHistoryOpen;
    if (this.isHistoryOpen) {
      this.notifications.update((list) => list.map((n) => ({ ...n, isRead: true })));
      this.saveNotificationsStorage();
      this.notificationStore.markAllAsRead();
    }
    this.cdr.detectChanges();
  }

  onCloseToast(): void {
    this.toastCurrent = null;

    if (this.toastTimeout) {
      clearTimeout(this.toastTimeout);
    }
  }

  showStatusToast(notification: Record<string, unknown>): void {
    this.toastCurrent = {
      gravedad: typeof notification['gravedad'] === 'string' ? notification['gravedad'] : undefined,
      titulo: typeof notification['titulo'] === 'string' ? notification['titulo'] : undefined,
      mensaje: typeof notification['mensaje'] === 'string' ? notification['mensaje'] : undefined,
      codigo: typeof notification['codigo'] === 'string' ? notification['codigo'] : undefined
    };

    if (this.toastTimeout) {
      clearTimeout(this.toastTimeout);
    }

    this.toastTimeout = setTimeout(() => {
      this.toastCurrent = null;

      this.cdr.detectChanges();
    }, 4000);
  }

  /** Último toast por incidente y acción, para no repetir avisos del mismo evento. */
  private readonly RECENT_INCIDENT_TOAST_AT = new Map<string, number>();

  private get notiStorageKey(): string {
    return this.tenantContext.formatStorageKey(NOTIFICATION_STORAGE_KEY);
  }

  private audioCtx: AudioContext | null = null;

  playAlertSound(): void {
    try {
      if (typeof window === 'undefined') return;

      if (!this.audioCtx) {
        const AudioContextClass =
          window.AudioContext || (window as WindowWithWebkitAudioContext).webkitAudioContext;

        if (AudioContextClass) {
          this.audioCtx = new AudioContextClass();
        }
      }

      if (!this.audioCtx) return;

      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      const now = this.audioCtx.currentTime;

      const osc1 = this.audioCtx.createOscillator();

      const gain = this.audioCtx.createGain();

      osc1.type = 'sine';

      osc1.frequency.setValueAtTime(784, now); // G5

      osc1.frequency.setValueAtTime(1046.5, now + 0.15); // C6

      gain.gain.setValueAtTime(0.2, now);

      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);

      osc1.connect(gain);

      gain.connect(this.audioCtx.destination);

      osc1.start(now);

      osc1.stop(now + 0.45);
    } catch (e) {
      console.warn('Audio play blocked:', e);
    }
  }

  saveNotificationsStorage(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        const maxSaved = this.notifications().slice(0, 30);

        localStorage.setItem(this.notiStorageKey, JSON.stringify(maxSaved));
      }
    } catch {
      // Ignorar errores de almacenamiento
    }
  }

  loadNotificationsStorage(): void {
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = localStorage.getItem(this.notiStorageKey);

        if (raw) {
          const parsed = JSON.parse(raw);

          if (Array.isArray(parsed)) {
            this.notifications.set(parsed);
            return;
          }
        }
      }
      this.notifications.set([]);
    } catch {
      this.notifications.set([]);
    }
  }

  replaceIdsInText(text?: string | null): string {
    if (!text) return '';
    return text.replace(/\b[a-f0-9]{24}\b/gi, (match) => {
      if (this._selectedIncident?.id === match && this._selectedIncident?.trackingCode) {
        return this._selectedIncident.trackingCode;
      }
      if (this._incidentBaseSelected?.id === match && this._incidentBaseSelected?.trackingCode) {
        return this._incidentBaseSelected.trackingCode;
      }
      const inc = this.incidents().find((i) => i.id === match);
      if (inc?.trackingCode) return inc.trackingCode;
      if (this.entitiesMap.has(match)) {
        return this.entitiesMap.get(match) || match;
      }
      const ent = (this.availableEntityList || []).find((e) => e.id === match);
      if (ent?.businessName) return ent.businessName;
      const alr = (this.linkedAlerts || []).find((a) => a.alertId === match);
      if (alr?.alertCode) return alr.alertCode;
      return (
        this._selectedIncident?.trackingCode || this._incidentBaseSelected?.trackingCode || match
      );
    });
  }

  private resolveTitleAndEventDetail(
    inc: Incident | IncidentWithEntities,
    isNewInList: boolean
  ): { titulo: string; mensaje: string } {
    const events = inc?.logEvents || inc?.eventLog || inc?.bitacoraEventos || [];
    const last = events.length > 0 ? events[events.length - 1] : null;
    const action = (last?.action || last?.accion || '').toUpperCase();
    const cleanDetail = this.replaceIdsInText(last?.detail || last?.detalle || '');

    switch (action) {
      case 'INCIDENTE_CREADO_AUTOMATICO':
      case 'INCIDENTE_CREADO_MANUAL':
        return { titulo: 'Nuevo Incidente Reportado', mensaje: cleanDetail };
      case 'TRANSFERENCIA_MANDO':
        return { titulo: 'Incidente Transferido a tu Entidad', mensaje: cleanDetail };
      case 'TRASPASO_COMANDO':
        return { titulo: 'Comando Traspasado a tu Entidad', mensaje: cleanDetail };
      case 'APOYO_SOLICITADO':
        return { titulo: 'Solicitud de Apoyo Operativo', mensaje: cleanDetail };
      case 'INCIDENTE_DERIVADO_ORIGEN':
        return { titulo: 'Incidente Derivado a tu Entidad', mensaje: cleanDetail };
      case 'INCIDENTE_DERIVADO':
        return { titulo: 'Incidente Derivado a Nuevo Contexto', mensaje: cleanDetail };
      case 'INCIDENTE_ORIGINADO_POR_DIVISION':
        return { titulo: 'Nuevo Incidente por División de Caso', mensaje: cleanDetail };
      case 'DIVISION_INCIDENTE':
        return { titulo: 'Alertas Separadas a Nuevo Incidente', mensaje: cleanDetail };
      case 'FUSION_RECIBIDA':
        return { titulo: 'Incidente Duplicado Absorbido', mensaje: cleanDetail };
      case 'FUSIONADO_EN_OTRO':
        return { titulo: 'Incidente Fusionado en Caso Principal', mensaje: cleanDetail };
      case 'ALERTA_VINCULADA':
        return { titulo: 'Nueva Alerta Vinculada al Caso', mensaje: cleanDetail };
      default:
        return {
          titulo: isNewInList ? 'Nuevo Incidente Reportado' : 'Incidente Actualizado',
          mensaje: cleanDetail
        };
    }
  }

  loadRemoteNotifications(): void {
    this.notificationService
      .list()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (remote: NotificationDto[]) => {
          if (!Array.isArray(remote) || remote.length === 0) return;
          this.ngZone.run(() => {
            const mapped = remote.map((n) => ({
              id: n.id,
              incidentId: n.incidentId,
              titulo: n.title,
              mensaje: this.replaceIdsInText(n.message),
              codigo: n.trackingCode || (n.type === 'INCIDENT_CHAT_MESSAGE' ? 'CHAT' : 'INC'),
              gravedad: n.type === 'INCIDENT_CHAT_MESSAGE' ? 'CHAT' : n.severity || 'ALTA',
              alertasCount: n.alertsCount || 0,
              hora: n.createdAt ? new Date(n.createdAt) : new Date(),
              tipo: n.emergencyType || n.type,
              isRead: n.isRead
            }));
            const existingIds = new Set(mapped.map((m) => String(m.id)));
            const remainingLocal = this.notifications().filter(
              (l) => !existingIds.has(String(l['id']))
            );
            this.notifications.set([...mapped, ...remainingLocal].slice(0, 30));
            this.saveNotificationsStorage();
            this.cdr.detectChanges();
          });
        },
        error: () => {
          // Fallback silencioso a localStorage si vg-ms-notifications no está activo
        }
      });
  }

  private shouldEmitIncidentToast(incidentId?: string, actionKey?: string): boolean {
    if (!incidentId) return true;
    const key = actionKey ? `${incidentId}:${actionKey}` : incidentId;
    const now = Date.now();
    const last = this.RECENT_INCIDENT_TOAST_AT.get(key);
    if (last && now - last < INCIDENT_TOAST_DEDUP_MS) {
      return false;
    }
    this.RECENT_INCIDENT_TOAST_AT.set(key, now);
    return true;
  }

  ngOnInit(): void {
    console.log('ID extraído en el Padre:', this.myEntityId);
    this.pendingDeepLinkIncidentId = this.route.snapshot.queryParamMap.get('incidentId');
    this.shouldOpenDeepLinkChat = this.route.snapshot.queryParamMap.get('openChat') === '1';
    this.loadNotificationsStorage();
    this.loadRemoteNotifications();
    this.loadEntitiesForReferral();
    this.onLoadIncidents();
    this.initSSE();
  }

  private applyIncidentChange(change: IncidentWithEntities): void {
    const isNew = !this.incidents().some((i) => i.id === change.id);
    const isInMyScope = isIncidentInEntityScope(change, this.isAdmin, this.myEntityId);
    const { titulo, mensaje } = this.resolveTitleAndEventDetail(change, isNew);

    if (isInMyScope && this.shouldEmitIncidentToast(change.id, titulo)) {
      const noti = {
        id: Date.now(),
        incidentId: change.id,
        titulo,
        mensaje,
        codigo: change.trackingCode || 'INC',
        gravedad: change.severity || 'MEDIA',
        alertasCount: (change.alertIds || []).length,
        hora: new Date(),
        tipo: change.emergencyType
      };
      this.notifications.update((list) => [noti, ...list]);
      this.saveNotificationsStorage();
      this.showStatusToast(noti);
      this.playAlertSound();
    }

    this.incidents.update((list) => upsertIncident(list, change, isInMyScope));
    this.enrichEntityNames();
    this.onApplyLobbyFilters();
  }

  initSSE(): void {
    this.emergencyService
      .streamIncidentEvents()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((change) => this.ngZone.run(() => this.applyIncidentChange(change)));

    this.notificationStore.events$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((data: NotificationDto) => {
        this.ngZone.run(() => {
          if (!data || data.type === 'ENTITY_CHAT_MESSAGE') return;

          const isChat = data.type === 'INCIDENT_CHAT_MESSAGE';
          const noti = {
            id: data.id || Date.now(),
            incidentId: data.incidentId,
            titulo:
              data.title ||
              (isChat ? 'Nuevo mensaje en Sala de Crisis' : 'Notificación de Incidente'),
            mensaje: this.replaceIdsInText(data.message),
            codigo: data.trackingCode || (isChat ? 'CHAT' : 'INC'),
            gravedad: isChat ? 'CHAT' : data.severity || 'ALTA',
            alertasCount: data.alertsCount || 0,
            hora: data.createdAt ? new Date(data.createdAt) : new Date(),
            tipo: data.emergencyType || data.type,
            isRead: data.isRead
          };
          this.notifications.set(
            [noti, ...this.notifications().filter((n) => n['id'] !== noti.id)].slice(0, 30)
          );
          this.saveNotificationsStorage();

          if (data.incidentId && !this.incidents().some((i) => i.id === data.incidentId)) {
            this.onLoadIncidents();
          }
          this.cdr.detectChanges();
        });
      });
  }

  onOpenCreateModal(): void {
    this.createFormState = {
      ...INITIAL_CREATE_INCIDENT_FORM_STATE,
      mapCenter: { ...INITIAL_CREATE_INCIDENT_FORM_STATE.mapCenter },
      selectedLocation: { ...INITIAL_CREATE_INCIDENT_FORM_STATE.selectedLocation }
    };
    this.isCreateModalOpen = true;
  }

  onCreateFormStateChange(state: CreateIncidentFormState): void {
    this.createFormState = state;
  }

  onCloseCreateModal(): void {
    this.isCreateModalOpen = false;

    this.isSavingIncident = false;
  }

  onIncidentCreated(payload: CreateIncidentPayload): void {
    this.isSavingIncident = true;

    this.emergencyService
      .createManual(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isSavingIncident = false;

          this.onCloseCreateModal();

          this.onLoadIncidents();

          const noti = {
            id: Date.now(),

            titulo: 'Nueva Incidencia Creada Manualmente',

            codigo: 'INC-MANUAL',

            gravedad: payload.severity,

            alertasCount: 0,

            hora: new Date(),

            tipo: payload.emergencyType || 'EMERGENCIA'
          };

          this.notifications.update((list) => [noti, ...list]);

          this.saveNotificationsStorage();

          this.playAlertSound();

          this.showStatusToast(noti);

          this.civicToast.showSuccess('Incidencia creada correctamente.');
        },

        error: (err) => {
          this.isSavingIncident = false;

          console.error('Error al crear incidencia:', err);

          this.civicToast.showError(
            err.error?.message || 'Error al crear la incidencia. Verifica los datos.'
          );
        }
      });
  }

  onLoadIncidents(): void {
    this.isLoading.set(true);

    this.hasLoadError = false;

    this.emergencyService
      .listIncidents()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.ngZone.run(() => {
            this.incidents.set(Array.isArray(data) ? data : []);

            this.enrichEntityNames();

            this.isLoading.set(false);

            this.onApplyLobbyFilters();

            if (this.pendingDeepLinkIncidentId) {
              const target = this.incidents().find((i) => i.id === this.pendingDeepLinkIncidentId);
              const shouldOpenChat = this.shouldOpenDeepLinkChat;
              this.pendingDeepLinkIncidentId = null;
              this.shouldOpenDeepLinkChat = false;
              if (target) {
                if (shouldOpenChat) {
                  this.onOpenChat(target);
                } else {
                  this.onOpenDetail(target);
                }
              }
            }

            this.cdr.detectChanges();
          });
        },

        error: (err) => {
          this.ngZone.run(() => {
            console.error('Error cargando incidentes:', err);

            this.incidents.set([]);

            this.isLoading.set(false);

            this.hasLoadError = true;

            // ngZone.run() ya dispara change detection
          });
        }
      });
  }

  onOpenDetail(listingIncident: IncidentWithEntities): void {
    if (this.isOpeningDetail) return;

    this.isOpeningDetail = true;

    lockPageScroll(this.document);

    forkJoin({
      enriched: this.emergencyService.getById(listingIncident.id).pipe(
        catchError((err) => {
          console.warn('Detalle enriquecido no disponible, usando datos del listado:', err);

          return of(listingIncident);
        })
      ),

      raw: this.emergencyService.getRawDetail(listingIncident.id).pipe(
        catchError((err) => {
          console.warn('Detalle puro no disponible:', err);

          return of(null);
        })
      )
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ enriched, raw }) => {
          const rawEvents =
            raw?.logEvents && raw.logEvents.length > 0
              ? raw.logEvents
              : (raw?.eventLog ??
                raw?.bitacoraEventos ??
                enriched.logEvents ??
                enriched.eventLog ??
                enriched.bitacoraEventos ??
                []);

          const fullDetail: IncidentWithEntities = {
            ...listingIncident,

            ...enriched,

            logEvents: rawEvents
          };

          this.applyIncidentDetail(fullDetail, listingIncident);
        },

        error: (err) => {
          console.error('Error cargando detalle del incidente:', err);

          this.applyIncidentDetail(listingIncident, listingIncident);
        }
      });
  }

  // ==========================================

  // PESTAÑA CASTIGOS Y SANCIONES A ALERTANTES

  // ==========================================

  selectedPenaltyReporter: GroupedReporter | null = null;

  selectedPenaltyAlert: LinkedAlertDTO | null = null;

  readonly penalizedUserIdsInIncident = new Set<string>();

  penaltyInfractionType: 'FALSA_ALARMA' | 'CONDUCTA_CHAT' | 'USO_INDEBIDO' | 'OTRO' =
    'FALSA_ALARMA';

  penaltyTabReason = '';

  penaltyTemporaryBlockHours = 24;

  isApplyingTabPenalty = false;

  reporterPenaltyHistory: PenaltyHistoryEntry[] = [];

  isLoadingPenaltyHistory = false;

  readonly penaltyHoursPresets = [
    { hours: 24, label: '24 h' },

    { hours: 48, label: '48 h' },

    { hours: 72, label: '72 h' },

    { hours: 168, label: '7 días' }
  ];

  readonly frequentPenaltyReasons: Record<
    'FALSA_ALARMA' | 'CONDUCTA_CHAT' | 'USO_INDEBIDO' | 'OTRO',
    string[]
  > = {
    FALSA_ALARMA: [
      'Alerta falsa confirmada en el lugar por unidades en terreno',

      'Reporte de emergencia inexistente verificado por operadores',

      'Reiteración de llamadas o reportes falsos de auxilio'
    ],

    CONDUCTA_CHAT: [
      'Insultos, ofensas o amenazas al operador en el canal de chat',

      'Lenguaje hostil, discriminatorio o agresivo durante la atención',

      'Envío reiterado de spam o contenido fuera de contexto'
    ],

    USO_INDEBIDO: [
      'Uso indebido o abusivo del botón de auxilio ciudadano',

      'Envío masivo o duplicado intencional de solicitudes de emergencia',

      'Pruebas no autorizadas del sistema en situaciones no urgentes'
    ],

    OTRO: ['Incumplimiento de las normas cívicas de uso de la plataforma']
  };

  /** Alertantes únicos agrupados por ciudadano. Un ciudadano puede emitir múltiples alertas en un mismo incidente. */

  get uniqueReporters(): GroupedReporter[] {
    const map = new Map<string, GroupedReporter>();

    for (const alert of this.linkedAlerts) {
      if (!alert.reporter) continue;

      const uid = alert.reporter.id || alert.reporter.dni || alert.reporter.email || 'anonimo';

      if (!map.has(uid)) {
        map.set(uid, {
          id: alert.reporter.id || uid,

          reporter: alert.reporter,

          alerts: [],

          totalAlerts: 0,

          alertCodes: [],

          alertas: [],

          totalAlertas: 0,

          codigosAlertas: []
        });
      }

      const item = map.get(uid)!;

      item.alerts.push(alert);

      item.totalAlerts++;

      item.alertas!.push(alert);

      item.totalAlertas!++;

      if (alert.alertCode && !item.alertCodes.includes(alert.alertCode)) {
        item.alertCodes.push(alert.alertCode);

        item.codigosAlertas!.push(alert.alertCode);
      }
    }

    return Array.from(map.values());
  }

  get totalAnonymousAlerts(): number {
    return this.linkedAlerts.filter((a) => !a.reporter).length;
  }

  initializePenaltyTab(): void {
    if (!this.selectedPenaltyReporter && this.uniqueReporters.length > 0) {
      this.onSelectReporterForPenalty(this.uniqueReporters[0]);
    }
  }

  onSelectReporterForPenalty(reporter: GroupedReporter, alert?: LinkedAlertDTO | null): void {
    this.selectedPenaltyReporter = reporter;

    const targetAlert = alert || reporter.alerts[0] || null;

    this.selectedPenaltyAlert = targetAlert;

    this.penaltyTabReason = '';

    this.penaltyTemporaryBlockHours = 24;

    if (reporter.id) {
      this.onLoadReporterPenaltyHistory(reporter.id);
    } else {
      this.reporterPenaltyHistory = [];
    }

    this.cdr.detectChanges();
  }

  isAlertPenalized(alertId: string): boolean {
    return this.penalizedAlertIds.has(alertId);
  }

  hasUnpenalizedAlerts(reporter: GroupedReporter | null): boolean {
    if (!reporter) return false;

    return reporter.alerts.some((a) => !this.penalizedAlertIds.has(a.alertId));
  }

  getUnpenalizedAlerts(reporter: GroupedReporter | null): LinkedAlertDTO[] {
    if (!reporter) return [];

    return reporter.alerts.filter((a) => !this.penalizedAlertIds.has(a.alertId));
  }

  onNavigateToReporterPenalty(alert: LinkedAlertDTO): void {
    if (alert.reporter) {
      this.onChangeTab('CASTIGOS');

      const foundReporter = this.uniqueReporters.find((item) => item.id === alert.reporter?.id);

      if (foundReporter) {
        this.onSelectReporterForPenalty(foundReporter, alert);
      }
    }
  }

  isUserPenalizedInIncident(userId: string): boolean {
    if (this.penalizedUserIdsInIncident.has(userId)) return true;

    const reporterGroup = this.uniqueReporters.find((u) => u.id === userId);

    if (reporterGroup?.alerts?.some((a) => this.penalizedAlertIds.has(a.alertId))) return true;

    return false;
  }

  onSelectInfractionType(type: 'FALSA_ALARMA' | 'CONDUCTA_CHAT' | 'USO_INDEBIDO' | 'OTRO'): void {
    this.penaltyInfractionType = type;
  }

  onUseFrequentReason(text: string): void {
    this.penaltyTabReason = this.penaltyTabReason.trim()
      ? `${this.penaltyTabReason.trim()} ${text}.`
      : `${text}. `;
  }

  onLoadReporterPenaltyHistory(userId: string): void {
    this.isLoadingPenaltyHistory = true;

    this.userAdminService
      .listUserHistory(userId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (history) => {
          this.reporterPenaltyHistory = (history || []).sort(
            (a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()
          );

          for (const entry of history || []) {
            if (entry.alertaId) {
              this.penalizedAlertIds.add(entry.alertaId);
            }

            if (entry.incidenteId === this.selectedIncident?.id) {
              this.penalizedUserIdsInIncident.add(entry.userId);
            }
          }

          if (this.selectedPenaltyReporter) {
            if (!this.selectedPenaltyAlert) {
              this.selectedPenaltyAlert = this.selectedPenaltyReporter.alerts[0] || null;
            }
          }

          this.isLoadingPenaltyHistory = false;

          this.cdr.detectChanges();
        },

        error: (err) => {
          console.warn('No se pudo cargar historial de castigos:', err);

          this.reporterPenaltyHistory = [];

          this.isLoadingPenaltyHistory = false;

          this.cdr.detectChanges();
        }
      });
  }

  getCitizenPenalty(citizen: CitizenProfile | null): PenaltySystem | null {
    if (!citizen) return null;

    return this.penaltiesByReporterId[citizen.id] ?? citizen.penaltySystem ?? null;
  }

  getCitizenPenaltyLevel(citizen: CitizenProfile | null): number {
    const penaltySystem = this.getCitizenPenalty(citizen);

    if (!penaltySystem) return 0;

    if (penaltySystem.isPermanentlySuspended) return 3;

    if (this.isReporterTemporaryBlockActive(penaltySystem)) return 2;

    if ((penaltySystem.advertencias_acumuladas ?? 0) > 0) return 1;

    return 0;
  }

  getPenaltyLevelLabel(level: number): string {
    return getPenaltyLevelLabel(level);
  }

  canEscalateCitizenPenalty(reporter: GroupedReporter | null): boolean {
    if (!reporter?.reporter) return false;
    const currentLevel = this.getCitizenPenaltyLevel(reporter.reporter);
    if (currentLevel >= 3) return false;
    if (currentLevel === 2) {
      const penaltySystem = this.getCitizenPenalty(reporter.reporter);
      return !this.isReporterTemporaryBlockActive(penaltySystem);
    }
    return true;
  }

  getNextPenaltyLevelLabel(reporter: GroupedReporter | null): string {
    if (!reporter?.reporter) return 'Nivel 1 (Aviso / Advertencia)';
    const currentLevel = this.getCitizenPenaltyLevel(reporter.reporter);
    switch (currentLevel) {
      case 0:
        return 'Nivel 1 (Aviso / Advertencia)';
      case 1:
        return 'Nivel 2 (Bloqueo Temporal por 24 horas)';
      case 2:
        return 'Nivel 3 (Bloqueo Permanente)';
      default:
        return 'Suspensión Permanente';
    }
  }

  onApplyPenaltyFromTab(): void {
    const incidentId = this.selectedIncident?.id;

    const reporterGroup = this.selectedPenaltyReporter;

    const citizen = reporterGroup?.reporter;

    const reasonText = this.penaltyTabReason.trim();

    if (!reporterGroup || !citizen?.id || reasonText.length < 5 || this.isApplyingTabPenalty) {
      if (reasonText.length < 5) {
        this.civicToast.showInfo('El motivo debe tener al menos 5 caracteres.');
      }

      return;
    }

    const prefix =
      this.penaltyInfractionType === 'FALSA_ALARMA'
        ? '[FALSA ALARMA] '
        : this.penaltyInfractionType === 'CONDUCTA_CHAT'
          ? '[CONDUCTA CHAT] '
          : this.penaltyInfractionType === 'USO_INDEBIDO'
            ? '[USO INDEBIDO] '
            : '';

    const finalReason = prefix + reasonText;

    this.isApplyingTabPenalty = true;

    if (!this.canEscalateCitizenPenalty(reporterGroup)) {
      const currentLevel = this.getCitizenPenaltyLevel(citizen);
      if (currentLevel >= 3) {
        this.civicToast.showInfo('El ciudadano ya cuenta con una suspensión permanente.');
      } else if (currentLevel === 2) {
        this.civicToast.showInfo(
          'El ciudadano tiene un bloqueo temporal activo de 24 horas. No puede recibir más sanciones hasta que culmine el periodo.'
        );
      }
      this.isApplyingTabPenalty = false;
      return;
    }

    // Alerta de referencia para asociar al castigo en el incidente
    const alertRef = this.selectedPenaltyAlert || reporterGroup.alerts[0] || null;

    if (!alertRef?.alertId || !incidentId) {
      this.civicToast.showInfo(
        'No se encontró una alerta asociada al ciudadano en este incidente.'
      );
      this.isApplyingTabPenalty = false;
      return;
    }

    const req$ = this.userAdminService.penalizeAlert(incidentId, alertRef.alertId, finalReason);

    req$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (penalty) => {
        this.isApplyingTabPenalty = false;

        this.penaltiesByReporterId = {
          ...this.penaltiesByReporterId,

          [citizen.id]: toPenaltySystem(penalty)
        };

        this.penalizedUserIdsInIncident.add(citizen.id);

        if (alertRef?.alertId) {
          this.penalizedAlertIds.add(alertRef.alertId);
        }

        if (incidentId) {
          const citizenName =
            `${citizen.firstName || ''} ${citizen.lastName || ''}`.trim() ||
            `DNI ${citizen.dni || citizen.id}`;

          this.emergencyService
            .addLogbookNote(
              incidentId,

              'SANCION_ALERTANTE',

              `Sanción aplicada a alertante ${citizenName}: ${penalty.nivelEtiqueta}. Motivo: ${finalReason}`
            )
            .pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe({
              next: (updatedIncident) => {
                if (this.incidentBaseSelected && updatedIncident?.logEvents) {
                  this.incidentBaseSelected = {
                    ...this.incidentBaseSelected,

                    logEvents: updatedIncident.logEvents
                  };
                }
              },

              error: (e) => console.warn('No se pudo registrar sanción en bitácora:', e)
            });
        }

        this.civicToast.showSuccess(
          `Sanción aplicada a ${citizen.firstName || 'ciudadano'}: ${penalty.nivelEtiqueta}.`
        );

        this.penaltyTabReason = '';

        this.onLoadReporterPenaltyHistory(citizen.id);

        this.cdr.detectChanges();
      },

      error: (err: unknown) => {
        this.isApplyingTabPenalty = false;
        const errMsg = getErrorMessage(err, 'No se pudo aplicar la sanción.');
        this.civicToast.showError(errMsg);
        this.cdr.detectChanges();
      }
    });
  }

  private applyIncidentDetail(
    detail: IncidentWithEntities,

    listingIncident: IncidentWithEntities
  ): void {
    const fullIncident = this.convertToBaseIncident(detail);

    this.incidentBaseSelected = fullIncident;

    this.selectedIncident = {
      ...listingIncident,

      ...detail,

      responsibleEntities: detail.responsibleEntities?.length
        ? detail.responsibleEntities
        : listingIncident.responsibleEntities
    };

    this.activeTab = 'DETALLE';

    this.isHelpBannerVisible = true; // Reiniciar banner al abrir detalle

    if (fullIncident.location?.lat != null && fullIncident.location?.lng != null) {
      this.mapCenter = {
        lat: Number(fullIncident.location.lat),

        lng: Number(fullIncident.location.lng)
      };
    }

    this.isOpeningDetail = false;

    this.updateMarkers();

    this.cdr.detectChanges();

    this.emergencyService
      .getLinkedAlerts(listingIncident.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (alerts) => {
          this.linkedAlerts = alerts.map((a) => ({
            ...a,

            _formattedDate: this.formatDate(a.createdAt),

            _formattedTime: this.formatMessageTime(a.createdAt)
          }));

          this.enrichReporterPenalties(alerts);

          this.cdr.detectChanges();
        },

        error: (err: unknown) => console.error('Error cargando alertas vinculadas:', err)
      });
  }

  /** Castigar al emisor de una alerta falsa: operador y admins de entidad/municipalidad (ANALISTA solo lee). */

  get canPenalizeAlerts(): boolean {
    return this.authService.hasRole(
      ROLES.OPERADOR_ENTIDAD,

      ROLES.ENTIDAD_ADMIN,

      ROLES.MUNICIPALIDAD_ADMIN,

      ROLES.SUPER_ADMIN,

      'OPERADOR_ENTIDAD',

      'OPERADOR',

      'OPERADOR_LOGISTICO',

      'ENTIDAD_ADMIN',

      'ADMINISTRADOR_ENTIDAD',

      'MUNICIPALIDAD_ADMIN',

      'ADMINISTRADOR_MUNICIPALIDAD',

      'SUPER_ADMIN',

      'ADMINISTRADOR_GENERAL',

      'ADMIN'
    );
  }

  openedAlertPenaltyId: string | null = null;

  alertPenaltyReason = '';

  /** Error del castigo mostrado junto al motivo (enlazado por aria-describedby). */
  alertPenaltyError = '';

  isPenalizingAlert = false;

  /** Alertas castigadas en esta sesión (el backend igual rechaza repetir con 409). */

  readonly penalizedAlertIds = new Set<string>();

  onOpenAlertPenalty(alert: LinkedAlertDTO): void {
    this.openedAlertPenaltyId = alert.alertId;

    this.alertPenaltyReason = '';

    this.alertPenaltyError = '';
  }

  onCancelAlertPenalty(): void {
    this.openedAlertPenaltyId = null;

    this.alertPenaltyReason = '';

    this.alertPenaltyError = '';
  }

  onConfirmAlertPenalty(alert: LinkedAlertDTO): void {
    const incidentId = this.selectedIncident?.id;

    const reasonText = this.alertPenaltyReason.trim();

    if (!incidentId || !alert.reporter || !reasonText || this.isPenalizingAlert) return;

    this.isPenalizingAlert = true;

    this.alertPenaltyError = '';

    this.userAdminService
      .penalizeAlert(incidentId, alert.alertId, reasonText)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (penalty) => {
          this.penaltiesByReporterId = {
            ...this.penaltiesByReporterId,

            [alert.reporter!.id]: toPenaltySystem(penalty)
          };

          this.penalizedAlertIds.add(alert.alertId);

          if (alert.reporter?.id) {
            this.penalizedUserIdsInIncident.add(alert.reporter.id);
          }

          this.isPenalizingAlert = false;

          this.onCancelAlertPenalty();

          this.civicToast.showSuccess(`Castigo aplicado: ${penalty.nivelEtiqueta}.`);

          this.cdr.detectChanges();
        },

        error: (err: unknown) => {
          this.isPenalizingAlert = false;

          if (
            (err as { status?: number })?.status === 409 ||
            /ya fue castigada/i.test(String((err as Error)?.message))
          ) {
            this.penalizedAlertIds.add(alert.alertId);

            this.onCancelAlertPenalty();

            this.civicToast.showError(
              err instanceof Error ? err.message : 'No se pudo aplicar el castigo.'
            );
          } else {
            this.alertPenaltyError =
              err instanceof Error ? err.message : 'No se pudo aplicar el castigo.';
          }

          this.cdr.detectChanges();
        }
      });
  }

  getAlertReporterPenalty(alert: LinkedAlertDTO): PenaltySystem | null {
    const reporter = alert.reporter;

    if (!reporter) return null;

    return this.penaltiesByReporterId[reporter.id] ?? reporter.penaltySystem ?? null;
  }

  isReporterTemporaryBlockActive(penaltySystem: PenaltySystem | null): boolean {
    if (!penaltySystem?.fecha_fin_bloqueo_temporal) return false;

    return new Date(penaltySystem.fecha_fin_bloqueo_temporal) > new Date();
  }

  private enrichReporterPenalties(alerts: LinkedAlertDTO[]): void {
    const ids = [
      ...new Set(alerts.map((a) => a.reporter?.id).filter((id): id is string => Boolean(id)))
    ];

    if (ids.length === 0) return;

    this.userAdminService
      .listPenalties(ids)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (penaltiesMap) => {
          const enriched: Record<string, PenaltySystem> = {};

          penaltiesMap.forEach((penalty, id) => {
            enriched[id] = toPenaltySystem(penalty);
          });

          this.penaltiesByReporterId = { ...this.penaltiesByReporterId, ...enriched };

          this.cdr.detectChanges();
        },

        error: (err) => console.error('Error cargando castigos de alertantes:', err)
      });

    // Precargar historial de sanciones de los alertantes para reconocer alertas ya castigadas

    ids.forEach((userId) => {
      this.userAdminService
        .listUserHistory(userId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (history) => {
            for (const entry of history || []) {
              if (entry.alertaId) {
                this.penalizedAlertIds.add(entry.alertaId);
              }

              if (entry.incidenteId === this.selectedIncident?.id) {
                this.penalizedUserIdsInIncident.add(entry.userId);
              }
            }

            if (this.selectedPenaltyReporter && this.selectedPenaltyAlert) {
              if (!this.selectedPenaltyAlert) {
                this.selectedPenaltyAlert = this.selectedPenaltyReporter.alerts[0] || null;
              }
            }

            this.cdr.detectChanges();
          },

          error: (err) => console.warn('No se pudo precargar historial de sanciones:', err)
        });
    });
  }

  private convertToBaseIncident(detail: IncidentWithEntities): Incident {
    return {
      id: detail.id,

      trackingCode: detail.trackingCode,

      emergencyType: detail.emergencyType,

      location: detail.location ?? {},

      alertIds: detail.alertIds ?? [],

      responsibleEntityIds:
        detail.responsibleEntityIds ?? detail.responsibleEntities?.map((e) => e.id) ?? [],

      assignedUnits: detail.assignedUnits ?? [],

      severity: detail.severity,

      currentStatus: detail.currentStatus,

      createdAt: detail.createdAt,

      logEvents: detail.logEvents ?? detail.eventLog ?? detail.bitacoraEventos ?? [],

      consolidatedEvidence: detail.consolidatedEvidence ?? [],

      assignedOperator: detail.assignedOperator ?? null,

      parentIncidentId: detail.parentIncidentId ?? null,

      finalResolution: detail.finalResolution ?? null
    };
  }

  getAlertCode(alertId: string | undefined): string {
    if (!alertId) return 'S/C';

    const alert = this.linkedAlerts.find((a) => a.alertId === alertId);

    return (
      alert?.alertCode ||
      (this.selectedIncident?.trackingCode ? `${this.selectedIncident.trackingCode}` : 'ALR-S/C')
    );
  }

  onCloseDetail(): void {
    this.isExportMenuOpen = false;

    this.selectedIncident = null;

    this.incidentBaseSelected = null;

    this.activeTab = 'LOBBY';

    unlockPageScroll(this.document);

    this.refreshView();
  }

  onOpenChat(inc: IncidentWithEntities): void {
    this.incidentChat = inc;

    this.isChatOpen = true;
  }

  onCloseChat(): void {
    this.isChatOpen = false;

    this.incidentChat = null;
  }

  onActiveChatChanged(event: { incidentId: string | null; roomType: string | null }): void {
    this.notificationStore.setActiveIncidentChat(
      event.incidentId,
      event.roomType as Parameters<typeof this.notificationStore.setActiveIncidentChat>[1]
    );
  }

  canAccessIncident(inc: IncidentWithEntities | null): boolean {
    return this.incidentAccess.canAccessIncident(inc);
  }

  canOperateChat(inc: IncidentWithEntities | null): boolean {
    return this.incidentAccess.canOperateChat(inc, this.canAttend);
  }

  @HostListener('document:click')
  onDocumentClick(): void {
    this.isExportMenuOpen = false;

    this.isListExportMenuOpen = false;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.isCreateModalOpen) {
      this.onCloseCreateModal();
      return;
    }
    if (this.isChatOpen) {
      this.onCloseChat();
      return;
    }
    if (this.isTutorialOpen) {
      this.isTutorialOpen = false;
      this.cdr.markForCheck();
      return;
    }
    if (this.isHistoryOpen) {
      this.isHistoryOpen = false;
      this.cdr.markForCheck();
      return;
    }
    if (this.isExportMenuOpen) {
      this.isExportMenuOpen = false;
      this.cdr.markForCheck();
      return;
    }
    if (this.isListExportMenuOpen) {
      this.isListExportMenuOpen = false;
      this.cdr.markForCheck();
    }
  }

  isExportMenuOpen = false;

  onToggleExportMenu(): void {
    this.isExportMenuOpen = !this.isExportMenuOpen;
  }

  onCloseExportMenu(): void {
    this.isExportMenuOpen = false;
  }

  onExecuteExport(type: 'pdf' | 'excel'): void {
    this.isExportMenuOpen = false;

    if (type === 'pdf') {
      this.exportIncidentPdf();
    } else {
      this.exportIncidentExcel();
    }
  }

  private exportIncidentPdf(): void {
    if (this.selectedIncident)
      this.exportReport(() =>
        this.incidentPdf.generateIncidentPdf(this.selectedIncident!, this.entitiesMap)
      );
  }

  private exportIncidentExcel(): void {
    if (this.selectedIncident)
      this.exportReport(() =>
        this.incidentExcel.generateIncidentExcel(this.selectedIncident!, this.entitiesMap)
      );
  }

  isListExportMenuOpen = false;

  onToggleExportListingMenu(): void {
    this.isListExportMenuOpen = !this.isListExportMenuOpen;
  }

  onExecuteListingExport(type: 'pdf' | 'excel'): void {
    this.isListExportMenuOpen = false;

    if (type === 'pdf') {
      this.downloadListingPdf();
    } else {
      this.downloadListingExcel();
    }
  }

  downloadListingPdf(): void {
    if (!this.filteredIncidents.length) return;

    const filters = {
      search: this.lobbySearch,

      status:
        this.currentFilter === 'verificar'
          ? 'POR_VERIFICAR'
          : this.currentFilter === 'atencion'
            ? 'EN_ATENCION'
            : this.currentFilter === 'cerrado'
              ? 'CERRADO'
              : 'TODOS'
    };

    this.exportReport(() =>
      this.incidentPdf.generateIncidentListPdf(this.filteredIncidents, filters, this.entitiesMap)
    );
  }

  downloadListingExcel(): void {
    if (!this.filteredIncidents.length) return;

    const filters = {
      search: this.lobbySearch,

      status:
        this.currentFilter === 'verificar'
          ? 'POR_VERIFICAR'
          : this.currentFilter === 'atencion'
            ? 'EN_ATENCION'
            : this.currentFilter === 'cerrado'
              ? 'CERRADO'
              : 'TODOS'
    };

    this.exportReport(() =>
      this.incidentExcel.generateIncidentListExcel(
        this.filteredIncidents,
        filters,
        this.entitiesMap
      )
    );
  }

  private async exportReport(generate: () => Promise<void>): Promise<void> {
    if (this.isExportingReport) return;

    this.isExportingReport = true;

    try {
      await generate();
    } catch {
      this.civicToast.showError('No se pudo generar el reporte del incidente.');
    } finally {
      this.isExportingReport = false;

      this.cdr.markForCheck();
    }
  }

  loadAvailableResources(): void {
    const incidentId = this.selectedIncident?.id;
    if (incidentId) {
      this.emergencyService
        .getAvailableDispatchUnits(incidentId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (units) => {
            this.availableResources = (units || []).map((u) => {
              const hasCoords = u.originLocation?.lat != null && u.originLocation?.lng != null;
              return {
                id: u.resourceId,
                identificador: u.identifier,
                internalCode: u.identifier,
                nombre: u.name || u.identifier,
                tipoRecurso: u.resourceType || undefined,
                entidadId: u.entityId || undefined,
                estadoDisponibilidad: u.availabilityStatus || 'DISPONIBLE',
                ubicacionActual: hasCoords
                  ? { lat: Number(u.originLocation!.lat), lng: Number(u.originLocation!.lng) }
                  : undefined,
                metricasCache: {
                  distancia: u.distanceKm != null ? `${u.distanceKm.toFixed(1)} km` : 'Sin GPS',
                  eta: u.estimatedMinutes != null ? `~${u.estimatedMinutes} min` : 'Sin ETA'
                },
                etaSource: u.etaSource ?? null,
                distanceKm: u.distanceKm ?? null,
                estimatedMinutes: u.estimatedMinutes ?? null
              } as OperationalResource & {
                metricasCache?: { distancia: string; eta: string };
                etaSource?: string | null;
                distanceKm?: number | null;
                estimatedMinutes?: number | null;
              };
            });
            this.updateMarkers();
            this.cdr.detectChanges();
          },
          error: () => this.loadResourcesFallbackByEntity()
        });
      return;
    }
    this.loadResourcesFallbackByEntity();
  }

  private loadResourcesFallbackByEntity(): void {
    const token = this.authService.getToken();
    if (!token) return;
    try {
      const payload = JSON.parse(atob(token.split('.')[1]));
      const entityId = payload.eid;
      if (!entityId) return;
      this.operationalResourceService
        .getByEntity(entityId)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (resources) => {
            this.availableResources = resources
              .filter((r) => r.estadoDisponibilidad === 'DISPONIBLE')
              .map((r) => ({
                ...r,
                metricasCache: this.getMetrics(r)
              }));
            this.updateMarkers();
            this.cdr.detectChanges();
          },
          error: (err) => console.error('Error al cargar recursos operativos', err)
        });
    } catch (e) {
      console.error('Error decodificando token', e);
    }
  }

  // SERVICIOS DEL OPERADOR

  onTakeIncident(): void {
    if (!this.selectedIncident) return;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    this.isProcessingAction = true;

    this.emergencyService
      .takeIncident(this.selectedIncident.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updatedIncident) => {
          this.isProcessingAction = false;

          // Actualizamos el modelo base (Datos crudos de MongoDB)

          this.incidentBaseSelected = updatedIncident;

          // Fusion para la vista (Mantiene la info enriquecida como entidadesResponsables)

          this.selectedIncident = {
            ...this.selectedIncident,

            ...updatedIncident
          } as IncidentWithEntities;

          if (this.currentFilter === 'verificar') {
            this.currentFilter = 'atencion';
          }

          this.cdr.detectChanges(); // Repintamos

          this.onLoadIncidents(); // Recargamos el listado de fondo por si cambia el estado

          this.civicToast.showSuccess('Incidente asignado a tu despacho exitosamente.');
        },

        error: (err) => {
          console.error('Error al tomar incidente:', err);

          this.isProcessingAction = false;

          this.civicToast.showError(err.error?.message || 'No se pudo tomar el incidente.');
        }
      });
  }

  onVerifyIncident(): void {
    if (!this.selectedIncident) return;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    this.isVerifying = true; // Usamos el estado específico

    const incidentId = this.selectedIncident.id;

    this.emergencyService
      .takeIncident(incidentId)
      .pipe(
        concatMap(() => {
          return this.emergencyService.verifyIncident(incidentId, {
            newSeverity: this.selectedSeverity,

            status: 'EN_ATENCION'
          });
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe({
        next: (updatedIncident) => {
          this.isVerifying = false;

          // 1. Actualizamos el DTO de la vista (para que la UI de la modal reaccione)

          this.selectedIncident = {
            ...this.selectedIncident,

            ...updatedIncident,

            currentStatus: 'EN_ATENCION',

            severity: this.selectedSeverity
          } as IncidentWithEntities;

          // 2. Actualizamos el Modelo Base (Conservando sus evidencias y arreglos de IDs)

          if (this.incidentBaseSelected) {
            const updatedEvents = updatedIncident.logEvents?.length
              ? updatedIncident.logEvents
              : updatedIncident.eventLog?.length
                ? updatedIncident.eventLog
                : this.incidentBaseSelected.logEvents;

            this.incidentBaseSelected = {
              ...this.incidentBaseSelected,

              ...updatedIncident,

              logEvents: updatedEvents,

              currentStatus: 'EN_ATENCION',

              severity: this.selectedSeverity
            };
          }

          if (this.currentFilter === 'verificar') {
            this.currentFilter = 'atencion';
          }

          this.cdr.detectChanges();

          this.onLoadIncidents();

          this.civicToast.showSuccess('Incidente verificado y en atención operativa.');
        },

        error: (err) => {
          console.error('❌ Error en la cadena de Verificar y Atender:', err);

          this.isVerifying = false;

          this.cdr.detectChanges();

          this.civicToast.showError(
            err.error?.message || 'Error al verificar y atender el incidente.'
          );
        }
      });
  }

  onAddNoteManual(): void {
    if (!this.selectedIncident || !this.operatorNote.trim()) return;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    this.isProcessingAction = true;

    this.emergencyService
      .addLogbookNote(
        this.selectedIncident.id,

        'NOTA_OPERATIVA',

        this.operatorNote
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updatedIncident) => {
          this.isProcessingAction = false;

          // Actualizamos el modelo base (ESTO ES LO QUE HACE QUE APAREZCA LA NOTA EN PANTALLA)

          this.incidentBaseSelected = updatedIncident;

          // fusion para la vista

          this.selectedIncident = {
            ...this.selectedIncident,

            ...updatedIncident
          } as IncidentWithEntities;

          // Limpiamos la caja de texto

          this.operatorNote = '';

          this.cdr.detectChanges(); // Forzamos a repintar la bitácora

          this.onLoadIncidents();

          this.civicToast.showSuccess('Nota registrada en la bitácora.');
        },

        error: (err) => {
          console.error('Error al agregar nota:', err);

          this.isProcessingAction = false;

          this.civicToast.showError(
            err.error?.message || 'No se pudo registrar la nota en la bitácora.'
          );
        }
      });
  }

  onCloseIncident(): void {
    if (!this.selectedIncident || !this.closureResolution.trim()) return;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    if (!confirm('¿Estás seguro de cerrar esta incidencia? Esta acción no se puede deshacer.'))
      return;

    this.isProcessingAction = true;

    this.emergencyService
      .closeIncident(this.selectedIncident.id, this.closureResolution)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updatedIncident: Incident | null) => {
          this.isProcessingAction = false;

          this.closureResolution = '';

          // Actualizamos el modelo base si el backend devuelve el incidente actualizado

          if (updatedIncident) {
            this.incidentBaseSelected = updatedIncident;

            this.selectedIncident = {
              ...this.selectedIncident,

              ...updatedIncident
            } as IncidentWithEntities;
          } else {
            // Si el backend no devuelve body, actualizamos el estado localmente

            this.selectedIncident = {
              ...this.selectedIncident!,

              currentStatus: 'CERRADO' as IncidentStatus
            } as IncidentWithEntities;
          }

          this.cdr.detectChanges();

          this.onLoadIncidents();

          this.civicToast.showSuccess('Incidencia cerrada correctamente.');
        },

        error: (err) => {
          this.isProcessingAction = false;

          console.error('Error al cerrar incidencia:', err);

          this.civicToast.showError(
            err.error?.message || 'Error al intentar cerrar la incidencia.'
          );
        }
      });
  }

  onReopenIncident(): void {
    if (!this.selectedIncident || !this.reopeningReason.trim()) return;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    if (
      !confirm(
        '¿Está seguro de reaperturar este incidente cerrado? Esta acción quedará registrada bajo su usuario para auditoría.'
      )
    ) {
      return;
    }

    this.isProcessingAction = true;

    this.emergencyService
      .reopenIncident(this.selectedIncident.id, {
        reason: this.reopeningReason
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updatedIncident) => {
          this.isProcessingAction = false;

          this.reopeningReason = ''; // Limpiamos el formulario

          // Actualizamos los modelos locales para reflejar la UI inmediatamente

          this.incidentBaseSelected = updatedIncident;

          this.selectedIncident = {
            ...this.selectedIncident,

            ...updatedIncident,

            currentStatus: updatedIncident.currentStatus
          } as IncidentWithEntities & Incident;

          this.cdr.detectChanges();

          this.onLoadIncidents(); // Refresca la tabla general

          this.civicToast.showSuccess(
            'Incidente reaperturado exitosamente. Alertas vinculadas pasaron a estado ACTIVA.'
          );
        },

        error: (err) => {
          this.isProcessingAction = false;

          console.error('Error al reaperturar incidente:', err);

          this.civicToast.showError(
            err.error?.message || 'Error al intentar reaperturar el incidente.'
          );
        }
      });
  }

  // DRAG AND DROP

  onDragStart(event: DragEvent, resourceId: string) {
    this.isDragging = true;

    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', resourceId);

      event.dataTransfer.effectAllowed = 'move';
    }
  }

  onDragEnd() {
    this.isDragging = false; // Desactivamos si suelta fuera
  }

  // Se ejecuta mientras el mouse esta sobre la zona de soltado (el mapa)

  onDragOver(event: DragEvent) {
    // Es OBLIGATORIO prevenir el comportamiento por defecto para permitir el "drop"

    event.preventDefault();

    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
  }

  // Se ejecuta cuando soltamos el recurso en el mapa

  onDrop(event: DragEvent) {
    event.preventDefault();

    this.isDragging = false;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    const resourceId = event.dataTransfer?.getData('text/plain');

    if (resourceId && this.selectedIncident) {
      const selectedResource = this.availableResources.find((r) => r.id === resourceId);

      if (selectedResource) {
        console.log(
          `Unidad ${selectedResource.identificador} soltada en el mapa. Iniciando despacho...`
        );

        this.onExecutePhysicalDispatch(selectedResource);
      }
    }
  }

  // DESPACHO DE UNIDADES

  onExecutePhysicalDispatch(resource: OperationalResource) {
    if (!this.selectedIncident) return;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    this.isProcessingAction = true;

    this.emergencyService
      .dispatchUnit(this.selectedIncident.id, resource.id!)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updatedIncident) => {
          this.isProcessingAction = false;

          // Actualizamos el modelo base (incluye unidadesAsignadas)

          this.incidentBaseSelected = updatedIncident;

          // Fusion para la vista

          this.selectedIncident = {
            ...this.selectedIncident,

            ...updatedIncident
          } as IncidentWithEntities;

          // Sacamos la unidad de la lista "Disponible"

          this.availableResources = this.availableResources.filter((r) => r.id !== resource.id);

          // Logica visual del Mapa

          if (
            resource.ubicacionActual &&
            resource.ubicacionActual['lat'] &&
            this.selectedIncident?.location
          ) {
            const origin = {
              lat: Number(resource.ubicacionActual['lat']),
              lng: Number(resource.ubicacionActual['lng'])
            };

            const destination = {
              lat: Number(this.selectedIncident.location['lat']),
              lng: Number(this.selectedIncident.location['lng'])
            };

            this.traceRoute(origin, destination);

            this.resourcesInMap.push({
              id: resource.id ?? resource.identificador ?? '',
              position: origin,
              identifier: resource.identificador ?? resource.internalCode ?? ''
            });
          }

          this.cdr.detectChanges();

          this.civicToast.showSuccess(
            `Unidad ${resource.identificador || resource.internalCode} despachada con éxito.`
          );
        },

        error: (err) => {
          this.isProcessingAction = false;

          console.error('Error al despachar:', err);

          const errMsg = err.error?.message || 'Error al intentar despachar la unidad.';

          this.civicToast.showError(errMsg);
        }
      });
  }

  onChangeTacticalStatus(unitId: string, newStatus: string): void {
    if (!this.selectedIncident) return;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    this.isProcessingAction = true;

    this.emergencyService
      .updateTacticalStatus(this.selectedIncident.id, unitId, newStatus)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updatedIncident) => {
          this.isProcessingAction = false;

          this.incidentBaseSelected = updatedIncident;

          this.selectedIncident = {
            ...this.selectedIncident,

            ...updatedIncident
          } as IncidentWithEntities;

          this.cdr.detectChanges();

          this.civicToast.showSuccess('Estado táctico de la unidad actualizado.');
        },

        error: (err) => {
          this.isProcessingAction = false;

          console.error('Error al cambiar estado táctico:', err);

          const errMsg = err.error?.message || 'Error al actualizar el estado de la unidad.';

          this.civicToast.showError(errMsg);
        }
      });
  }

  // Se usa actualizarListasDerivadas() en su lugar

  onCancelDispatch(unitId: string): void {
    if (!this.incidentBaseSelected || !this.selectedIncident) return;

    if (!this.canOperateIncident(this.selectedIncident)) {
      this.civicToast.showInfo(
        'Usted no pertenece a la entidad o municipalidad correspondiente para operar sobre este incidente (Modo Supervisión).'
      );

      return;
    }

    if (!confirm('Â¿EstÃ¡s seguro de cancelar este despacho y liberar la unidad?')) return;

    this.isProcessingAction = true;

    this.emergencyService
      .cancelDispatch(this.selectedIncident.id, unitId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updatedIncident) => {
          this.isProcessingAction = false;

          // Actualizamos el modelo base (el que tiene la bitacora y los IDs puros)

          this.incidentBaseSelected = updatedIncident;

          // Opcional si el estado o gravedad cambia, lo reflejamos en el modelo de la vista

          this.selectedIncident = {
            ...this.selectedIncident,

            currentStatus: updatedIncident.currentStatus,

            severity: updatedIncident.severity
          } as IncidentWithEntities;

          // Limpiamos las rutas del mapa al cancelar

          this.dispatchRoutes = [];

          this.resourcesInMap = this.resourcesInMap.filter((r) => r.id !== unitId);

          this.cdr.detectChanges(); // Forzamos repintado

          if (this.activeTab === 'DESPACHO') {
            this.loadAvailableResources();
          }

          this.civicToast.showSuccess('Despacho cancelado y unidad liberada.');
        },

        error: (err) => {
          this.isProcessingAction = false;

          console.error('Error al cancelar despacho:', err);

          this.civicToast.showError(err.error?.message || 'Hubo un error al cancelar el despacho.');
        }
      });
  }

  incidentMarkerData: Record<string, unknown> | null = null;

  resourceMarkersData: Record<string, unknown>[] = [];

  private updateMarkers() {
    // Incidente

    if (this.selectedIncident?.location?.lat && this.selectedIncident?.location?.lng) {
      this.incidentMarkerData = {
        position: {
          lat: Number(this.selectedIncident.location.lat),

          lng: Number(this.selectedIncident.location.lng)
        },

        title: this.selectedIncident.trackingCode,

        options: {}
      };
    } else {
      this.incidentMarkerData = null;
    }

    // Recursos

    this.resourceMarkersData = this.availableResources

      .filter(
        (resource) =>
          resource.ubicacionActual &&
          resource.ubicacionActual['lat'] &&
          resource.ubicacionActual['lng']
      )

      .map((resource) => ({
        id: resource.id,

        identifier: resource.identificador,

        position: {
          lat: Number(resource.ubicacionActual!['lat']),

          lng: Number(resource.ubicacionActual!['lng'])
        },

        options: {
          label: {
            text: resource.identificador,

            className: 'bg-white text-xs font-bold px-1 rounded shadow border border-gray-300'
          },

          icon: 'assets/icons/unidad-disponible.png'
        }
      }));
  }

  // metodo para centrar el mapa cuando seleccionas una emergencia de la lista

  private focusIncident(incident: IncidentWithEntities): void {
    this.selectedIncident = incident;

    this.activeTab = 'DETALLE';

    console.log(' Intentando centrar mapa en incidente:', incident.trackingCode);

    console.log(' Datos crudos de ubicaciÃ³n:', incident.location);

    if (incident.location?.lat && incident.location?.lng) {
      this.mapCenter = {
        lat: Number(incident.location.lat),

        lng: Number(incident.location.lng)
      };

      this.mapZoom = 15;

      console.log(' Mapa centrado exitosamente en:', this.mapCenter);
    } else {
      console.warn(' Faltan coordenadas. El mapa no se centrara.');
    }

    // Aqui ejecutamos la logica que ya tenemos para cargar chats, bitacora, etc.(en stand by por la pestaña escalamiento)
  }

  enrichEntityNames(): void {
    if (!this.incidents().length || !this.entitiesMap.size) return;

    for (const inc of this.incidents()) {
      if (inc.responsibleEntities?.length) {
        for (const re of inc.responsibleEntities) {
          if (!re.businessName && re.id && this.entitiesMap.has(re.id)) {
            re.businessName = this.entitiesMap.get(re.id) ?? '';
          }
        }
      }
    }
  }

  loadEntitiesForReferral(): void {
    if (this.availableEntityList.length > 0) return;

    this.entityService
      .listEntities()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (entities) => {
          console.log('ENTIDADES RECIBIDAS DEL BACKEND:', entities);

          this.availableEntityList = entities.map(toEntityDetail);

          entities.forEach((e) => {
            const name = e.businessName || e.razonSocial;

            if (e.id && name) {
              this.entitiesMap.set(e.id, name);
            }
          });

          this.enrichEntityNames();
        },

        error: (err) => {
          console.error('Error al cargar la lista de entidades:', err);
        }
      });
  }

  onSuccessfulEscalation(action?: string) {
    if (action === 'TRANSFERIR') {
      this.onCloseDetail();

      this.onLoadIncidents();

      return;
    }

    this.onLoadIncidents(); // Refresca la tabla general

    if (this.selectedIncident) {
      this.focusIncident(this.selectedIncident);
    }
  }

  formatMessageTime(dateIso: string): string {
    if (!dateIso) return '';

    const d = new Date(dateIso);

    return d.toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' });
  }

  /** Devuelve la etiqueta legible para un tipo de emergencia. */

  getTypeLabel(type: EmergencyType): string {
    return getEmergencyTypeLabel(type);
  }

  getTypeIcon(type: EmergencyType): string {
    return getEmergencyTypeIcon(type);
  }

  getStatusLabel(status: IncidentStatus): string {
    return this.incidentStatuses.find((e) => e.value === status)?.label ?? status;
  }

  // CALCULOS GEOGRAFICOS FRONTEND

  getMetrics(resource: OperationalResource): { distancia: string; eta: string } {
    const incidentLocation = this.selectedIncident?.location;

    const resourceLocation = resource.ubicacionActual;

    // Validacion el incidente usa latitud/longitud, el recurso usa lat/lng

    if (!incidentLocation?.['lat'] || !resourceLocation?.['lat']) {
      return { distancia: '--', eta: '--' };
    }

    const lat1 = Number(incidentLocation['lat']);

    const lon1 = Number(incidentLocation['lng']);

    const lat2 = Number(resourceLocation['lat']);

    const lon2 = Number(resourceLocation['lng']);

    // Formula de Haversine

    const EARTH_RADIUS_KM = 6371; // Radio de la Tierra en km

    const dLat = ((lat2 - lat1) * Math.PI) / 180;

    const dLon = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos((lat1 * Math.PI) / 180) *
        Math.cos((lat2 * Math.PI) / 180) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2);

    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    const distance = EARTH_RADIUS_KM * c;

    // ETA: 50km/h + 2 min margen

    const eta = Math.round((distance / 50) * 60) + 2;

    return {
      distancia: distance.toFixed(1) + ' km',

      eta: eta + ' min'
    };
  }

  // --- Formatters CSS y Textos ---

  getVisualSeverityLabel(inc: Pick<Incident, 'currentStatus' | 'severity'>): string {
    if (inc.currentStatus === 'VERIFICACION_PENDIENTE') return 'Pendiente';

    return inc.severity;
  }

  getVisualSeverityClassName(inc: Pick<Incident, 'currentStatus' | 'severity'>): string {
    if (inc.currentStatus === 'VERIFICACION_PENDIENTE')
      return 'bg-amber-50 text-amber-700 border-amber-300 border-dashed';

    return this.getSeverityClassName(inc.severity);
  }

  getSeverityClassName(severity: string): string {
    switch (severity) {
      case 'ALTA':
        return 'bg-red-50 text-red-700 border-red-200';

      case 'MEDIA':
        return 'bg-amber-50 text-amber-700 border-amber-200';

      case 'BAJA':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';

      default:
        return 'bg-gray-100 text-gray-600 border-gray-200';
    }
  }

  getStatusClassName(status: string): string {
    switch (status) {
      case 'NUEVO':
        return 'bg-blue-50 text-blue-700 border-blue-200';

      case 'EN_ATENCION':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';

      case 'VERIFICACION_PENDIENTE':
        return 'bg-amber-50 text-amber-700 border-amber-200';

      case 'CERRADO':
      case 'ELIMINADO':
      case 'RESUELTO':
        return 'bg-gray-100 text-gray-600 border-gray-200';

      default:
        return 'bg-gray-100 text-gray-600 border-gray-200';
    }
  }

  /** Texto alternativo propio de cada evidencia: su descripción o, si no tiene, su alerta y su fecha. */
  getEvidenceAlt(evidence: Evidence): string {
    if (evidence.description?.trim()) return evidence.description.trim();
    return [
      'Foto de evidencia',
      evidence._alertCode && `de la alerta ${evidence._alertCode}`,
      evidence._formattedDate
    ]
      .filter(Boolean)
      .join(', ');
  }

  formatDate(date?: string | null): string {
    if (!date) return '—';

    const d = new Date(date);

    if (isNaN(d.getTime())) return '—';

    return d.toLocaleString('es-PE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',

      hour: '2-digit',
      minute: '2-digit'
    });
  }

  /** Conteo por estado para los tiles del header. */

  countByStatus(status: IncidentStatus): number {
    return this.incidents().filter((i) => i.currentStatus === status).length;
  }

  getActiveTotal(): number {
    return this.incidents().filter(
      (i) => i.currentStatus === 'NUEVO' || i.currentStatus === 'EN_ATENCION'
    ).length;
  }

  private refreshView(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      /* noop si ya destruido */
    }
  }

  // Se usa actualizarListasDerivadas() en su lugar

  getLogbookData(action: string): IconData {
    if (!action) return { icon: 'push_pin', color: 'text-gray-600' };

    if (action.includes('DESPACHO')) return { icon: 'airport_shuttle', color: 'text-rose-400' };

    if (action.includes('NOTA')) return { icon: 'note_alt', color: 'text-amber-400' };

    if (action.includes('DERIVA')) return { icon: 'move_up', color: 'text-purple-400' };

    if (action.includes('INCIDENTE_CREADO'))
      return { icon: 'add_alert', color: 'text-emerald-400' };

    if (action.includes('ESTADO') || action.includes('VERIFICACION'))
      return { icon: 'fact_check', color: 'text-sky-400' };

    if (action.includes('EVIDENCIA_MULTIMEDIA') || action.includes('EVIDENCIA')) {
      return { icon: 'perm_media', color: 'text-indigo-400' };
    }

    if (action.includes('ALERTA_VINCULADA') || action.includes('VINCULADA')) {
      return { icon: 'add_link', color: 'text-fuchsia-400' };
    }

    if (action.includes('TRIAGE')) {
      return { icon: 'assignment_turned_in', color: 'text-teal-400' };
    }

    return { icon: 'push_pin', color: 'text-gray-600' };
  }

  // --- trackBy functions para evitar re-creación de DOM ---

  trackByResourceId(_: number, item: OperationalResource): string {
    return item.id ?? item.identificador ?? '';
  }

  trackByAlertId(_: number, item: LinkedAlertDTO): string {
    return item.alertId;
  }

  trackByIndex(index: number): number {
    return index;
  }

  trackByLogbookDate(_: number, item: { fecha?: string; timestamp?: string }): string {
    return item.fecha ?? item.timestamp ?? '';
  }

  trackByEvidenceId(_: number, item: { id?: string; contenido?: string }): string {
    return item.id ?? item.contenido ?? '';
  }

  trackByUnitId(_: number, item: { id: string }): string {
    return item.id;
  }

  onShowLobbyTutorial(): void {
    this.activeTab = 'LOBBY';
    this.onToggleTutorial();
  }

  onDispatchResource(event: Event, resource: OperationalResource): void {
    event.stopPropagation();
    this.onExecutePhysicalDispatch(resource);
  }

  onSelectPenaltyAlert(alert: LinkedAlertDTO): void {
    this.selectedPenaltyAlert = alert;
  }

  onSelectBlockHours(hours: number): void {
    this.penaltyTemporaryBlockHours = hours;
  }
}
