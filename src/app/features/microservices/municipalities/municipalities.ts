import { CommonModule, DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectorRef,
  Component,
  OnDestroy,
  OnInit,
  inject,
  DestroyRef,
  ChangeDetectionStrategy
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { Observable, catchError, firstValueFrom, forkJoin, map, of } from 'rxjs';

import { AuthService } from '../../../core/auth/auth.service';
import {
  MunicipalityStatus,
  SaveMunicipalityRequest,
  Municipality,
  MunicipalityType
} from '../../../core/models/municipality';
import { MapService } from '../../../core/services/map';
import { MunicipalityService } from '../../../core/services/municipality';
import { Entity } from '../../../core/models/entity';
import { EntityService } from '../../../core/services/entity';
import { UbigeoMap, UbigeoService } from '../../../core/services/ubigeo.service';
import { ReportBrandingService } from '../../../core/reports/template/report-branding';
import { MunicipalitiesPdfService } from '../../../core/reports/municipalities/municipalities-pdf';
import { MunicipalitiesExcelService } from '../../../core/reports/municipalities/municipalities-excel';
import {
  EntityReportRow,
  MunicipalityReportRow
} from '../../../core/reports/municipalities/municipalities-report';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { lockPageScroll, unlockPageScroll } from '../../../shared/utils/modal-scroll-lock';
import { sanitizePhoneInput } from '../../../shared/utils/phone-util';
import {
  GeoMapPickerComponent,
  GeoPoint
} from '../../../shared/components/geo-map-picker/geo-map-picker';
import { readCurrentPosition } from '../../../core/services/geolocation';
import { CascadingSelectComponent } from '../../../shared/components/cascading-select/cascading-select';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

type StatusFilter = 'TODAS' | MunicipalityStatus;
type FormField = 'ruc' | 'businessName' | 'email' | 'phone' | 'lat' | 'lng' | 'ubigeo';

interface MunicipalityForm {
  id: string | null;
  ruc: string;
  businessName: string;
  email: string;
  phone: string;
  address: string;
  logoUrl: string;
  lat: string;
  lng: string;
  ubigeo: string;
  kind: MunicipalityType;
}

// Mismas reglas que SaveMunicipalityRequest (vg-ms-municipalidades).
const REGEX_RUC = /^20\d{9}$/;
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REGEX_PHONE = /^\+?[0-9 ()-]{6,20}$/;
const MAX_LOGO_MB = 2;

interface Place {
  name: string;
  detail: string;
  lat: number;
  lng: number;
}
const PREFIX = /^municipalidad\s+(provincial|distrital)?\s*(de\s+)?/i;
const CONNECTORS = new Set(['de', 'del', 'la', 'las', 'los', 'el']);

/** "SAN VICENTE DE CAÑETE" → "San Vicente de Cañete" (el UBIGEO INEI viene en mayúsculas). */
function getTitle(s: string): string {
  return s
    .toLowerCase()
    .split(' ')
    .map((p, i) => (i > 0 && CONNECTORS.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1)))
    .join(' ');
}

