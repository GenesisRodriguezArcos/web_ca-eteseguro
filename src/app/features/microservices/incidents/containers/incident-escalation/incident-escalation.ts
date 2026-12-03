import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  output,
  signal,
  DestroyRef
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';

import { CommonModule } from '@angular/common';

import { FormsModule } from '@angular/forms';

import { IncidentEscalationService } from '../../../../../core/services/incident-escalation';
import {
  ALL_ENTITY_TYPES,
  EntitySortOrder,
  EscalationMode,
  SelectableEntityItem
} from '../../../../../core/models/escalation';
import {
  buildEscalationHistory,
  entitiesForEmergencyType,
  filterAndSortEntities,
  toSelectableEntity
} from '../../../../../core/services/escalation-entities';

import { CivicToastService } from '../../../../../shared/services/civic-toast.service';

import {
  Incident,
  IncidentWithEntities,
  EntityDetail,
  EmergencyType,
  LinkedAlertDTO
} from '../../../../../core/models/incident';
import { KeyClickDirective } from '../../../../../shared/directives/key-click-directive';

/** Contenedor del escalamiento: mantiene el estado del flujo y llama a IncidentEscalationService (core). */
@Component({
  selector: 'app-incident-escalation',

  imports: [KeyClickDirective, CommonModule, FormsModule],

  templateUrl: './incident-escalation.html',

  styleUrls: ['./incident-escalation.scss'],

  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IncidentEscalationContainerComponent implements OnInit {
  private readonly destroyRef = inject(DestroyRef);
  private readonly escalationService = inject(IncidentEscalationService);
  private readonly civicToast = inject(CivicToastService);

  readonly incident = input.required<Incident>();

  readonly emergencyTypesList = input<{ value: EmergencyType; label: string; icon: string }[]>([]);

  readonly incidentAlerts = input<LinkedAlertDTO[]>([]);

  readonly myEntityId = input<string>('');
  readonly allIncidents = input<(Incident | IncidentWithEntities)[]>([]);

  readonly operationSuccess = output<EscalationMode>();

  private readonly sessionEntityId = signal('');

  readonly ownEntityId = computed(() => this.myEntityId() || this.sessionEntityId());

  readonly availableEntities = signal<EntityDetail[]>([]);
  readonly activeMode = signal<EscalationMode>('NINGUNO');
  readonly isProcessing = signal(false);
  readonly lastOperatorAction = signal<EscalationMode | null>(null);

  // Extra confirmation for the critical actions.
  readonly isDeriveConfirmed = signal(false);
  readonly isTransferConfirmed = signal(false);

  readonly entitySearch = signal('');
  readonly entityTypeFilter = signal<string>(ALL_ENTITY_TYPES);
  readonly entityOrder = signal<EntitySortOrder>('distance');
  readonly isEntitySelectorExpanded = signal(true);
  readonly isTransferSelectorExpanded = signal(true);
  readonly isDeriveSelectorExpanded = signal(true);

  readonly otherEntities = computed(() =>
    this.availableEntities().filter((e) => e.id !== this.ownEntityId())
  );
  readonly entitiesForDerive = signal<EntityDetail[]>([]);
  readonly entitiesForSplit = signal<EntityDetail[]>([]);

  readonly supportTargetId = signal('');
  readonly supportReason = signal('');
  readonly deriveType = signal<EmergencyType | ''>('');
  readonly deriveTargetId = signal('');
  readonly transferTargetId = signal('');
  readonly transferReason = signal('');
  readonly splitAlertIds = signal<string[]>([]);
  readonly splitType = signal<EmergencyType | ''>('');
  readonly splitTargetId = signal('');
  readonly mergeDuplicateId = signal('');
  readonly mergeReason = signal('');

  readonly deriveTypeOptions: {
    value: EmergencyType;

    label: string;

    subtitle: string;

    icon: string;
  }[] = [
    {
      value: 'SEGURIDAD',

      label: 'Seguridad',

      subtitle: 'Policía / Serenazgo',

      icon: '👮'
    },

    {
      value: 'SALUD',

      label: 'Salud',

      subtitle: 'SAMU / Hospitales',

      icon: '⚕️'
    },

    {
      value: 'INCENDIO',

      label: 'Incendio',

      subtitle: 'Cuerpo de Bomberos',

      icon: '🔥'
    }
  ];

  onSelectDeriveType(type: EmergencyType): void {
    this.deriveType.set(type);
    this.onDeriveTypeChange(type);
  }

  readonly canSplit = computed(() => (this.incidentAlerts()?.length || 0) > 1);

  readonly splitDisabledReason = computed(() =>
    this.canSplit() ? '' : 'Requiere al menos 2 alertas en este caso'
  );

  readonly canMerge = true;

  ngOnInit(): void {
    this.sessionEntityId.set(this.escalationService.getCurrentEntityId());
    this.loadEntities();
    this.lastOperatorAction.set(this.escalationService.loadLastOperatorAction());
  }

  private saveLastAction(mode: EscalationMode): void {
    this.escalationService.saveLastOperatorAction(mode);
    this.lastOperatorAction.set(mode);
  }

  private loadEntities(): void {
    this.escalationService
      .loadAvailableEntities()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (entities) => this.availableEntities.set(entities),
        error: (err) => {
          console.error('❌ Error al cargar la lista de entidades en escalamiento:', err);
        }
      });
  }

  onSetMode(mode: EscalationMode): void {
    this.activeMode.update((current) => (current === mode ? 'NINGUNO' : mode));
    this.isDeriveConfirmed.set(false);
    this.isTransferConfirmed.set(false);
    this.resetEntityFilter();
    this.entityOrder.set('distance');
    this.isEntitySelectorExpanded.set(!this.supportTargetId());
    this.isTransferSelectorExpanded.set(!this.transferTargetId());
    this.isDeriveSelectorExpanded.set(!this.deriveTargetId());
  }

  onCancelAction(): void {
    this.activeMode.set('NINGUNO');
    this.isDeriveConfirmed.set(false);
    this.isTransferConfirmed.set(false);
    this.isEntitySelectorExpanded.set(true);
    this.isTransferSelectorExpanded.set(true);
    this.isDeriveSelectorExpanded.set(true);
    this.resetEntityFilter();
    this.resetForms();
  }

  private resetEntityFilter(): void {
    this.entitySearch.set('');
    this.entityTypeFilter.set(ALL_ENTITY_TYPES);
  }

  private resetForms(): void {
    for (const field of [
      this.supportTargetId,
      this.supportReason,
      this.deriveTargetId,
      this.transferTargetId,
      this.transferReason,
      this.splitTargetId,
      this.mergeDuplicateId,
      this.mergeReason
    ]) {
      field.set('');
    }
    this.deriveType.set('');
    this.splitType.set('');
    this.splitAlertIds.set([]);
  }

  getLabelMode(mode: EscalationMode): { title: string; icon: string } {
    switch (mode) {
      case 'APOYO':
        return { title: 'Solicitar apoyo', icon: '🤝' };
      case 'DERIVAR':
        return { title: 'Derivar', icon: '🔄' };
      case 'TRANSFERIR':
        return { title: 'Transferir por error', icon: '⬅️' };
      case 'DIVIDIR':
        return { title: 'Dividir alertas', icon: '✂️' };
      case 'FUSIONAR':
        return { title: 'Fusionar', icon: '🔗' };
      default:
        return { title: '', icon: '' };
    }
  }

  private readonly entityFilter = computed(() => ({
    query: this.entitySearch(),
    typeFilter: this.entityTypeFilter(),
    order: this.entityOrder()
  }));

  private filtered(list: () => EntityDetail[]) {
    return computed(() => filterAndSortEntities(list(), this.incident(), this.entityFilter()));
  }

  private selected(list: () => EntityDetail[], targetId: () => string) {
    return computed(() => {
      const raw = targetId() && list().find((e) => e.id === targetId());
      return raw ? toSelectableEntity(raw, this.incident()) : null;
    });
  }

  // Support request selector.
  readonly filteredSupportEntities = this.filtered(this.otherEntities);
  readonly recommendedSupportEntities = computed(() =>
    this.filteredSupportEntities().filter(
      (e) => e.isRecommended && !e.isTestEntity && !e.isAlreadyInRoom
    )
  );
  readonly otherSupportEntities = computed(() =>
    this.filteredSupportEntities().filter(
      (e) => !e.isRecommended && !e.isTestEntity && !e.isAlreadyInRoom
    )
  );
  readonly supportEntitiesInRoom = computed(() =>
    this.filteredSupportEntities().filter((e) => e.isAlreadyInRoom)
  );
  readonly testSupportEntities = computed(() =>
    this.filteredSupportEntities().filter((e) => e.isTestEntity && !e.isAlreadyInRoom)
  );
  readonly selectedSupportEntity = this.selected(this.otherEntities, this.supportTargetId);

  onSelectSupportEntity(e: SelectableEntityItem): void {
    if (e.isAlreadyInRoom) return;
    this.supportTargetId.set(e.id);
    this.isEntitySelectorExpanded.set(false);
  }

  onChangeSupportEntity(): void {
    this.isEntitySelectorExpanded.set(true);
  }

  // Transfer selector.
  readonly filteredTransferEntities = this.filtered(this.otherEntities);
  readonly recommendedTransferEntities = computed(() =>
    this.filteredTransferEntities().filter((e) => e.isRecommended && !e.isTestEntity)
  );
  readonly otherTransferEntities = computed(() =>
    this.filteredTransferEntities().filter((e) => !e.isRecommended && !e.isTestEntity)
  );
  readonly testTransferEntities = computed(() =>
    this.filteredTransferEntities().filter((e) => e.isTestEntity)
  );
  readonly selectedTransferEntity = this.selected(this.otherEntities, this.transferTargetId);

  onSelectTransferEntity(e: SelectableEntityItem): void {
    this.transferTargetId.set(e.id);
    this.isTransferSelectorExpanded.set(false);
  }

  onChangeTransferEntity(): void {
    this.isTransferSelectorExpanded.set(true);
  }

  // Referral selector.
  readonly filteredDeriveEntities = this.filtered(this.entitiesForDerive);
  readonly recommendedDeriveEntities = computed(() =>
    this.filteredDeriveEntities().filter((e) => !e.isTestEntity)
  );
  readonly testDeriveEntities = computed(() =>
    this.filteredDeriveEntities().filter((e) => e.isTestEntity)
  );
  readonly selectedDeriveEntity = this.selected(this.entitiesForDerive, this.deriveTargetId);

  onSelectDeriveEntity(e: SelectableEntityItem): void {
    this.deriveTargetId.set(e.id);
    this.isDeriveSelectorExpanded.set(false);
  }

  onChangeDeriveEntity(): void {
    this.isDeriveSelectorExpanded.set(true);
  }

  readonly escalationHistory = computed(() =>
    buildEscalationHistory(this.incident(), this.ownEntityId(), {
      entities: this.availableEntities(),
      incidents: this.allIncidents() || [],
      alerts: this.incidentAlerts() || []
    })
  );

  onConfirmSupport(): void {
    const targetId = this.supportTargetId();
    const reason = this.supportReason();
    if (!targetId || !reason.trim()) return;

    this.processOperation(
      this.escalationService.requestSupport(this.incident().id, targetId, reason),
      'Solicitud de apoyo enviada. La entidad ha sido agregada a la sala de crisis.',
      'APOYO'
    );
  }

  onConfirmReferral(): void {
    const targetId = this.deriveTargetId();
    const type = this.deriveType();
    if (!targetId || !type || !this.isDeriveConfirmed()) return;

    this.processOperation(
      this.escalationService.deriveIncident(this.incident().id, type, targetId),
      'Incidente derivado exitosamente.',
      'DERIVAR'
    );
  }

  onConfirmTransfer(): void {
    const targetId = this.transferTargetId();
    const reason = this.transferReason();
    if (!targetId || !reason.trim() || !this.isTransferConfirmed()) return;

    this.processOperation(
      this.escalationService.transferIncident(this.incident().id, targetId, reason),
      'Incidente transferido. Ya no está bajo tu jurisdicción.',
      'TRANSFERIR'
    );
  }

  onToggleSplitAlert(alertId: string): void {
    this.splitAlertIds.update((ids) =>
      ids.includes(alertId) ? ids.filter((id) => id !== alertId) : [...ids, alertId]
    );
  }

  onConfirmSplit(): void {
    const targetId = this.splitTargetId();
    const type = this.splitType();
    const alertIds = this.splitAlertIds();
    if (!targetId || !type || alertIds.length === 0) return;

    this.processOperation(
      this.escalationService.splitIncident(this.incident().id, alertIds, type, targetId),
      'Incidente dividido correctamente.',
      'DIVIDIR'
    );
  }

  onConfirmMerge(): void {
    const duplicateId = this.mergeDuplicateId().trim();
    const reason = this.mergeReason().trim();
    if (!duplicateId || !reason) return;

    this.processOperation(
      this.escalationService.mergeIncident(this.incident().id, duplicateId, reason),
      'Incidente duplicado absorbido exitosamente.',
      'FUSIONAR'
    );
  }

  private processOperation(
    observable$: Observable<unknown>,
    successMessage: string,
    executedAction: EscalationMode
  ): void {
    this.isProcessing.set(true);

    observable$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.isProcessing.set(false);
        this.saveLastAction(executedAction);
        this.activeMode.set('NINGUNO');
        this.resetForms();
        this.civicToast.showSuccess(successMessage);
        this.operationSuccess.emit(executedAction);
      },
      error: (err: unknown) => {
        this.isProcessing.set(false);
        console.error('Error en la operación:', err);
        const errMsg =
          err instanceof HttpErrorResponse && typeof err.error?.message === 'string'
            ? err.error.message
            : 'Ocurrió un error al procesar la solicitud de escalamiento.';
        this.civicToast.showError(errMsg);
      }
    });
  }

  onDeriveTypeChange(newType: string): void {
    this.deriveTargetId.set('');
    this.isDeriveSelectorExpanded.set(true);
    this.entitiesForDerive.set(this.entitiesFor(newType));
  }

  onSplitTypeChange(newType: string): void {
    this.splitTargetId.set('');
    this.entitiesForSplit.set(this.entitiesFor(newType));
  }

  private entitiesFor(emergencyType: string): EntityDetail[] {
    return entitiesForEmergencyType(this.availableEntities(), this.ownEntityId(), emergencyType);
  }

  onSelectSplitMode(): void {
    if (this.canSplit()) this.onSetMode('DIVIDIR');
  }

  onClearEntitySearch(): void {
    this.entitySearch.set('');
  }

  onToggleEntityOrder(): void {
    this.entityOrder.update((order) => (order === 'distance' ? 'name' : 'distance'));
  }

  onSelectEntityTypeFilter(type: string): void {
    this.entityTypeFilter.set(type);
  }
}
