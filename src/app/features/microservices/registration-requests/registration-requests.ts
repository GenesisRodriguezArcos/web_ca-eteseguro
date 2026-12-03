import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  HostListener,
  NgZone,
  OnDestroy,
  OnInit,
  inject,
  ChangeDetectionStrategy,
  DestroyRef
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { finalize } from 'rxjs/operators';

import { AdminUser, getUserFullName } from '../../../core/models/user';
import { UserAdminService } from '../../../core/services/user-admin';
import { CivicToastService } from '../../../shared/services/civic-toast.service';
import { lockPageScroll, unlockPageScroll } from '../../../shared/utils/modal-scroll-lock';

type RequestFilter = 'PENDIENTE_APROBACION' | 'RECHAZADO';
type WaitFilter = 'all' | 'oldest' | 'newest';
type ReniecFilter = 'all' | 'match' | 'mismatch' | 'error' | 'pending';
type VerificationLight = 'ok' | 'warn' | 'fail' | 'pending';

interface QueueGroup {
  key: string;
  title: string;
  items: AdminUser[];
}

interface ConfirmationModal {
  title: string;
  message: string;
  confirmLabel: string;
  isDanger?: boolean;
  action: () => void;
}

interface ChecklistItem {
  key: string;
  title: string;
  detail: string;
  status: VerificationLight;
}

const MIN_REJECTION_REASON_LENGTH = 8;
const MAX_REJECTION_REASON_LENGTH = 400;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-registration-requests',
  imports: [FormsModule],
  templateUrl: './registration-requests.html',
  styleUrl: './registration-requests.scss'
})
export class RegistrationRequestsPageComponent implements OnInit, OnDestroy {
  private readonly destroyRef = inject(DestroyRef);
  private readonly userAdminService = inject(UserAdminService);
  private readonly toast = inject(CivicToastService);
  private readonly ngZone = inject(NgZone);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly document = inject(DOCUMENT);

  pendingRequests: AdminUser[] = [];
  rejectedRequests: AdminUser[] = [];
  isLoading = false;
  isActing = false;
  loadError = '';
  filter: RequestFilter = 'PENDIENTE_APROBACION';
  waitFilter: WaitFilter = 'all';
  reniecFilter: ReniecFilter = 'all';
  isFiltersOpen = false;
  searchQuery = '';
  selectedRequest: AdminUser | null = null;
  rejectionReason = '';
  isRejectionTouched = false;
  shouldShowRejection = false;
  isPhotoEnlarged = false;
  confirmationModal: ConfirmationModal | null = null;
  brokenPhotos = new Set<string>();
  readonly reasonMax = MAX_REJECTION_REASON_LENGTH;
  readonly reasonMin = MIN_REJECTION_REASON_LENGTH;

  ngOnInit(): void {
    this.onLoad();
  }

  ngOnDestroy(): void {
    unlockPageScroll(this.document);
  }

