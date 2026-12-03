/**
 * Tipos de emergencia que el backend acepta como `TipoEmergencia`.
 * Mantener sincronizado con `vg-ms-emergencias/.../model/TipoEmergencia.java`.
 */
import { PenaltySystem, normalizePenaltySystem } from './user';

export type EmergencyType =
  | 'ACCIDENTE_TRANSITO'
  | 'INCENDIO'
  | 'SALUD'
  | 'ROBO'
  | 'VIOLENCIA'
  | 'SEGURIDAD'
  | 'DESASTRE_NATURAL'
  | 'EMERGENCIA_MEDICA'
  | 'EXPLOSION'
  | 'OTRO';

/** Estados que el backend acepta como `EstadoIncidente`. */
export type IncidentStatus =
  'VERIFICACION_PENDIENTE' | 'NUEVO' | 'EN_ATENCION' | 'ELIMINADO' | 'RESUELTO' | 'CERRADO';

/** Prioridad del incidente. */
export type IncidentSeverity = 'ALTA' | 'MEDIA' | 'BAJA';

export interface LocationCoordinates {
  lat?: number | null;
  lng?: number | null;
  address?: string | null;
  reference?: string | null;
  [key: string]: unknown;
}

/** Datos de una entidad responsable según el endpoint enriquecido. */
export interface EntityDetail {
  id: string;
  _id?: string;
  ruc?: string | null;
  businessName?: string | null;
  razonSocial?: string | null;
  name?: string | null;
  entityType: string;
  handledEmergencyTypes?: string[] | null;
  status?: string | null;
  baseLocation?: { lat?: number; lng?: number; [key: string]: unknown } | null;
  operadoresActivos?: number | null;
  distanciaKm?: number | null;
  tiempoEstimadoMin?: number | null;
}

/**
 * Modelo principal consumido por la vista de Emergencias/Incidentes.
 * Viene del endpoint `GET /api/incidents/enriched` (JSON en inglés)
 */
export interface IncidentWithEntities {
  id: string;
  trackingCode: string;
  emergencyType: EmergencyType;
  location?: LocationCoordinates | null;
  severity: IncidentSeverity;
  currentStatus: IncidentStatus;
  createdAt: string;
  alertIds?: string[] | null;
  responsibleEntities: EntityDetail[];
  responsibleEntityIds?: string[] | null;
  assignedUnits?: DispatchedUnit[] | null;
  unidadesAsignadas?: DispatchedUnit[] | null;
  consolidatedEvidence?: Evidence[];
  logEvents?: LogEvent[];
  eventLog?: LogEvent[];
  bitacoraEventos?: LogEvent[];
  assignedOperator?: AssignedOperator | null;
  parentIncidentId?: string | null;
  finalResolution?: string | null;
  commandEntityId?: string | null;
  primaryEntityId?: string | null;
  municipalityId?: string | null;
  municipalidadId?: string | null;
  _typeIcon?: string;
  _typeLabel?: string;
  _visualSeverityClassName?: string;
  _visualSeverityLabel?: string;
  _statusClassName?: string;
  _statusLabel?: string;
  _formattedDate?: string;
  _isPendingSupport?: boolean;
  _isPending?: boolean;
  _lobbyGroup?: 'verificar' | 'atencion' | 'cerrado';
}

// SUB-MODELOS DE INCIDENTE
export interface Evidence {
  content: string;
  type: string; // Ej: 'IMAGEN', 'VIDEO', 'AUDIO'
  description?: string;
  sourceAlertId?: string;
  originAlertId?: string;
  alertaOrigenId?: string;
  createdAt?: string;
  creadoEn?: string;
  _formattedDate?: string;
  _alertCode?: string;
}

export interface AssignedOperator {
  id?: string;
  _id?: string;
  fullName?: string;
  userUid?: string;
  entidadId?: string;
}

export interface LogEvent {
  timestamp?: string; // ISO String (backend DDD)
  date?: string; // ISO String (alias retrocompatible)
  action: string; // Ej: "DESPACHO_UNIDAD", "NOTA_OPERATIVA", "CAMBIO_GRAVEDAD"
  detail: string; // Descripción de la acción (backend DDD)
  detalle?: string; // alias retrocompatible
  origin?: 'SISTEMA' | 'HUMANO' | string; // backend DDD
  source?: 'SISTEMA' | 'HUMANO' | string; // alias retrocompatible
  origen?: 'SISTEMA' | 'HUMANO' | string; // alias retrocompatible
  operatorId?: string | null; // backend DDD
  operadorId?: string | null; // alias retrocompatible
  userUid?: string | null;
  accion?: string;
  fecha?: string;
  createdAt?: string;
  metadata?: Record<string, unknown> | null;
}

