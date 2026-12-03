import { CommonModule, DOCUMENT } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  NgZone,
  OnDestroy,
  OnInit,
  inject,
  ChangeDetectionStrategy,
  DestroyRef
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

import { AuthService, ROLES } from '../../../core/auth/auth.service';
import {
  AdminCreateUserRequest,
  ExistingStaff,
  AdminUser,
  getUserFullName
} from '../../../core/models/user';
import { UserAdminService } from '../../../core/services/user-admin';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { ReportBrandingService } from '../../../core/reports/template/report-branding';
import { UsersPdfService } from '../../../core/reports/users/users-pdf';
import { UsersExcelService } from '../../../core/reports/users/users-excel';
import { UserReportRow } from '../../../core/reports/users/users-report';
import { lockPageScroll, unlockPageScroll } from '../../../shared/utils/modal-scroll-lock';
import {
  formatTypedPhone,
  sanitizePhoneInput,
  validatePhonePeru
} from '../../../shared/utils/phone-util';
import { filterName, syncInput } from '../../../shared/utils/input-util';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

type FormField = 'dni' | 'password' | 'firstName' | 'lastName' | 'phone' | 'email' | 'roleId';
/** Con un DNI ya registrado estos datos son los del usuario y no se editan: solo se agrega el rol. */
const EXISTING_FIELDS: FormField[] = ['password', 'firstName', 'lastName', 'phone', 'email'];

