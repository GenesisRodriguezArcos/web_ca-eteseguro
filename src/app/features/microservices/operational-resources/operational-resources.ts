import { CommonModule } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  NgZone,
  OnInit,
  inject,
  ChangeDetectionStrategy,
  DestroyRef
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { catchError, forkJoin, map, Observable, of } from 'rxjs';

import { AuthService } from '../../../core/auth/auth.service';
import { OperationalResource, Location } from '../../../core/models/operational-resource';
import { Catalog } from '../../../core/models/catalog';
import { Entity } from '../../../core/models/entity';

import { OperationalResourceService } from '../../../core/services/operational-resource';
import { CatalogService } from '../../../core/services/catalog';
import { EntityService } from '../../../core/services/entity';
import { MaintenanceOrderService } from '../../../core/services/maintenance-order.service';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { ReportBrandingService } from '../../../core/reports/template/report-branding';
import { ResourceExcelService } from '../../../core/reports/resource/resource-excel';
import { ResourcePdfService } from '../../../core/reports/resource/resource-pdf';
import {
  ResourceReportRow,
  ResourceReportFilters
} from '../../../core/reports/resource/resource-report';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

type ModalMode = 'create' | 'view' | 'edit';

type StatusFilter =
  'TODOS' | 'DISPONIBLE' | 'OCUPADO' | 'EN_MANTENIMIENTO' | 'FUERA_SERVICIO' | 'DADO_DE_BAJA';

type ResourceField =
  | 'entityId'
  | 'key'
  | 'name'
  | 'type'
  | 'category'
  | 'identifier'
  | 'managerName'
  | 'availability'
  | 'operationalSubstatus';

