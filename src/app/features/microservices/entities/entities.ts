import { Municipality } from '../../../core/models/municipality';
import { MunicipalityService } from '../../../core/services/municipality';
import { CommonModule, DOCUMENT, isPlatformBrowser } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  NgZone,
  OnInit,
  inject,
  PLATFORM_ID,
  DestroyRef,
  ChangeDetectionStrategy
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { OsmMapComponent, GeoPoint } from '../../../shared/components/osm-map/osm-map';
import { firstValueFrom, forkJoin, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import Swal from 'sweetalert2';

import { AuthService } from '../../../core/auth/auth.service';
import { Entity } from '../../../core/models/entity';
import { OperationalResource } from '../../../core/models/operational-resource';
import { EntityService } from '../../../core/services/entity';
import { OperationalResourceService } from '../../../core/services/operational-resource';
import { lockPageScroll, unlockPageScroll } from '../../../shared/utils/modal-scroll-lock';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { CascadingSelectComponent } from '../../../shared/components/cascading-select/cascading-select';
import { MapService } from '../../../core/services/map';
import { UbigeoService } from '../../../core/services/ubigeo.service';
import { ReportBrandingService } from '../../../core/reports/template/report-branding';
import { EntityExcelService } from '../../../core/reports/entity/entity-excel';
import { EntityPdfService } from '../../../core/reports/entity/entity-pdf';
import { EntityReportRow, EntityReportFilters } from '../../../core/reports/entity/entity-report';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

type EntityModalMode = 'create' | 'view' | 'edit';
type EntityStatusFilter = 'TODOS' | 'ACTIVO' | 'INACTIVO';

type EntityField =
  | 'roleId'
  | 'municipalityId'
  | 'ruc'
  | 'businessName'
  | 'entityType'
  | 'status'
  | 'password'
  | 'securityPin'
  | 'baseLocation'
  | 'ubigeo'
  | 'contactData'
  | 'contactPhone'
  | 'contactEmail';

const VALID_ENTITY_TYPES: ReadonlySet<string> = new Set(['SALUD', 'SEGURIDAD', 'BOMBEROS']);

// Debe coincidir con CAPABILITIES_BY_ENTITY_TYPE de vg-ms-entidades (EntityUseCaseImpl).
const CAPABILITIES_BY_ENTITY_TYPE: Readonly<Record<string, readonly string[]>> = {
  SEGURIDAD: ['SEGURIDAD', 'ROBO', 'VIOLENCIA', 'VIOLENCIA_GENERO', 'PANICO'],
  BOMBEROS: ['INCENDIO', 'EXPLOSION'],
  SALUD: ['SALUD', 'EMERGENCIA_MEDICA', 'MEDICA']
};

const ROLES_AVAILABLE = [
  { id: '660000000000000000000003', nombre: 'ROL DE ENTIDAD' }
  // Puedes agregar más roles aquí si el backend los tiene
];

const REGEX_RUC = /^(20|10)\d{9}$/; // RUC inicia con 20 o 10 + 9 dígitos
const REGEX_ROLE_ID = /^[A-Za-z0-9_-]{3,50}$/;
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/; // Email genérico válido
const REGEX_PHONE = /^[\d-]{3,}$/;
const REGEX_PIN = /^\d{4,6}$/;
const REGEX_PASSWORD_FUERTE = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-entities',
  imports: [DialogDirective, CommonModule, FormsModule, OsmMapComponent, CascadingSelectComponent],
  templateUrl: './entities.html',
  styleUrl: './entities.scss'
})
export class EntitiesPageComponent implements OnInit {
  entities: Entity[] = [];
  filteredEntities: Entity[] = [];

  resourcesByEntity: Record<string, number> = {};

  isLoading = false;
  isSaving = false;
  loadError = '';

  search = '';
  /** Llega desde la ficha de Municipalidades (?municipalidad=id); vacío = todas. */
  municipalityFilter = '';
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  statusFilter: EntityStatusFilter = 'TODOS';

  isModalOpen = false;
  modalMode: EntityModalMode = 'create';

  selectedEntity: Entity | null = null;

  baseLocationText = '{}';
  contactDataText = '{}';

  entityForm: Entity = this.createEmptyForm();

  /** Mapa de errores por campo. Se vacía cuando el campo es válido. */
  errors: Partial<Record<EntityField, string>> = {};

  exampleLocationJson =
    '{"direccion": "Av. Principal 123", "latitud": -13.0829, "longitud": -76.3706}';
  exampleContactJson = '{"telefono": "914 500 473", "email": "contacto@entidad.gob.pe"}';

  // ── Mapa (OpenStreetMap) ──────────────────────────────────────
  mapCenter: GeoPoint = { lat: -13.0829, lng: -76.3706 }; // Cañete, Lima
  mapMarkerPosition: GeoPoint | null = null;
  selectedCoordinates: { lat: number; lng: number } | null = null;

  // Campos de contacto individuales (más user-friendly que JSON)
  contactPhone = '';
  contactEmail = '';
  contactAddress = '';

  // Campos de ubicación geográfica (se llenan automáticamente desde el mapa)
  contactDistrict = '';
  contactProvince = '';
  contactDepartment = '';

  // Prefijo del RUC seleccionado por el usuario (20 o 10)
  rucPrefix: '20' | '10' = '20';

  /** Getter: los 9 dígitos del RUC después del prefijo ("20" o "10") */
  get rucSuffix(): string {
    const ruc = this.entityForm.ruc ?? '';
    if (ruc.startsWith('20')) {
      this.rucPrefix = '20';
      return ruc.slice(2);
    }
    if (ruc.startsWith('10')) {
      this.rucPrefix = '10';
      return ruc.slice(2);
    }
    return ruc;
  }

