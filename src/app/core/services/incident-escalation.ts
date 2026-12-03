import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';

import { AuthService } from '../auth/auth.service';
import { EmergencyType, EntityDetail } from '../models/incident';
import { EntityService, toEntityDetail } from './entity';
import { IncidentService } from './incident';
import { TenantContextService } from './tenant-context.service';

export type EscalationAction =
  'NINGUNO' | 'APOYO' | 'DERIVAR' | 'TRANSFERIR' | 'DIVIDIR' | 'FUSIONAR';

const LAST_ESCALATION_ACTION_STORAGE_KEY = 'prs_last_escalation_action';
const VALID_PERSISTED_ACTIONS: readonly EscalationAction[] = [
  'APOYO',
  'DERIVAR',
  'TRANSFERIR',
  'DIVIDIR',
  'FUSIONAR'
];

/**
 * Servicio de dominio en `core/` para operaciones de escalamiento de incidentes
 * (consulta de entidades disponibles, acciones de escalamiento y persistencia de la última acción).
 */
@Injectable({ providedIn: 'root' })
export class IncidentEscalationService {
  private readonly incidentService = inject(IncidentService);
  private readonly authService = inject(AuthService);
  private readonly entityService = inject(EntityService);
  private readonly tenantContext = inject(TenantContextService);

  getCurrentEntityId(): string {
    return this.authService.getEntityId() || '';
  }

  loadAvailableEntities(): Observable<EntityDetail[]> {
    const source$ =
      typeof this.entityService.listDirectory === 'function'
        ? this.entityService.listDirectory()
        : this.entityService.listEntities();
    return source$.pipe(map((entities) => entities.map(toEntityDetail)));
  }

  loadLastOperatorAction(): EscalationAction | null {
    try {
      const storageKey = this.buildLastActionStorageKey();
      const saved = localStorage.getItem(storageKey);
      if (saved && VALID_PERSISTED_ACTIONS.includes(saved as EscalationAction)) {
        return saved as EscalationAction;
      }
    } catch (error) {
      console.warn('No se pudo leer localStorage para última acción:', error);
    }
    return null;
  }

  saveLastOperatorAction(action: EscalationAction): void {
    try {
      localStorage.setItem(this.buildLastActionStorageKey(), action);
    } catch (error) {
      console.warn('No se pudo guardar en localStorage la última acción:', error);
    }
  }

  requestSupport(incidentId: string, newEntityId: string, reason: string): Observable<unknown> {
    return this.incidentService.requestSupport(incidentId, { newEntityId, reason });
  }

  deriveIncident(
    incidentId: string,
    newEmergencyType: EmergencyType,
    targetEntityId: string
  ): Observable<unknown> {
    return this.incidentService.deriveIncident(incidentId, { newEmergencyType, targetEntityId });
  }

  transferIncident(incidentId: string, newEntityId: string, reason: string): Observable<unknown> {
    return this.incidentService.transferIncident(incidentId, { newEntityId, reason });
  }

  splitIncident(
    incidentId: string,
    alertIdsToExtract: string[],
    newType: EmergencyType,
    targetEntityId: string
  ): Observable<unknown> {
    return this.incidentService.splitIncident(incidentId, {
      alertIdsToExtract,
      newType,
      targetEntityId
    });
  }

  mergeIncident(incidentId: string, duplicateId: string, reason: string): Observable<unknown> {
    return this.incidentService.mergeIncident(incidentId, { duplicateId, reason });
  }

  private buildLastActionStorageKey(): string {
    const userId = this.authService.getUserId() || 'operador';
    const tenantId = this.tenantContext.tenantId() || 'default';
    return `t:${tenantId}:${LAST_ESCALATION_ACTION_STORAGE_KEY}_${userId}`;
  }
}
