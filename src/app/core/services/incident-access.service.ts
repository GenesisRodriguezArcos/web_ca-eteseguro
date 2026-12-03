import { Injectable, inject } from '@angular/core';
import { AuthService } from '../auth/auth.service';
import { TenantContextService } from './tenant-context.service';
import { IncidentWithEntities } from '../models/incident';

interface IncidentEntityRef {
  id?: string;
  _id?: string;
}

interface IncidentOperatorRef {
  id?: string;
  _id?: string;
  userUid?: string;
  fullName?: string;
}

interface IncidentLogEntry {
  action?: string;
  accion?: string;
  operatorId?: string;
  userUid?: string;
  operadorId?: string;
}

type IncidentAccessPayload = IncidentWithEntities & {
  municipalityId?: string | null;
  municipalidadId?: string | null;
  responsibleEntities?: IncidentEntityRef[];
  assignedOperator?: IncidentOperatorRef | null;
  logEvents?: IncidentLogEntry[];
  eventLog?: IncidentLogEntry[];
  bitacoraEventos?: IncidentLogEntry[];
};

export type LobbyGroup = 'verificar' | 'atencion' | 'cerrado';

const LOBBY_GROUP_BY_STATUS: Record<string, LobbyGroup> = {
  NUEVO: 'verificar',

  VERIFICACION_PENDIENTE: 'verificar',

  EN_ATENCION: 'atencion',

  CERRADO: 'cerrado',

  ELIMINADO: 'cerrado',

  RESUELTO: 'cerrado'
};

/**
 * Centralizes incident access and chat operation authorization rules.
 * Lives in core/ so both the incidents container and any other feature
 * can consume the same rules without duplicating domain logic.
 */
@Injectable({ providedIn: 'root' })
export class IncidentAccessService {
  private readonly auth = inject(AuthService);
  private readonly tenantContext = inject(TenantContextService);

  canAccessIncident(inc: IncidentWithEntities | null): boolean {
    if (!inc) return false;
    if (this.auth.isAdmin()) return true;

    const payload = inc as IncidentAccessPayload;
    const userMunicipalityId =
      this.tenantContext.currentTenant()?.municipalityId ??
      this.tenantContext.currentTenant()?.id ??
      null;
    const muniInc = payload.municipalityId ?? payload.municipalidadId ?? null;

    if (this.auth.isMunicipalScope()) {
      return !muniInc || !userMunicipalityId || muniInc === userMunicipalityId;
    }

    const entityId = this.auth.getEntityId();
    if (!entityId) return false;

    const isFromMyEntity =
      payload.responsibleEntityIds?.includes(entityId) ||
      payload.responsibleEntities?.some((e) => e.id === entityId || e._id === entityId) ||
      false;

    const isMunicipalityMatch = !muniInc || !userMunicipalityId || muniInc === userMunicipalityId;

    if (!isFromMyEntity || !isMunicipalityMatch) return false;
    if (this.auth.hasRole('ENTIDAD_ADMIN')) return true;

    const op = payload.assignedOperator;
    const hasAssignedOperator = !!(op && (op.id || op._id || op.userUid || op.fullName));
    if (!hasAssignedOperator) return true;

    const userId = this.auth.getUserId?.();
    if (!userId) return true;

    const opId = op.id || op._id;
    if (opId === userId || op.userUid === userId) return true;

    const events = payload.logEvents ?? payload.eventLog ?? payload.bitacoraEventos ?? [];
    return events.some(
      (e) =>
        (e.action || e.accion || '').toUpperCase() === 'INCIDENTE_TOMADO' &&
        (e.operatorId === userId || e.userUid === userId || e.operadorId === userId)
    );
  }

  canOperateChat(inc: IncidentWithEntities | null, canAttend: () => boolean): boolean {
    if (!inc || !canAttend() || !this.canAccessIncident(inc)) return false;
    if (!this.auth.isAdmin() && this.auth.hasRole('ENTIDAD_ADMIN')) return false;
    if (inc.currentStatus === 'VERIFICACION_PENDIENTE') return false;

    const payload = inc as IncidentAccessPayload;
    const op = payload.assignedOperator;
    const hasAssignedOperator = !!(op && (op.id || op._id || op.userUid || op.fullName));
    if (!hasAssignedOperator) return false;

    const userId = this.auth.getUserId?.();
    if (!this.auth.isAdmin() && userId) {
      const opId = op.id || op._id;
      if (opId === userId || op.userUid === userId) return true;

      const events = payload.logEvents ?? payload.eventLog ?? payload.bitacoraEventos ?? [];
      return events.some(
        (e) =>
          (e.action || e.accion || '').toUpperCase() === 'INCIDENTE_TOMADO' &&
          (e.operatorId === userId || e.userUid === userId || e.operadorId === userId)
      );
    }
    return true;
  }