export type TacticalStatus = 'DESPACHADO' | 'EN_RUTA' | 'EN_ESCENA' | 'TRASLADO' | 'DISPONIBLE';

export interface StatusChange {
  status: TacticalStatus;
  timestamp: string;
  userId?: string | null;
}

export interface DispatchedUnit {
  resourceId: string;
  currentStatus: TacticalStatus;
  statusHistory?: StatusChange[];
  identifier?: string;
  operatorUid?: string;
  userId?: string;
  operadorId?: string;
  entityId?: string;
  entidadId?: string;
  distanceKm?: number | null;
  estimatedMinutes?: number | null;
  estimatedArrivalAt?: string | null;
  etaSource?: 'LIVE_GPS' | 'ENTITY_BASE' | 'UNAVAILABLE' | string | null;
  etaCalculatedAt?: string | null;
  originLocation?: { lat?: number | null; lng?: number | null } | null;
}

export interface AvailableDispatchUnit {
  resourceId: string;
  identifier: string;
  name?: string | null;
  resourceType?: string | null;
  entityId?: string | null;
  availabilityStatus?: string | null;
  zone?: string | null;
  originLocation?: { lat?: number | null; lng?: number | null } | null;
  distanceKm?: number | null;
  estimatedMinutes?: number | null;
  etaSource?: 'LIVE_GPS' | 'ENTITY_BASE' | 'UNAVAILABLE' | string | null;
}

// MODELO BASE DE INCIDENTE
/**
 * Modelo de la colección 'incidentes' en MongoDB.
 */
export interface Incident {
  id: string;
  trackingCode: string;
  emergencyType: EmergencyType;
  location: LocationCoordinates;
  consolidatedEvidence?: Evidence[];
  alertIds: string[];
  assignedUnits: DispatchedUnit[];
  responsibleEntityIds: string[];
  severity: IncidentSeverity;
  currentStatus: IncidentStatus;
  parentIncidentId?: string | null;
  assignedOperator?: AssignedOperator | null;
  logEvents?: LogEvent[];
  eventLog?: LogEvent[];
  bitacoraEventos?: LogEvent[];
  municipalityId?: string | null;
  municipalidadId?: string | null;
  responsibleEntities?: EntityDetail[];
  unidadesAsignadas?: DispatchedUnit[];
  finalResolution?: string | null;
  createdAt: string;
}

export interface CitizenProfile {
  id: string;
  dni: string;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  penaltySystem?: PenaltySystem | null;
  // Aliases retrocompatibles
  nombres?: string;
  apellidos?: string;
  telefono?: string;
  sistema_castigos?: PenaltySystem | null;
  estado?: string;
}

export interface LinkedAlertDTO {
  alertId: string;
  alertCode: string;
  emergencyType: string;
  createdAt: string;
  description: string;
  reporter: CitizenProfile | null;
  // Aliases retrocompatibles
  alertaId?: string;
  codigoAlerta?: string;
  tipoEmergencia?: string;
  fechaCreacion?: string;
  descripcion?: string;
  alertante?: CitizenProfile | null;
  _formattedDate?: string;
  _formattedTime?: string;
}

/**
 * Agrupación de alertantes por usuario único dentro de un incidente.
 * Un ciudadano puede emitir múltiples alertas que se consolidan en el mismo incidente.
 */
export interface GroupedReporter {
  id: string;
  reporter: CitizenProfile;
  alerts: LinkedAlertDTO[];
  totalAlerts: number;
  alertCodes: string[];
  // Alias de compatibilidad
  alertas?: LinkedAlertDTO[];
  totalAlertas?: number;
  codigosAlertas?: string[];
}

export interface RawReporter {
  id?: string;
  _id?: string;
  dni?: string;
  firstName?: string;
  nombres?: string;
  lastName?: string;
  apellidos?: string;
  phone?: string;
  telefono?: string;
  email?: string;
  penaltySystem?: PenaltySystem | null;
  sistema_castigos?: PenaltySystem | null;
  sistemaCastigos?: PenaltySystem | null;
  estado?: string;
}