  get filteredRequests(): AdminUser[] {
    const source = this.filter === 'RECHAZADO' ? this.rejectedRequests : this.pendingRequests;
    const q = this.searchQuery.trim().toLowerCase();
    return source.filter((s) => {
      if (this.waitFilter === 'oldest' && this.getWaitDays(s) < 3) return false;
      if (this.waitFilter === 'newest' && this.getWaitDays(s) >= 1) return false;
      if (
        this.reniecFilter !== 'all' &&
        this.getReniecKey(s.verificacionReniecEstado) !== this.reniecFilter
      ) {
        return false;
      }
      if (!q) return true;
      const haystack = [this.getName(s), s.dni, s.email ?? '', s.telefono ?? '']
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  get queueGroups(): QueueGroup[] {
    const items = this.filteredRequests;
    if (this.filter === 'RECHAZADO') {
      return this.groupByRecency(items);
    }
    return this.groupByWait(items);
  }

  get hasQueueFilter(): boolean {
    return this.hasExtraFilters || this.searchQuery.trim().length > 0;
  }

  get hasExtraFilters(): boolean {
    return this.waitFilter !== 'all' || this.reniecFilter !== 'all';
  }

  get activeFilterCount(): number {
    return (this.waitFilter !== 'all' ? 1 : 0) + (this.reniecFilter !== 'all' ? 1 : 0);
  }

  get pendingCount(): number {
    return this.pendingRequests.length;
  }

  get rejectedCount(): number {
    return this.rejectedRequests.length;
  }

  get urgentCount(): number {
    return this.pendingRequests.filter((s) => this.getWaitDays(s) >= 3).length;
  }

  get recentCount(): number {
    return this.pendingRequests.filter((s) => this.getWaitDays(s) < 1).length;
  }

  get isReasonInvalid(): boolean {
    return this.rejectionReason.trim().length < MIN_REJECTION_REASON_LENGTH;
  }

  get remainingReasonChars(): number {
    return Math.max(0, MAX_REJECTION_REASON_LENGTH - this.rejectionReason.length);
  }

  checkLabel(status: VerificationLight): string {
    switch (status) {
      case 'ok':
        return 'Cumple';
      case 'fail':
        return 'No cumple';
      case 'warn':
        return 'Revisar';
      default:
        return 'Pendiente';
    }
  }

  getOptionLabel(s: AdminUser): string {
    const parts = [this.getName(s), `DNI ${s.dni}`, this.getRelativeWait(s)];
    if (this.isUrgent(s)) parts.push('lleva más de 3 días');
    parts.push(this.getReniecLabel(s.verificacionReniecEstado));
    return parts.join(', ');
  }

  /** Criterios de la lista que no cumplen (o no se pudieron verificar). */
  get pendingChecks(): number {
    return this.checklist.filter((c) => c.status !== 'ok').length;
  }

  get checklist(): ChecklistItem[] {
    const u = this.selectedRequest;
    if (!u) return [];

    const isPhotoOk = this.hasPhoto(u);
    const reniec = this.getReniecLight(u.verificacionReniecEstado);

    return [
      {
        key: 'foto',
        title: 'Selfie de identidad',
        detail: isPhotoOk
          ? 'Hay una foto para contrastar el rostro con los datos.'
          : 'La solicitud no incluye foto. Revise con más rigor antes de aprobar.',
        status: isPhotoOk ? 'ok' : 'fail'
      },
      {
        key: 'reniec',
        title: 'Verificación RENIEC',
        detail: this.getReniecDetail(u.verificacionReniecEstado),
        status: reniec
      }
    ];
  }

  onLoad(): void {
    this.isLoading = true;
    this.loadError = '';
    this.refreshView();

    this.userAdminService
      .listRegistrationQueue()
      .pipe(
        finalize(() => {
          this.ngZone.run(() => {
            this.isLoading = false;
            this.refreshView();
          });
        })
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (queue) => {
          this.ngZone.run(() => {
            this.pendingRequests = queue.pendientes;
            this.rejectedRequests = queue.rechazadas;
            this.reconcileSelection();
            this.refreshView();
          });
        },
        error: (err: unknown) => {
          this.ngZone.run(() => {
            this.loadError =
              err instanceof Error ? err.message : 'No se pudieron cargar las solicitudes.';
            this.pendingRequests = [];
            this.rejectedRequests = [];
            this.selectedRequest = null;
            this.refreshView();
          });
        }
      });
  }

  onChangeFilter(filter: RequestFilter): void {
    if (this.filter === filter) return;
    this.filter = filter;
    this.waitFilter = 'all';
    this.reniecFilter = 'all';
    this.onCloseRejection();
    this.selectedRequest = this.isDesktop() ? (this.filteredRequests[0] ?? null) : null;
    this.refreshView();
  }

  onViewPending(): void {
    this.filter = 'PENDIENTE_APROBACION';
    this.waitFilter = 'all';
    this.reniecFilter = 'all';
    this.onCloseRejection();
    this.selectedRequest = this.isDesktop() ? (this.filteredRequests[0] ?? null) : null;
    this.refreshView();
  }

  onShowWait(wait: WaitFilter): void {
    this.filter = 'PENDIENTE_APROBACION';
    this.waitFilter = wait;
    this.onCloseRejection();
    this.selectedRequest = this.isDesktop() ? (this.filteredRequests[0] ?? null) : null;
    this.refreshView();
  }

  onSetWaitFilter(filter: WaitFilter): void {
    this.waitFilter = filter;
    this.refreshView();
  }

  onSetReniecFilter(filter: ReniecFilter): void {
    this.reniecFilter = filter;
    this.refreshView();
  }

  onToggleFilters(): void {
    this.isFiltersOpen = !this.isFiltersOpen;
  }

  onClearQueueFilters(): void {
    this.searchQuery = '';
    this.waitFilter = 'all';
    this.reniecFilter = 'all';
    this.refreshView();
  }

  onSelect(u: AdminUser): void {
    if (this.selectedRequest?.id === u.id) return;
    this.selectedRequest = u;
    this.onCloseRejection();
    this.isPhotoEnlarged = false;
    this.refreshView();
    queueMicrotask(() => this.scrollToSelected());
  }

  onBackToQueue(): void {
    this.selectedRequest = null;
    this.onCloseRejection();
    this.refreshView();
  }

  getName(u: AdminUser): string {
    return getUserFullName(u);
  }

  getInitialsOf(u: AdminUser): string {
    const n = (u.nombres ?? '').trim();
    const a = (u.apellidos ?? '').trim();
    const i1 = n.charAt(0);
    const i2 = a.charAt(0) || n.charAt(1) || '';
    return (i1 + i2).toUpperCase() || '—';
  }

  hasPhoto(u: AdminUser): boolean {
    return !!u.fotoPerfilUrl && !this.brokenPhotos.has(u.id);
  }

  isUrgent(u: AdminUser): boolean {
    return this.filter === 'PENDIENTE_APROBACION' && this.getWaitDays(u) >= 3;
  }

  onPhotoError(id: string): void {
    this.brokenPhotos.add(id);
    this.refreshView();
  }

  getReniecLabel(status?: string | null): string {
    switch ((status ?? 'NO_CONSULTADO').toUpperCase()) {
      case 'COINCIDE':
        return 'RENIEC coincide';
      case 'NO_COINCIDE':
        return 'RENIEC no coincide';
      case 'ERROR':
        return 'Error RENIEC';
      default:
        return 'RENIEC pendiente';
    }
  }

  getReniecShortLabel(status?: string | null): string {
    switch ((status ?? 'NO_CONSULTADO').toUpperCase()) {
      case 'COINCIDE':
        return 'Coincide';
      case 'NO_COINCIDE':
        return 'No coincide';
      case 'ERROR':
        return 'Error';
      default:
        return 'Sin consulta';
    }
  }

  getReniecKey(status?: string | null): Exclude<ReniecFilter, 'todos'> {
    switch ((status ?? 'NO_CONSULTADO').toUpperCase()) {
      case 'COINCIDE':
        return 'match';
      case 'NO_COINCIDE':
        return 'mismatch';
      case 'ERROR':
        return 'error';
      default:
        return 'pending';
    }
  }

  getRelativeWait(u: AdminUser): string {
    const raw = u.registroSolicitadoEn ?? u.creadoEn;
    if (!raw) return 'Sin fecha';
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return 'Sin fecha';
    const delta = Date.now() - ms;
    if (delta < 45_000) return 'Ahora';
    if (delta < 3_600_000) return `Hace ${Math.max(1, Math.round(delta / 60_000))} min`;
    if (delta < 86_400_000) return `Hace ${Math.max(1, Math.round(delta / 3_600_000))} h`;
    const days = Math.round(delta / 86_400_000);
    if (days === 1) return 'Ayer';
    if (days < 14) return `Hace ${days} días`;
    return new Date(ms).toLocaleDateString('es-PE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    });
  }

  getFullDate(raw?: string | null): string {
    if (!raw) return '—';
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return '—';
    return new Date(ms).toLocaleString('es-PE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  }

  onConfirmApprove(u: AdminUser): void {
    if (this.isActing) return;
    this.openConfirmation({
      title: '¿Habilitar esta cuenta?',
      message: `${this.getName(u)} (DNI ${u.dni}) podrá ingresar a la app de emergencias. Confirme que la selfie corresponde a la persona.`,
      confirmLabel: 'Aprobar y habilitar',
      action: () => this.approve(u)
    });
  }

  onOpenRejection(): void {
    if (!this.selectedRequest || this.isActing) return;
    this.shouldShowRejection = true;
    this.isRejectionTouched = false;
    this.lockScroll(true);
    queueMicrotask(() => {
      this.document.getElementById('motivo-rechazo')?.focus();
    });
  }

  onCloseRejection(): void {
    this.shouldShowRejection = false;
    this.rejectionReason = '';
    this.isRejectionTouched = false;
    if (!this.confirmationModal && !this.isPhotoEnlarged) {
      this.lockScroll(false);
    }
  }

  onConfirmRejection(u: AdminUser): void {
    this.isRejectionTouched = true;
    if (this.isReasonInvalid) {
      this.document.getElementById('motivo-rechazo')?.focus();
      return;
    }
    this.reject(u);
  }

  onOpenPhoto(): void {
    if (this.selectedRequest && this.hasPhoto(this.selectedRequest)) {
      this.isPhotoEnlarged = true;
      this.lockScroll(true);
      queueMicrotask(() => {
        (this.document.querySelector('.sol-lightbox__close') as HTMLElement | null)?.focus();
      });
    }
  }

  onClosePhoto(): void {
    this.isPhotoEnlarged = false;
    if (!this.confirmationModal && !this.shouldShowRejection) this.lockScroll(false);
  }

  openConfirmation(config: ConfirmationModal): void {
    this.confirmationModal = config;
    this.lockScroll(true);
    queueMicrotask(() => {
      (this.document.getElementById('sol-confirm-modal') as HTMLElement | null)?.focus();
    });
  }

  onCloseConfirmation(): void {
    this.confirmationModal = null;
    if (!this.isPhotoEnlarged && !this.shouldShowRejection) this.lockScroll(false);
  }

  onConfirmAction(): void {
    const action = this.confirmationModal?.action;
    this.onCloseConfirmation();
    action?.();
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (this.confirmationModal) {
      this.onCloseConfirmation();
      return;
    }
    if (this.isPhotoEnlarged) {
      this.onClosePhoto();
      return;
    }
    if (this.shouldShowRejection) {
      this.onCloseRejection();
    }
  }

  onNavigateTabs(event: KeyboardEvent): void {
    if (
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight' &&
      event.key !== 'Home' &&
      event.key !== 'End'
    ) {
      return;
    }
    event.preventDefault();
    const target: RequestFilter =
      event.key === 'ArrowRight' || event.key === 'End' ? 'RECHAZADO' : 'PENDIENTE_APROBACION';
    this.onChangeFilter(target);
    queueMicrotask(() => {
      const id = target === 'RECHAZADO' ? 'sol-tab-rechazadas' : 'sol-tab-pendientes';
      this.document.getElementById(id)?.focus();
    });
  }

  onNavigateQueue(event: KeyboardEvent): void {
    const items = this.filteredRequests;
    if (!items.length) return;
    const idx = Math.max(
      0,
      items.findIndex((s) => s.id === this.selectedRequest?.id)
    );
    let next: number;
    if (event.key === 'ArrowDown') next = Math.min(items.length - 1, idx + 1);
    else if (event.key === 'ArrowUp') next = Math.max(0, idx - 1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = items.length - 1;
    else return;
    event.preventDefault();
    const target = items[next];
    this.onSelect(target);
    queueMicrotask(() => this.document.getElementById(`sol-item-${target.id}`)?.focus());
  }

  private approve(u: AdminUser): void {
    if (this.isActing) return;
    this.isActing = true;
    this.userAdminService
      .approveRegistration(u.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.ngZone.run(() => {
            this.toast.showSuccess(`Cuenta de ${this.getName(u)} habilitada.`);
            this.isActing = false;
            this.selectedRequest = null;
            this.onLoad();
          });
        },
        error: (err: unknown) => {
          this.ngZone.run(() => {
            this.toast.showError(err instanceof Error ? err.message : 'No se pudo aprobar.');
            this.isActing = false;
            this.refreshView();
          });
        }
      });
  }

  private reject(u: AdminUser): void {
    if (this.isActing) return;
    const reason = this.rejectionReason.trim();
    this.isActing = true;
    this.userAdminService
      .rejectRegistration(u.id, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.ngZone.run(() => {
            this.toast.showSuccess('Solicitud rechazada.');
            this.isActing = false;
            this.onCloseRejection();
            this.selectedRequest = null;
            this.onLoad();
          });
        },
        error: (err: unknown) => {
          this.ngZone.run(() => {
            this.toast.showError(err instanceof Error ? err.message : 'No se pudo rechazar.');
            this.isActing = false;
            this.refreshView();
          });
        }
      });
  }

  private reconcileSelection(): void {
    const list = this.filteredRequests;
    if (this.selectedRequest) {
      const continues = list.find((s) => s.id === this.selectedRequest?.id);
      this.selectedRequest = continues ?? (this.isDesktop() ? (list[0] ?? null) : null);
    } else if (this.isDesktop()) {
      this.selectedRequest = list[0] ?? null;
    }
    if (!this.selectedRequest) this.onCloseRejection();
  }

  private isDesktop(): boolean {
    if (typeof window === 'undefined') return false;
    const split = getComputedStyle(this.document.documentElement)
      .getPropertyValue('--breakpoint-split')
      .trim();
    return !!split && window.matchMedia(`(min-width: ${split})`).matches;
  }

  private getWaitDays(u: AdminUser): number {
    const raw = u.registroSolicitadoEn ?? u.creadoEn;
    if (!raw) return 0;
    const ms = Date.parse(raw);
    if (!Number.isFinite(ms)) return 0;
    return Math.max(0, (Date.now() - ms) / 86_400_000);
  }

  private groupByWait(items: AdminUser[]): QueueGroup[] {
    const urgent: AdminUser[] = [];
    const week: AdminUser[] = [];
    const recent: AdminUser[] = [];
    for (const u of items) {
      const days = this.getWaitDays(u);
      if (days >= 3) urgent.push(u);
      else if (days >= 1) week.push(u);
      else recent.push(u);
    }
    return [
      { key: 'urgente', title: 'Llevan más de 3 días', items: urgent },
      { key: 'semana', title: 'Esta semana', items: week },
      { key: 'recientes', title: 'Últimas 24 horas', items: recent }
    ].filter((g) => g.items.length > 0);
  }

  private groupByRecency(items: AdminUser[]): QueueGroup[] {
    const today: AdminUser[] = [];
    const week: AdminUser[] = [];
    const previous: AdminUser[] = [];
    for (const u of items) {
      const days = this.getWaitDays(u);
      if (days < 1) today.push(u);
      else if (days < 7) week.push(u);
      else previous.push(u);
    }
    return [
      { key: 'hoy', title: 'Hoy', items: today },
      { key: 'semana', title: 'Esta semana', items: week },
      { key: 'anteriores', title: 'Anteriores', items: previous }
    ].filter((g) => g.items.length > 0);
  }

  private scrollToSelected(): void {
    const id = this.selectedRequest?.id;
    if (!id) return;
    this.document.getElementById(`sol-item-${id}`)?.scrollIntoView({
      block: 'nearest',
      behavior: this.isReducedMotionPreferred() ? 'auto' : 'smooth'
    });
  }

  private isReducedMotionPreferred(): boolean {
    return (
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    );
  }

  getReniecLight(status?: string | null): VerificationLight {
    switch ((status ?? 'NO_CONSULTADO').toUpperCase()) {
      case 'COINCIDE':
        return 'ok';
      case 'NO_COINCIDE':
        return 'fail';
      case 'ERROR':
        return 'warn';
      default:
        return 'pending';
    }
  }

  private getReniecDetail(status?: string | null): string {
    switch ((status ?? 'NO_CONSULTADO').toUpperCase()) {
      case 'COINCIDE':
        return 'Los datos coinciden con el padrón de RENIEC.';
      case 'NO_COINCIDE':
        return 'Los datos no coinciden. Contraste la selfie con el DNI con cuidado.';
      case 'ERROR':
        return 'No se pudo consultar RENIEC. Verifique identidad de forma manual.';
      default:
        return 'Aún no hay consulta a RENIEC para esta solicitud.';
    }
  }

  private lockScroll(shouldBlock: boolean): void {
    if (shouldBlock) lockPageScroll(this.document);
    else unlockPageScroll(this.document);
  }

  private refreshView(): void {
    try {
      this.cdr.detectChanges();
    } catch {
      /* noop */
    }
  }

  onRejectionBlur(): void {
    this.isRejectionTouched = true;
  }
}
