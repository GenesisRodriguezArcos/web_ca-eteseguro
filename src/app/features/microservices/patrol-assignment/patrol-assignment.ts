import { CommonModule, DOCUMENT } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  NgZone,
  OnInit,
  OnDestroy,
  inject,
  ChangeDetectionStrategy,
  DestroyRef
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpErrorResponse } from '@angular/common/http';
import { catchError, forkJoin, map, of, Subscription } from 'rxjs';
import { ReportBrandingService } from '../../../core/reports/template/report-branding';
import { SubassignmentExcelService } from '../../../core/reports/subassignment/subassignment-excel';
import { SubassignmentPdfService } from '../../../core/reports/subassignment/subassignment-pdf';
import {
  SubassignmentReportRow,
  SubassignmentReportFilters
} from '../../../core/reports/subassignment/subassignment-report';
import {
  OsmMapComponent,
  GeoPoint,
  MapMarker,
  MapLine
} from '../../../shared/components/osm-map/osm-map';

import { AuthService } from '../../../core/auth/auth.service';
import { Subassignment, NearbySubassignment } from '../../../core/models/subassignment';
import { PatrolGeometryService } from '../../../core/services/patrol-geometry.service';
import { Entity } from '../../../core/models/entity';
import { OperationalResource } from '../../../core/models/operational-resource';
import { LocationHistory } from '../../../core/models/location-history';

import { SubassignmentService } from '../../../core/services/subassignment';
import { EntityService } from '../../../core/services/entity';
import { OperationalResourceService } from '../../../core/services/operational-resource';
import { TrackingService } from '../../../core/services/tracking.service';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { GeoPatrolMapComponent } from './geo-patrol-map/geo-patrol-map';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

type ModalMode = 'create' | 'view' | 'edit' | 'created';
type StatusFilter = 'TODOS' | 'ACTIVA' | 'FINALIZADA' | 'CANCELADA';
type ViewTab = 'list' | 'map';
type FormField = 'resourceId' | 'targetEntityId' | 'shift' | 'startDate' | 'endDate' | 'assignedBy';

const SHIFTS = ['T_DIA', 'T_TARDE', 'T_NOCHE'] as const;
const REGEX_ASSIGNED_BY = /^[A-Za-záéíóúÁÉÍÓÚñÑ0-9][A-Za-záéíóúÁÉÍÓÚñÑ0-9\s\-_]{1,99}$/;