const REGEX_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9\-_]{1,29}$/;
const REGEX_NAME_PERSON = /^[A-ZÁÉÍÓÚÑa-záéíóúñ][A-ZÁÉÍÓÚÑa-záéíóúñ .'-]{1,99}$/;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-operational-resources',
  host: { '(document:keydown.escape)': 'onEscape()' },
  imports: [DialogDirective, CommonModule, FormsModule],
  templateUrl: './operational-resources.html'
})
export class OperationalResourcesPageComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  resources: OperationalResource[] = [];
  filteredResources: OperationalResource[] = [];

  catalogs: Catalog[] = [];
  entities: Entity[] = [];

  isLoading = false;
  isSaving = false;

  search = '';
  activeFilter: StatusFilter = 'TODOS';

  isModalOpen = false;
  modalMode: ModalMode = 'create';

  selectedResource: OperationalResource | null = null;
  resourceForm: OperationalResourceForm = this.createEmptyForm();

  resourceErrors: Partial<Record<ResourceField, string>> = {};

  // Selector de Catálogos Mejorado (Estilo Escalamiento de Emergencias)
  catalogSearch = '';
  catalogResourceTypeFilter: 'TODOS' | 'UNIDAD_MOVIL' | 'UNIDAD_PERSONAL' | 'UNIDAD_FIJA' = 'TODOS';
  _isCatalogSelectorExpanded = true;
  get isCatalogSelectorExpanded(): boolean {
    return this._isCatalogSelectorExpanded;
  }
  set isCatalogSelectorExpanded(v: boolean) {
    this._isCatalogSelectorExpanded = v;
  }

  openStatusMenuId: string | null = null;
  changingStatusId: string | null = null;

  toast: { message: string; type: 'success' | 'error' | 'info' } | null = null;
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  isGeneratingReport = false;

  readonly statusOptions: { value: string; label: string; clase: string }[] = [
    { value: 'DISPONIBLE', label: '🟢 Disponible', clase: 'text-emerald-600 hover:bg-emerald-50' },
    { value: 'OCUPADO', label: '🟠 Ocupado', clase: 'text-amber-600 hover:bg-amber-50' },
    {
      value: 'EN_MANTENIMIENTO',
      label: '🔴 En mantenimiento',
      clase: 'text-rose-600 hover:bg-rose-50'
    },
    {
      value: 'FUERA_DE_SERVICIO',
      label: '⚫ Fuera de servicio',
      clase: 'text-slate-600 hover:bg-slate-50'
    },
    { value: 'RESERVADO', label: '🟡 Reservado', clase: 'text-indigo-600 hover:bg-indigo-50' }
  ];

  private readonly authService = inject(AuthService);
  private readonly civicToast = inject(CivicToastService);
  private readonly branding = inject(ReportBrandingService);
  private readonly resourcePdf = inject(ResourcePdfService);
  private readonly resourceExcel = inject(ResourceExcelService);
  private readonly maintenanceService = inject(MaintenanceOrderService);

  // Órdenes de mantenimiento activas en Flota: resourceId -> orderCode
  activeOrdersByResource = new Map<string, string>();

  readonly isAdmin = this.authService.isAdmin();
  readonly currentEntityId = this.authService.getEntityId();
  readonly isEntityScoped = !this.isAdmin && !!this.currentEntityId;

  private readonly resourceService = inject(OperationalResourceService);
  private readonly catalogService = inject(CatalogService);
  private readonly entityService = inject(EntityService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);

  ngOnInit(): void {
    this.loadInitialData();
  }

  private refreshView(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      /* componente destruido */
    }
  }

  canEdit(resource: OperationalResource | null): boolean {
    if (this.isAdmin) return true;
    if (!resource || !this.currentEntityId) return false;
    const entId = this.resolveEntityId(resource);
    return entId === this.currentEntityId;
  }

  hasActiveOrder(resourceId?: string | null): boolean {
    if (!resourceId) return false;
    return this.activeOrdersByResource.has(resourceId);
  }

  getActiveOrderCode(resourceId?: string | null): string {
    if (!resourceId) return '';
    return this.activeOrdersByResource.get(resourceId) || '';
  }

  get canCreate(): boolean {
    return this.isAdmin || this.authService.isEntityAdmin();
  }

  // %% Carga de datos %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  loadInitialData(): void {
    this.isLoading = true;
    this.refreshView();

    const isEntityScoped = this.isEntityScoped && !!this.currentEntityId;

    const resources$ = isEntityScoped
      ? this.resourceService
          .getByEntity(this.currentEntityId!)
          .pipe(catchError(() => of([] as OperationalResource[])))
      : this.resourceService
          .listResources()
          .pipe(catchError(() => of([] as OperationalResource[])));

    const entities$ = isEntityScoped
      ? this.entityService.getById(this.currentEntityId!).pipe(
          map((e) => (e ? [e] : [])),
          catchError(() => of([] as Entity[]))
        )
      : this.entityService.listEntities().pipe(catchError(() => of([] as Entity[])));

    forkJoin({
      resources: resources$,
      catalogs: this.catalogService.listCatalogs().pipe(catchError(() => of([] as Catalog[]))),
      entities: entities$,
      orders: this.maintenanceService.getAll().pipe(catchError(() => of([])))
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ resources, catalogs, entities, orders }) => {
          this.ngZone.run(() => {
            this.resources = resources || [];
            this.catalogs = catalogs || [];
            this.entities = entities || [];

            const activeMap = new Map<string, string>();
            for (const o of orders || []) {
              const status = (o.orderStatus || '').toUpperCase();
              if (
                status !== 'FINALIZADA' &&
                status !== 'COMPLETED' &&
                status !== 'CANCELADA' &&
                status !== 'CANCELLED'
              ) {
                activeMap.set(o.resourceId, o.orderCode);
              }
            }
            this.activeOrdersByResource = activeMap;

            this.onApplyFilters();
            this.isLoading = false;
            this.refreshView();
          });
        },
        error: () => {
          this.ngZone.run(() => {
            this.resources = [];
            this.filteredResources = [];
            this.catalogs = [];
            this.entities = [];
            this.isLoading = false;
            this.refreshView();
          });
        }
      });
  }

  loadMasterData(): Observable<{ catalogos: Catalog[]; entidades: Entity[] }> {
    const isEntityScoped = this.isEntityScoped && !!this.currentEntityId;

    const entities$ = isEntityScoped
      ? this.entityService.getById(this.currentEntityId!).pipe(
          map((e) => (e ? [e] : [])),
          catchError(() => of([] as Entity[]))
        )
      : this.entityService.listEntities().pipe(catchError(() => of([] as Entity[])));

    return forkJoin({
      catalogs: this.catalogService.listCatalogs().pipe(catchError(() => of([] as Catalog[]))),
      entities: entities$
    }).pipe(
      map(({ catalogs, entities }) => {
        this.catalogs = catalogs || [];
        this.entities = entities || [];
        return { catalogos: this.catalogs, entidades: this.entities };
      })
    );
  }

  // %% Formulario %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  createEmptyForm(): OperationalResourceForm {
    return {
      entityId: '',
      catalogId: '',
      // Campos de catálogo editables
      key: '',
      name: '',
      type: 'UNIDAD_MOVIL',
      category: 'SEGURIDAD',
      icon: 'icono_patrulla.png',
      // Campos operativos
      identifier: '',
      managerName: '',
      availability: 'DISPONIBLE',
      operationalSubstatus: 'ASIGNADO_PATRULLAJE',
      status: 'ACTIVO',
      zoneName: '',
      zoneCode: '',
      zoneDistrict: ''
    };
  }

  // %% Normalización del schema de BD %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  /** Resuelve el ID de entidad sea cual sea el campo que venga del backend */
  resolveEntityId(r: OperationalResource): string {
    return this.normalizeId(r.entityId ?? r.entidad_id ?? r.entidadId ?? r.entidadPropietariaId);
  }

  /** Resuelve el ID de catálogo sea cual sea el campo */
  resolveCatalogId(r: OperationalResource): string {
    return this.normalizeId(r.catalogo_id ?? r.catalogoId);
  }

  /** Resuelve estado_disponibilidad / estadoDisponibilidad / availability */
  resolveStatus(r: OperationalResource): string {
    return String(r.availability ?? r.estado_disponibilidad ?? r.estadoDisponibilidad ?? '');
  }

  /** Resuelve subestado_operativo / subestadoOperativo / statusDetail */
  resolveSubstatus(r: OperationalResource): string {
    return String(r.statusDetail ?? r.subestado_operativo ?? r.subestadoOperativo ?? '');
  }

  /** Resuelve encargado_nombre / encargadoNombre / responsible */
  resolveManager(r: OperationalResource): string {
    return String(r.responsible ?? r.encargado_nombre ?? r.encargadoNombre ?? '');
  }

  /** Resuelve la zona embebida - compatible con ambos formatos */
  resolveZone(r: OperationalResource): Location | null {
    // Primero intentar con los campos nuevos del API
    if (r.location) {
      return {
        zone: r.location.zone ?? null,
        code: r.location.code ?? null,
        district: r.location.district ?? null
      };
    }

    // Luego intentar con campos legacy (zonaOperativa)
    const zoneLegacy = r.zona_operativa ?? r.zonaOperativa;
    if (zoneLegacy) {
      return {
        zone: zoneLegacy.nombre ?? zoneLegacy.zone ?? null,
        code: zoneLegacy.codigo ?? zoneLegacy.code ?? null,
        district: zoneLegacy.distrito ?? zoneLegacy.district ?? null
      };
    }

    return null;
  }

  normalizeResourceToForm(r: OperationalResource): OperationalResourceForm {
    const zone = this.resolveZone(r);
    return {
      entityId: this.resolveEntityId(r),
      catalogId: this.resolveCatalogId(r),
      // Campos de catálogo
      key: r.key || '',
      name: r.name || '',
      type: r.type || 'UNIDAD_MOVIL',
      category: r.category || 'SEGURIDAD',
      icon: r.icon || 'icono_patrulla.png',
      // Campos operativos
      identifier: r.identificador || r.internalCode || '',
      managerName: this.resolveManager(r),
      availability: this.resolveStatus(r) || 'DISPONIBLE',
      operationalSubstatus: this.resolveSubstatus(r) || 'ASIGNADO_PATRULLAJE',
      status: r.estado || 'ACTIVO',
      zoneName: zone?.zone ?? '',
      zoneCode: zone?.code ?? '',
      zoneDistrict: zone?.district ?? ''
    };
  }

  // %% Filtros %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  onApplyFilters(): void {
    const text = this.search.trim().toLowerCase();

    this.filteredResources = this.resources.filter((r) => {
      const status = this.resolveStatus(r);
      const zone = this.resolveZone(r);

      const isStatusMatch = this.activeFilter === 'TODOS' || status === this.activeFilter;

      const content = [
        r.id,
        r.identificador,
        r.internalCode,
        this.resolveManager(r),
        this.resolveCatalogId(r),
        this.getCatalogVisualLabel(this.resolveCatalogId(r), r),
        this.resolveEntityId(r),
        this.getEntityBusinessName(this.resolveEntityId(r)),
        zone?.zone,
        zone?.code,
        zone?.district,
        status,
        this.resolveSubstatus(r),
        r.estado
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
    return this.resources.filter((r) => this.resolveStatus(r) === status).length;
  }

  // %% Modal %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  onOpenCreate(): void {
    if (!this.canCreate) return;

    this.loadMasterData()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.modalMode = 'create';
          this.selectedResource = null;
          this.resourceForm = this.createEmptyForm();
          if (this.currentEntityId) {
            this.resourceForm.entityId = this.currentEntityId;
          }
          this.catalogSearch = '';
          this.catalogResourceTypeFilter = 'TODOS';
          this.isCatalogSelectorExpanded = true;
          this.resourceErrors = {};
          this.isModalOpen = true;
          this.refreshView();
        },
        error: () => this.civicToast.showError('Error al cargar datos para crear recurso.')
      });
  }

  onOpenView(resource: OperationalResource): void {
    this.loadMasterData()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.modalMode = 'view';
          this.selectedResource = resource;
          this.resourceForm = this.normalizeResourceToForm(resource);
          this.isCatalogSelectorExpanded = false;
          this.isModalOpen = true;
          this.refreshView();
        },
        error: () => this.civicToast.showError('Error al cargar detalle del recurso.')
      });
  }

  onOpenDirectEdit(resource: OperationalResource): void {
    if (!this.canEdit(resource)) return;

    this.loadMasterData()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.modalMode = 'edit';
          this.selectedResource = resource;
          this.resourceForm = this.normalizeResourceToForm(resource);
          this.isCatalogSelectorExpanded = false;
          this.resourceErrors = {};
          this.isModalOpen = true;
          this.refreshView();
        },
        error: () => this.civicToast.showError('Error al cargar datos para editar recurso.')
      });
  }

  onOpenEditFromDetail(): void {
    if (!this.selectedResource || !this.canEdit(this.selectedResource)) return;
    this.modalMode = 'edit';
    this.isCatalogSelectorExpanded = false;
    this.resourceErrors = {};
    this.refreshView();
  }

  onCloseModal(): void {
    this.isModalOpen = false;
    this.isSaving = false;
    this.selectedResource = null;
    this.resourceForm = this.createEmptyForm();
    this.catalogSearch = '';
    this.catalogResourceTypeFilter = 'TODOS';
    this.isCatalogSelectorExpanded = true;
    this.resourceErrors = {};
  }

  // %% Guardar %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  onSaveResource(): void {
    if (this.modalMode === 'view') return;

    // Si entidadId está vacía pero tenemos entidadIdActual, asignarla automáticamente
    if (!this.resourceForm.entityId && this.currentEntityId) {
      this.resourceForm.entityId = this.currentEntityId;
    }

    if (!this.validateForm()) return;

    // Validar si el recurso tiene una orden técnica activa en Flota
    if (this.modalMode === 'edit' && this.hasActiveOrder(this.selectedResource?.id)) {
      const newStatus = this.resourceForm.availability;
      if (newStatus && newStatus !== 'EN_MANTENIMIENTO') {
        const code = this.getActiveOrderCode(this.selectedResource?.id);
        this.showStatusToast(
          `Inmovilizado: El recurso tiene la Orden de Mantenimiento ${code} activa. Debe liberarse o cancelarse desde el módulo de Flota.`,
          'error'
        );
        return;
      }
    }

    const payload = this.preparePayload();
    console.log('[RecursosOperativos] Enviando payload:', payload);
    this.isSaving = true;

    if (this.modalMode === 'create') {
      this.resourceService
        .createResource(payload)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.isSaving = false;
            this.onCloseModal();
            this.loadInitialData();
            this.showStatusToast('Recurso operativo agregado con éxito.');
          },
          error: (err) => {
            this.isSaving = false;
            console.error('[RecursosOperativos] Error al crear recurso:', err);
            let msg = err?.error?.mensaje || err?.error?.message || err?.error?.error;
            if (!msg) {
              if (err?.status === 403) {
                msg =
                  'Acceso denegado (403): Tu rol actual no tiene permisos para crear recursos (se requiere ADMIN o ENTIDAD_ADMIN).';
              } else if (err?.status === 401) {
                msg = 'Sesión no autorizada (401). Inicia sesión nuevamente.';
              } else if (err?.status === 422) {
                msg = 'Entidad o catálogo no válido para la operación (422).';
              } else if (err?.status === 409) {
                msg = 'El identificador ya se encuentra registrado en el sistema (409).';
              } else {
                msg = 'Error al guardar recurso operativo.';
              }
            }
            this.showStatusToast(msg, 'error');
          }
        });
    }

    if (this.modalMode === 'edit' && this.selectedResource?.id) {
      // Para actualizar, enviamos el objeto completo con todos los campos
      const payloadFull = {
        ...payload,
        id: this.selectedResource.id
      };

      this.resourceService
        .updateResource(this.selectedResource.id, payloadFull)
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.isSaving = false;
            this.onCloseModal();
            this.loadInitialData();
            this.showStatusToast('Recurso operativo actualizado con éxito.');
          },
          error: (err) => {
            this.isSaving = false;
            console.error('[RecursosOperativos] Error al actualizar recurso:', err);
            const msg =
              err?.error?.mensaje ||
              err?.error?.message ||
              err?.error?.error ||
              'Error al actualizar.';
            this.showStatusToast(msg, 'error');
          }
        });
    }
  }

  /** Construye el payload en formato del API (location con zone/code/district) */
  private preparePayload(): Record<string, unknown> {
    const location: Location | null = this.resourceForm.zoneName?.trim()
      ? {
          zone: this.resourceForm.zoneName.trim(),
          code: this.resourceForm.zoneCode?.trim() || null,
          district: this.resourceForm.zoneDistrict?.trim() || null
        }
      : null;

    // Normalizar estadoDisponibilidad al enum exacto del backend (FUERA_DE_SERVICIO)
    let statusDisp = this.resourceForm.availability || 'DISPONIBLE';
    if (statusDisp === 'FUERA_SERVICIO') {
      statusDisp = 'FUERA_DE_SERVICIO';
    }

    // Retornar objeto completo usando nomenclatura del API
    return {
      entityId: (this.resourceForm.entityId || this.currentEntityId || '').trim(),
      // Campos de catálogo ahora se envían directamente (misma tabla)
      key: this.resourceForm.key?.trim() || null,
      name: this.resourceForm.name?.trim() || null,
      type: this.resourceForm.type?.trim() || null,
      category: this.resourceForm.category?.trim() || null,
      icon: this.resourceForm.icon?.trim() || null,
      // Campos operativos
      internalCode: (this.resourceForm.identifier || '').trim(),
      responsible: this.resourceForm.managerName?.trim() || null,
      location: location,
      availability: statusDisp,
      statusDetail: this.resourceForm.operationalSubstatus || 'ASIGNADO_PATRULLAJE',
      isActive: this.resourceForm.status === 'ACTIVO'
    };
  }

  // %% Cambio de estado rápido %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  onToggleMenuStatus(resourceId: string, event: Event): void {
    event.stopPropagation();
    this.openStatusMenuId = this.openStatusMenuId === resourceId ? null : resourceId;
  }

  onCloseMenuStatus(): void {
    this.openStatusMenuId = null;
  }

  onChangeQuickStatus(resource: OperationalResource, newStatus: string): void {
    if (!resource.id || this.resolveStatus(resource) === newStatus) {
      this.openStatusMenuId = null;
      return;
    }

    if (this.hasActiveOrder(resource.id)) {
      const code = this.getActiveOrderCode(resource.id);
      this.openStatusMenuId = null;
      this.showStatusToast(
        `Inmovilizado: El recurso tiene la Orden de Mantenimiento ${code} activa. Debe cancelarse o liberarse desde Flota.`,
        'error'
      );
      return;
    }

    this.changingStatusId = resource.id;
    this.openStatusMenuId = null;
    this.refreshView();

    // Usar el endpoint PATCH específico para cambiar estado
    this.resourceService
      .changeStatus(resource.id, newStatus)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.changingStatusId = null;
          this.loadInitialData();
          this.showStatusToast(`Estado cambiado a ${this.formatText(newStatus)} exitosamente.`);
        },
        error: (err) => {
          this.changingStatusId = null;
          this.refreshView();
          const msg = err?.error?.message || err?.error?.error || 'Error al cambiar estado.';
          this.showStatusToast(msg, 'error');
        }
      });
  }

  // %% Validación %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  onValidateResourceField(field: ResourceField): void {
    const val = this.resourceForm[field] ?? '';
    delete this.resourceErrors[field];

    if (field === 'entityId' && !val.toString().trim() && !this.currentEntityId) {
      this.resourceErrors[field] = 'Seleccione una entidad propietaria.';
    }
    if (field === 'key') {
      const original = val.toString();
      const str = original.trim();

      // Validar espacios al inicio
      if (original !== str && original.length > 0) {
        this.resourceErrors[field] = 'No se permiten espacios al inicio.';
      } else if (!str) {
        this.resourceErrors[field] = 'La clave del recurso es requerida.';
      } else if (str.length < 2 || str.length > 50) {
        this.resourceErrors[field] = 'La clave debe tener entre 2 y 50 caracteres.';
      }
    }
    if (field === 'name') {
      const original = val.toString();
      const str = original.trim();

      // Validar espacios al inicio
      if (original !== str && original.length > 0) {
        this.resourceErrors[field] = 'No se permiten espacios al inicio.';
      } else if (!str) {
        this.resourceErrors[field] = 'El nombre del recurso es requerido.';
      } else if (str.length < 3 || str.length > 100) {
        this.resourceErrors[field] = 'El nombre debe tener entre 3 y 100 caracteres.';
      }
    }
    if (field === 'type' && !val.toString().trim()) {
      this.resourceErrors[field] = 'Seleccione un tipo de recurso.';
    }
    if (field === 'category' && !val.toString().trim()) {
      this.resourceErrors[field] = 'Seleccione una categoría.';
    }
    if (field === 'identifier') {
      const original = val.toString();
      const str = original.trim();

      // Validar espacios al inicio
      if (original !== str && original.length > 0) {
        this.resourceErrors[field] = 'No se permiten espacios al inicio.';
      } else if (!str) {
        this.resourceErrors[field] = 'El identificador es requerido.';
      } else if (!REGEX_IDENTIFIER.test(str)) {
        this.resourceErrors[field] = 'Formato inválido (2-30 caracteres, sin espacios).';
      }
    }
    if (field === 'managerName') {
      const original = val.toString();
      const str = original.trim();

      if (str) {
        // Validar espacios al inicio
        if (original !== str && original.length > 0) {
          this.resourceErrors[field] = 'No se permiten espacios al inicio.';
        } else if (!REGEX_NAME_PERSON.test(str)) {
          this.resourceErrors[field] = 'Formato inválido de nombre.';
        }
      }
    }
    if (field === 'availability' && !val.toString().trim()) {
      this.resourceErrors[field] = 'Seleccione un estado de disponibilidad.';
    }
    if (field === 'operationalSubstatus' && !val.toString().trim()) {
      this.resourceErrors[field] = 'Seleccione un subestado operativo.';
    }
  }

  hasResourceError(field: ResourceField): boolean {
    return !!this.resourceErrors[field];
  }

  validateForm(): boolean {
    this.onValidateResourceField('entityId');
    this.onValidateResourceField('key');
    this.onValidateResourceField('name');
    this.onValidateResourceField('type');
    this.onValidateResourceField('category');
    this.onValidateResourceField('identifier');
    this.onValidateResourceField('managerName');
    this.onValidateResourceField('availability');
    this.onValidateResourceField('operationalSubstatus');
    return Object.keys(this.resourceErrors).length === 0;
  }

  get isResourceFormValid(): boolean {
    const hasEntity = !!this.resourceForm.entityId || !!this.currentEntityId;
    return (
      hasEntity &&
      !!this.resourceForm.key &&
      !!this.resourceForm.name &&
      !!this.resourceForm.type &&
      !!this.resourceForm.category &&
      !!this.resourceForm.identifier &&
      Object.keys(this.resourceErrors).length === 0
    );
  }

  // %% Toast %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  showStatusToast(message: string, type: 'success' | 'error' | 'info' = 'success'): void {
    this.ngZone.run(() => {
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toast = { message, type };
      this.refreshView();
      this.toastTimer = setTimeout(() => this.onCloseToast(), 4500);
    });
  }

  /** Escape closes what a click outside closes. */
  onEscape(): void {
    if (this.toast) this.onCloseToast();
    this.onCloseMenuStatus();
  }

  onCloseToast(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toast = null;
    this.refreshView();
  }

  // %% Helpers %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  formatText(text: string | null | undefined): string {
    if (!text) return '';
    return text
      .split('_')
      .map((p) => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase())
      .join(' ');
  }

  private normalizeId(id: string | undefined | null): string {
    return id?.toString().trim() || '';
  }

  getCatalogVisualLabel(catalogId: string, resource?: OperationalResource): string {
    const cat = this.catalogs.find(
      (c) =>
        (catalogId && c.id === catalogId) ||
        (resource?.key && (c.key === resource.key || c.clave === resource.key))
    );
    return (
      cat?.displayLabel ||
      cat?.etiquetaVisual ||
      cat?.key ||
      cat?.clave ||
      resource?.name ||
      resource?.key ||
      'Sin recurso'
    );
  }

  getCatalogParentCategory(catalogId: string, resource?: OperationalResource): string {
    const cat = this.catalogs.find(
      (c) =>
        (catalogId && c.id === catalogId) ||
        (resource?.key && (c.key === resource.key || c.clave === resource.key))
    );
    return cat?.parentCategory || cat?.categoriaPadre || resource?.category || '';
  }

  getCatalogResourceType(catalogId: string, resource?: OperationalResource): string {
    const cat = this.catalogs.find(
      (c) =>
        (catalogId && c.id === catalogId) ||
        (resource?.key && (c.key === resource.key || c.clave === resource.key))
    );
    return cat?.resourceType || cat?.tipoRecurso || resource?.type || '';
  }

  getCatalogById(catalogId: string, resource?: OperationalResource): Catalog | null {
    return (
      this.catalogs.find(
        (c) =>
          (catalogId && c.id === catalogId) ||
          (resource?.key && (c.key === resource.key || c.clave === resource.key))
      ) || null
    );
  }

  readonly predefinedIconsMap: Record<string, string> = {
    'icono_patrulla.png': '🚔',
    'icono_moto_policial.png': '🏍️',
    'icono_ambulancia.png': '🚑',
    'icono_medico.png': '🩺',
    'icono_camion_bomberos.png': '🚒',
    'icono_bombero.png': '👨‍🚒',
    'icono_helicoptero.png': '🚁',
    'icono_policia.png': '👮',
    'icono_camioneta.png': '🚙',
    'icono_otro.png': '📦'
  };

  getEmojiCatalog(cat: Catalog | null | undefined, resource?: OperationalResource): string {
    if (!cat && resource) {
      cat = this.getCatalogById('', resource);
    }
    if (!cat) {
      if (resource?.icon && this.predefinedIconsMap[resource.icon]) {
        return this.predefinedIconsMap[resource.icon];
      }
      const fallback = (resource?.key || resource?.name || '').toLowerCase();
      if (fallback.includes('moto')) return '🏍️';
      if (fallback.includes('patrull')) return '🚔';
      if (fallback.includes('ambulanc')) return '🚑';
      if (fallback.includes('cisterna') || fallback.includes('bomber')) return '🚒';
      if (fallback.includes('camioneta') || fallback.includes('camion')) return '🚙';
      if (fallback.includes('medico') || fallback.includes('salud')) return '🩺';
      if (
        fallback.includes('serenazgo') ||
        fallback.includes('sereno') ||
        fallback.includes('policia')
      )
        return '👮';
      return '📦';
    }
    if (cat.mapIcon && this.predefinedIconsMap[cat.mapIcon]) {
      return this.predefinedIconsMap[cat.mapIcon];
    }
    const key = (cat.key || '').toLowerCase();
    const label = (cat.displayLabel || '').toLowerCase();
    const full = `${key} ${label}`;

    if (full.includes('moto')) return '🏍️';
    if (full.includes('patrull')) return '🚔';
    if (full.includes('ambulanc')) return '🚑';
    if (full.includes('cisterna') || full.includes('bomber')) return '🚒';
    if (full.includes('camioneta') || full.includes('camion')) return '🚙';
    if (full.includes('medico') || full.includes('doctor') || full.includes('salud')) return '🩺';
    if (full.includes('policia') || full.includes('sereno') || full.includes('oficial'))
      return '👮';
    if (full.includes('helicoptero') || full.includes('aereo')) return '🚁';
    if (full.includes('fija') || full.includes('base') || full.includes('caseta')) return '🏢';

    const catNorm = this.normalizeCategory(cat.parentCategory);
    if (catNorm === 'SEGURIDAD') return '🛡️';
    if (catNorm === 'SALUD') return '🏥';
    if (catNorm === 'RESCATE') return '🔥';

    return '📦';
  }

  normalizeCategory(value: string | null | undefined): 'SEGURIDAD' | 'SALUD' | 'RESCATE' | null {
    if (!value) return null;
    const v = value.trim().toUpperCase();
    if (
      v.includes('SEGURIDAD') ||
      v.includes('POLICIA') ||
      v.includes('SERENAZGO') ||
      v.includes('MUNICIPALIDAD') ||
      v.includes('PNP')
    ) {
      return 'SEGURIDAD';
    }
    if (
      v.includes('SALUD') ||
      v.includes('HOSPITAL') ||
      v.includes('SAMU') ||
      v.includes('MEDIC') ||
      v.includes('POSTA')
    ) {
      return 'SALUD';
    }
    if (
      v.includes('RESCATE') ||
      v.includes('BOMBERO') ||
      v.includes('INCENDIO') ||
      v.includes('DEFENSA')
    ) {
      return 'RESCATE';
    }
    return null;
  }

  get effectiveEntityType(): string {
    if (this.resourceForm.entityId) {
      const t = this.getEntityType(this.resourceForm.entityId);
      if (t) return t;
    }
    if (this.currentEntityId) {
      const t = this.getEntityType(this.currentEntityId);
      if (t) return t;
    }
    return this.authService.getEntityType() || '';
  }

  isAllowedCatalogForEntity(cat: Catalog, entityType: string | null | undefined): boolean {
    if (!entityType) return true;
    const catNorm = this.normalizeCategory(cat.parentCategory);
    const entNorm = this.normalizeCategory(entityType);

    if (entNorm && catNorm) {
      return entNorm === catNorm;
    }

    const cp = (cat.parentCategory || '').toUpperCase().trim();
    const te = entityType.toUpperCase().trim();
    if (cp && te) {
      return cp === te || te.includes(cp) || cp.includes(te);
    }

    return true;
  }

  get catalogsFilteredForForm(): Catalog[] {
    const query = (this.catalogSearch || '').trim().toLowerCase();
    const resourceTypeFilter = this.catalogResourceTypeFilter;
    const entityType = this.effectiveEntityType;

    return this.catalogs.filter((cat) => {
      // Solo activos para creación
      if (cat.status && cat.status !== 'ACTIVO') return false;

      // Aislamiento estricto por tipo de entidad
      if (entityType && !this.isAllowedCatalogForEntity(cat, entityType)) {
        return false;
      }

      // Filtro por tipo de recurso (Móvil, Personal, Fija)
      if (resourceTypeFilter !== 'TODOS' && cat.resourceType !== resourceTypeFilter) {
        return false;
      }

      // Búsqueda por texto (etiqueta visual, clave, tipo recurso, categoria)
      if (query) {
        const content = [cat.displayLabel, cat.key, cat.resourceType, cat.parentCategory]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();

        if (!content.includes(query)) return false;
      }

      return true;
    });
  }

  get selectedCatalogItem(): Catalog | null {
    if (!this.resourceForm.catalogId) return null;
    return this.catalogs.find((c) => c.id === this.resourceForm.catalogId) || null;
  }

  onEntityFormChange(newEntityId: string): void {
    this.resourceForm.entityId = newEntityId;
    this.onValidateResourceField('entityId');

    // Si el catálogo seleccionado ya no coincide con la entidad nueva, limpiarlo
    if (this.resourceForm.catalogId) {
      const catCurrent = this.catalogs.find((c) => c.id === this.resourceForm.catalogId);
      if (catCurrent && !this.isAllowedCatalogForEntity(catCurrent, this.effectiveEntityType)) {
        this.resourceForm.catalogId = '';
        this.isCatalogSelectorExpanded = true;
      }
    }
    this.refreshView();
  }

  getColorCategory(parentCategory: string | null | undefined): string {
    const norm = this.normalizeCategory(parentCategory);
    switch (norm) {
      case 'SEGURIDAD':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'SALUD':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'RESCATE':
        return 'bg-orange-50 text-orange-700 border-orange-200';
      default:
        return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  }

  getColorBadgeTypeEntity(entityType: string | null | undefined): string {
    const norm = this.normalizeCategory(entityType);
    switch (norm) {
      case 'SEGURIDAD':
        return 'bg-blue-50 text-blue-700 border-blue-200';
      case 'SALUD':
        return 'bg-emerald-50 text-emerald-700 border-emerald-200';
      case 'RESCATE':
        return 'bg-orange-50 text-orange-700 border-orange-200';
      default:
        return 'bg-slate-50 text-slate-700 border-slate-200';
    }
  }

  getEntityTypeIcon(entityType: string | null | undefined): string {
    const norm = this.normalizeCategory(entityType);
    switch (norm) {
      case 'SEGURIDAD':
        return '🛡️';
      case 'SALUD':
        return '🏥';
      case 'RESCATE':
        return '🔥';
      default:
        return '🏛️';
    }
  }

  getEntityBusinessName(entityId: string): string {
    const ent = this.entities.find((e) => e.id === entityId);
    return ent?.businessName || 'Sin entidad';
  }

  getEntityType(entityId: string): string {
    const ent = this.entities.find((e) => e.id === entityId);
    return ent?.entityType || '';
  }

  getStatusClassName(status: string): string {
    const map: Record<string, string> = {
      DISPONIBLE: 'bg-emerald-100 border-emerald-300 text-emerald-700',
      OCUPADO: 'bg-amber-100 border-amber-300 text-amber-700',
      EN_DESPACHO: 'bg-blue-100 border-blue-300 text-blue-700',
      EN_MANTENIMIENTO: 'bg-rose-100 border-rose-300 text-rose-700',
      FUERA_DE_SERVICIO: 'bg-slate-100 border-slate-300 text-slate-700',
      FUERA_SERVICIO: 'bg-slate-100 border-slate-300 text-slate-700',
      RESERVADO: 'bg-indigo-100 border-indigo-300 text-indigo-700',
      DADO_DE_BAJA: 'bg-slate-100 border-slate-300 text-slate-600 line-through'
    };
    return map[status] || 'bg-slate-100 border-slate-300 text-slate-700';
  }

  getSubstatusClassName(substatus: string): string {
    const map: Record<string, string> = {
      ASIGNADO_PATRULLAJE: 'bg-purple-100 border-purple-300 text-purple-700',
      MANTENIMIENTO_PREVENTIVO: 'bg-amber-100 border-amber-300 text-amber-700',
      MANTENIMIENTO_CORRECTIVO: 'bg-rose-100 border-rose-300 text-rose-700',
      PRESTADO_TEMPORALMENTE: 'bg-orange-100 border-orange-300 text-orange-700',
      EN_COMISION: 'bg-blue-100 border-blue-300 text-blue-700',
      EN_CAPACITACION: 'bg-teal-100 border-teal-300 text-teal-700',
      EN_ENTIDAD_PROPIETARIA: 'bg-sky-100 border-sky-300 text-sky-700',
      ASIGNADO_A_ZONA: 'bg-indigo-100 border-indigo-300 text-indigo-700',
      EN_APOYO_INTERINSTITUCIONAL: 'bg-teal-100 border-teal-300 text-teal-700',
      RETORNANDO: 'bg-cyan-100 border-cyan-300 text-cyan-700'
    };
    return map[substatus] || 'bg-slate-100 border-slate-300 text-slate-700';
  }

  trackByResourceId(index: number, resource: OperationalResource): string {
    return resource.id || index.toString();
  }

  trackByCatalogId(index: number, catalog: Catalog): string {
    return catalog.id || index.toString();
  }

  trackByEntityId(index: number, entity: Entity): string {
    return entity.id || index.toString();
  }

  // %% Reportes %%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%%

  readonly canExport = this.branding.canExport();

  /** Lo que se ve es lo que se exporta: las filas filtradas, con nombres ya resueltos. */
  private getReportRows(): ResourceReportRow[] {
    return this.filteredResources.map((r) => {
      const catalogId = this.resolveCatalogId(r),
        zone = this.resolveZone(r);
      return {
        identifier: r.identificador || r.internalCode || '',
        manager: this.resolveManager(r),
        resource: this.getCatalogVisualLabel(catalogId, r),
        category: this.getCatalogParentCategory(catalogId, r),
        type: this.getCatalogResourceType(catalogId, r),
        entity: this.getEntityBusinessName(this.resolveEntityId(r)),
        zone: zone?.zone ?? null,
        zoneCode: zone?.code ?? null,
        district: zone?.district ?? null,
        status: this.formatText(this.resolveStatus(r)),
        substatus: this.formatText(this.resolveSubstatus(r))
      };
    });
  }

  private getReportFilters(): ResourceReportFilters {
    return {
      status: this.activeFilter === 'TODOS' ? 'Todos' : this.formatText(this.activeFilter),
      search: this.search.trim()
    };
  }

  onDownloadPdf(): Promise<void> {
    return this.exportReport(
      () => this.resourcePdf.generatePdf(this.getReportRows(), this.getReportFilters()),
      'PDF'
    );
  }

  onDownloadExcel(): Promise<void> {
    return this.exportReport(
      () => this.resourceExcel.generateExcel(this.getReportRows(), this.getReportFilters()),
      'Excel'
    );
  }

  private async exportReport(generate: () => Promise<void>, format: string): Promise<void> {
    if (this.isGeneratingReport || !this.filteredResources.length) return;
    this.isGeneratingReport = true;
    this.refreshView();
    try {
      await generate();
      this.showStatusToast(`Reporte ${format} generado exitosamente`, 'success');
    } catch {
      this.showStatusToast(`No se pudo generar el reporte ${format}`, 'error');
    } finally {
      this.isGeneratingReport = false;
      this.refreshView();
    }
  }
}

/** Tipo interno del formulario — desacoplado del modelo de BD */
interface OperationalResourceForm {
  entityId: string;
  catalogId: string; // Mantener por compatibilidad pero opcional
  // Campos de catálogo ahora editables (pertenecen a la misma tabla)
  key: string; // Clave del recurso (ej: PATRULLA_001)
  name: string; // Nombre del recurso (ej: Patrulla Alpha)
  type: string; // Tipo (ej: UNIDAD_MOVIL)
  category: string; // Categoría (ej: SEGURIDAD)
  icon: string; // Icono (ej: icono_patrulla.png)
  // Campos operativos
  identifier: string;
  managerName: string;
  availability: string;
  operationalSubstatus: string;
  status: string;
  zoneName: string;
  zoneCode: string;
  zoneDistrict: string;
}
