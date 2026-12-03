import { CommonModule, DOCUMENT } from '@angular/common';
import {
  ChangeDetectorRef,
  Component,
  HostListener,
  NgZone,
  OnDestroy,
  DestroyRef,
  OnInit,
  inject,
  ChangeDetectionStrategy
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Observable, firstValueFrom, interval, of } from 'rxjs';
import { catchError, timeout } from 'rxjs/operators';

import {
  PenaltyHistoryEntry,
  PenaltyResponse,
  AdminUser,
  getPenaltyLevelLabel,
  getUserFullName,
  ApplyPenaltyRequest
} from '../../../core/models/user';
import { PenaltyPolicyService } from '../../../core/services/penalty-policy';
import {
  PENALTY_LADDER,
  PenaltyActionFilter,
  PenaltyHistoryDayGroup,
  PenaltyLadderLevel,
  PenaltyLevelFilter,
  PenaltyManagementService,
  buildPenaltyBoard,
  filterCitizens,
  groupHistoryByDay,
  isCitizen
} from '../../../core/services/penalty-management';
import { LinkedAlertDTO, IncidentWithEntities } from '../../../core/models/incident';
import { lockPageScroll, unlockPageScroll } from '../../../shared/utils/modal-scroll-lock';
import { CivicToastService } from '../../../shared/services/civic-toast.service';

type PenaltySubsection = 'active' | 'audit';

interface ConfirmationModal {
  title: string;
  message: string;
  confirmLabel: string;
  /** Estilo del CTA: ok = restaurar (verde), danger = alerta, primary = navy. */
  variant?: 'primary' | 'ok' | 'danger';
  action: () => void | Promise<void>;
}

import { PenaltyReportsPanelComponent } from './penalties-reports';
import { DialogDirective } from '../../../shared/directives/dialog-directive';
import { TabListDirective } from '../../../shared/directives/tab-list-directive';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-penalties',
  imports: [
    DialogDirective,
    TabListDirective,
    CommonModule,
    FormsModule,
    PenaltyReportsPanelComponent
  ],
  templateUrl: './penalties.html',
  styleUrl: './penalties.scss'
})
export class PenaltiesPageComponent implements OnInit, OnDestroy {
  private static readonly AUTO_REFRESH_INTERVAL_MS = 30_000;