  private myEntityId(): string {
    return this.auth.getEntityId() || '';
  }

  canOperateIncident(inc: IncidentWithEntities | null): boolean {
    if (!inc) return false;

    const entityId = this.myEntityId();

    const municipalityId =
      this.tenantContext.currentTenant()?.municipalityId ??
      this.tenantContext.currentTenant()?.id ??
      null;

    // Debe pertenecer a una de las entidades responsables del incidente

    const isFromMyEntity =
      !!entityId &&
      (inc.responsibleEntityIds?.includes(entityId) ||
        inc.responsibleEntities?.some(
          (e: { id?: string; _id?: string }) => e.id === entityId || e._id === entityId
        ));

    // Debe coincidir con la municipalidad asignada al incidente (si aplica)

    const isMunicipalityMatch =
      !inc.municipalityId || !municipalityId || inc.municipalityId === municipalityId;

    // Regla de Negocio: Un SUPER_ADMIN / ADMIN puede supervisar pero solo puede operar si pertenece a la entidad y municipalidad

    if (this.auth.isAdmin()) {
      return isFromMyEntity && isMunicipalityMatch;
    }

    // Personal operativo regular

    return isFromMyEntity && isMunicipalityMatch;
  }

  isAssignedOrSupportOperator(inc: IncidentWithEntities): boolean {
    if (this.auth.isAdmin()) return true;

    const userId = this.auth.getUserId();

    const entityId = this.myEntityId();

    const userDisplayName = this.auth.getDisplayName();

    // 1. Operador asignado directamente al incidente

    const op = inc.assignedOperator;

    if (op) {
      const opId = op.id || op._id;

      if (userId && (opId === userId || op.userUid === userId)) return true;

      if (entityId && (opId === entityId || op.entidadId === entityId)) return true;

      if (
        userDisplayName &&
        op.fullName &&
        userDisplayName.trim().toLowerCase() === op.fullName.trim().toLowerCase()
      )
        return true;
    }

    // 2. Operador involucrado en la bitacora o historial de eventos (ej. tomo accion, notas, apoyo)

    const events = inc.logEvents || inc.eventLog || inc.bitacoraEventos || [];

    if (
      userId &&
      events.some((e) => e.operatorId === userId || e.userUid === userId || e.operadorId === userId)
    ) {
      return true;
    }

    // 3. Operador asignado a una de las unidades despachadas

    const units = inc.assignedUnits || inc.unidadesAsignadas || [];

    if (
      userId &&
      units.some(
        (u: { operatorUid?: string; userId?: string; operadorId?: string }) =>
          u.operatorUid === userId || u.userId === userId || u.operadorId === userId
      )
    ) {
      return true;
    }

    return false;
  }

  /**
   * Obtiene el ID de la entidad principal o de comando del incidente.
   * La entidad titular es la designada como commandEntityId, primaryEntityId o la primera en responsibleEntityIds.
   */
  getMainEntityId(inc: IncidentWithEntities | null | undefined): string | null {
    if (!inc) return null;
    const id =
      inc.commandEntityId ||
      inc.primaryEntityId ||
      (Array.isArray(inc.responsibleEntityIds) && inc.responsibleEntityIds.length > 0
        ? inc.responsibleEntityIds[0]
        : null) ||
      (Array.isArray(inc.responsibleEntities) && inc.responsibleEntities.length > 0
        ? inc.responsibleEntities[0]?.id || inc.responsibleEntities[0]?._id
        : null);
    return id ? String(id) : null;
  }

  /**
   * Determina si el incidente involucra a la entidad del usuario como entidad de apoyo / colaboradora.
   * La entidad del usuario es de apoyo si está entre las entidades responsables
   * pero NO es la entidad principal / titular del caso.
   */
  isSupportForMyEntity(inc: IncidentWithEntities | null | undefined): boolean {
    const entityId = this.myEntityId();
    if (!entityId || !inc) return false;

    const isFromMyEntity =
      inc.responsibleEntityIds?.some((id) => String(id) === entityId) ||
      inc.responsibleEntities?.some((e) => String(e.id || e._id) === entityId);

    if (!isFromMyEntity) return false;

    // Si mi entidad es la entidad titular / de comando, este incidente es nuestro caso principal,
    // NO una solicitud de apoyo entrante.
    const mainEntityId = this.getMainEntityId(inc);
    if (mainEntityId && mainEntityId === entityId) {
      return false;
    }

    // Mi entidad es una entidad de apoyo convocada si hay más de una entidad responsable en el incidente
    const entityCount = Math.max(
      inc.responsibleEntityIds?.length || 0,
      inc.responsibleEntities?.length || 0
    );

    return entityCount > 1;
  }