  /** Cuando el usuario escribe en el sufijo, ensamblamos el RUC completo con el prefijo seleccionado */
  onRucSuffixChange(suffix: string): void {
    // Solo permitir dígitos
    const onlyDigits = suffix.replace(/\D/g, '').slice(0, 9);
    this.entityForm.ruc = this.rucPrefix + onlyDigits;
    this.onValidateField('ruc');
  }

  /** Cuando el usuario cambia el prefijo (20 o 10) */
  onRucPrefixChange(prefix: '20' | '10'): void {
    this.rucPrefix = prefix;
    const suffix = this.rucSuffix;
    this.entityForm.ruc = prefix + suffix;
    this.onValidateField('ruc');
  }

  filters: { label: string; value: EntityStatusFilter }[] = [
    { label: 'TODOS', value: 'TODOS' },
    { label: 'ACTIVOS', value: 'ACTIVO' },
    { label: 'INACTIVOS', value: 'INACTIVO' }
  ];

  // Opciones para los desplegables
  readonly rolesAvailable = ROLES_AVAILABLE;
  /** Tipos de emergencia atendibles: se asignan solos segun el tipo de entidad. */
  get assignedEmergencyTypes(): string[] {
    return [
      ...(CAPABILITIES_BY_ENTITY_TYPE[this.entityForm.entityType?.trim().toUpperCase()] ?? [])
    ];
  }

  /** Inyección por field para los helpers de rol — más limpio que sumar 4 params al constructor. */
  private readonly authService = inject(AuthService);
  private readonly document = inject(DOCUMENT);
  private readonly toast = inject(CivicToastService);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly branding = inject(ReportBrandingService);
  private readonly entityPdf = inject(EntityPdfService);
  private readonly entityExcel = inject(EntityExcelService);

  /** True solo si el usuario es SUPER_ADMIN. */
  readonly isAdmin = this.authService.isAdmin();
  /** Admin municipal: gestiona todas las entidades de su municipalidad (el backend filtra la lista). */
  readonly isMunicipalAdmin = this.authService.isMunicipalityAdmin();
  /** Solo SUPER_ADMIN elige la municipalidad de una entidad nueva. */
  municipalities: Municipality[] = [];
  /** ID de la entidad del usuario (null para ADMIN). */
  readonly currentEntityId = this.authService.getEntityId();
  /** True si el usuario está restringido al ámbito de su entidad. */
  readonly isEntityScoped = !this.isAdmin && !!this.currentEntityId;
  /** True si estamos en el navegador (no en SSR). */
  readonly isBrowser = isPlatformBrowser(this.platformId);

  // ── Exportación de reportes ──────────────────────────────────────────────
  readonly canExport = this.branding.canExport();
  isExporting = false;

  private readonly entityService = inject(EntityService);
  private readonly municipalityService = inject(MunicipalityService);
  private readonly resourceService = inject(OperationalResourceService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);
  private readonly mapService = inject(MapService);
  private readonly destroyRef = inject(DestroyRef);
  readonly ubigeoMap = inject(UbigeoService).ubigeoMap;