interface SubassignmentForm {
  resourceId: string;
  targetEntityId: string;
  shift: string;
  startDate: string;
  endDate: string;
  assignedBy: string;
  notes: string;
  status: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-patrol-assignment',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [DialogDirective, CommonModule, FormsModule, GeoPatrolMapComponent, OsmMapComponent],
  templateUrl: './patrol-assignment.html',
  styleUrl: './patrol-assignment.scss'
})
export class PatrolAssignmentPageComponent implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly patrolGeometry = inject(PatrolGeometryService);
  mapMyPosition: GeoPoint | null = null;
  isSearchingNearbyPatrols = false;
  hasNearbyPatrolResults = false;
  nearbyPatrolResults: NearbySubassignment[] = [];
  subassignments: Subassignment[] = [];
  filteredSubassignments: Subassignment[] = [];

  resources: OperationalResource[] = [];
  entities: Entity[] = [];

  isLoading = false;
  isSaving = false;
  loadError: string | null = null;

  search = '';
  activeFilter: StatusFilter = 'TODOS';

  /** Vista activa: tabla de lista o mapa de patrulleros */
  activeView: ViewTab = 'list';

  isModalOpen = false;
  modalMode: ModalMode = 'create';

  selected: Subassignment | null = null;
  /** Subasignación recién creada — usada en el modo 'creado' para mostrar el enlace de tracking */
  newSubassignment: Subassignment | null = null;
  form!: SubassignmentForm;
  errors: Partial<Record<FormField, string>> = {};

  toast: { message: string; type: 'success' | 'error' | 'info' } | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  // ── Tracking en tiempo real ──────────────────────────────────────────────

  /** Historial de posiciones de la subasignación actualmente vista */
  trackingHistory: LocationHistory[] = [];

  /** Posición más reciente recibida (historial[0] o push SSE) */
  trackingLatest: LocationHistory | null = null;

  /** Estado de carga inicial del historial */
  isLoadingTracking = false;

  /** Suscripción al polling de tracking */
  private trackingPoll$: Subscription | null = null;

  /** ID de la subasignación cuyo stream está activo */
  private trackingActiveId: string | null = null;

  // ── Computed: mapa de tracking ───────────────────────────────────────────

  get trackingMapCenter(): GeoPoint {
    if (this.trackingLatest) {
      return { lat: this.trackingLatest.lat, lng: this.trackingLatest.lng };
    }
    return { lat: -13.0767, lng: -76.3896 };
  }

  readonly trackingMapZoom = 15;

  get trackingMarkers(): MapMarker[] {
    return this.trackingLatest
      ? [
          {
            lat: this.trackingLatest.lat,
            lng: this.trackingLatest.lng,
            isPoint: true,
            color: '#4f46e5',
            title: 'Posición actual'
          }
        ]
      : [];
  }

  get trackingPolylinePath(): GeoPoint[] {
    return [...this.trackingHistory].reverse().map((p) => ({ lat: p.lat, lng: p.lng }));
  }

  get trackingLines(): MapLine[] {
    return [{ points: this.trackingPolylinePath, color: '#6366f1', thickness: 3 }];
  }

  /**
   * Badge de actividad: verde <1 min, amarillo 1-5 min, rojo >5 min o sin datos
   */
  get trackingActivityColor(): 'green' | 'yellow' | 'red' {
    if (!this.trackingLatest) return 'red';
    const diffMs = Date.now() - new Date(this.trackingLatest.recordedAt).getTime();
    const diffMin = diffMs / 60_000;
    if (diffMin < 1) return 'green';
    if (diffMin < 5) return 'yellow';
    return 'red';
  }

  get trackingActivityLabel(): string {
    switch (this.trackingActivityColor) {
      case 'green':
        return 'Activo';
      case 'yellow':
        return 'Inactivo reciente';
      case 'red':
        return this.trackingLatest ? 'Inactivo' : 'Sin datos';
    }
  }

  readonly shifts = SHIFTS;

  private readonly authService = inject(AuthService);
  private readonly civicToast = inject(CivicToastService);
  private readonly trackingService = inject(TrackingService);
  private readonly branding = inject(ReportBrandingService);
  private readonly subassignmentPdf = inject(SubassignmentPdfService);
  private readonly subassignmentExcel = inject(SubassignmentExcelService);

  readonly isAdmin = this.authService.isAdmin();

  private readonly _doc = inject(DOCUMENT);

  /**
   * Devuelve el base-href configurado en el <base> del HTML.
   * En local es '/' y en producción es '/web-seguro-app/'.
   * Se usa para construir las URLs de tracking correctamente en ambos entornos.
   */
  private get baseHref(): string {
    const base = this._doc.querySelector('base')?.getAttribute('href') ?? '/';
    // Asegurar que termina en / y no empieza con //
    return base.endsWith('/') ? base : base + '/';
  }

  /** Construye la URL pública de tracking para una subasignación */
  private buildTrackingUrl(id: string): string {
    const base = this.baseHref.replace(/\/$/, ''); // quitar trailing slash
    return `${window.location.origin}${base}/tracking/${id}`;
  }

  minimumDateIso = this.getMinimumDate();
  private _minimumDateTimer: ReturnType<typeof setInterval> | null = null;

  private getMinimumDate(): string {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
  }

  get currentEntityId(): string | null {
    return this.authService.getEntityId();
  }
  get isEntityScoped(): boolean {
    return !this.authService.isAdmin() && !!this.authService.getEntityId();
  }
  get canCreate(): boolean {
    return this.isAdmin || this.authService.isEntityAdmin();
  }

  /** URL de tracking para la subasignación recién creada */
  get newTrackingUrl(): string {
    if (!this.newSubassignment?.id) return '';
    return this.buildTrackingUrl(this.newSubassignment.id);
  }

  /** Solo subasignaciones ACTIVAS con GPS para el mapa */
  get subassignmentsForMap(): Subassignment[] {
    return this.subassignments.filter((s) => s.status === 'ACTIVA');
  }

  /** Recursos disponibles para nueva subasignación (sin subasignación ACTIVA) */
  get availableResourcesForAssign(): OperationalResource[] {
    const busyIds = new Set(
      this.subassignments
        .filter((s) => s.status === 'ACTIVA')
        .map((s) => this.normalizeId(s.resourceId))
    );
    return this.resources.filter((r) => !busyIds.has(this.normalizeId(r.id)));
  }

  /** Cuántas subasignaciones activas tienen GPS registrado */
  get withGpsCount(): number {
    return this.subassignments.filter(
      (s) => s.status === 'ACTIVA' && s.latitude != null && s.longitude != null
    ).length;
  }

  private readonly subassignmentService = inject(SubassignmentService);
  private readonly resourceService = inject(OperationalResourceService);
  private readonly entityService = inject(EntityService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);

  ngOnInit(): void {
    this.form = this.createFormEmpty();
    this.onLoadData();
    this._minimumDateTimer = setInterval(() => {
      this.minimumDateIso = this.getMinimumDate();
    }, 60_000);
  }

  ngOnDestroy(): void {
    if (this._minimumDateTimer) clearInterval(this._minimumDateTimer);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.stopTrackingStream();
  }

  private refreshView(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      /* destruido */
    }
  }

  // ── Vista tabs ───────────────────────────────────────────────────────────

  onChangeView(v: ViewTab): void {
    this.activeView = v;
  }

  // ── Carga ────────────────────────────────────────────────────────────────

  onLoadData(): void {
    this.isLoading = true;
    this.loadError = null;
    this.refreshView();

    const entityId = this.currentEntityId;
    const isEntityScoped = !this.isAdmin && this.isEntityScoped && !!entityId;

    const handleErr =
      <T>(label: string) =>
      (err: unknown) => {
        const status = err instanceof HttpErrorResponse ? err.status : 0;
        const msg =
          err instanceof HttpErrorResponse
            ? (err.error?.message ?? err.error?.error ?? err.message ?? `Error ${err.status}`)
            : 'Error desconocido';
        console.error(`[Patrullaje] ${label} falló (${status}):`, msg, err);
        return of([] as T[]);
      };

    const subs$ = isEntityScoped
      ? this.subassignmentService
          .getByDestinationEntity(entityId!)
          .pipe(catchError(handleErr<Subassignment>('subasignaciones/entidad')))
      : this.subassignmentService
          .listSubassignments()
          .pipe(catchError(handleErr<Subassignment>('subasignaciones/listar')));

    const resources$ = isEntityScoped
      ? this.resourceService
          .getByEntity(entityId!)
          .pipe(catchError(handleErr<OperationalResource>('recursos/entidad')))
      : this.resourceService
          .listResources()
          .pipe(catchError(handleErr<OperationalResource>('recursos/listar')));

    const entities$ = isEntityScoped
      ? this.entityService.getById(entityId!).pipe(
          map((e: Entity) => [e] as Entity[]),
          catchError(handleErr<Entity>('entidad/id'))
        )
      : this.entityService.listEntities().pipe(catchError(handleErr<Entity>('entidades/listar')));

    forkJoin({ subs: subs$, resources: resources$, entities: entities$ })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ subs, resources, entities }) => {
          this.ngZone.run(() => {
            this.subassignments = subs || [];
            this.resources = resources || [];
            this.entities = Array.isArray(entities)
              ? entities
              : entities
                ? [entities as Entity]
                : [];
            this.onApplyFilters();
            this.isLoading = false;
            this.refreshView();
          });
        },
        error: (err) => {
          this.ngZone.run(() => {
            const status = err instanceof HttpErrorResponse ? err.status : 0;
            this.loadError =
              status === 401
                ? 'Sin autorización (401). Tu sesión puede haber expirado — intenta cerrar sesión y volver a entrar.'
                : `Error al cargar los datos (${status || 'red'}).`;
            this.subassignments = [];
            this.filteredSubassignments = [];
            this.isLoading = false;
            this.refreshView();
          });
        }
      });
  }

  // ── Formulario ───────────────────────────────────────────────────────────

  createFormEmpty(): SubassignmentForm {
    return {
      resourceId: '',
      targetEntityId: this.currentEntityId || '',
      shift: '',
      startDate: '',
      endDate: '',
      assignedBy: '',
      notes: '',
      status: 'ACTIVA'
    };
  }

  normalizeToForm(s: Subassignment): SubassignmentForm {
    return {
      resourceId: this.normalizeId(s.resourceId),
      targetEntityId: this.normalizeId(s.targetEntityId),
      shift: s.shift || '',
      startDate: this.convertIsoToDatetimeLocal(s.startDate),
      endDate: this.convertIsoToDatetimeLocal(s.endDate),
      assignedBy: s.assignedBy || '',
      notes: s.notes || '',
      status: s.status || 'ACTIVA'
    };
  }

  preparePayload(): Subassignment {
    return {
      resourceId: this.form.resourceId.trim(),
      targetEntityId: this.form.targetEntityId.trim(),
      shift: this.form.shift,
      startDate: this.convertDatetimeLocalToIso(this.form.startDate),
      endDate: this.convertDatetimeLocalToIso(this.form.endDate),
      assignedBy: this.form.assignedBy.trim(),
      notes: this.form.notes?.trim() || null,
      status: this.form.status || 'ACTIVA'
    };
  }

  // ── Filtros ──────────────────────────────────────────────────────────────

  onApplyFilters(): void {
    const text = this.search.trim().toLowerCase();
    this.filteredSubassignments = this.subassignments.filter((s) => {
      const isStatusMatch = this.activeFilter === 'TODOS' || s.status === this.activeFilter;
      const resourceId = this.normalizeId(s.resourceId);
      const entityId = this.normalizeId(s.targetEntityId);
      const assignedBy = (s.assignedBy ?? '').toLowerCase();
      const content = [
        s.id,
        resourceId,
        entityId,
        s.shift,
        assignedBy,
        s.status,
        this.getResourceIdentifier(resourceId),
        this.getEntityBusinessName(entityId)
      ]
        .join(' ')
        .toLowerCase();
      return isStatusMatch && (!text || content.includes(text));
    });
  }

  onSelectFilter(filter: StatusFilter): void {
    this.activeFilter = filter;
    this.onApplyFilters();
  }

  countByStatus(status: string): number {
    return this.subassignments.filter((s) => s.status === status).length;
  }

  // ── Modal ────────────────────────────────────────────────────────────────

  onOpenCreate(): void {
    if (!this.canCreate) return;
    this.modalMode = 'create';
    this.selected = null;
    this.form = this.createFormEmpty();
    const userName = this.authService.getDisplayName();
    if (userName && userName !== 'Invitado' && userName !== 'Usuario') {
      this.form.assignedBy = userName;
    }
    this.errors = {};
    this.isModalOpen = true;
  }

  onOpenView(s: Subassignment): void {
    this.modalMode = 'view';
    this.selected = s;
    this.form = this.normalizeToForm(s);
    this.isModalOpen = true;
    // Iniciar tracking en tiempo real si la subasignación está activa
    if (s.status === 'ACTIVA' && s.id) {
      this.startTrackingForSubassignment(s.id);
    }
  }

  onOpenEdit(s: Subassignment): void {
    this.modalMode = 'edit';
    this.selected = s;
    this.form = this.normalizeToForm(s);
    this.errors = {};
    this.isModalOpen = true;
  }

  onOpenEditFromDetail(): void {
    if (!this.selected) return;
    this.modalMode = 'edit';
    this.errors = {};
  }

  onCloseModal(): void {
    this.isModalOpen = false;
    this.isSaving = false;
    this.selected = null;
    this.newSubassignment = null;
    this.form = this.createFormEmpty();
    this.errors = {};
    this.stopTrackingStream();
  }

  // ── Guardar ──────────────────────────────────────────────────────────────

  onSaveSubassignment(): void {
    if (this.modalMode === 'view') return;
    if (!this.validateForm()) return;

    const payload = this.preparePayload();
    this.isSaving = true;

    if (this.modalMode === 'create') {
      this.subassignmentService
        .createSubassignment(payload)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (created) => {
            const resourceId = this.form.resourceId.trim();
            if (resourceId) {
              this.resourceService
                .changeStatus(resourceId, 'OCUPADO')
                .pipe(takeUntilDestroyed(this.destroyRef))
                .subscribe({
                  next: (r) => {
                    const idx = this.resources.findIndex((x) => x.id === resourceId);
                    if (idx !== -1) this.resources[idx] = r;
                  },
                  error: () => undefined
                });
            }
            this.isSaving = false;
            this.newSubassignment = created; // guarda la respuesta con el ID real
            this.modalMode = 'created'; // muestra pantalla de enlace de tracking
            this.onLoadData();
            this.refreshView();
          },
          error: (err) => {
            this.isSaving = false;
            const msg = err?.error?.message || err?.error?.error || 'Error al guardar.';
            this.showStatusToast(msg, 'error');
          }
        });
    }

    if (this.modalMode === 'edit' && this.selected?.id) {
      this.subassignmentService
        .updateSubassignment(this.selected.id, payload)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.isSaving = false;
            this.onCloseModal();
            this.onLoadData();
            this.showStatusToast('Asignación actualizada con éxito.');
          },
          error: (err) => {
            this.isSaving = false;
            const msg = err?.error?.message || err?.error?.error || 'Error al actualizar.';
            this.showStatusToast(msg, 'error');
          }
        });
    }
  }

  onChangeStatus(s: Subassignment, status: string): void {
    if (!s.id) return;
    this.subassignmentService
      .changeStatus(s.id, status)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (updated) => {
          const idx = this.subassignments.findIndex((x) => x.id === s.id);
          if (idx !== -1) this.subassignments[idx] = updated;
          this.onApplyFilters();
          this.showStatusToast(`Estado cambiado a ${this.formatText(status)}.`);
          if (this.selected?.id === s.id) this.selected = updated;
        },
        error: () => this.showStatusToast('No se pudo cambiar el estado.', 'error')
      });
  }

  // ── Exportar (PDF / Excel con la plantilla común) ───────────────────────

  readonly canExport = this.branding.canExport();
  isExporting = false;

  /** Mismas filas filtradas que la tabla, con nombres ya resueltos. */
  private getReportRows(): SubassignmentReportRow[] {
    return this.filteredSubassignments.map((s) => ({
      resource: this.getResourceIdentifier(s.resourceId),
      destinationEntity: this.getEntityBusinessName(s.targetEntityId),
      shift: this.formatText(s.shift),
      status: this.formatText(s.status),
      start: s.startDate,
      end: s.endDate,
      assignedBy: s.assignedBy,
      remarks: s.notes
    }));
  }

  private getReportFilters(): SubassignmentReportFilters {
    return { status: this.activeFilter === 'TODOS' ? 'Todos' : this.formatText(this.activeFilter) };
  }

  onExportExcel(): Promise<void> {
    return this.exportReport(
      () => this.subassignmentExcel.generateExcel(this.getReportRows(), this.getReportFilters()),
      'Excel'
    );
  }

  onExportPdf(): Promise<void> {
    return this.exportReport(
      () => this.subassignmentPdf.generatePdf(this.getReportRows(), this.getReportFilters()),
      'PDF'
    );
  }

  private async exportReport(generate: () => Promise<void>, format: string): Promise<void> {
    if (this.isExporting || !this.filteredSubassignments.length) return;
    this.isExporting = true;
    try {
      await generate();
      this.showStatusToast(`${format} exportado con éxito.`);
    } catch {
      this.showStatusToast(`No se pudo generar el ${format}.`, 'error');
    } finally {
      this.isExporting = false;
    }
  }

  // ── Eliminar ─────────────────────────────────────────────────────────────

  removeSubassignment(s: Subassignment): void {
    if (!s.id) return;
    if (!confirm('¿Eliminar esta asignación? Esta acción no se puede deshacer.')) return;
    this.subassignmentService
      .removeSubassignment(s.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.subassignments = this.subassignments.filter((x) => x.id !== s.id);
          this.onApplyFilters();
          this.showStatusToast('Asignación eliminada.');
          if (this.selected?.id === s.id) this.onCloseModal();
        },
        error: () => this.showStatusToast('Error al eliminar.', 'error')
      });
  }

  // ── Validación ───────────────────────────────────────────────────────────

  private reviewField(field: FormField): string {
    switch (field) {
      case 'resourceId': {
        if (!this.form.resourceId.trim()) return 'Debes seleccionar un recurso.';
        const isAlreadyAssigned = this.subassignments.some(
          (s) =>
            this.normalizeId(s.resourceId) === this.form.resourceId.trim() &&
            s.status === 'ACTIVA' &&
            s.id !== this.selected?.id
        );
        if (isAlreadyAssigned) return 'Este recurso ya tiene una subasignación activa.';
        return '';
      }
      case 'targetEntityId':
        return !this.form.targetEntityId.trim() ? 'Debes seleccionar la entidad destino.' : '';
      case 'shift':
        return !this.form.shift ? 'Selecciona un turno.' : '';
      case 'startDate': {
        if (!this.form.startDate) return 'La fecha de inicio es obligatoria.';
        const start = new Date(this.form.startDate);
        if (isNaN(start.getTime())) return 'Fecha de inicio inválida.';
        if (this.modalMode === 'create') {
          const now = new Date();
          now.setSeconds(0, 0);
          if (start < now) return 'La fecha de inicio no puede ser anterior al momento actual.';
        }
        return '';
      }
      case 'endDate': {
        if (!this.form.endDate) return 'La fecha fin es obligatoria.';
        const end = new Date(this.form.endDate);
        if (isNaN(end.getTime())) return 'Fecha fin inválida.';
        if (this.form.startDate) {
          const start = new Date(this.form.startDate);
          if (end <= start) return 'La fecha fin debe ser posterior a la de inicio.';
          if ((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24) > 30)
            return 'La asignación no puede durar más de 30 días.';
        }
        return '';
      }
      case 'assignedBy': {
        const v = this.form.assignedBy.trim();
        if (!v) return 'Indica quién asigna el patrullaje.';
        if (v.length < 2) return 'Mínimo 2 caracteres.';
        if (v.length > 100) return 'Máximo 100 caracteres.';
        if (!REGEX_ASSIGNED_BY.test(v))
          return 'Solo letras, números, espacios, guion y guion bajo.';
        return '';
      }
    }
  }

  onValidateField(field: FormField): void {
    const msg = this.reviewField(field);
    if (msg) this.errors[field] = msg;
    else delete this.errors[field];
  }

  hasError(field: FormField): boolean {
    return !!this.errors[field];
  }

  get isFormValid(): boolean {
    const fields: FormField[] = [
      'resourceId',
      'targetEntityId',
      'shift',
      'startDate',
      'endDate',
      'assignedBy'
    ];
    return fields.every((c) => !this.reviewField(c));
  }

  validateForm(): boolean {
    const fields: FormField[] = [
      'resourceId',
      'targetEntityId',
      'shift',
      'startDate',
      'endDate',
      'assignedBy'
    ];
    fields.forEach((c) => this.onValidateField(c));
    const first = fields.find((c) => this.errors[c]);
    if (first) {
      this.civicToast.showError(this.errors[first] ?? 'Revise los datos.');
      return false;
    }
    return true;
  }

  // ── Helpers de presentación ──────────────────────────────────────────────

  getResource(resourceId: string | null | undefined): OperationalResource | undefined {
    const id = this.normalizeId(resourceId);
    return this.resources.find((r) => r.id === id);
  }

  getResourceIdentifier(resourceId: string | null | undefined): string {
    return this.getResource(resourceId)?.identificador || resourceId || '-';
  }

  getEntity(entityId: string | null | undefined): Entity | undefined {
    const id = this.normalizeId(entityId);
    return this.entities.find((e) => this.normalizeId(e.id) === id);
  }

  getEntityBusinessName(entityId: string | null | undefined): string {
    return this.getEntity(entityId)?.businessName || entityId || '-';
  }

  formatText(value: string | null | undefined): string {
    if (!value) return '-';
    return value
      .toLowerCase()
      .replaceAll('_', ' ')
      .replace(/\b\w/g, (l) => l.toUpperCase());
  }

  formatDate(date: string | null | undefined): string {
    if (!date) return '-';
    const d = new Date(date);
    if (isNaN(d.getTime())) return date;
    return d.toLocaleString('es-PE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  getStatusClassName(status: string | null | undefined): string {
    switch (status) {
      case 'ACTIVA':
        return 'civic-badge civic-badge--success';
      case 'FINALIZADA':
        return 'civic-badge civic-badge--primary';
      case 'CANCELADA':
        return 'civic-badge civic-badge--alert';
      default:
        return 'civic-badge civic-badge--muted';
    }
  }

  getShiftClassName(shift: string | null | undefined): string {
    switch (shift) {
      case 'T_DIA':
        return 'bg-amber-50 text-amber-700 border-amber-200';
      case 'T_TARDE':
        return 'bg-orange-50 text-orange-700 border-orange-200';
      case 'T_NOCHE':
        return 'bg-indigo-50 text-indigo-700 border-indigo-200';
      default:
        return 'bg-slate-50 text-slate-600 border-slate-200';
    }
  }

  onSearchNearbyPatrols(): void {
    if (!navigator.geolocation) {
      this.showStatusToast('Tu navegador no soporta geolocalización.', 'error');
      return;
    }
    this.isSearchingNearbyPatrols = true;
    this.cdr.markForCheck();

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        this.ngZone.run(() => {
          const lat = pos.coords.latitude;
          const lng = pos.coords.longitude;
          this.mapMyPosition = { lat, lng };
          this.nearbyPatrolResults = this.patrolGeometry.filterNearby(
            this.subassignmentsForMap,
            lat,
            lng,
            5
          );
          this.hasNearbyPatrolResults = true;
          this.isSearchingNearbyPatrols = false;
          this.cdr.markForCheck();
        });
      },
      () => {
        this.ngZone.run(() => {
          this.isSearchingNearbyPatrols = false;
          this.cdr.markForCheck();
        });
      },
      { enableHighAccuracy: true, timeout: 10_000 }
    );
  }

  onClearNearbyPatrols(): void {
    this.hasNearbyPatrolResults = false;
    this.nearbyPatrolResults = [];
    this.mapMyPosition = null;
    this.cdr.markForCheck();
  }

  normalizeId(value: unknown): string {
    if (!value) return '';
    if (typeof value === 'string') return value;
    if (typeof value === 'object') {
      const o = value as Record<string, unknown>;
      if (typeof o['$oid'] === 'string') return o['$oid'];
      if (typeof o['id'] === 'string') return o['id'];
    }
    return String(value);
  }

  private convertIsoToDatetimeLocal(iso: string | null | undefined): string {
    if (!iso) return '';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  private convertDatetimeLocalToIso(dt: string | null | undefined): string | null {
    if (!dt) return null;
    const d = new Date(dt);
    return isNaN(d.getTime()) ? null : d.toISOString();
  }

  // ── Tracking en tiempo real ──────────────────────────────────────────────

  private startTrackingForSubassignment(id: string): void {
    if (this.trackingActiveId === id && this.trackingPoll$) return;

    this.stopTrackingStream();
    this.trackingActiveId = id;
    this.isLoadingTracking = true;
    this.trackingHistory = [];
    this.trackingLatest = null;
    this.refreshView();

    // 1. Carga inicial: historial + última posición en paralelo
    forkJoin({
      hist: this.trackingService.getHistory(id).pipe(catchError(() => of([] as LocationHistory[]))),
      latest: this.trackingService
        .getLatest(id)
        .pipe(catchError(() => of(null as LocationHistory | null)))
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(({ hist, latest }) => {
        this.ngZone.run(() => {
          this.trackingHistory = hist ?? [];
          this.trackingLatest = latest ?? this.trackingHistory[0] ?? null;
          this.isLoadingTracking = false;
          this.refreshView();
        });
      });

    // 2. Polling cada 5s para la posición más reciente
    this.trackingPoll$ = this.trackingService
      .pollLatest(id, 5000)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (pos) => {
          this.ngZone.run(() => {
            this.trackingLatest = pos;
            // Prepend si es más nueva que la primera del historial
            const isExisting = this.trackingHistory[0]?.recordedAt === pos.recordedAt;
            if (!isExisting) {
              this.trackingHistory = [pos, ...this.trackingHistory].slice(0, 50);
            }
            this.refreshView();
          });
        }
      });
  }

  private stopTrackingStream(): void {
    this.trackingPoll$?.unsubscribe();
    this.trackingPoll$ = null;
    this.trackingActiveId = null;
  }

  onCopyLinkTracking(): void {
    if (!this.selected?.id) return;
    const url = this.buildTrackingUrl(this.selected.id);
    navigator.clipboard.writeText(url).then(
      () => this.showStatusToast('Enlace copiado al portapapeles.', 'info'),
      () => this.showStatusToast('No se pudo copiar. Copia manualmente: ' + url, 'error')
    );
  }

  onCopyNewLink(): void {
    if (!this.newTrackingUrl) return;
    navigator.clipboard.writeText(this.newTrackingUrl).then(
      () => this.showStatusToast('¡Enlace copiado! Envíalo al operario por WhatsApp.', 'info'),
      () => this.showStatusToast('No se pudo copiar. URL: ' + this.newTrackingUrl, 'error')
    );
  }

  // ── Toast ────────────────────────────────────────────────────────────────

  /** Escape closes what a click outside closes. */
  onEscape(): void {
    if (this.toast) this.onCloseToast();
  }

  onCloseToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = null;
  }

  showStatusToast(message: string, type: 'success' | 'error' | 'info' = 'success'): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = { message, type };
    this.toastTimer = setTimeout(() => {
      this.toast = null;
    }, 3500);
  }

  // ── trackBy ──────────────────────────────────────────────────────────────

  trackById(_index: number, item: Subassignment): string {
    return item.id || String(_index);
  }

  trackByEntityId(_index: number, e: Entity): string {
    return e.id || e.ruc || String(_index);
  }

  trackByResourceId(_index: number, r: OperationalResource): string {
    return r.id || r.identificador || String(_index);
  }

  onSelectShift(shift: string): void {
    this.form.shift = shift;
    this.onValidateField('shift');
  }

  onValidateDates(): void {
    this.onValidateField('startDate');
    this.onValidateField('endDate');
  }
}