export interface RawLinkedAlert {
  alertId?: string;
  alertaId?: string;
  id?: string;
  alertCode?: string;
  codigoAlerta?: string;
  codigo?: string;
  emergencyType?: string;
  tipoEmergencia?: string;
  createdAt?: string;
  fechaCreacion?: string;
  creadoEn?: string;
  description?: string;
  descripcion?: string;
  reporter?: RawReporter | null;
  alertante?: RawReporter | null;
}

export function normalizeLinkedAlert(raw: RawLinkedAlert): LinkedAlertDTO {
  if (!raw) return raw as unknown as LinkedAlertDTO;
  const alertId = raw.alertId || raw.alertaId || raw.id || '';
  const alertCode =
    raw.alertCode ||
    raw.codigoAlerta ||
    raw.codigo ||
    'ALR-' + (alertId ? alertId.substring(Math.max(0, alertId.length - 5)).toUpperCase() : 'S/C');
  const emergencyType = raw.emergencyType || raw.tipoEmergencia || '';
  const createdAt = raw.createdAt || raw.fechaCreacion || raw.creadoEn || '';
  const description = raw.description || raw.descripcion || '';

  const rawReporter = raw.reporter || raw.alertante || null;
  let reporter: CitizenProfile | null = null;
  const hasReporterData =
    rawReporter &&
    ((rawReporter.id && String(rawReporter.id).trim() !== '') ||
      (rawReporter._id && String(rawReporter._id).trim() !== '') ||
      (rawReporter.dni && String(rawReporter.dni).trim() !== '' && rawReporter.dni !== 'Sin DNI') ||
      (rawReporter.firstName && String(rawReporter.firstName).trim() !== '') ||
      (rawReporter.nombres && String(rawReporter.nombres).trim() !== '') ||
      (rawReporter.email &&
        String(rawReporter.email).trim() !== '' &&
        rawReporter.email !== 'Sin correo'));

  if (hasReporterData && rawReporter) {
    const fn = rawReporter.firstName || rawReporter.nombres || '';
    const ln = rawReporter.lastName || rawReporter.apellidos || '';
    const phone = rawReporter.phone || rawReporter.telefono || 'Sin teléfono';
    const email = rawReporter.email || 'Sin correo';
    const dni = rawReporter.dni || 'Sin DNI';
    const id = rawReporter.id || rawReporter._id || '';
    const penaltySystem = normalizePenaltySystem(
      rawReporter.penaltySystem || rawReporter.sistema_castigos || rawReporter.sistemaCastigos
    );

    reporter = {
      id,
      dni,
      firstName: fn,
      lastName: ln,
      phone,
      email,
      penaltySystem,
      nombres: fn,
      apellidos: ln,
      telefono: phone,
      estado: rawReporter.estado || 'ACTIVO'
    };
  }

  return {
    alertId,
    alertCode,
    emergencyType,
    createdAt,
    description,
    reporter,
    alertaId: alertId,
    codigoAlerta: alertCode,
    tipoEmergencia: emergencyType,
    fechaCreacion: createdAt,
    descripcion: description,
    alertante: reporter
  };
}

export interface ReopenIncidentRequest {
  reason: string;
}

export interface IncidentStatistics {
  total: number;
  byStatus: Record<string, number>;
  byType: Record<string, number>;
  bySeverity: Record<string, number>;
}

/** Whether a staff member of `entityId` handles the incident; admins and users without an entity see all. */
export function isIncidentInEntityScope(
  incident: Pick<IncidentWithEntities, 'responsibleEntityIds'>,
  isAdmin: boolean,
  entityId: string | null | undefined
): boolean {
  return isAdmin || !entityId || (incident.responsibleEntityIds ?? []).includes(entityId);
}

/** Merges a live change into the list: updates a known incident, or adds a new one in scope first. */
export function upsertIncident(
  list: IncidentWithEntities[],
  change: IncidentWithEntities,
  isInScope: boolean
): IncidentWithEntities[] {
  const index = list.findIndex((i) => i.id === change.id);
  if (index >= 0) return list.map((item, i) => (i === index ? { ...item, ...change } : item));
  return isInScope ? [change, ...list] : list;
}