  /**
   * Verifica si ya existe alguna intervención activa de mi entidad en el incidente
   * (unidades despachadas de mi entidad o si algún operador de apoyo ya tomó el caso).
   */
  hasMyEntityIntervention(inc: IncidentWithEntities): boolean {
    const entityId = this.myEntityId();
    if (!entityId) return false;

    // 1. Si el usuario actual ya figura como operador asignado o de apoyo
    if (this.isAssignedOrSupportOperator(inc)) return true;

    // 2. Si hay unidades despachadas que pertenezcan a mi entidad
    const units = inc.assignedUnits || inc.unidadesAsignadas || [];
    const hasUnitFromMyEntity = units.some(
      (u) => u.entityId === entityId || u.entidadId === entityId
    );
    if (hasUnitFromMyEntity) return true;

    // 3. Si en la bitácora algún operador de apoyo ya tomó el caso
    const events = inc.logEvents || inc.eventLog || inc.bitacoraEventos || [];
    const mainAssignedId = inc.assignedOperator?.id || inc.assignedOperator?._id;
    const hasTakenSupport = events.some(
      (e) =>
        (e.action || e.accion || '').toUpperCase() === 'INCIDENTE_TOMADO' &&
        e.operatorId &&
        e.operatorId !== mainAssignedId &&
        e.operatorId !== 'SISTEMA'
    );
    if (hasTakenSupport) return true;

    return false;
  }

  /**
   * Determina si es una solicitud de apoyo entrante pendiente de atención para mi entidad.
   */
  isPendingSupportForMyEntity(inc: IncidentWithEntities | null | undefined): boolean {
    if (!inc || !this.isSupportForMyEntity(inc)) return false;
    const isClosed = ['CERRADO', 'RESUELTO', 'ELIMINADO'].includes(inc.currentStatus);
    if (isClosed) return false;
    return !this.hasMyEntityIntervention(inc);
  }

  /**
   * Obtiene el grupo de estado para los filtros del lobby ('verificar' | 'atencion' | 'cerrado').
   * Si es una solicitud de apoyo pendiente para la entidad del usuario, clasifica exclusivamente en 'verificar'.
   */
  getLobbyGroup(inc: IncidentWithEntities): LobbyGroup {
    if (['CERRADO', 'RESUELTO', 'ELIMINADO'].includes(inc.currentStatus)) {
      return 'cerrado';
    }

    if (this.isPendingSupportForMyEntity(inc)) {
      return 'verificar';
    }

    return LOBBY_GROUP_BY_STATUS[inc.currentStatus] || 'verificar';
  }

  /** Lobby visibility by role, entity, assignment and status. */
  isVisibleForUser(inc: IncidentWithEntities): boolean {
    if (this.auth.isAdmin()) return true;

    const entityId = this.myEntityId();

    const isFromMyEntity =
      !entityId ||
      inc.responsibleEntityIds?.includes(entityId) ||
      inc.responsibleEntities?.some(
        (e: { id?: string; _id?: string }) => e.id === entityId || e._id === entityId
      );

    // Si no corresponde a la entidad del usuario, no es visible

    if (!isFromMyEntity) return false;

    // Administradores de entidad supervisan todos los casos de su entidad

    if (this.auth.isEntityAdmin()) return true;

    // Si es un caso de apoyo interinstitucional donde mi entidad participa:
    // - Si mi entidad aún no ha intervenido (solicitud entrante pendiente), todos los operadores
    //   deben verla en 'Por verificar' para poder atenderla y asumir el caso.
    // - Si ya se intervino, se mantiene visible exclusivamente para el operador que la tomó/apoyo.
    if (this.isSupportForMyEntity(inc)) {
      if (this.isPendingSupportForMyEntity(inc)) return true;
      return this.isAssignedOrSupportOperator(inc);
    }

    const g = LOBBY_GROUP_BY_STATUS[inc.currentStatus];

    // 1. Por verificar: incidente pertenece a la entidad pero NO tiene operador designado

    if (g === 'verificar') {
      const hasOperator = !!(
        inc.assignedOperator &&
        (inc.assignedOperator.id ||
          inc.assignedOperator._id ||
          inc.assignedOperator.userUid ||
          inc.assignedOperator.fullName)
      );

      if (!hasOperator) return true;

      // Si ya tiene operador asignado, solo lo ve el asignado o de apoyo

      return this.isAssignedOrSupportOperator(inc);
    }

    // 2. En atencion y Cerrados: SOLO el operador que verifico/tomo el caso o fue agregado como apoyo

    return this.isAssignedOrSupportOperator(inc);
  }
}