const REGEX_DNI = /^\d{8}$/;
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REGEX_NAME = /^[\p{L}\s'.-]+$/u;
const MIN_PASSWORD_LENGTH = 6;

function reviewName(value: string, label: string): string {
  const clean = (value ?? '').trim();
  if (!clean) return `${label} son obligatorios.`;
  if (clean.length < 2) return `${label} deben tener al menos 2 caracteres.`;
  if (!REGEX_NAME.test(clean))
    return `${label} solo pueden contener letras, espacios, apóstrofes y guiones.`;
  return '';
}

interface StaffRole {
  /** Se envía el nombre del rol: vg-ms-usuarios resuelve el ObjectId. */
  id: string;
  label: string;
}

const OPERATOR_ROLE: StaffRole = { id: ROLES.OPERADOR_ENTIDAD, label: 'Operador' };
const ANALYST_ROLE: StaffRole = { id: ROLES.ANALISTA, label: 'Analista (solo lectura)' };
const MUNICIPAL_ADMIN_ROLE: StaffRole = {
  id: ROLES.MUNICIPALIDAD_ADMIN,
  label: 'Administrador municipal'
};

const ROLE_LABEL: Record<string, string> = {
  [ROLES.OPERADOR_ENTIDAD]: 'Operador',
  [ROLES.ANALISTA]: 'Analista',
  [ROLES.MUNICIPALIDAD_ADMIN]: 'Administrador municipal',
  [ROLES.ENTIDAD_ADMIN]: 'Administrador de entidad',
  [ROLES.CIUDADANO]: 'Ciudadano'
};

interface StaffForm {
  dni: string;
  password: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  roleId: string;
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-entity-staff',
  imports: [DialogDirective, CommonModule, FormsModule],
  templateUrl: './entity-staff.html',
  styleUrl: './entity-staff.scss'
})
export class EntityStaffPageComponent implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly userService = inject(UserAdminService);
  private readonly auth = inject(AuthService);
  private readonly document = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);
  private readonly toast = inject(CivicToastService);
  private readonly userPdf = inject(UsersPdfService);
  private readonly userExcel = inject(UsersExcelService);
  readonly canExport = inject(ReportBrandingService).canExport();
  /** Botón en curso ('pdf' o 'xlsx'): los deshabilita y muestra «Generando…» (REP6-16). */
  generatingReport: 'pdf' | 'xlsx' | null = null;

  /** Personal municipal (sin entidad): analistas y, solo la cuenta titular, otros admins municipales. */
  readonly isMunicipal = this.auth.isMunicipalScope();
  readonly availableRoles: StaffRole[] = this.isMunicipal
    ? this.auth.isOwner()
      ? [ANALYST_ROLE, MUNICIPAL_ADMIN_ROLE]
      : [ANALYST_ROLE]
    : [OPERATOR_ROLE, ANALYST_ROLE];
  readonly fullName = getUserFullName;

  staff: AdminUser[] = [];
  filtered: AdminUser[] = [];
  selected: AdminUser | null = null;

  isLoading = false;
  isSaving = false;
  loadError = '';
  searchQuery = '';
  statusFilter: 'TODOS' | 'ACTIVO' | 'INACTIVO' = 'TODOS';

  isModalOpen = false;
  form: StaffForm = this.createEmptyForm();
  modalError = '';
  errors: Partial<Record<FormField, string>> = {};
  /** Usuario ya registrado con el DNI del formulario (p. ej. un ciudadano que pasa a ser operador). */
  existing: ExistingStaff | null = null;
  isSearchingDni = false;

  readonly statusFilters = [
    { label: 'Todos', value: 'TODOS' as const },
    { label: 'Activos', value: 'ACTIVO' as const },
    { label: 'Inactivos', value: 'INACTIVO' as const }
  ];

  ngOnInit(): void {
    this.onLoad();
  }

  ngOnDestroy(): void {
    this.lockScroll(false);
  }

  get entityName(): string {
    return (
      this.auth.session()?.entidad?.razonSocial ??
      this.auth.getEntityType() ??
      (this.isMunicipal ? 'tu municipalidad' : 'tu entidad')
    );
  }

  onLoad(): void {
    this.isLoading = true;
    this.loadError = '';
    this.userService
      .listEntityStaff()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (rows) => {
          this.ngZone.run(() => {
            this.staff = rows;
            this.onApplyFilters();
            this.isLoading = false;
            this.cdr.markForCheck();
          });
        },
        error: (err) => {
          this.ngZone.run(() => {
            this.loadError = err instanceof Error ? err.message : 'No se pudo cargar el personal.';
            this.isLoading = false;
            this.cdr.markForCheck();
          });
        }
      });
  }

  onApplyFilters(): void {
    const q = this.searchQuery.trim().toLowerCase();
    this.filtered = this.staff
      .filter((u) => {
        if (this.statusFilter !== 'TODOS' && (u.estado ?? '').toUpperCase() !== this.statusFilter) {
          return false;
        }
        if (!q) return true;
        const blob = [u.dni, u.nombres, u.apellidos, u.email, u.telefono]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return blob.includes(q);
      })
      .sort((a, b) => this.getNameIndex(a).localeCompare(this.getNameIndex(b), 'es'));
    // Conserva la ficha abierta (con datos al día) si sigue en la lista; si no, abre la primera.
    this.selected =
      this.filtered.find((u) => u.id === this.selected?.id) ?? this.filtered[0] ?? null;
  }

  count(filter: 'TODOS' | 'ACTIVO' | 'INACTIVO'): number {
    return filter === 'TODOS'
      ? this.staff.length
      : filter === 'ACTIVO'
        ? this.getActiveCount()
        : this.getInactiveCount();
  }

  getNameIndex(u: AdminUser): string {
    return [u.apellidos, u.nombres].filter(Boolean).join(', ') || u.dni;
  }

  getInitialsOf(name: string): string {
    return (
      name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('') || '?'
    );
  }

  getStatusLabel(status?: string | null): string {
    const e = (status ?? '').toUpperCase();
    return e === 'ACTIVO' ? 'Activo' : e === 'SUSPENDIDO' ? 'Suspendido' : 'Inactivo';
  }

  onClearFilters(): void {
    this.searchQuery = '';
    this.statusFilter = 'TODOS';
    this.onApplyFilters();
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery.trim() || this.statusFilter !== 'TODOS';
  }

  getActiveCount(): number {
    return this.staff.filter((u) => (u.estado ?? '').toUpperCase() === 'ACTIVO').length;
  }

  getInactiveCount(): number {
    return this.staff.filter((u) => (u.estado ?? '').toUpperCase() === 'INACTIVO').length;
  }

  /** Lo que se ve es lo que se exporta; el alcance (municipal o entidad) lo fija el JWT. */
  async onExportReport(format: 'pdf' | 'xlsx'): Promise<void> {
    if (this.generatingReport || !this.filtered.length) return;
    const rows: UserReportRow[] = this.filtered.map((u) => ({
      name: this.fullName(u),
      dni: u.dni,
      role: this.getRoleLabel(u),
      phone: u.telefono,
      email: u.email,
      status: u.estado,
      createdAt: u.creadoEn
    }));
    const filters = {
      status: this.statusFilters.find((f) => f.value === this.statusFilter)!.label,
      search: this.searchQuery.trim()
    };
    const scope = this.isMunicipal ? ('municipal' as const) : ('entity' as const);
    const institution = this.isMunicipal ? undefined : this.auth.session()?.entidad?.razonSocial;
    this.generatingReport = format;
    try {
      await (format === 'pdf'
        ? this.userPdf.generatePdf(scope, rows, filters, institution)
        : this.userExcel.generateExcel(scope, rows, filters, institution));
      this.toast.showSuccess(`Reporte ${format === 'pdf' ? 'PDF' : 'Excel'} generado.`);
    } catch {
      this.toast.showError('No se pudo generar el reporte.');
    } finally {
      this.generatingReport = null;
      this.cdr.markForCheck();
    }
  }

  getRoleLabel(u: AdminUser): string {
    // Rol de panel primero: un ciudadano incorporado como personal conserva CIUDADANO.
    const firstNames = u.roles ?? [];
    const role = firstNames.find((r) => r !== ROLES.CIUDADANO) ?? firstNames[0];
    return (role && ROLE_LABEL[role]) ?? 'Personal';
  }

  onOpenModal(): void {
    this.form = this.createEmptyForm();
    this.existing = null;
    this.errors = {};
    this.modalError = '';
    this.isModalOpen = true;
    this.lockScroll(true);
  }

  onCloseModal(): void {
    this.isModalOpen = false;
    this.errors = {};
    this.modalError = '';
    this.lockScroll(false);
  }

  onDniInput(value: string, el?: HTMLInputElement): void {
    const dni = (value ?? '').replace(/\D/g, '').slice(0, 8);
    syncInput(el, dni);
    if (dni === this.form.dni) return;
    this.form.dni = dni;
    if (this.existing) {
      // Cambió el DNI: se descartan los datos rellenados del usuario anterior.
      this.existing = null;
      Object.assign(this.form, { firstName: '', lastName: '', phone: '', email: '' });
    }
    this.onValidateField('dni');
    if (dni.length === 8) void this.searchDni(dni);
  }

  private async searchDni(dni: string): Promise<void> {
    this.isSearchingDni = true;
    try {
      const res = await firstValueFrom(this.userService.searchStaffByDni(dni));
      if (this.form.dni !== dni || !res.hasExistingUser) return;
      this.existing = res;
      Object.assign(this.form, {
        firstName: res.firstName ?? '',
        lastName: res.lastName ?? '',
        phone: res.phone ?? '',
        email: res.email ?? '',
        password: ''
      });
      EXISTING_FIELDS.forEach((c) => delete this.errors[c]);
    } catch (err) {
      if (this.form.dni === dni) {
        this.errors['dni'] = err instanceof Error ? err.message : 'No se pudo verificar el DNI.';
      }
    } finally {
      this.isSearchingDni = false;
      this.cdr.markForCheck();
    }
  }

  onPhoneInput(value: string, el?: HTMLInputElement): void {
    this.form.phone = formatTypedPhone(sanitizePhoneInput(value));
    syncInput(el, this.form.phone);
    this.onValidateField('phone');
  }

  onNameInput(field: 'firstName' | 'lastName', value: string, el?: HTMLInputElement): void {
    this.form[field] = filterName(value);
    syncInput(el, this.form[field]);
    this.onValidateField(field);
  }

  onValidateField(field: FormField): void {
    if (this.existing && EXISTING_FIELDS.includes(field)) {
      delete this.errors[field];
      return;
    }
    const f = this.form;
    let msg = '';
    switch (field) {
      case 'dni': {
        const dni = f.dni.trim();
        if (!dni) msg = 'El DNI es obligatorio.';
        else if (!/^\d+$/.test(dni)) msg = 'El DNI solo puede contener dígitos.';
        else if (!REGEX_DNI.test(dni)) msg = 'El DNI debe tener exactamente 8 dígitos.';
        break;
      }
      case 'password':
        if (!f.password) msg = 'La contraseña es obligatoria.';
        else if (f.password.length < MIN_PASSWORD_LENGTH)
          msg = `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
        break;
      case 'firstName':
        msg = reviewName(f.firstName, 'Los nombres');
        break;
      case 'lastName':
        msg = reviewName(f.lastName, 'Los apellidos');
        break;
      case 'phone':
        // validarTelefonoPeru devuelve el mensaje de error, o '' si el número es válido.
        msg = validatePhonePeru(f.phone);
        break;
      case 'email': {
        const email = f.email.trim();
        if (email.length > 120) msg = 'El email es demasiado largo (máx. 120 caracteres).';
        else if (email && !REGEX_EMAIL.test(email))
          msg = 'Formato de email no válido (ej. nombre@correo.com).';
        break;
      }
      case 'roleId':
        if (!f.roleId) msg = 'Seleccione un rol.';
        break;
    }
    if (msg) this.errors[field] = msg;
    else delete this.errors[field];
  }

  hasError(field: FormField): boolean {
    return !!this.errors[field];
  }

  async onSave(): Promise<void> {
    (
      ['dni', 'password', 'firstName', 'lastName', 'phone', 'email', 'roleId'] as FormField[]
    ).forEach((c) => this.onValidateField(c));
    if (Object.keys(this.errors).length || this.isSearchingDni) {
      this.modalError = this.isSearchingDni
        ? 'Verificando el DNI, intente de nuevo.'
        : 'Revise los datos del formulario.';
      return;
    }

    const f = this.form;
    const existing = this.existing;
    // A un usuario existente solo se le agrega el rol: no se envían contraseña ni contacto (el backend no los cambia).
    const body: AdminCreateUserRequest = existing
      ? {
          dni: f.dni.trim(),
          firstName: f.firstName.trim() || '-',
          lastName: f.lastName.trim() || '-',
          roleIds: [f.roleId]
        }
      : {
          dni: f.dni.trim(),
          password: f.password,
          firstName: f.firstName.trim(),
          lastName: f.lastName.trim(),
          phone: sanitizePhoneInput(f.phone) || undefined,
          email: f.email.trim() || undefined,
          roleIds: [f.roleId]
        };

    this.isSaving = true;
    this.modalError = '';
    try {
      await firstValueFrom(this.userService.createEntityStaff(body));
      this.toast.showSuccess(
        existing
          ? 'Rol agregado al usuario existente. Ingresa al panel con su DNI y su contraseña actual.'
          : 'Usuario creado. Ya puede ingresar al panel con su DNI.'
      );
      this.onCloseModal();
      this.onLoad();
    } catch (err) {
      this.modalError = err instanceof Error ? err.message : 'No se pudo crear el usuario.';
      this.toast.showError(this.modalError);
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }

  async onToggleStatus(u: AdminUser): Promise<void> {
    const current = (u.estado ?? '').toUpperCase();
    if (current === 'SUSPENDIDO') return;
    const next: 'ACTIVO' | 'INACTIVO' = current === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO';
    this.isSaving = true;
    try {
      await firstValueFrom(this.userService.changeEntityStaffStatus(u.id, next));
      this.toast.showSuccess(next === 'ACTIVO' ? 'Usuario activado.' : 'Usuario desactivado.');
      this.onLoad();
    } catch (err) {
      this.toast.showError(err instanceof Error ? err.message : 'No se pudo cambiar el estado.');
    } finally {
      this.isSaving = false;
      this.cdr.markForCheck();
    }
  }

  private createEmptyForm(): StaffForm {
    return {
      dni: '',
      password: '',
      firstName: '',
      lastName: '',
      phone: '',
      email: '',
      roleId: this.availableRoles[0].id
    };
  }

  private lockScroll(shouldBlock: boolean): void {
    if (shouldBlock) lockPageScroll(this.document);
    else unlockPageScroll(this.document);
  }

  onSelectStatusFilter(status: EntityStaffPageComponent['statusFilter']): void {
    this.statusFilter = status;
    this.onApplyFilters();
  }

  onSelectStaff(user: AdminUser): void {
    this.selected = user;
  }
}
