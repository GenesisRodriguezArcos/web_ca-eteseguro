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
import { Observable, firstValueFrom, of } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

import {
  AdminCreateUserRequest,
  AdminUpdateUserRequest,
  AdminUser,
  getUserFullName
} from '../../../core/models/user';
import { UserAdminService } from '../../../core/services/user-admin';
import { lockPageScroll, unlockPageScroll } from '../../../shared/utils/modal-scroll-lock';
import {
  formatTypedPhone,
  sanitizePhoneInput,
  validatePhonePeru
} from '../../../shared/utils/phone-util';
import { syncInput } from '../../../shared/utils/input-util';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { ReportBrandingService } from '../../../core/reports/template/report-branding';
import { UsersPdfService } from '../../../core/reports/users/users-pdf';
import { UsersExcelService } from '../../../core/reports/users/users-excel';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

type UserMode = 'create' | 'edit';
type UserField = 'dni' | 'password' | 'firstName' | 'lastName' | 'phone' | 'email';

const REGEX_DNI = /^\d{8}$/;
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const REGEX_NAME = /^[\p{L}\s'.-]+$/u;
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 128;
const MIN_NAME_LENGTH = 2;
const MAX_NAME_LENGTH = 80;

interface ConfirmationModal {
  title: string;
  message: string;
  confirmLabel: string;
  isDanger?: boolean;
  action: () => void | Promise<void>;
}

interface UserForm {
  dni: string;
  password: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
}

function getInitial(text: string): string {
  const c = (text ?? '').trim().normalize('NFD').charAt(0).toUpperCase();
  return /[A-ZÑ]/.test(c) ? c : '#';
}

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-users',
  imports: [DialogDirective, CommonModule, FormsModule],
  templateUrl: './users.html',
  styleUrl: './users.scss'
})
export class UsersPageComponent implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly userAdminService = inject(UserAdminService);
  private readonly document = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);
  private readonly toast = inject(CivicToastService);
  private readonly userPdf = inject(UsersPdfService);
  private readonly userExcel = inject(UsersExcelService);
  readonly canExport = inject(ReportBrandingService).canExport();
  /** Botón en curso ('pdf' o 'xlsx'): los deshabilita y muestra «Generando…» (REP6-16). */
  generatingReport: 'pdf' | 'xlsx' | null = null;

  users: AdminUser[] = [];
  filteredCitizens: AdminUser[] = [];
  /** Padrón alfabético por inicial del apellido, como un directorio impreso. */
  groups: { letter: string; users: AdminUser[] }[] = [];
  selected: AdminUser | null = null;

  isLoading = false;
  isSaving = false;
  /** En modo crear: usuario ya registrado con el DNI escrito; no se puede crear de nuevo. */
  existingUser: AdminUser | null = null;
  isSearchingDni = false;
  loadError = '';

  searchQuery = '';
  statusFilter: 'TODOS' | 'ACTIVO' | 'INACTIVO' = 'TODOS';

  isUserModalOpen = false;
  confirmationModal: ConfirmationModal | null = null;
  userMode: UserMode = 'create';

  selectedUser: AdminUser | null = null;
  userForm: UserForm = this.createEmptyUserForm();
  modalError = '';

  userErrors: Partial<Record<UserField, string>> = {};
  userTouched: Partial<Record<UserField, boolean>> = {};

  readonly statusFilters = [
    { label: 'Todos', value: 'TODOS' as const },
    { label: 'Activos', value: 'ACTIVO' as const },
    { label: 'Inactivos', value: 'INACTIVO' as const }
  ];

  ngOnInit(): void {
    this.onLoadData();
  }

  ngOnDestroy(): void {
    this.isSaving = false;
    this.lockScroll(false);
  }

  onLoadData(): void {
    this.isLoading = true;
    this.loadError = '';
    this.userAdminService
      .listUsers()
      .pipe(catchError(() => of([] as AdminUser[])))
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (users) => {
          this.ngZone.run(() => {
            this.users = users;
            this.onApplyFilters();
            this.isLoading = false;
            this.refreshView();
          });
        },
        error: () => {
          this.ngZone.run(() => {
            this.loadError = 'No se pudieron cargar los ciudadanos.';
            this.isLoading = false;
            this.refreshView();
          });
        }
      });
  }

  onClearFilters(): void {
    this.searchQuery = '';
    this.statusFilter = 'TODOS';
    this.onApplyFilters();
  }

  hasActiveFilters(): boolean {
    return !!this.searchQuery.trim() || this.statusFilter !== 'TODOS';
  }

  onApplyFilters(): void {
    const q = this.searchQuery.trim().toLowerCase();
    this.filteredCitizens = this.users
      .filter((u) => this.isCitizen(u))
      .filter((u) => {
        if (u.estado === 'PENDIENTE_APROBACION' || u.estado === 'RECHAZADO') return false;
        if (q && !this.matchesUserSearch(u, q)) return false;
        // Inactivos incluye los suspendidos por castigo: ninguno puede ingresar.
        if (
          this.statusFilter !== 'TODOS' &&
          (u.estado === 'ACTIVO') !== (this.statusFilter === 'ACTIVO')
        )
          return false;
        return true;
      })
      .sort((a, b) => this.getNameIndex(a).localeCompare(this.getNameIndex(b), 'es'));
    this.groups = [];
    for (const u of this.filteredCitizens) {
      const letter = getInitial(u.apellidos || u.nombres);
      const last = this.groups.at(-1);
      if (last?.letter === letter) last.users.push(u);
      else this.groups.push({ letter: letter, users: [u] });
    }
    // Conserva la ficha abierta (con sus datos al día) si sigue en la lista; si no, abre la primera.
    this.selected =
      this.filteredCitizens.find((u) => u.id === this.selected?.id) ??
      this.filteredCitizens[0] ??
      null;
  }

  /** SUPER_ADMIN: ciudadanos de todo el sistema, con los filtros de la tabla. */
  async onExportReport(format: 'pdf' | 'xlsx'): Promise<void> {
    if (this.generatingReport || !this.filteredCitizens.length) return;
    const rows = this.filteredCitizens.map((u) => ({
      name: [u.nombres, u.apellidos].filter(Boolean).join(' ') || 'Sin nombre',
      dni: u.dni,
      phone: u.telefono,
      email: u.email,
      status: u.estado,
      createdAt: u.creadoEn
    }));
    const filters = {
      status: this.statusFilters.find((f) => f.value === this.statusFilter)?.label ?? 'Todos',
      search: this.searchQuery.trim()
    };
    this.generatingReport = format;
    try {
      await (format === 'pdf'
        ? this.userPdf.generatePdf('citizens', rows, filters)
        : this.userExcel.generateExcel('citizens', rows, filters));
      this.toast.showSuccess(`Reporte ${format === 'pdf' ? 'PDF' : 'Excel'} generado.`);
    } catch {
      this.toast.showError('No se pudo generar el reporte.');
    } finally {
      this.generatingReport = null;
      this.cdr.markForCheck();
    }
  }

  isCitizen(u: AdminUser): boolean {
    return !u.entidadId;
  }

  getCitizenCount(): number {
    return this.users.filter(
      (u) => this.isCitizen(u) && u.estado !== 'PENDIENTE_APROBACION' && u.estado !== 'RECHAZADO'
    ).length;
  }

  getActiveCount(): number {
    return this.users.filter((u) => this.isCitizen(u) && u.estado === 'ACTIVO').length;
  }

  getInactiveCount(): number {
    return this.getCitizenCount() - this.getActiveCount();
  }

  count(filter: 'TODOS' | 'ACTIVO' | 'INACTIVO'): number {
    return filter === 'TODOS'
      ? this.getCitizenCount()
      : filter === 'ACTIVO'
        ? this.getActiveCount()
        : this.getInactiveCount();
  }

  onOpenCreateUserModal(): void {
    this.userMode = 'create';
    this.existingUser = null;
    this.userForm = this.createEmptyUserForm();
    this.clearUserErrors();
    this.modalError = '';
    this.isUserModalOpen = true;
    this.lockScroll(true);
  }

  onOpenEditUserModal(user: AdminUser): void {
    this.userMode = 'edit';
    this.existingUser = null;
    this.selectedUser = user;
    this.userForm = {
      dni: user.dni,
      password: '',
      firstName: user.nombres,
      lastName: user.apellidos,
      phone: user.telefono ?? '',
      email: user.email ?? ''
    };
    this.clearUserErrors();
    this.modalError = '';
    this.isUserModalOpen = true;
    this.lockScroll(true);
  }

  onCloseUserModal(): void {
    this.isUserModalOpen = false;
    this.selectedUser = null;
    this.clearUserErrors();
    this.modalError = '';
    if (!this.confirmationModal) {
      this.lockScroll(false);
    }
    this.refreshView();
  }

  openConfirmation(config: ConfirmationModal): void {
    this.confirmationModal = config;
    this.lockScroll(true);
  }

  onCloseConfirmation(): void {
    this.confirmationModal = null;
    if (!this.isUserModalOpen) {
      this.lockScroll(false);
    }
  }

  async onConfirmAction(): Promise<void> {
    const action = this.confirmationModal?.action;
    if (!action) return;
    this.onCloseConfirmation();
    await action();
  }

  async onSaveUser(): Promise<void> {
    if (this.isSaving) return;
    if (!this.validateUserForm()) return;

    const f = this.userForm;
    if (this.userMode === 'create') {
      const body: AdminCreateUserRequest = {
        dni: f.dni.trim(),
        password: f.password,
        firstName: f.firstName.trim(),
        lastName: f.lastName.trim(),
        phone: f.phone.trim() || undefined,
        email: f.email.trim() || undefined,
        entityId: null
      };
      await this.runSave(this.userAdminService.createUser(body), () => {
        this.toast.showSuccess('Ciudadano registrado correctamente.');
        this.onCloseUserModal();
        this.onLoadData();
      });
      return;
    }
    if (!this.selectedUser) return;
    const body: AdminUpdateUserRequest = {
      firstName: f.firstName.trim(),
      lastName: f.lastName.trim(),
      phone: f.phone.trim() || undefined,
      email: f.email.trim() || undefined
    };
    await this.runSave(this.userAdminService.updateUser(this.selectedUser.id, body), (updated) => {
      this.syncUserInList(updated);
      this.toast.showSuccess('Datos actualizados.');
      this.onCloseUserModal();
    });
  }

  async onToggleUserStatus(user: AdminUser): Promise<void> {
    if (this.isSaving) return;
    if (user.estado === 'SUSPENDIDO') {
      this.toast.showInfo(
        'Este ciudadano tiene bloqueo permanente. Levántelo desde la sección Castigos.'
      );
      return;
    }
    const newItem = user.estado === 'ACTIVO' ? 'INACTIVO' : 'ACTIVO';
    const shouldActivate = newItem === 'ACTIVO';
    this.openConfirmation({
      title: shouldActivate ? 'Activar cuenta' : 'Desactivar cuenta',
      message: shouldActivate
        ? `Se habilitará el acceso de ${this.getUserName(user)} a la app móvil.`
        : `Se suspenderá el acceso de ${this.getUserName(user)} a la app móvil.`,
      confirmLabel: shouldActivate ? 'Activar cuenta' : 'Desactivar cuenta',
      isDanger: !shouldActivate,
      action: async () => {
        await this.runSave(
          this.userAdminService.changeStatus(user.id, newItem),
          (updated) => {
            this.syncUserInList(updated);
            this.toast.showSuccess(`Cuenta ${shouldActivate ? 'activada' : 'desactivada'}.`);
          },
          (message) => this.toast.showError(message)
        );
      }
    });
  }

  getUserName(u: AdminUser): string {
    return getUserFullName(u);
  }

  getUserInitials(u: AdminUser): string {
    return this.getInitialsOf(this.getUserName(u));
  }

  getNameIndex(u: AdminUser): string {
    return [u.apellidos, u.nombres].filter(Boolean).join(', ') || u.dni;
  }

  getReniecLabel(status?: string | null): string {
    switch ((status ?? '').toUpperCase()) {
      case 'COINCIDE':
        return 'Coincide';
      case 'NO_COINCIDE':
        return 'No coincide';
      case 'ERROR':
        return 'Error de consulta';
      default:
        return 'Sin consulta';
    }
  }

  /** Zona de lectura del carnet, al estilo del reverso del DNI: decorativa, armada con los datos reales. */
  getMrz(u: AdminUser): string[] {
    const clean = (t: string) =>
      (t ?? '')
        .normalize('NFD')
        .replace(/[^A-Za-z ]/g, '')
        .trim()
        .toUpperCase()
        .replace(/\s+/g, '<');
    const line = (t: string) => t.padEnd(30, '<').slice(0, 30);
    return [line(`I<PER${u.dni}`), line(`${clean(u.apellidos)}<<${clean(u.nombres)}`)];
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

  getStatusLabel(status: string): string {
    if (status === 'ACTIVO') return 'Activo';
    if (status === 'SUSPENDIDO') return 'Suspendido';
    return 'Inactivo';
  }

  onDniInput(value: string, el?: HTMLInputElement): void {
    const dni = (value ?? '').replace(/\D/g, '').slice(0, 8);
    syncInput(el, dni);
    if (dni === this.userForm.dni) return;
    this.userForm.dni = dni;
    if (this.existingUser) {
      // Cambió el DNI: se descartan los datos rellenados del usuario anterior.
      this.existingUser = null;
      Object.assign(this.userForm, { nombres: '', apellidos: '', telefono: '', email: '' });
    }
    this.onValidateUserField('dni');
    if (this.userMode === 'create' && dni.length === 8) void this.searchDni(dni);
  }

  onEditExistingUser(): void {
    if (this.existingUser) this.onOpenEditUserModal(this.existingUser);
  }

  private async searchDni(dni: string): Promise<void> {
    this.isSearchingDni = true;
    try {
      const existing = await firstValueFrom(this.userAdminService.searchUserByDni(dni));
      if (this.userForm.dni !== dni || this.userMode !== 'create' || !existing) return;
      this.existingUser = existing;
      Object.assign(this.userForm, {
        nombres: existing.nombres ?? '',
        apellidos: existing.apellidos ?? '',
        telefono: existing.telefono ?? '',
        email: existing.email ?? '',
        password: ''
      });
      this.clearUserErrors();
    } catch {
      // Si la verificación falla, el backend igual rechaza el DNI repetido (409) al guardar.
    } finally {
      this.isSearchingDni = false;
      this.refreshView();
    }
  }

  onPhoneInput(value: string, el?: HTMLInputElement): void {
    const sanitized = sanitizePhoneInput(value);
    this.userForm.phone = formatTypedPhone(sanitized);
    syncInput(el, this.userForm.phone);
    this.onValidateUserField('phone');
  }

  onValidateUserField(field: UserField): void {
    this.userTouched[field] = true;
    const message = this.reviewUserField(field);
    if (message) this.userErrors[field] = message;
    else delete this.userErrors[field];
  }

  hasUserError(field: UserField): boolean {
    return !!this.userTouched[field] && !!this.userErrors[field];
  }

  get isUserFormValid(): boolean {
    if (this.userMode === 'create' && (this.existingUser || this.isSearchingDni)) return false;
    return this.getRelevantUserFields().every((c) => !this.reviewUserField(c));
  }

  validateUserForm(): boolean {
    const fields = this.getRelevantUserFields();
    fields.forEach((c) => this.onValidateUserField(c));
    const firstError = fields.find((c) => this.userErrors[c]);
    if (firstError) {
      this.modalError = this.userErrors[firstError] ?? 'Revise los datos del formulario.';
      this.refreshView();
      return false;
    }
    this.modalError = '';
    return true;
  }

  private getRelevantUserFields(): UserField[] {
    if (this.userMode === 'create') {
      return ['dni', 'firstName', 'lastName', 'password', 'email', 'phone'];
    }
    return ['firstName', 'lastName', 'email', 'phone'];
  }

  private reviewUserField(field: UserField): string {
    const f = this.userForm;
    switch (field) {
      case 'dni': {
        if (this.userMode !== 'create') return '';
        const value = (f.dni ?? '').trim();
        if (!value) return 'El DNI es obligatorio.';
        if (!/^\d+$/.test(value)) return 'El DNI solo puede contener dígitos.';
        if (value.length !== 8) return 'El DNI debe tener exactamente 8 dígitos.';
        if (!REGEX_DNI.test(value)) return 'DNI inválido.';
        return '';
      }
      case 'password': {
        if (this.userMode !== 'create') return '';
        const value = f.password ?? '';
        if (!value) return 'La contraseña es obligatoria.';
        if (value.length < MIN_PASSWORD_LENGTH) {
          return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
        }
        if (value.length > MAX_PASSWORD_LENGTH) {
          return `La contraseña es demasiado larga (máx. ${MAX_PASSWORD_LENGTH}).`;
        }
        return '';
      }
      case 'firstName':
        return this.reviewName(f.firstName, 'Los nombres');
      case 'lastName':
        return this.reviewName(f.lastName, 'Los apellidos');
      case 'email': {
        const value = (f.email ?? '').trim();
        if (!value) return '';
        if (value.length > 120) return 'El email es demasiado largo (máx. 120 caracteres).';
        if (!REGEX_EMAIL.test(value)) return 'Formato de email no válido.';
        return '';
      }
      case 'phone': {
        return validatePhonePeru(f.phone ?? '');
      }
    }
  }

  private reviewName(value: string, label: string): string {
    const clean = (value ?? '').trim();
    if (!clean) return `${label} son obligatorios.`;
    if (clean.length < MIN_NAME_LENGTH)
      return `${label} deben tener al menos ${MIN_NAME_LENGTH} caracteres.`;
    if (clean.length > MAX_NAME_LENGTH)
      return `${label} no pueden superar ${MAX_NAME_LENGTH} caracteres.`;
    if (!REGEX_NAME.test(clean)) {
      return `${label} solo pueden contener letras, espacios, apóstrofes y guiones.`;
    }
    return '';
  }

  private clearUserErrors(): void {
    this.userErrors = {};
    this.userTouched = {};
  }

  private createEmptyUserForm(): UserForm {
    return { dni: '', password: '', firstName: '', lastName: '', phone: '', email: '' };
  }

  private lockScroll(shouldBlock: boolean): void {
    if (shouldBlock) lockPageScroll(this.document);
    else unlockPageScroll(this.document);
  }

  private async runSave<T>(
    source: Observable<T>,
    onSuccess: (result: T) => void,
    onErrorToast?: (message: string) => void
  ): Promise<void> {
    this.ngZone.run(() => {
      this.isSaving = true;
      this.modalError = '';
      this.refreshView();
    });
    try {
      const result = await firstValueFrom(source.pipe(timeout(30000)));
      this.ngZone.run(() => onSuccess(result));
    } catch (err) {
      const message = this.extractError(err);
      this.ngZone.run(() => {
        this.modalError = message;
        onErrorToast?.(message);
        this.refreshView();
      });
    } finally {
      this.ngZone.run(() => {
        this.isSaving = false;
        this.refreshView();
      });
    }
  }

  private syncUserInList(updated: AdminUser): void {
    const idx = this.users.findIndex((u) => u.id === updated.id);
    this.users =
      idx === -1 ? [...this.users, updated] : this.users.map((u, i) => (i === idx ? updated : u));
    this.onApplyFilters();
    this.refreshView();
  }

  private matchesUserSearch(u: AdminUser, q: string): boolean {
    return (
      u.dni.includes(q) ||
      u.nombres.toLowerCase().includes(q) ||
      u.apellidos.toLowerCase().includes(q) ||
      (u.email ?? '').toLowerCase().includes(q) ||
      (u.telefono ?? '').includes(q)
    );
  }

  private extractError(err: unknown): string {
    if (
      err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name: string }).name === 'TimeoutError'
    ) {
      return 'La operación tardó demasiado.';
    }
    if (err instanceof Error && err.message) return err.message;
    if (err && typeof err === 'object' && 'error' in err) {
      const payload = (err as { error?: unknown }).error;
      if (typeof payload === 'string') return payload;
      if (payload && typeof payload === 'object' && 'error' in payload) {
        return String((payload as { error: unknown }).error);
      }
    }
    return 'No se pudo completar la operación.';
  }

  private refreshView(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      /* noop */
    }
  }

  onSelectStatusFilter(status: UsersPageComponent['statusFilter']): void {
    this.statusFilter = status;
    this.onApplyFilters();
  }

  onSelectUser(user: AdminUser): void {
    this.selected = user;
  }
}