  ngOnInit(): void {
    this.municipalityFilter = this.route.snapshot.queryParamMap.get('municipalidad') ?? '';
    this.onLoadData();
    if (this.isAdmin) {
      this.municipalityService
        .listMunicipalities()
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: (list) => {
            this.municipalities = list;
            this.refreshView();
          },
          error: () => this.toast.showError('No se pudieron cargar las municipalidades')
        });
    } else if (this.isMunicipalAdmin) {
      const mid = this.authService.getMunicipalityId();
      if (mid)
        this.municipalityService
          .getMunicipality(mid)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: (m) => {
              this.municipalities = [m];
              this.refreshView();
            },
            error: () => this.toast.showError('No se pudo cargar su municipalidad')
          });
    }
  }

  /** Prefijo UBIGEO de la municipalidad de la entidad: limita el distrito elegible ('' = sin límite, valida el backend). */
  get prefixUbigeo(): string {
    const id = this.entityForm.municipalityId ?? this.authService.getMunicipalityId();
    return UbigeoService.getJurisdiction(this.municipalities.find((m) => m.id === id));
  }

  get ubigeoLevels() {
    return UbigeoService.buildLevels(this.ubigeoMap(), this.entityForm.ubigeo, this.prefixUbigeo);
  }

  onUbigeoLevelChange(change: { digits: number; code: string }): void {
    this.entityForm.ubigeo = UbigeoService.resolveSelection(
      this.entityForm.ubigeo,
      this.prefixUbigeo,
      change.digits,
      change.code
    );
    this.onValidateField('ubigeo');
  }

  getMunicipalityName(id: string | null | undefined): string {
    return this.municipalities.find((m) => m.id === id)?.businessName ?? '';
  }

  /**
   * Fuerza la detección de cambios tras una operación async.
   *
   * Garantiza el re-render incluso si el callback resuelve fuera de la zona
   * de Angular (ej. modo zoneless o respuestas HTTP vía fetch nativo).
   */
  private refreshView(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      // El componente puede haber sido destruido; ignoramos silenciosamente.
    }
  }

  createEmptyForm(): Entity {
    return {
      roleId: '660000000000000000000003',
      ruc: this.rucPrefix, // Usar el prefijo seleccionado (20 o 10)
      businessName: '',
      entityType: '',
      password: '',
      securityPin: '',
      baseLocation: {},
      ubigeo: '',
      contactData: {},
      status: 'ACTIVO',
      createdAt: null
    };
  }

  onLoadData(): void {
    this.isLoading = true;
    this.loadError = '';
    this.refreshView();

    // Si el usuario está limitado al alcance de su entidad, evitamos traer todas
    // las entidades del sistema: pedimos solo la suya por ID y los recursos
    // filtrados por entidad propietaria. Esto respeta el principio de mínimo
    // privilegio aunque el backend ya devuelva 403 en otras llamadas.
    const isEntityScoped = this.isEntityScoped && !!this.currentEntityId;

    const entities$ = isEntityScoped
      ? this.entityService.getById(this.currentEntityId!).pipe(
          catchError((err) => {
            console.error('Error cargando entidad del usuario:', err);
            return of(null as unknown as Entity);
          })
        )
      : this.entityService.listEntities().pipe(
          catchError((err) => {
            console.error('Error cargando entidades:', err);
            return of([] as Entity[]);
          })
        );

    const resources$ = isEntityScoped
      ? this.resourceService.getByEntity(this.currentEntityId!).pipe(
          catchError((err) => {
            console.error('❌ Error cargando recursos de la entidad:', err);
            console.error('   Status:', err.status);
            console.error('   Mensaje:', err.message);
            console.error('   URL:', err.url);
            return of([] as OperationalResource[]);
          })
        )
      : this.resourceService.listResources().pipe(
          catchError((err) => {
            console.error('❌ Error cargando recursos (listar todos):', err);
            console.error('   Status:', err.status);
            console.error('   Mensaje:', err.message);
            console.error('   URL:', err.url);
            return of([] as OperationalResource[]);
          })
        );

    forkJoin({ entities: entities$, resources: resources$ })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ entities, resources }) => {
          this.ngZone.run(() => {
            if (Array.isArray(entities)) {
              this.entities = entities;
            } else if (entities) {
              this.entities = [entities as Entity];
            } else {
              this.entities = [];
            }

            // Limpieza de console.logs innecesarios

            this.resourcesByEntity = {};
            (resources || []).forEach((resource: OperationalResource) => {
              // El backend devuelve indistintamente `entidadPropietariaId` (nuevo)
              // o `entidadPertenecienteId` (legacy). Soportamos ambos.
              const entityId = resource?.entidadPropietariaId ?? resource?.entidadPertenecienteId;

              if (entityId) {
                this.resourcesByEntity[entityId] = (this.resourcesByEntity[entityId] || 0) + 1;
              }
            });

            this.onApplyFilters();
            this.isLoading = false;
            this.refreshView();
          });
        },
        error: (error) => {
          this.ngZone.run(() => {
            console.error('Error cargando entidades:', error);
            this.entities = [];
            this.filteredEntities = [];
            this.resourcesByEntity = {};
            this.loadError = 'No se pudieron cargar las entidades.';
            this.isLoading = false;
            this.refreshView();
          });
        }
      });
  }

  /** True si el usuario puede modificar esta entidad (CRUD). */
  canEdit(entity: Entity | null): boolean {
    if (this.isAdmin || this.isMunicipalAdmin) return true;
    if (!entity || !this.currentEntityId) return false;
    return entity.id === this.currentEntityId;
  }

  /** True si puede crear nuevas entidades (SUPER_ADMIN o admin municipal). */
  get canCreate(): boolean {
    return this.isAdmin || this.isMunicipalAdmin;
  }

  onApplyFilters(): void {
    const text = this.search.trim().toLowerCase();

    this.filteredEntities = this.entities.filter((entity) => {
      const isStatusMatch = this.statusFilter === 'TODOS' || entity.status === this.statusFilter;

      const content = [
        entity.id,
        entity.roleId,
        entity.ruc,
        entity.businessName,
        entity.entityType,
        entity.status,
        this.getPhone(entity),
        this.getEmail(entity),
        this.getAddress(entity)
      ]
        .join(' ')
        .toLowerCase();

      const isSearchMatch = !text || content.includes(text);

      const isMunicipalityMatch =
        !this.municipalityFilter || entity.municipalityId === this.municipalityFilter;

      return isStatusMatch && isSearchMatch && isMunicipalityMatch;
    });
  }

  onRemoveMunicipalityFilter(): void {
    this.municipalityFilter = '';
    this.router.navigate([], { queryParams: {} });
    this.onApplyFilters();
  }

  countByStatus(status: 'ACTIVO' | 'INACTIVO'): number {
    return this.entities.filter((e) => e.status === status).length;
  }

  onSelectFilter(filter: EntityStatusFilter): void {
    this.statusFilter = filter;
    this.onApplyFilters();
  }

  onOpenCreate(): void {
    if (!this.canCreate) return;

    Swal.fire({
      title: '¿Agregar nueva entidad?',
      text: 'Vas a registrar una nueva entidad operativa en el sistema.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#c2410c',
      cancelButtonColor: '#475569',
      confirmButtonText: 'Sí, agregar',
      cancelButtonText: 'Cancelar',
      reverseButtons: true
    }).then((result) => {
      if (!result.isConfirmed) return;

      this.ngZone.run(() => {
        this.modalMode = 'create';
        this.selectedEntity = null;
        this.entityForm = this.createEmptyForm();
        this.baseLocationText = '{}';
        this.contactDataText = '{}';
        this.contactPhone = '';
        this.contactEmail = '';
        this.contactAddress = '';
        this.contactDistrict = '';
        this.contactProvince = '';
        this.contactDepartment = '';
        this.selectedCoordinates = null;

        // Resetear marcador de Google Maps
        this.mapMarkerPosition = null;

        this.errors = {};
        this.isModalOpen = true;
        lockPageScroll(this.document);
        this.cdr.markForCheck();
        this.cdr.detectChanges();

        if (this.isBrowser) {
          // Google Maps se inicializa automáticamente en el template
          // Solo necesitamos resetear el marcador
          setTimeout(() => {
            this.mapMarkerPosition = null;
            this.selectedCoordinates = null;
          }, 100);
        }
      });
    });
  }

  onOpenView(entity: Entity): void {
    this.modalMode = 'view';
    this.selectedEntity = entity;
    this.entityForm = { ...entity };
    this.baseLocationText = this.convertObjectToText(entity.baseLocation);
    this.contactDataText = this.convertObjectToText(entity.contactData);
    this.loadContactDataFromEntity(entity);
    this.errors = {};
    this.isModalOpen = true;
    lockPageScroll(this.document);

    if (this.isBrowser) {
      // Cargar ubicación para Google Maps en modo VER
      setTimeout(() => {
        this.loadLocationForView(entity);
      }, 100);
    }
  }

  onOpenDirectEdit(entity: Entity): void {
    if (!this.canEdit(entity)) return;

    // Guardar referencia antes de mostrar la alerta
    const entityForEdit = { ...entity };

    // Mostrar confirmación antes de editar
    Swal.fire({
      title: '¿Editar esta entidad?',
      text: 'Podrás modificar todos los datos de la entidad',
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#c2410c',
      cancelButtonColor: '#475569',
      confirmButtonText: 'Sí, editar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        this.modalMode = 'edit';
        this.selectedEntity = entityForEdit;
        this.entityForm = { ...entityForEdit };
        this.baseLocationText = this.convertObjectToText(entityForEdit.baseLocation);
        this.contactDataText = this.convertObjectToText(entityForEdit.contactData);
        this.loadContactDataFromEntity(entityForEdit);
        this.errors = {};
        this.isModalOpen = true;
        lockPageScroll(this.document);

        // Forzar detección de cambios
        this.cdr.markForCheck();
        this.refreshView();

        if (this.isBrowser) {
          // Cargar ubicación para Google Maps
          setTimeout(() => {
            this.loadLocationFromEntity(entityForEdit);
          }, 100);
        }
      }
    });
  }

  openEditFromDetail(): void {
    if (!this.selectedEntity) return;
    if (!this.canEdit(this.selectedEntity)) return;

    // Guardar referencia antes de mostrar la alerta
    const entityForEdit = { ...this.selectedEntity };

    // Mostrar confirmación antes de editar
    Swal.fire({
      title: '¿Editar esta entidad?',
      text: 'Podrás modificar todos los datos de la entidad',
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#c2410c',
      cancelButtonColor: '#475569',
      confirmButtonText: 'Sí, editar',
      cancelButtonText: 'Cancelar',
      reverseButtons: true
    }).then((result) => {
      if (result.isConfirmed) {
        // Ejecutar dentro de ngZone
        this.ngZone.run(() => {
          // Cambiar a modo editar
          this.modalMode = 'edit';

          // Cargar datos del formulario
          this.entityForm = {
            ...entityForEdit,
            password: '',
            securityPin: ''
          };

          this.baseLocationText = this.convertObjectToText(entityForEdit.baseLocation);
          this.contactDataText = this.convertObjectToText(entityForEdit.contactData);
          this.loadContactDataFromEntity(entityForEdit);
          this.errors = {};

          // Resetear el marcador de Google Maps para edición
          this.mapMarkerPosition = null;

          // Forzar múltiples detecciones de cambios
          this.cdr.markForCheck();
          this.refreshView();

          // Esperar un tick y forzar de nuevo
          setTimeout(() => {
            this.cdr.markForCheck();
            this.refreshView();
          }, 0);

          if (this.isBrowser) {
            // Cargar ubicación para Google Maps
            setTimeout(() => {
              this.loadLocationFromEntity(entityForEdit);
            }, 100);
          }
        });
      }
    });
  }

  onCloseModal(): void {
    this.isModalOpen = false;
    unlockPageScroll(this.document);
    this.isSaving = false;
    this.selectedEntity = null;
    this.entityForm = this.createEmptyForm();
    this.baseLocationText = '{}';
    this.contactDataText = '{}';
    this.errors = {};
  }

  // ── Validaciones tipadas ─────────────────────────────────────────────────

  /** Devuelve el primer mensaje de error de un campo, o '' si es válido. */
  private reviewField(field: EntityField): string {
    switch (field) {
      case 'roleId': {
        const value = (this.entityForm.roleId ?? '').trim();
        if (!value) return 'El rol ID es obligatorio.';
        // Aceptar IDs de MongoDB (24 caracteres hexadecimales) o formato legacy
        if (value.length === 24 && /^[0-9a-fA-F]{24}$/.test(value)) {
          return ''; // ID de MongoDB válido
        }
        if (!REGEX_ROLE_ID.test(value)) {
          return 'Solo letras, números, guion y guion bajo (3 a 50 caracteres).';
        }
        return '';
      }
      case 'ruc': {
        const value = (this.entityForm.ruc ?? '').trim();
        if (!value) return 'El RUC es obligatorio.';
        if (!/^\d+$/.test(value)) return 'El RUC solo puede contener dígitos.';
        if (value.length !== 11)
          return 'Ingresa exactamente 9 dígitos (el prefijo 20 o 10 ya está incluido).';
        if (!REGEX_RUC.test(value))
          return 'El RUC debe iniciar con 20 (Persona Jurídica) o 10 (Persona Natural).';
        return '';
      }
      case 'businessName': {
        const value = (this.entityForm.businessName ?? '').trim();
        if (!value) return 'La razón social es obligatoria.';
        if (value.length < 3) return 'Mínimo 3 caracteres.';
        if (value.length > 200) return 'Máximo 200 caracteres.';
        return '';
      }
      case 'ubigeo':
        return /^\d{6}$/.test(this.entityForm.ubigeo ?? '')
          ? ''
          : 'Elige el distrito donde opera la entidad.';
      case 'municipalityId': {
        // Solo SUPER_ADMIN la elige al crear; al admin municipal se la asigna el backend.
        if (!this.isAdmin || this.entityForm.id) return '';
        return this.entityForm.municipalityId ? '' : 'Selecciona la municipalidad.';
      }
      case 'entityType': {
        const value = (this.entityForm.entityType ?? '').trim();
        if (!value) return 'Selecciona un tipo de entidad.';
        if (!VALID_ENTITY_TYPES.has(value)) return 'Tipo de entidad no válido.';
        return '';
      }
      case 'status': {
        // El estado ya no se valida en el formulario, siempre es ACTIVO al crear
        return '';
      }
      case 'password': {
        const value = this.entityForm.password ?? '';
        // En edición es opcional (vacío = no se cambia); en crear es obligatoria.
        if (this.modalMode === 'create') {
          if (!value) return 'La contraseña es obligatoria al crear.';
          if (!REGEX_PASSWORD_FUERTE.test(value)) {
            return 'Mínimo 8 caracteres con al menos una letra y un número.';
          }
          return '';
        }
        if (value && !REGEX_PASSWORD_FUERTE.test(value)) {
          return 'Si la cambias, mínimo 8 caracteres con letra y número.';
        }
        return '';
      }
      case 'securityPin': {
        const value = this.entityForm.securityPin ?? '';
        if (this.modalMode === 'create') {
          if (!value) return 'El PIN es obligatorio al crear.';
          if (!REGEX_PIN.test(value)) return 'El PIN debe tener entre 4 y 6 dígitos numéricos.';
          return '';
        }
        if (value && !REGEX_PIN.test(value)) {
          return 'El PIN debe tener entre 4 y 6 dígitos numéricos.';
        }
        return '';
      }
      case 'baseLocation': {
        // No es obligatorio tener una ubicación, pero si hay coordenadas debe haber dirección
        if (this.selectedCoordinates && !this.contactAddress.trim()) {
          return 'Si seleccionas una ubicación en el mapa, proporciona una dirección.';
        }
        return '';
      }
      case 'contactPhone': {
        const tel = this.contactPhone.trim();
        if (tel && tel.length < 3) return 'El teléfono debe tener al menos 3 dígitos.';
        if (tel && !REGEX_PHONE.test(tel)) {
          return 'El teléfono solo debe contener números y guiones.';
        }
        return '';
      }
      case 'contactEmail': {
        const email = this.contactEmail.trim();
        if (email && !REGEX_EMAIL.test(email)) {
          return 'Ingresa un correo electrónico válido (Ej: contacto@entidad.gob.pe)';
        }
        return '';
      }
      case 'contactData': {
        return '';
      }
    }
  }

  /** Se invoca desde el HTML al perder foco o al cambiar el valor. */
  onValidateField(field: EntityField): void {
    const message = this.reviewField(field);
    if (message) {
      this.errors[field] = message;
    } else {
      delete this.errors[field];
    }
  }

  /** Hay error visible para el campo. */
  hasError(field: EntityField): boolean {
    return !!this.errors[field];
  }

  get isFormValid(): boolean {
    const fields: EntityField[] = [
      'roleId',
      'municipalityId',
      'ruc',
      'businessName',
      'entityType',
      'password',
      'securityPin',
      'baseLocation',
      'ubigeo',
      'contactPhone',
      'contactEmail'
    ];

    return fields.every((c) => !this.reviewField(c));
  }

  private validateJsonLocation(text: string): string {
    const value = (text ?? '').trim();
    if (!value || value === '{}') return '';
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      return 'JSON inválido. Revisa la sintaxis.';
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return 'Debe ser un objeto JSON.';
    }
    const obj = parsed as Record<string, unknown>;

    const lat = obj['latitud'] ?? obj['lat'] ?? obj['latitude'];
    if (lat !== undefined && lat !== null && lat !== '') {
      const n = Number(lat);
      if (Number.isNaN(n) || n < -90 || n > 90) {
        return 'La latitud debe ser un número entre -90 y 90.';
      }
    }
    const lng = obj['longitud'] ?? obj['lng'] ?? obj['lon'] ?? obj['longitude'];
    if (lng !== undefined && lng !== null && lng !== '') {
      const n = Number(lng);
      if (Number.isNaN(n) || n < -180 || n > 180) {
        return 'La longitud debe ser un número entre -180 y 180.';
      }
    }
    return '';
  }

  private validateJsonContact(text: string): string {
    const value = (text ?? '').trim();
    if (!value || value === '{}') return '';
    let parsed: unknown;
    try {
      parsed = JSON.parse(value);
    } catch {
      return 'JSON inválido. Revisa la sintaxis.';
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return 'Debe ser un objeto JSON.';
    }
    const obj = parsed as Record<string, unknown>;

    const email = obj['email'] ?? obj['correo'];
    if (typeof email === 'string' && email && !REGEX_EMAIL.test(email)) {
      return 'Ingresa un correo electrónico válido (Ej: contacto@entidad.gob.pe)';
    }
    const phone = obj['telefono'] ?? obj['celular'] ?? obj['phone'];
    if (typeof phone === 'string' && phone && !REGEX_PHONE.test(phone)) {
      return 'El teléfono debe tener entre 7 y 20 caracteres (dígitos, espacios, +, -, paréntesis).';
    }
    return '';
  }

  onSaveEntity(): void {
    if (this.modalMode === 'view') return;

    if (!this.validateForm()) {
      return;
    }

    const entityForSave = this.prepareEntityForSend();

    // Confirmación antes de enviar
    const isCreating = this.modalMode === 'create';
    Swal.fire({
      title: '¿Confirmar registro?',
      html: `
        <p class="text-slate-600 text-sm">${
          isCreating
            ? '¿Ya revisaste todos los datos ingresados? Una vez creada la entidad podrás editarla desde el panel.'
            : '¿Ya revisaste los cambios realizados? Se actualizarán los datos de la entidad.'
        }
        </p>`,
      icon: 'info',
      showCancelButton: true,
      confirmButtonColor: '#c2410c',
      cancelButtonColor: '#475569',
      confirmButtonText: isCreating ? 'Sí, registrar entidad' : 'Sí, guardar cambios',
      cancelButtonText: 'Revisar nuevamente',
      reverseButtons: true
    }).then((result) => {
      if (!result.isConfirmed) return;

      this.isSaving = true;

      if (this.modalMode === 'create') {
        console.log('📤 Enviando creación al backend...');
        this.entityService
          .createEntity(entityForSave)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => {
              this.isSaving = false;
              this.onCloseModal();
              this.onLoadData();
              this.toast.showSuccess('Entidad registrada correctamente.');
            },
            error: (error) => {
              console.error('Error al crear entidad:', error);
              this.isSaving = false;
              this.toast.showError('No se pudo registrar la entidad. Revise los datos.');
            }
          });
      }

      if (this.modalMode === 'edit' && this.entityForm.id) {
        console.log('📤 Enviando actualización al backend...');
        this.entityService
          .updateEntity(this.entityForm.id, entityForSave)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe({
            next: () => {
              this.isSaving = false;
              this.onCloseModal();
              this.onLoadData();
              this.toast.showSuccess('Entidad actualizada.');
            },
            error: (error) => {
              console.error('Error al editar entidad:', error);
              this.isSaving = false;
              this.toast.showError('No se pudo actualizar la entidad.');
            }
          });
      }
    });
  }

  /** Reejecuta todas las validaciones y deja el mapa de errores listo para mostrar. */
  validateForm(): boolean {
    const fields: EntityField[] = [
      'roleId',
      'municipalityId',
      'ruc',
      'businessName',
      'entityType',
      'password',
      'securityPin',
      'baseLocation',
      'ubigeo',
      'contactPhone',
      'contactEmail'
    ];
    fields.forEach((c) => this.onValidateField(c));

    const firstError = fields.find((c) => this.errors[c]);
    if (firstError) {
      this.toast.showError(this.errors[firstError] as string);
      return false;
    }
    return true;
  }

  onChangeStatus(entity: Entity): void {
    if (!entity.id) return;
    if (!this.canEdit(entity)) return;

    const isDeactivation = entity.status === 'ACTIVO';
    const action = isDeactivation ? 'desactivar' : 'reactivar';

    Swal.fire({
      title: `¿${action.charAt(0).toUpperCase() + action.slice(1)} entidad?`,
      html: `
        <p class="text-slate-700 mb-2">
          <strong>${entity.businessName}</strong>
        </p>
        <p class="text-sm text-slate-600">
          ${
            isDeactivation
              ? 'La entidad quedará <strong>INACTIVA</strong> (eliminación lógica). Sus recursos también se desactivarán.'
              : 'La entidad será <strong>REACTIVADA</strong> y podrá volver a operar.'
          }
        </p>
      `,
      icon: isDeactivation ? 'warning' : 'question',
      showCancelButton: true,
      confirmButtonColor: isDeactivation ? '#ef4444' : '#10b981',
      cancelButtonColor: '#475569',
      confirmButtonText: `Sí, ${action}`,
      cancelButtonText: 'Cancelar',
      reverseButtons: true
    }).then((result) => {
      if (result.isConfirmed) {
        const operation = isDeactivation
          ? this.entityService.deactivateEntity(entity.id!)
          : this.entityService.activateEntity(entity.id!);

        operation.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
          next: () => {
            this.ngZone.run(() => {
              this.onLoadData();

              Swal.fire({
                title: isDeactivation ? '¡Entidad desactivada!' : '¡Entidad reactivada!',
                html: `
                  <p class="text-slate-700">
                    <strong>${entity.businessName}</strong>
                  </p>
                  <p class="text-sm text-slate-600 mt-2">
                    ${
                      isDeactivation
                        ? 'La entidad ha sido desactivada correctamente (eliminación lógica)'
                        : 'La entidad ha sido reactivada y puede operar nuevamente'
                    }
                  </p>
                `,
                icon: 'success',
                confirmButtonColor: '#0ea5e9',
                confirmButtonText: 'Aceptar',
                timer: 3000
              });
            });
          },
          error: (error) => {
            this.ngZone.run(() => {
              console.error(`Error al ${action} entidad:`, error);

              Swal.fire({
                title: 'Error',
                text: `No se pudo ${action} la entidad. ${error.error?.message || ''}`,
                icon: 'error',
                confirmButtonColor: '#dc2626',
                confirmButtonText: 'Aceptar'
              });

              this.refreshView();
            });
          }
        });
      }
    });
  }

  getEntityResources(entity: Entity): number {
    if (!entity.id) return 0;
    return this.resourcesByEntity[entity.id] || 0;
  }

  getPhone(entity: Entity): string {
    return String(
      entity.contactData?.['telefono'] ||
        entity.contactData?.['celular'] ||
        entity.contactData?.['phone'] ||
        '-'
    );
  }

  getEmail(entity: Entity): string {
    return String(entity.contactData?.['email'] || entity.contactData?.['correo'] || '-');
  }

  getAddress(entity: Entity): string {
    return String(entity.baseLocation?.['direccion'] || entity.baseLocation?.['address'] || '-');
  }

  getLatitude(entity: Entity): string {
    return String(
      entity.baseLocation?.['latitud'] ||
        entity.baseLocation?.['lat'] ||
        entity.baseLocation?.['latitude'] ||
        '-'
    );
  }

  getLongitude(entity: Entity): string {
    return String(
      entity.baseLocation?.['longitud'] ||
        entity.baseLocation?.['lng'] ||
        entity.baseLocation?.['lon'] ||
        entity.baseLocation?.['longitude'] ||
        '-'
    );
  }

  convertObjectToText(object: Record<string, unknown> | null | undefined): string {
    if (!object) return '{}';
    return JSON.stringify(object, null, 2);
  }

  convertTextToObject(text: string): Record<string, unknown> {
    try {
      const value = JSON.parse(text || '{}');
      return value && typeof value === 'object' ? value : {};
    } catch {
      return {};
    }
  }

  formatText(value: string | null | undefined): string {
    if (!value) return '-';

    return value
      .toLowerCase()
      .replaceAll('_', ' ')
      .replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  getTypeClassName(type: string): string {
    switch (type) {
      case 'SALUD':
        return 'civic-badge civic-badge--success';
      case 'SEGURIDAD':
      case 'POLICIA':
        return 'civic-badge civic-badge--primary';
      case 'RESCATE':
      case 'BOMBEROS':
        return 'civic-badge civic-badge--warning';
      default:
        return 'civic-badge civic-badge--teal';
    }
  }

  trackByEntityId(index: number, entity: Entity): string {
    return entity.id || entity.ruc || String(index);
  }

  /**
   * Formatea el texto de tipo de emergencia para mostrarlo.
   */
  formatEmergencyType(type: string): string {
    return type.replace(/_/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
  }

  // ── Métodos del mapa ──────────────────────────────────

  /**
   * Maneja el clic en el mapa para seleccionar ubicación.
   */
  onMapClick({ lat, lng }: GeoPoint): void {
    if (this.modalMode === 'view') return;

    // Actualizar posición del marcador
    this.mapMarkerPosition = { lat, lng };

    // Guardar coordenadas
    this.selectedCoordinates = { lat, lng };

    // ✅ Forzar detección inmediata
    this.cdr.markForCheck();

    // Obtener dirección desde coordenadas
    this.getAddressFromLatLng(lat, lng);
  }

  /**
   * Carga la ubicación en el mapa para el modo VER (solo lectura).
   */
  private loadLocationForView(entity: Entity): void {
    if (!entity.baseLocation) return;

    const lat = Number(
      entity.baseLocation['latitud'] ||
        entity.baseLocation['lat'] ||
        entity.baseLocation['latitude'] ||
        0
    );

    const lng = Number(
      entity.baseLocation['longitud'] ||
        entity.baseLocation['lng'] ||
        entity.baseLocation['lon'] ||
        entity.baseLocation['longitude'] ||
        0
    );

    if (lat !== 0 && lng !== 0) {
      this.selectedCoordinates = { lat, lng };
      this.mapMarkerPosition = { lat, lng };
      this.mapCenter = { lat, lng };
    } else {
      this.selectedCoordinates = null;
      this.mapMarkerPosition = null;
    }
  }

  /**
   * Obtiene la dirección a partir de coordenadas usando Nominatim (geocoding gratuito).
   * Extrae automáticamente: dirección, distrito, provincia y departamento.
   */
  private getAddressFromLatLng(lat: number, lng: number): void {
    this.mapService
      .getAddress({ lat, lng })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.ngZone.run(() => {
            // Dirección completa
            this.contactAddress = data.display_name || '';

            // Extraer campos geográficos del objeto "address"
            if (data.address) {
              // Distrito (city, town, village, etc.)
              this.contactDistrict =
                data.address.city ||
                data.address.town ||
                data.address.village ||
                data.address.municipality ||
                data.address.suburb ||
                data.address.neighbourhood ||
                data.address.hamlet ||
                '';

              // Provincia (region en Perú, county en otros países)
              this.contactProvince =
                data.address.region || data.address.county || data.address.state_district || '';

              // Departamento
              this.contactDepartment = data.address.state || '';
            }

            // Forzar detección de cambios
            this.cdr.markForCheck();
            this.refreshView();

            setTimeout(() => {
              this.cdr.markForCheck();
              this.refreshView();
            }, 0);
          });
        },
        error: (error) => console.error('Error geocoding:', error)
      });
  }

  /**
   * Carga los datos de contacto desde una entidad a los campos individuales.
   */
  private loadContactDataFromEntity(entity: Entity): void {
    if (!entity.contactData) {
      this.contactPhone = '';
      this.contactEmail = '';
    } else {
      this.contactPhone = String(
        entity.contactData['telefono'] ||
          entity.contactData['celular'] ||
          entity.contactData['phone'] ||
          ''
      );

      this.contactEmail = String(entity.contactData['email'] || entity.contactData['correo'] || '');
    }

    // ✅ Cargar campos geográficos desde ubicacion_base (sin fallbacks hardcodeados)
    if (entity.baseLocation) {
      this.contactDistrict = String(entity.baseLocation['distrito'] || '');
      this.contactProvince = String(entity.baseLocation['provincia'] || '');
      this.contactDepartment = String(entity.baseLocation['departamento'] || '');
    } else {
      this.contactDistrict = '';
      this.contactProvince = '';
      this.contactDepartment = '';
    }
  }

  /**
   * Carga la ubicación desde una entidad al mapa.
   */
  private loadLocationFromEntity(entity: Entity): void {
    if (!entity.baseLocation) {
      this.contactAddress = '';
      this.selectedCoordinates = null;
      this.mapMarkerPosition = null;
      return;
    }

    const lat = Number(
      entity.baseLocation['latitud'] ||
        entity.baseLocation['lat'] ||
        entity.baseLocation['latitude'] ||
        0
    );

    const lng = Number(
      entity.baseLocation['longitud'] ||
        entity.baseLocation['lng'] ||
        entity.baseLocation['lon'] ||
        entity.baseLocation['longitude'] ||
        0
    );

    this.contactAddress = String(
      entity.baseLocation['description'] ||
        entity.baseLocation['direccion'] ||
        entity.baseLocation['address'] ||
        ''
    );

    if (lat !== 0 && lng !== 0 && this.isBrowser) {
      // Actualizar coordenadas y marcador para Google Maps
      this.selectedCoordinates = { lat, lng };
      this.mapMarkerPosition = { lat, lng };
      this.mapCenter = { lat, lng };
    } else {
      this.selectedCoordinates = null;
      this.mapMarkerPosition = null;
    }
  }

  /**
   * Prepara los datos de contacto y ubicación para enviar al servidor.
   */
  prepareEntityForSend(): Entity {
    const trimmedRoleId = this.entityForm.roleId?.trim() ?? '';
    const trimmedUbigeo = this.entityForm.ubigeo?.trim() ?? '';
    const trimmedMunicipalityId = this.entityForm.municipalityId?.trim() ?? '';
    const entity: Entity = {
      roleId: trimmedRoleId,
      ruc: this.entityForm.ruc.trim(),
      businessName: this.entityForm.businessName.trim(),
      entityType: this.entityForm.entityType.trim(),
      status: this.modalMode === 'create' ? 'ACTIVO' : this.entityForm.status.trim(),
      baseLocation: this.buildLocationBase(),
      ubigeo: trimmedUbigeo || null,
      municipalityId: trimmedMunicipalityId || null,
      contactData: this.buildContactData(),
      handledEmergencyTypes: this.assignedEmergencyTypes
    };

    if (!trimmedRoleId) {
      delete (entity as Partial<Entity>).roleId;
    }

    if (this.modalMode === 'edit' && this.entityForm.id) {
      entity.id = this.entityForm.id;
    }

    if (this.entityForm.password?.trim()) {
      entity.password = this.entityForm.password.trim();
    }

    if (this.entityForm.securityPin?.trim()) {
      entity.securityPin = this.entityForm.securityPin.trim();
    }

    return entity;
  }

  /**
   * Construye el objeto de ubicación base según el contrato de LocationRequest (lat, lng, description).
   */
  private buildLocationBase(): Record<string, unknown> | null {
    if (!this.selectedCoordinates) {
      return null;
    }

    const location: Record<string, unknown> = {
      lat: this.selectedCoordinates.lat,
      lng: this.selectedCoordinates.lng
    };

    const addressParts = [
      this.contactAddress.trim(),
      this.contactDistrict.trim(),
      this.contactProvince.trim(),
      this.contactDepartment.trim()
    ].filter(Boolean);

    if (addressParts.length > 0) {
      location['description'] = addressParts.join(', ').slice(0, 200);
    }

    return location;
  }

  /**
   * Construye el objeto de datos de contacto desde los campos individuales.
   */
  private buildContactData(): Record<string, unknown> {
    const contact: Record<string, unknown> = {};

    if (this.contactPhone.trim()) {
      contact['telefono'] = this.contactPhone.trim();
    }

    if (this.contactEmail.trim()) {
      contact['email'] = this.contactEmail.trim();
    }

    return contact;
  }

  /**
   * Busca una dirección y centra el mapa en ella usando Nominatim.
   * Solo centra el mapa. El usuario debe hacer clic para capturar datos geográficos.
   */
  async onSearchAddress(): Promise<void> {
    if (!this.contactAddress.trim() || !this.isBrowser) return;

    try {
      const data = await firstValueFrom(this.mapService.searchAddress(this.contactAddress));

      if (data && data[0]) {
        this.ngZone.run(() => {
          const lat = parseFloat(data[0].lat);
          const lng = parseFloat(data[0].lon);

          // Centrar mapa
          this.mapCenter = { lat, lng };
          this.mapMarkerPosition = { lat, lng };
          this.selectedCoordinates = { lat, lng };

          this.refreshView();
        });
      } else {
        alert('No se pudo encontrar la dirección. Intenta con otro formato.');
      }
    } catch (error) {
      console.error('❌ Error buscando dirección:', error);
      alert('Error al buscar la dirección.');
    }
  }

  // ── Exportar reportes (PDF / Excel) ──────────────────────────────────────

  /** Genera las filas del reporte con los nombres ya resueltos */
  private getReportRows(): EntityReportRow[] {
    return this.filteredEntities.map((e) => {
      const location = e.baseLocation || {};
      const contact = e.contactData || {};

      return {
        ruc: e.ruc || '-',
        businessName: e.businessName || '-',
        entityType: this.formatText(e.entityType),
        status: this.formatText(e.status),
        phone: String(contact['telefono'] || contact['celular'] || contact['phone'] || '-'),
        email: String(contact['email'] || contact['correo'] || '-'),
        address: String(location['direccion'] || location['address'] || '-'),
        district: String(location['distrito'] || '-'),
        province: String(location['provincia'] || '-'),
        department: String(location['departamento'] || '-'),
        municipality: this.getMunicipalityName(e.municipalityId),
        registrationDate: e.createdAt
      };
    });
  }

  /** Filtros aplicados al reporte */
  private getReportFilters(): EntityReportFilters {
    return {
      status: this.statusFilter === 'TODOS' ? 'Todos' : this.formatText(this.statusFilter),
      entityType: 'Todos' // Se puede agregar filtro por tipo si se requiere
    };
  }

  onExportExcel(): Promise<void> {
    return this.exportReport(
      () => this.entityExcel.generateExcel(this.getReportRows(), this.getReportFilters()),
      'Excel'
    );
  }

  onExportPdf(): Promise<void> {
    return this.exportReport(
      () => this.entityPdf.generatePdf(this.getReportRows(), this.getReportFilters()),
      'PDF'
    );
  }

  private async exportReport(generate: () => Promise<void>, format: string): Promise<void> {
    if (this.isExporting || !this.filteredEntities.length) return;
    this.isExporting = true;
    try {
      await generate();
      this.toast.showSuccess(`${format} exportado con éxito.`);
    } catch (error) {
      console.error(`Error al generar ${format}:`, error);
      this.toast.showError(`No se pudo generar el ${format}.`);
    } finally {
      this.isExporting = false;
    }
  }
}