/**
 * SUPER_ADMIN: alta, edición y suspensión de todas las municipalidades (con la clave de la cuenta titular).
 * MUNICIPALIDAD_ADMIN: solo ve y edita los datos de contacto de la suya.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-municipalities',
  imports: [
    DialogDirective,
    CommonModule,
    FormsModule,
    RouterLink,
    GeoMapPickerComponent,
    CascadingSelectComponent
  ],
  templateUrl: './municipalities.html',
  styleUrl: './municipalities.scss'
})
export class MunicipalitiesPageComponent implements OnInit, OnDestroy {
  private readonly service = inject(MunicipalityService);
  private readonly mapService = inject(MapService);
  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly toast = inject(CivicToastService);
  private readonly entityService = inject(EntityService);
  private readonly ubigeoService = inject(UbigeoService);
  private readonly municipalityPdf = inject(MunicipalitiesPdfService);
  private readonly municipalityExcel = inject(MunicipalitiesExcelService);

  readonly canExport = inject(ReportBrandingService).canExport();
  /** Botón en curso ('pdf', 'xlsx', 'ficha-pdf', 'ficha-xlsx'): los deshabilita y muestra «Generando…» (REP6-16). */
  generatingReport: string | null = null;

  readonly isSuperAdmin = this.auth.isAdmin();
  readonly municipalityTypes: { value: MunicipalityType; name: string; scope: string }[] = [
    { value: 'PROVINCIAL', name: 'Provincial', scope: 'Todos los distritos de su provincia' },
    { value: 'DISTRITAL', name: 'Distrital', scope: 'Solo su distrito' }
  ];
  /** Secciones del formulario: una a la vista, sin desplazar; el índice muestra qué falta. */
  readonly steps: { id: string; title: string; lead: string; fields: FormField[] }[] = [
    {
      id: 'identidad',
      title: 'Identidad y acceso',
      lead: 'Cómo se identifica la municipalidad y con qué ingresa su cuenta titular.',
      fields: ['ruc', 'businessName', 'email']
    },
    {
      id: 'jurisdiccion',
      title: 'Jurisdicción',
      lead: 'Define qué distritos cubre y, con ello, qué entidades le pertenecen.',
      fields: ['ubigeo']
    },
    {
      id: 'sede',
      title: 'Sede',
      lead: 'Ubica el local principal. Busca el lugar o haz clic en el mapa; arrastra el pin para afinar.',
      fields: ['lat', 'lng']
    },
    {
      id: 'contacto',
      title: 'Contacto',
      lead: 'Opcional. Se muestran en la ficha de la municipalidad.',
      fields: ['phone']
    }
  ];
  step = 0;

  municipalities: Municipality[] = [];
  isLoading = false;
  isSaving = false;
  loadError = '';

  statusFilter: StatusFilter = 'TODAS';
  searchQuery = '';
  /** Municipalidad a la espera de confirmar la suspensión. */
  municipalityToSuspend: Municipality | null = null;

  isModalOpen = false;
  form: MunicipalityForm = this.createEmptyForm();
  errors: Partial<Record<FormField, string>> = {};
  modalError = '';

  /** Vista previa local del logo mientras sube (object URL) o el logo ya guardado. */
  logoPreview: string | null = null;
  isUploadingLogo = false;
  logoError = '';

  placeQuery = '';
  places: Place[] = [];
  isSearchingPlace = false;
  isLocating = false;
  placeError = '';

  /** Entidades del alcance (todas para SUPER_ADMIN, las suyas para el admin municipal): resumen en la ficha. */
  entities: Entity[] = [];
  get ubigeo(): UbigeoMap {
    return this.ubigeoService.ubigeoMap();
  }
  selectedMunicipalityId: string | null = null;
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.onLoad();
  }

  /** Ficha visible: la elegida si sigue en la lista filtrada; si no, la primera. */
  get selectedMunicipality(): Municipality | null {
    if (!this.isSuperAdmin) return this.municipalities[0] ?? null;
    const list = this.visible;
    return list.find((m) => m.id === this.selectedMunicipalityId) ?? list[0] ?? null;
  }

  onSelect(m: Municipality): void {
    this.selectedMunicipalityId = m.id;
  }

  getEntitiesOf(m: Municipality): Entity[] {
    // El admin municipal ya recibe solo las suyas, aunque una entidad antigua no traiga municipalityId.
    return this.isSuperAdmin
      ? this.entities.filter((e) => e.municipalityId === m.id)
      : this.entities;
  }

  getEntitiesSummary(m: Municipality): {
    total: number;
    active: number;
    byType: [string, number][];
  } {
    const list = this.getEntitiesOf(m);
    const types = new Map<string, number>();
    list.forEach((e) => types.set(e.entityType, (types.get(e.entityType) ?? 0) + 1));
    return {
      total: list.length,
      active: list.filter((e) => e.status === 'ACTIVO').length,
      byType: [...types].sort((a, b) => b[1] - a[1])
    };
  }

  /** Departamento › provincia › distrito sede, y qué cubre según el tipo. */
  getJurisdiction(m: Municipality): { ruta: string[]; cobertura: string } | null {
    const u = m.ubigeo;
    if (!u || u.length !== 6) return null;
    const path = [u.slice(0, 2), u.slice(0, 4), u].map((c) => getTitle(this.ubigeo[c] ?? c));
    const districts = UbigeoService.getChildren(this.ubigeo, u.slice(0, 4)).length;
    const coverage =
      m.type === 'PROVINCIAL'
        ? `Toda la provincia de ${path[1]}${districts ? ` · ${districts} distritos` : ''}`
        : `Solo el distrito de ${path[2]}`;
    return { ruta: path, cobertura: coverage };
  }

  getEntityType(t: string): string {
    return getTitle((t ?? '').replace(/_/g, ' '));
  }

  getDistrictOf(e: Entity): string {
    return e.ubigeo ? getTitle(this.ubigeo[e.ubigeo] ?? e.ubigeo) : '';
  }

  /** Padrón (lo que muestra la lista) o ficha de una municipalidad con sus entidades. */
  async onExportReport(format: 'pdf' | 'xlsx', record?: Municipality): Promise<void> {
    if (this.generatingReport) return;
    const list = record ? [record] : this.visible;
    if (!list.length) return;
    this.generatingReport = (record ? 'ficha-' : '') + format;
    try {
      if (record) {
        const row = this.getReportRow(record);
        const entityList = this.getReportEntities(record);
        await (format === 'pdf'
          ? this.municipalityPdf.generateRecord(row, entityList)
          : this.municipalityExcel.generateRecord(row, entityList));
      } else {
        const rows = list.map((m) => this.getReportRow(m));
        const filters = {
          status: { TODAS: 'Todas', ACTIVA: 'Activas', SUSPENDIDA: 'Suspendidas' }[
            this.statusFilter
          ],
          search: this.searchQuery.trim()
        };
        await (format === 'pdf'
          ? this.municipalityPdf.generateRegistry(rows, filters)
          : this.municipalityExcel.generateRegistry(
              rows,
              filters,
              list.flatMap((m) => this.getReportEntities(m))
            ));
      }
      this.toast.showSuccess(`Reporte ${format === 'pdf' ? 'PDF' : 'Excel'} generado.`);
    } catch {
      this.toast.showError('No se pudo generar el reporte.');
    } finally {
      this.generatingReport = null;
      this.cdr.markForCheck();
    }
  }

  private getReportRow(m: Municipality): MunicipalityReportRow {
    const j = this.getJurisdiction(m);
    return {
      name: m.businessName,
      ruc: m.ruc,
      type: m.type === 'PROVINCIAL' ? 'Provincial' : m.type === 'DISTRITAL' ? 'Distrital' : '',
      jurisdiction: j ? `${j.ruta.join(' / ')} — ${j.cobertura}` : '',
      phone: m.phone,
      email: m.email,
      address: m.address,
      entities: this.getEntitiesOf(m).length,
      status: m.status === 'ACTIVA' ? 'Activa' : 'Suspendida'
    };
  }

  private getReportEntities(m: Municipality): EntityReportRow[] {
    return this.getEntitiesOf(m).map((e) => ({
      municipality: m.businessName,
      name: e.businessName,
      ruc: e.ruc,
      type: this.getEntityType(e.entityType),
      district: this.getDistrictOf(e),
      status: e.status === 'ACTIVO' ? 'Activa' : 'Inactiva'
    }));
  }

  ngOnDestroy(): void {
    unlockPageScroll(this.document);
  }

  onLoad(): void {
    const mid = this.auth.getMunicipalityId();
    const source: Observable<Municipality[]> = this.isSuperAdmin
      ? this.service.listMunicipalities()
      : this.service.getMunicipality(mid ?? '').pipe(map((m) => [m]));
    this.isLoading = true;
    this.loadError = '';
    // Sin entidades la ficha sigue siendo útil: un fallo ahí no bloquea la página.
    const entities = this.entityService.listEntities().pipe(catchError(() => of([] as Entity[])));
    forkJoin({ list: source, entities: entities })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ list: list, entities: entities }) => {
          this.municipalities = list;
          this.entities = entities;
          this.isLoading = false;
          this.cdr.markForCheck();
        },
        error: (err) => {
          this.loadError = this.getMessage(err, 'No se pudieron cargar las municipalidades.');
          this.isLoading = false;
          this.cdr.markForCheck();
        }
      });
  }

  get visible(): Municipality[] {
    const q = this.searchQuery.trim().toLowerCase();
    return this.municipalities.filter(
      (m) =>
        (this.statusFilter === 'TODAS' || m.status === this.statusFilter) &&
        (!q || m.businessName.toLowerCase().includes(q) || m.ruc.includes(q))
    );
  }

  count(status: StatusFilter): number {
    return status === 'TODAS'
      ? this.municipalities.length
      : this.municipalities.filter((m) => m.status === status).length;
  }

  /** "Municipalidad Provincial de Cañete" → tipo "Municipalidad Provincial", lugar "Cañete". */
  getName(m: Municipality): { kind: string; place: string } {
    const match = m.businessName.match(PREFIX);
    const place = match ? m.businessName.slice(match[0].length).trim() : '';
    return place
      ? { kind: match![0].replace(/\s+de\s*$/i, '').trim(), place: place }
      : { kind: '', place: m.businessName };
  }

  /** Iniciales del lugar para el sello cuando no hay logo (una o dos letras). */
  getInitials(m: Municipality): string {
    const words = this.getName(m)
      .place.split(/\s+/)
      .filter((p) => p && !CONNECTORS.has(p.toLowerCase()));
    if (words.length > 1) return (words[0][0] + words[1][0]).toUpperCase();
    return (words[0]?.[0] ?? '?').toUpperCase();
  }

  onOpenNew(): void {
    this.open(this.createEmptyForm());
  }

  onEdit(m: Municipality): void {
    this.open({
      id: m.id,
      ruc: m.ruc,
      businessName: m.businessName,
      email: m.email ?? '',
      phone: m.phone ?? '',
      address: m.address ?? '',
      logoUrl: m.logoUrl ?? '',
      lat: m.location ? String(m.location.lat) : '',
      lng: m.location ? String(m.location.lng) : '',
      ubigeo: m.ubigeo ?? '',
      kind: m.type ?? 'DISTRITAL'
    });
  }

  /** RUC: solo dígitos, máximo 11. Se escribe en el input para que no aparezcan letras ni un instante. */
  onTypeRuc(input: HTMLInputElement): void {
    const clean = input.value.replace(/\D/g, '').slice(0, 11);
    input.value = clean;
    this.form.ruc = clean;
    // Avisa apenas los dos primeros dígitos no son 20, sin esperar a completar los 11.
    if (this.errors.ruc || (clean.length >= 2 && !clean.startsWith('20')))
      this.onValidateField('ruc');
  }

  onTypePhone(input: HTMLInputElement): void {
    const clean = sanitizePhoneInput(input.value);
    input.value = clean;
    this.form.phone = clean;
    if (this.errors.phone) this.onValidateField('phone');
  }

  async onChooseLogo(file: File | null | undefined): Promise<void> {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      this.logoError = 'El archivo debe ser una imagen (PNG, JPG, SVG o WebP).';
      return;
    }
    if (file.size > MAX_LOGO_MB * 1024 * 1024) {
      this.logoError = `La imagen supera ${MAX_LOGO_MB} MB.`;
      return;
    }
    this.releasePreview();
    this.logoPreview = URL.createObjectURL(file);
    this.logoError = '';
    this.isUploadingLogo = true;
    try {
      this.form.logoUrl = await this.service.uploadLogo(file);
    } catch {
      this.logoError = 'No se pudo subir la imagen. Inténtalo de nuevo.';
      this.onRemoveLogo();
    } finally {
      this.isUploadingLogo = false;
      this.cdr.markForCheck();
    }
  }

  onRemoveLogo(): void {
    this.releasePreview();
    this.logoPreview = null;
    this.form.logoUrl = '';
  }

  get location(): GeoPoint | null {
    return this.form.lat && this.form.lng
      ? { lat: Number(this.form.lat), lng: Number(this.form.lng) }
      : null;
  }

  onSetLocation(p: GeoPoint | null): void {
    this.form.lat = p ? p.lat.toFixed(6) : '';
    this.form.lng = p ? p.lng.toFixed(6) : '';
    if (p) delete this.errors.lat;
  }

  async onUseGps(): Promise<void> {
    if (this.isLocating) return;
    this.isLocating = true;
    try {
      this.onSetLocation(await readCurrentPosition());
    } catch (err) {
      this.toast.showError(
        err instanceof Error && !('code' in err)
          ? err.message
          : 'No se pudo leer tu ubicación. Marca el punto en el mapa.'
      );
    } finally {
      this.isLocating = false;
      this.cdr.markForCheck();
    }
  }

  /** Búsqueda en OpenStreetMap (Nominatim): sin clave; se consulta al enviar, no por tecla, por su límite de uso. El viewbox prioriza Lima sur–Cañete sin excluir el resto del país. */
  async onSearchPlace(): Promise<void> {
    const q = this.placeQuery.trim();
    if (q.length < 3 || this.isSearchingPlace) return;
    this.isSearchingPlace = true;
    this.placeError = '';
    try {
      const data = await firstValueFrom(
        this.mapService.searchAddress(q, {
          format: 'jsonv2',
          countrycodes: 'pe',
          viewbox: '-77.3,-11.9,-75.4,-13.8',
          limit: 5,
          'accept-language': 'es'
        })
      );
      this.places = data.map((d) => {
        // display_name va de lo local a lo general; se muestran distrito, provincia y región para distinguir homónimos.
        const [firstPart, ...rest] = d.display_name
          .split(', ')
          .filter((p) => p !== 'Perú' && !/^\d+$/.test(p));
        return {
          name: d.name || firstPart,
          detail: rest.slice(-3).join(', '),
          lat: Number(d.lat),
          lng: Number(d.lon)
        };
      });
      if (!this.places.length)
        this.placeError = 'Sin resultados. Prueba con el distrito o una calle cercana.';
    } catch {
      this.placeError = 'No se pudo buscar. Marca el punto directamente en el mapa.';
    } finally {
      this.isSearchingPlace = false;
      this.cdr.markForCheck();
    }
  }

  onChoosePlace(l: Place): void {
    this.onSetLocation({ lat: l.lat, lng: l.lng });
    if (!this.form.address.trim())
      this.form.address = [l.name, l.detail].filter(Boolean).join(', ').slice(0, 255);
    this.places = [];
    this.placeQuery = '';
  }

  onCloseModal(): void {
    this.releasePreview();
    this.isModalOpen = false;
    unlockPageScroll(this.document);
  }

  onValidateField(field: FormField): void {
    const msg = this.review(field);
    if (msg) this.errors[field] = msg;
    else delete this.errors[field];
  }

  hasError(field: FormField): boolean {
    return !!this.errors[field];
  }

  /** Ruta y cobertura del distrito elegido en el formulario, para confirmarlo antes de guardar. */
  get formJurisdiction(): { ruta: string[]; cobertura: string } | null {
    return this.getJurisdiction({ ubigeo: this.form.ubigeo, type: this.form.kind } as Municipality);
  }

  get ubigeoLevels() {
    return UbigeoService.buildLevels(this.ubigeo, this.form.ubigeo);
  }

  onUbigeoLevelChange(change: { digits: number; code: string }): void {
    this.form.ubigeo = UbigeoService.resolveSelection(
      this.form.ubigeo,
      '',
      change.digits,
      change.code
    );
    this.onValidateField('ubigeo');
  }

  getStepWithError(i: number): boolean {
    return this.steps[i].fields.some((c) => this.errors[c]);
  }

  /** Resumen bajo cada sección del índice: el dato clave o lo que falta. */
  getStepStatus(i: number): { text: string; isReady: boolean } {
    if (this.getStepWithError(i)) return { text: 'Revisar', isReady: false };
    const f = this.form;
    switch (this.steps[i].id) {
      case 'identidad':
        return f.ruc.length === 11 && f.businessName.trim()
          ? { text: f.ruc, isReady: true }
          : { text: 'Pendiente', isReady: false };
      case 'jurisdiccion':
        return f.ubigeo.length === 6
          ? { text: getTitle(this.ubigeo[f.ubigeo] ?? f.ubigeo), isReady: true }
          : { text: 'Sin distrito', isReady: false };
      case 'sede':
        return f.lat
          ? { text: 'Ubicada en el mapa', isReady: true }
          : { text: 'Sin marcar', isReady: false };
      default:
        return f.phone
          ? { text: 'Registrado', isReady: true }
          : { text: 'Opcional', isReady: false };
    }
  }

  async onSave(): Promise<void> {
    (['ruc', 'razonSocial', 'email', 'telefono', 'lat', 'lng', 'ubigeo'] as FormField[]).forEach(
      (c) => this.onValidateField(c)
    );
    if (Object.keys(this.errors).length) {
      this.step = this.steps.findIndex((_, i) => this.getStepWithError(i));
      this.modalError = 'Revise los datos marcados en esta sección.';
      return;
    }
    const f = this.form;
    const body: SaveMunicipalityRequest = {
      ruc: f.ruc.trim(),
      businessName: f.businessName.trim(),
      email: f.email.trim() || null,
      phone: f.phone.trim() || null,
      address: f.address.trim() || null,
      logoUrl: f.logoUrl.trim() || null,
      location: { lat: Number(f.lat), lng: Number(f.lng) },
      ubigeo: f.ubigeo,
      type: f.kind
    };
    this.isSaving = true;
    this.modalError = '';
    try {
      await firstValueFrom(
        f.id ? this.service.updateMunicipality(f.id, body) : this.service.createMunicipality(body)
      );
      this.toast.showSuccess(
        f.id
          ? 'Municipalidad actualizada.'
          : 'Municipalidad creada. Se envió la contraseña temporal a su email.'
      );
      this.onCloseModal();
      this.onLoad();
    } catch (err) {
      this.modalError = this.getMessage(err, 'No se pudo guardar la municipalidad.');
      this.toast.showError(this.modalError);
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }

  /** Suspender corta el acceso de todo su personal: pide confirmación. Reactivar es directo. */
  onToggleStatus(m: Municipality): void {
    if (m.status === 'ACTIVA') this.municipalityToSuspend = m;
    else this.changeStatus(m);
  }

  onConfirmSuspension(): void {
    const m = this.municipalityToSuspend;
    this.municipalityToSuspend = null;
    if (m) this.changeStatus(m);
  }

  async onResendPassword(m: Municipality): Promise<void> {
    this.isSaving = true;
    try {
      await firstValueFrom(this.service.resendPassword(m.id));
      this.toast.showSuccess(`Contraseña temporal enviada a ${m.email}.`);
    } catch (err) {
      this.toast.showError(this.getMessage(err, 'No se pudo enviar la contraseña.'));
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }

  private async changeStatus(m: Municipality): Promise<void> {
    const next = m.status === 'ACTIVA' ? 'SUSPENDIDA' : 'ACTIVA';
    this.isSaving = true;
    try {
      await firstValueFrom(this.service.changeStatus(m.id, next));
      this.toast.showSuccess(
        next === 'ACTIVA'
          ? 'Municipalidad reactivada.'
          : 'Municipalidad suspendida: su personal ya no podrá ingresar.'
      );
      this.onLoad();
    } catch (err) {
      this.toast.showError(this.getMessage(err, 'No se pudo cambiar el estado.'));
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }

  private review(field: FormField): string {
    const f = this.form;
    switch (field) {
      case 'ruc':
        if (f.ruc.length >= 2 && !f.ruc.startsWith('20'))
          return 'El RUC de una municipalidad empieza con 20 (persona jurídica).';
        return REGEX_RUC.test(f.ruc.trim()) ? '' : 'El RUC debe tener 11 dígitos.';
      case 'businessName':
        return f.businessName.trim() ? '' : 'La razón social es obligatoria.';
      case 'email':
        // Obligatorio: ahí llega la contraseña temporal de la cuenta titular.
        if (!f.email.trim()) return 'El email es obligatorio.';
        return REGEX_EMAIL.test(f.email.trim()) ? '' : 'Email inválido.';
      case 'phone':
        return !f.phone.trim() || REGEX_PHONE.test(f.phone.trim()) ? '' : 'Teléfono inválido.';
      // lat y lng vienen del mapa: un solo mensaje, en 'lat'.
      case 'lat':
        return f.lat.trim() && f.lng.trim() ? '' : 'Marca la ubicación en el mapa.';
      case 'lng':
        return '';
      case 'ubigeo':
        return /^\d{6}$/.test(f.ubigeo)
          ? ''
          : 'Elige el departamento, la provincia y el distrito sede.';
    }
  }

  private open(form: MunicipalityForm): void {
    this.form = form;
    this.logoPreview = form.logoUrl || null;
    this.logoError = '';
    this.placeQuery = '';
    this.places = [];
    this.placeError = '';
    this.errors = {};
    this.modalError = '';
    this.step = 0;
    this.isModalOpen = true;
    lockPageScroll(this.document);
  }

  private releasePreview(): void {
    if (this.logoPreview?.startsWith('blob:')) URL.revokeObjectURL(this.logoPreview);
  }

  private createEmptyForm(): MunicipalityForm {
    return {
      id: null,
      ruc: '',
      businessName: '',
      email: '',
      phone: '',
      address: '',
      logoUrl: '',
      lat: '',
      lng: '',
      ubigeo: '',
      kind: 'DISTRITAL'
    };
  }

  private getMessage(err: unknown, defaultValue: string): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 409) return 'Ya existe una municipalidad con ese RUC.';
      if (err.status === 403) return 'No tiene permisos sobre esta municipalidad.';
      const data = err.error?.data ?? err.error;
      const firstError = Array.isArray(data?.errors) ? data.errors[0] : undefined;
      if (typeof firstError?.message === 'string') return firstError.message;
      if (typeof data?.message === 'string') return data.message;
      if (typeof err.error?.message === 'string') return err.error.message;
    }
    return defaultValue;
  }

  onSelectStatusFilter(status: string): void {
    this.statusFilter = status as StatusFilter;
  }

  onClearFilters(): void {
    this.searchQuery = '';
    this.statusFilter = 'TODAS';
  }

  onGoToStep(step: number): void {
    this.step = step;
  }

  onPreviousStep(): void {
    this.step -= 1;
  }

  onNextStep(): void {
    this.step += 1;
  }

  onCancelSuspend(): void {
    this.municipalityToSuspend = null;
  }

  onLogoFileChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    void this.onChooseLogo(input.files?.[0]);
    input.value = '';
  }
}