  private readonly penaltyManagement = inject(PenaltyManagementService);
  private readonly document = inject(DOCUMENT);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly ngZone = inject(NgZone);
  private readonly toast = inject(CivicToastService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly penaltyPolicy = inject(PenaltyPolicyService);
  /** Castigo manual (sin alerta): solo SUPER_ADMIN. El resto castiga desde la alerta en Emergencias. */
  readonly isSuperAdmin = this.penaltyPolicy.canApplyManually();
  /** Levantar: SUPER_ADMIN, o la municipalidad sobre castigos originados en ella (lo valida el backend). */
  readonly canLiftPenalties = this.penaltyPolicy.canLiftPenalties();
  /** El personal castiga siempre por una alerta concreta: el backend valida que el incidente sea de su alcance. */
  readonly isPenaltyFromAlert = this.penaltyPolicy.mustPenalizeFromAlert();

  isAlertModalOpen = false;
  isLoadingAlerts = false;
  alertError = '';
  incidentsWithAlerts: IncidentWithEntities[] = [];
  selectedIncident: IncidentWithEntities | null = null;
  incidentAlerts: LinkedAlertDTO[] = [];
  selectedAlert: LinkedAlertDTO | null = null;
  alertReason = '';

  /** Ids de los errores que describen el motivo: validación del campo y fallo al castigar. */
  get alertReasonDescribedBy(): string | null {
    const ids = [
      this.alertReasonError && 'penalties-alert-reason-error',
      this.alertError && 'penalties-alert-error'
    ].filter(Boolean);
    return ids.length ? ids.join(' ') : null;
  }

  penaltySubsection: PenaltySubsection = 'active';

  users: AdminUser[] = [];
  penaltiesByUser: Record<string, PenaltyResponse> = {};
  activePenalties: AdminUser[] = [];
  filteredActivePenalties: AdminUser[] = [];
  /** Vigentes agrupadas por peldaño de la escalera, del más grave al más leve. */
  activeGroups: { level: PenaltyLadderLevel; users: AdminUser[] }[] = [];
  history: PenaltyHistoryEntry[] = [];
  filteredHistory: PenaltyHistoryEntry[] = [];
  /** Últimos movimientos por ciudadano: la hoja que sale de cada carpeta. */
  historyByUser: Record<string, PenaltyHistoryEntry[]> = {};
  selectableCitizens: AdminUser[] = [];
  visibleCitizens: AdminUser[] = [];
  pickerShowUntil = 8;
  readonly pickerPageSize = 8;
  readonly pickerSkeletons = [1, 2, 3, 4, 5];

  isLoading = false;
  isRefreshingInBackground = false;
  isSaving = false;
  loadError = '';

  searchQuery = '';
  userSelectionQuery = '';
  levelFilter: PenaltyLevelFilter = 'TODOS';
  actionFilter: PenaltyActionFilter = 'TODOS';

  isUserSelectionModalOpen = false;
  isPenaltyModalOpen = false;
  confirmationModal: ConfirmationModal | null = null;
  isHistoryModalOpen = false;

  selectedUser: AdminUser | null = null;
  currentPenalty: PenaltyResponse | null = null;
  userHistory: PenaltyHistoryEntry[] = [];
  historyModalNotice = '';
  isLoadingHistory = false;

  formReason = '';
  formBlockHours = 24;
  modalError = '';
  /** Field errors, announced next to their control. */
  reasonError = '';
  hoursError = '';
  alertReasonError = '';
  successMessage = '';
  /** Comprobante tras aplicar: reemplaza el formulario hasta cerrar o ver el historial. */
  appliedPenalty: {
    level: number;
    label: string;
    end: string | null;
    reason: string;
    hours: number | null;
  } | null = null;

  readonly ladderLevels = PENALTY_LADDER;

  readonly hourPresets = [
    { hours: 24, label: '24 h' },
    { hours: 48, label: '48 h' },
    { hours: 72, label: '72 h' },
    { hours: 168, label: '7 días' }
  ];

  /** Motivos que el operador escribe a menudo; un clic los deja en el campo para completarlos. */
  readonly frequentReasons = [
    'Reporte de emergencia falso',
    'Uso indebido del botón de pánico',
    'Insultos o amenazas al operador',
    'Reportes duplicados de un mismo hecho'
  ];

  onUseReason(text: string): void {
    this.formReason = this.formReason.trim() ? `${this.formReason.trim()} ${text}.` : `${text}. `;
  }

  readonly levelFilters = [
    { label: 'Todos', value: 'TODOS' as const },
    { label: 'Sin sanción', value: '0' as const },
    { label: 'Aviso', value: '1' as const },
    { label: 'Bloqueo temporal', value: '2' as const },
    { label: 'Bloqueo permanente', value: '3' as const }
  ];

  readonly actionFilters = [
    { label: 'Todas', value: 'TODOS' as const },
    { label: 'Sanción aplicada', value: 'APLICAR' as const },
    { label: 'Sanción levantada', value: 'LEVANTAR' as const },
    { label: 'Sanción actualizada', value: 'ACTUALIZAR' as const }
  ];

  ngOnInit(): void {
    this.onLoadData();
    this.startAutoRefresh();
  }

  ngOnDestroy(): void {
    this.isSaving = false;
    this.lockScroll(false);
  }

  onLoadData(): void {
    this.syncFromServer({ isSilent: false });
  }

  checkUpdateInProgress(): boolean {
    return this.isLoading || this.isRefreshingInBackground;
  }

  @HostListener('document:visibilitychange')
  onVisibilityChange(): void {
    if (this.document.visibilityState === 'visible' && !this.shouldPauseAutoRefresh()) {
      this.syncFromServer({ isSilent: true });
    }
  }

  onChangePenaltySubsection(sub: PenaltySubsection): void {
    this.penaltySubsection = sub;
  }

  onClearFilters(): void {
    this.searchQuery = '';
    this.levelFilter = 'TODOS';
    this.actionFilter = 'TODOS';
    this.onApplyFilters();
  }

  checkActiveFilters(): boolean {
    return (
      !!this.searchQuery.trim() ||
      this.levelFilter !== 'TODOS' ||
      (this.penaltySubsection === 'audit' && this.actionFilter !== 'TODOS')
    );
  }

  onApplyFilters(): void {
    const board = buildPenaltyBoard(this.users, this.history, this.penaltiesByUser, {
      query: this.searchQuery,
      level: this.levelFilter,
      action: this.actionFilter
    });
    this.activePenalties = board.activePenalties;
    this.filteredActivePenalties = board.filteredActivePenalties;
    this.activeGroups = board.activeGroups;
    this.historyByUser = board.historyByUser;
    this.filteredHistory = board.filteredHistory;
    this.onApplyUserSelectionFilter();
  }

  onApplyUserSelectionFilter(): void {
    this.selectableCitizens = filterCitizens(
      this.users,
      this.userSelectionQuery,
      this.penaltiesByUser
    );
    this.pickerShowUntil = this.pickerPageSize;
    this.updateVisibleCitizens();
  }

  onLoadMoreCitizens(): void {
    this.pickerShowUntil = Math.min(
      this.pickerShowUntil + this.pickerPageSize,
      this.selectableCitizens.length
    );
    this.updateVisibleCitizens();
    this.refreshView();
  }

  checkMoreCitizens(): boolean {
    return this.pickerShowUntil < this.selectableCitizens.length;
  }

  getRemainingCitizens(): number {
    return Math.max(0, this.selectableCitizens.length - this.pickerShowUntil);
  }

  showPickerSkeleton(): boolean {
    return (
      this.isLoading && this.selectableCitizens.length === 0 && !this.userSelectionQuery.trim()
    );
  }

  private updateVisibleCitizens(): void {
    this.visibleCitizens = this.selectableCitizens.slice(0, this.pickerShowUntil);
  }

  isCitizen(u: AdminUser): boolean {
    return isCitizen(u);
  }

  getCurrentCount(): number {
    return this.activePenalties.length;
  }

  getLevelCount(level: number): number {
    return this.activePenalties.filter((u) => this.getUserLevel(u) === level).length;
  }

  getBlockedCount(): number {
    return this.activePenalties.filter((u) => !this.isUserAccessAllowed(u)).length;
  }

  onOpenNewPenalty(): void {
    if (this.isPenaltyFromAlert) {
      this.openPenaltyFromAlert();
      return;
    }
    this.userSelectionQuery = '';
    this.pickerShowUntil = this.pickerPageSize;
    this.onApplyUserSelectionFilter();
    this.isUserSelectionModalOpen = true;
    this.lockScroll(true);
  }

  onCloseUserSelection(): void {
    this.isUserSelectionModalOpen = false;
    if (!this.isPenaltyModalOpen && !this.confirmationModal) {
      this.lockScroll(false);
    }
    this.refreshView();
  }

  onSelectUserForPenalty(user: AdminUser): void {
    this.isUserSelectionModalOpen = false;
    this.onOpenPenaltyModal(user);
  }

  onOpenPenaltyModal(user: AdminUser): void {
    this.selectedUser = user;
    this.isPenaltyModalOpen = true;
    this.isHistoryModalOpen = false;
    this.currentPenalty = this.getPenaltyOf(user);
    // Se muestra al instante lo ya cargado; la API lo reemplaza al responder.
    this.userHistory = [...(this.historyByUser[user.id] ?? [])];
    this.isLoadingHistory = true;
    this.formReason = '';
    this.formBlockHours = 24;
    this.modalError = '';
    this.reasonError = '';
    this.hoursError = '';
    this.successMessage = '';
    this.appliedPenalty = null;
    this.historyModalNotice = '';
    this.isSaving = false;
    this.lockScroll(true);

    this.penaltyManagement
      .getPenalty(user.id)
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((penalty) => {
        if (penalty) {
          this.currentPenalty = penalty;
          this.penaltiesByUser[user.id] = penalty;
        }
        this.refreshView();
      });

    this.penaltyManagement
      .listUserHistory(user.id)
      .pipe(
        catchError(() => {
          this.historyModalNotice = 'No se pudo cargar el historial.';
          return of([] as PenaltyHistoryEntry[]);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((history) => {
        if (history.length || !this.userHistory.length) this.userHistory = history;
        this.isLoadingHistory = false;
        this.refreshView();
      });
  }

  onConfirmRemovePenalty(user: AdminUser): void {
    if (this.isSaving || !this.hasActivePenalty(user)) return;
    this.openConfirmation({
      title: 'Quitar sanción',
      message: `Se eliminará «${this.getLevelLabel(this.getUserLevel(user))}» de ${this.getUserName(user)}. Volverá a poder usar la app con normalidad.`,
      confirmLabel: 'Quitar sanción',
      variant: 'ok',
      action: () => this.liftUserPenalty(user)
    });
  }

  openConfirmation(config: ConfirmationModal): void {
    this.confirmationModal = config;
    this.lockScroll(true);
  }

  onCloseConfirmation(): void {
    this.confirmationModal = null;
    if (!this.isPenaltyModalOpen && !this.isUserSelectionModalOpen) {
      this.lockScroll(false);
    }
  }

  async onConfirmAction(): Promise<void> {
    const action = this.confirmationModal?.action;
    if (!action) return;
    this.onCloseConfirmation();
    await action();
  }

  /** Desde el historial general: abre la hoja de expediente del ciudadano. */
  onViewRecord(entry: PenaltyHistoryEntry): void {
    const user = this.users.find((u) => u.id === entry.userId || u.dni === entry.dni);
    if (!user) {
      this.toast.showInfo(`No se encontró al ciudadano DNI ${entry.dni} en el directorio actual.`);
      return;
    }
    this.onOpenCitizenHistory(user);
  }

  /** Comprobante → historial del mismo ciudadano, ya actualizado. */
  onViewHistoryAfterApply(): void {
    this.appliedPenalty = null;
    this.isHistoryModalOpen = true;
    const id = this.selectedUser?.id;
    if (!id) return;
    this.penaltyManagement
      .listUserHistory(id)
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((h) => {
        if (h) this.userHistory = h;
        this.refreshView();
      });
  }

  manageFromHistory(entry: PenaltyHistoryEntry): void {
    const user = this.users.find((u) => u.id === entry.userId || u.dni === entry.dni);
    if (!user) {
      this.toast.showInfo(`No se encontró al ciudadano DNI ${entry.dni} en el directorio actual.`);
      this.refreshView();
      return;
    }
    if (this.canEscalateFrom(user)) {
      this.onOpenPenaltyModal(user);
      return;
    }
    if (this.hasActivePenalty(user)) {
      this.onConfirmRemovePenalty(user);
      return;
    }
    this.toast.showInfo('Este ciudadano no tiene sanción activa en este momento.');
    this.refreshView();
  }

  /** La hoja de la carpeta abre el expediente con el historial desplegado. */
  onOpenCitizenHistory(user: AdminUser): void {
    this.onOpenPenaltyModal(user);
    this.isHistoryModalOpen = true;
  }

  onClosePenaltyModal(): void {
    this.isSaving = false;
    this.isPenaltyModalOpen = false;
    this.selectedUser = null;
    this.currentPenalty = null;
    if (!this.isUserSelectionModalOpen && !this.confirmationModal) {
      this.lockScroll(false);
    }
    this.refreshView();
  }

  openPenaltyFromAlert(): void {
    this.isAlertModalOpen = true;
    this.returnToIncidents();
    this.isLoadingAlerts = true;
    this.lockScroll(true);
    this.penaltyManagement
      .listIncidentsWithAlerts()
      .pipe(
        catchError(() => {
          this.alertError = 'No se pudieron cargar las emergencias.';
          return of([] as IncidentWithEntities[]);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((list) => {
        this.incidentsWithAlerts = list;
        this.isLoadingAlerts = false;
        this.refreshView();
      });
  }

  onChooseIncident(inc: IncidentWithEntities): void {
    this.selectedIncident = inc;
    this.incidentAlerts = [];
    this.selectedAlert = null;
    this.alertError = '';
    this.isLoadingAlerts = true;
    this.penaltyManagement
      .listPenalizableAlerts(inc.id)
      .pipe(
        catchError(() => {
          this.alertError = 'No se pudieron cargar las alertas de esta emergencia.';
          return of([] as LinkedAlertDTO[]);
        }),
        takeUntilDestroyed(this.destroyRef)
      )
      .subscribe((alerts) => {
        this.incidentAlerts = alerts;
        this.isLoadingAlerts = false;
        this.refreshView();
      });
  }

  returnToIncidents(): void {
    this.selectedIncident = null;
    this.incidentAlerts = [];
    this.selectedAlert = null;
    this.alertReason = '';
    this.alertError = '';
    this.alertReasonError = '';
  }

  onGoBack(): void {
    if (this.selectedAlert) {
      this.selectedAlert = null;
      this.alertError = '';
    } else {
      this.returnToIncidents();
    }
  }

  onClosePenaltyFromAlert(): void {
    if (this.isSaving) return;
    this.isAlertModalOpen = false;
    this.returnToIncidents();
    this.lockScroll(false);
    this.refreshView();
  }

  onConfirmPenaltyFromAlert(): void {
    const inc = this.selectedIncident;
    const alertItem = this.selectedAlert;
    const reason = this.alertReason.trim();
    if (!inc || !alertItem || this.isSaving) return;
    this.alertReasonError =
      reason.length < 10 ? 'El motivo debe tener al menos 10 caracteres.' : '';
    if (this.alertReasonError) return;
    this.isSaving = true;
    this.alertError = '';
    this.penaltyManagement
      .penalizeAlert(inc.id, alertItem.alertId, reason)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (penalty) => {
          this.isSaving = false;
          this.toast.showSuccess(`Castigo aplicado: ${penalty.nivelEtiqueta}.`);
          this.onClosePenaltyFromAlert();
          this.onLoadData();
        },
        error: (err: unknown) => {
          this.isSaving = false;
          this.alertError = err instanceof Error ? err.message : 'No se pudo aplicar el castigo.';
          this.refreshView();
        }
      });
  }

  /** INCENDIO_FORESTAL → "Incendio forestal". */
  getTypeLabel(type?: string | null): string {
    const t = (type ?? '').replace(/_/g, ' ').toLowerCase();
    return t ? t[0].toUpperCase() + t.slice(1) : 'Emergencia';
  }

  getReporterName(a: LinkedAlertDTO): string {
    const r = a.reporter;
    return r ? `${r.firstName ?? ''} ${r.lastName ?? ''}`.trim() || 'Ciudadano' : 'Ciudadano';
  }

  onSelectHourPreset(hours: number): void {
    this.formBlockHours = hours;
  }

  canConfirmEscalation(): boolean {
    return this.formReason.trim().length >= 10;
  }

  confirmButtonText(): string {
    const next = this.getNextLevelInfo();
    if (next) return `Confirmar ${next.title.toLowerCase()}`;
    return 'Confirmar';
  }

  onRunModalAction(): void {
    if (this.isSaving) return;
    this.reasonError = this.canConfirmEscalation()
      ? ''
      : this.formReason.trim()
        ? 'El motivo debe tener al menos 10 caracteres.'
        : 'Indique el motivo del castigo.';
    const hours = Number(this.formBlockHours);
    this.hoursError =
      this.currentPenalty?.proximoNivel === 2 &&
      !(Number.isInteger(hours) && hours >= 1 && hours <= 720)
        ? 'Indique entre 1 y 720 horas enteras.'
        : '';
    if (this.reasonError || this.hoursError) {
      this.refreshView();
      return;
    }
    void this.escalatePenalty();
  }

  toggleHistoryModal(): void {
    this.isHistoryModalOpen = !this.isHistoryModalOpen;
  }

  getNextLevelInfo(): PenaltyLadderLevel | null {
    const code = this.currentPenalty?.proximoNivel;
    if (!code) return null;
    return this.ladderLevels.find((n) => n.code === code) ?? null;
  }

  getEstimatedBlockEndDate(): string {
    const end = new Date();
    end.setHours(end.getHours() + (this.formBlockHours || 24));
    return this.formatDate(end.toISOString());
  }

  async escalatePenalty(): Promise<void> {
    if (!this.selectedUser || !this.formReason.trim()) return;
    const body: ApplyPenaltyRequest = { reason: this.formReason.trim() };
    if (this.currentPenalty?.proximoNivel === 2) {
      body.blockHours = this.formBlockHours;
    }
    await this.runPenaltyAction(
      this.penaltyManagement.applyPenalty(this.selectedUser.id, body),
      (penalty) => {
        this.appliedPenalty = {
          level: penalty.nivelCastigo,
          label: penalty.nivelEtiqueta,
          end: penalty.fechaFinBloqueoTemporal ?? null,
          reason: body.reason,
          hours: body.blockHours ?? null
        };
        this.currentPenalty = penalty;
        this.formReason = '';
        this.successMessage = `Sanción aplicada: ${penalty.nivelEtiqueta}.`;
        this.toast.showSuccess(this.successMessage);
        this.refreshAfterAction(penalty);
      }
    );
  }

  async liftUserPenalty(user: AdminUser): Promise<void> {
    await this.runPenaltyAction(this.penaltyManagement.liftPenalty(user.id), () => {
      this.toast.showSuccess('Sanción quitada.');
      if (this.isPenaltyModalOpen && this.selectedUser?.id === user.id) {
        this.onClosePenaltyModal();
      }
      this.refreshAfterAction();
    });
  }

  getUserLevel(u: AdminUser): number {
    return this.getPenaltyOf(u)?.nivelCastigo ?? 0;
  }

  getPenaltyOf(u: AdminUser): PenaltyResponse | null {
    return this.penaltiesByUser[u.id] ?? null;
  }

  getPenaltyReason(u: AdminUser): string | null {
    return this.getPenaltyOf(u)?.motivoUltimoCastigo ?? null;
  }

  getPenaltyEndDate(u: AdminUser): string | null {
    return this.getPenaltyOf(u)?.fechaFinBloqueoTemporal ?? null;
  }

  getLevelLabel(level: number): string {
    return getPenaltyLevelLabel(level);
  }

  getLevelInfo(level: number): Pick<PenaltyLadderLevel, 'title' | 'description' | 'consequence'> {
    const found = this.ladderLevels.find((n) => n.code === level);
    if (found) return found;
    return {
      title: getPenaltyLevelLabel(level),
      description: 'Sin sanción activa',
      consequence: 'Acceso normal a la aplicación'
    };
  }

  getLevelSummary(u: AdminUser): string {
    const info = this.getLevelInfo(this.getUserLevel(u));
    return `${info.description}. ${info.consequence}.`;
  }

  getUserName(u: AdminUser): string {
    return getUserFullName(u);
  }

  brokenPhotos = new Set<string>();
  expandedReasons = new Set<string>();

  hasPhoto(u: AdminUser): boolean {
    return !!u.fotoPerfilUrl && !this.brokenPhotos.has(u.id);
  }

  onPhotoError(id: string): void {
    this.brokenPhotos.add(id);
    this.cdr.markForCheck();
  }

  getLongReason(reason: string): boolean {
    const t = (reason ?? '').trim();
    if (!t) return false;
    if (t.length > 72) return true;
    return t.split(/\s+/).some((token) => token.length > 28);
  }

  isReasonExpanded(id: string): boolean {
    return this.expandedReasons.has(id);
  }

  onToggleReason(id: string, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    if (this.expandedReasons.has(id)) this.expandedReasons.delete(id);
    else this.expandedReasons.add(id);
    this.refreshView();
  }

  getInitialsOf(name?: string | null): string {
    return (
      (name ?? '')
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('') || '?'
    );
  }

  getUserInitials(u: AdminUser): string {
    const name = this.getUserName(u);
    return (
      name
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]?.toUpperCase() ?? '')
        .join('') || '?'
    );
  }

  getLevelBadgeClass(level: number): string {
    return `civic-chip civic-chip--sancion civic-chip--sancion-${Math.min(Math.max(level, 0), 3)}`;
  }

  getActionBadgeClass(action: string): string {
    switch (action) {
      case 'APLICAR':
        return 'civic-chip civic-chip--accion civic-chip--accion-aplicar';
      case 'LEVANTAR':
        return 'civic-chip civic-chip--accion civic-chip--accion-levantar';
      case 'ACTUALIZAR':
        return 'civic-chip civic-chip--accion civic-chip--accion-actualizar';
      default:
        return 'civic-chip civic-chip--accion civic-chip--accion-default';
    }
  }

  getActionLabel(action: string): string {
    switch (action) {
      case 'APLICAR':
        return 'Aplicada';
      case 'LEVANTAR':
        return 'Levantada';
      case 'ACTUALIZAR':
        return 'Actualizada';
      default:
        return action;
    }
  }

  /** Partes de fecha para el sello de cada movimiento del expediente. */
  getDatePart(value: string, part: 'day' | 'month' | 'time'): string {
    const options: Record<typeof part, Intl.DateTimeFormatOptions> = {
      day: { day: '2-digit' },
      month: { month: 'short', year: 'numeric' },
      time: { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
    };
    try {
      return new Intl.DateTimeFormat('es-PE', options[part])
        .format(new Date(value))
        .replace('.', '');
    } catch {
      return '';
    }
  }

  countAction(action: string): number {
    return this.userHistory.filter((h) => h.action === action).length;
  }

  getActionDetail(action: string): string {
    switch (action) {
      case 'APLICAR':
        return 'Se impuso una sanción';
      case 'LEVANTAR':
        return 'Se retiró la sanción';
      case 'ACTUALIZAR':
        return 'Se modificó el nivel';
      default:
        return '';
    }
  }

  getHistoryByDay(): PenaltyHistoryDayGroup[] {
    return groupHistoryByDay(this.filteredHistory);
  }

  getHistoryLevelLabel(level: number, fallback?: string): string {
    return fallback?.trim() || this.getLevelLabel(level);
  }

  isUserAccessAllowed(u: AdminUser): boolean {
    return this.getPenaltyOf(u)?.hasAccess ?? true;
  }

  getPenaltyLadderLevelStatus(code: number): 'done' | 'current' | 'pending' {
    const current = this.currentPenalty?.nivelCastigo ?? 0;
    if (code < current) return 'done';
    if (code === current) return 'current';
    if (code === current + 1 && this.currentPenalty?.proximoNivel === code) return 'pending';
    return code <= current ? 'done' : 'pending';
  }

  canEscalate(): boolean {
    return !this.isSaving && this.penaltyPolicy.canEscalate(this.currentPenalty);
  }

  canEscalateFrom(u: AdminUser): boolean {
    return this.penaltyPolicy.canEscalate(this.getPenaltyOf(u));
  }

  hasActivePenalty(u: AdminUser): boolean {
    return this.getUserLevel(u) > 0;
  }

  canLiftFrom(u: AdminUser): boolean {
    return this.penaltyPolicy.canLift(this.getUserLevel(u));
  }

  canLift(): boolean {
    return this.penaltyPolicy.canLift(this.currentPenalty?.nivelCastigo);
  }

  formatDate(value?: string | null): string {
    if (!value) return '—';
    try {
      // Año completo y 24 h: «17 oct 2026, 14:43» no se confunde con el día.
      return new Intl.DateTimeFormat('es-PE', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      })
        .format(new Date(value))
        .replace('.', '');
    } catch {
      return value;
    }
  }

  getRemainingTime(end: string): string {
    const hours = Math.ceil((new Date(end).getTime() - Date.now()) / 36e5);
    if (!(hours > 0)) return 'Vence ahora';
    if (hours < 48) return `Quedan ${hours} h`;
    return `Quedan ${Math.round(hours / 24)} días`;
  }

  formatFullDate(value?: string | null): string {
    if (!value) return '—';
    try {
      return new Intl.DateTimeFormat('es-PE', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }).format(new Date(value));
    } catch {
      return value;
    }
  }

  getTransitionSummary(entry: PenaltyHistoryEntry): string {
    return `${entry.previousLevelLabel} → ${entry.newLevelLabel}`;
  }

  getAuditActionClass(action: string): string {
    switch (action) {
      case 'APLICAR':
        return 'cas-audit__tag cas-audit__tag--aplicar';
      case 'LEVANTAR':
        return 'cas-audit__tag cas-audit__tag--levantar';
      case 'ACTUALIZAR':
        return 'cas-audit__tag cas-audit__tag--actualizar';
      default:
        return 'cas-audit__tag';
    }
  }

  getCurrentStatusText(): string {
    const c = this.currentPenalty;
    if (!c) return '';
    const access = c.hasAccess ? 'Puede usar la app' : 'No puede usar la app';
    return `${c.nivelEtiqueta}. ${access}.`;
  }

  getActionResultText(): string {
    const next = this.getNextLevelInfo();
    if (!next || !this.canEscalate()) return '';
    return `Se aplicará «${next.title}»: ${next.consequence.toLowerCase()}.`;
  }

  getPenaltyShortLabel(level: number): string {
    return this.getLevelLabel(level);
  }

  formatAuditDate(value?: string | null): { date: string; time: string } {
    if (!value) return { date: '—', time: '' };
    try {
      const d = new Date(value);
      return {
        date: new Intl.DateTimeFormat('es-PE', {
          day: '2-digit',
          month: 'short',
          year: 'numeric'
        }).format(d),
        time: new Intl.DateTimeFormat('es-PE', {
          hour: '2-digit',
          minute: '2-digit',
          hourCycle: 'h23'
        }).format(d)
      };
    } catch {
      return { date: value, time: '' };
    }
  }

  trackByUserId(_: number, u: AdminUser): string {
    return u.id;
  }

  trackByLevel(_: number, g: { level: PenaltyLadderLevel }): number {
    return g.level.code;
  }

  trackByHistoryId(_: number, h: PenaltyHistoryEntry): string {
    return h.id;
  }

  private lockScroll(shouldBlock: boolean): void {
    if (shouldBlock) lockPageScroll(this.document);
    else unlockPageScroll(this.document);
  }

  private async runPenaltyAction(
    source: Observable<PenaltyResponse>,
    onSuccess: (penalty: PenaltyResponse) => void
  ): Promise<void> {
    this.ngZone.run(() => {
      this.isSaving = true;
      this.modalError = '';
      this.successMessage = '';
      this.refreshView();
    });
    try {
      const penalty = await firstValueFrom(source.pipe(timeout(30000)));
      this.ngZone.run(() => {
        onSuccess(penalty);
        this.refreshView();
      });
    } catch (err) {
      this.ngZone.run(() => {
        this.modalError = this.extractError(err);
        this.toast.showError(this.modalError);
        this.refreshView();
      });
    } finally {
      this.ngZone.run(() => {
        this.isSaving = false;
        this.refreshView();
      });
    }
  }

  getPenaltyWarnings(u: AdminUser): number {
    return this.getPenaltyOf(u)?.advertenciasAcumuladas ?? 0;
  }

  private refreshView(): void {
    this.cdr.markForCheck();
    try {
      this.cdr.detectChanges();
    } catch {
      /* noop */
    }
  }

  private refreshAfterAction(penalty?: PenaltyResponse): void {
    const id = penalty?.usuarioId ?? this.selectedUser?.id;
    if (penalty && id) {
      this.currentPenalty = penalty;
      this.penaltiesByUser[id] = penalty;
    }
    this.syncFromServer({
      isSilent: true,
      historyUserId: id && this.isPenaltyModalOpen ? id : undefined
    });
  }

  private startAutoRefresh(): void {
    interval(PenaltiesPageComponent.AUTO_REFRESH_INTERVAL_MS)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.document.visibilityState !== 'visible' || this.shouldPauseAutoRefresh()) return;
        this.syncFromServer({ isSilent: true });
      });
  }

  private shouldPauseAutoRefresh(): boolean {
    return (
      this.isLoading ||
      this.isSaving ||
      this.isPenaltyModalOpen ||
      this.isUserSelectionModalOpen ||
      !!this.confirmationModal
    );
  }

  private syncFromServer(opts: { isSilent: boolean; historyUserId?: string }): void {
    const isSilent = opts.isSilent;
    const historyId =
      opts.historyUserId ?? (this.isPenaltyModalOpen ? this.selectedUser?.id : undefined);

    if (isSilent) {
      if (this.isRefreshingInBackground || this.isLoading) return;
      this.isRefreshingInBackground = true;
    } else {
      this.isLoading = true;
      this.loadError = '';
    }

    this.penaltyManagement
      .loadSnapshot(
        { users: this.users, history: this.history, userHistory: this.userHistory },
        this.penaltiesByUser,
        historyId
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.ngZone.run(() => {
            this.users = data.users;
            this.history = data.history;
            this.penaltiesByUser = {
              ...this.penaltiesByUser,
              ...Object.fromEntries(data.penalties)
            };
            if (data.userHistory) {
              this.userHistory = data.userHistory;
            }
            if (historyId && this.isPenaltyModalOpen) {
              const updated = data.users.find((u) => u.id === historyId);
              if (updated) {
                this.selectedUser = updated;
                this.currentPenalty = this.penaltiesByUser[historyId] ?? this.currentPenalty;
              }
            }
            this.onApplyFilters();
            this.isLoading = false;
            this.isRefreshingInBackground = false;
            this.refreshView();
          });
        },
        error: () => {
          this.ngZone.run(() => {
            if (!isSilent) {
              this.loadError = 'No se pudieron cargar los datos.';
            }
            this.isLoading = false;
            this.isRefreshingInBackground = false;
            this.refreshView();
          });
        }
      });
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

  onSelectLevelFilter(level: string): void {
    this.levelFilter = level as PenaltiesPageComponent['levelFilter'];
    this.onApplyFilters();
  }

  onSelectActionFilter(action: PenaltiesPageComponent['actionFilter']): void {
    this.actionFilter = action;
    this.onApplyFilters();
  }

  onSelectAlert(alert: LinkedAlertDTO): void {
    this.selectedAlert = alert;
    this.alertReason = '';
    this.alertError = '';
    this.alertReasonError = '';
  }
}
