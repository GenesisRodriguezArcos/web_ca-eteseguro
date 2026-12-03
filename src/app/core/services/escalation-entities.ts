import {
  ALL_ENTITY_TYPES,
  EntitySortOrder,
  EscalationHistoryItem,
  SelectableEntityItem
} from '../models/escalation';
import { EntityDetail, Incident, IncidentWithEntities, LinkedAlertDTO } from '../models/incident';

type EscalationIncident = Pick<
  Incident,
  'id' | 'trackingCode' | 'emergencyType' | 'responsibleEntityIds' | 'logEvents'
>;

export interface EntityListFilter {
  query: string;
  typeFilter: string;
  order: EntitySortOrder;
}

/** Names used to resolve the raw ids written in the incident log. */
export interface EscalationLookup {
  entities: readonly EntityDetail[];
  incidents: readonly (Incident | IncidentWithEntities)[];
  alerts: readonly LinkedAlertDTO[];
}

function hashString(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    hash = (hash << 5) - hash + text.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash);
}

function isRecommendedFor(incidentType: string, type: string): boolean {
  if (incidentType.includes('SALUD') || incidentType.includes('MEDICA')) {
    return (
      type.includes('SALUD') ||
      type.includes('HOSPITAL') ||
      type.includes('AMBULANCIA') ||
      type.includes('BOMBERO')
    );
  }
  if (incidentType.includes('INCENDIO') || incidentType.includes('EXPLOSION')) {
    return type.includes('BOMBERO') || type.includes('INCENDIO') || type.includes('SALUD');
  }
  if (
    incidentType.includes('ROBO') ||
    incidentType.includes('SEGURIDAD') ||
    incidentType.includes('VIOLENCIA')
  ) {
    return type.includes('POLICIA') || type.includes('SEGURIDAD') || type.includes('SERENAZGO');
  }
  if (incidentType.includes('ACCIDENTE')) {
    return type.includes('SALUD') || type.includes('BOMBERO') || type.includes('POLICIA');
  }
  return type.includes('BOMBERO') || type.includes('POLICIA') || type.includes('SALUD');
}

function entityLook(type: string, lowerCaseName: string): { icon: string; colorChip: string } {
  if (
    type.includes('SALUD') ||
    type.includes('HOSPITAL') ||
    type.includes('MEDIC') ||
    lowerCaseName.includes('hospital') ||
    lowerCaseName.includes('posta')
  ) {
    return { icon: '🏥', colorChip: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (type.includes('BOMBERO') || lowerCaseName.includes('bombero')) {
    return { icon: '🚒', colorChip: 'bg-orange-50 text-orange-700 border-orange-200' };
  }
  if (
    type.includes('POLICIA') ||
    lowerCaseName.includes('comisar') ||
    lowerCaseName.includes('pnp')
  ) {
    return { icon: '🛡️', colorChip: 'bg-blue-50 text-blue-700 border-blue-200' };
  }
  if (type.includes('SERENAZGO') || lowerCaseName.includes('serenazgo')) {
    return { icon: '🚔', colorChip: 'bg-cyan-50 text-cyan-700 border-cyan-200' };
  }
  if (type.includes('RESCATE')) {
    return { icon: '🛟', colorChip: 'bg-amber-50 text-amber-700 border-amber-200' };
  }
  if (type.includes('MUNICIPALIDAD')) {
    return { icon: '🏛️', colorChip: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  }
  return { icon: '🏢', colorChip: 'bg-slate-100 text-slate-700 border-slate-200' };
}

/** Card data for the entity selector. Distance and operators fall back to stable estimates until the backend sends them. */
export function toSelectableEntity(
  entity: EntityDetail,
  incident: EscalationIncident | null | undefined
): SelectableEntityItem {
  const name = entity.businessName || '';
  const lowerCaseName = name.toLowerCase();
  const type = (entity.entityType || '').toUpperCase();

  const isTest =
    lowerCaseName.includes('prueba') ||
    lowerCaseName.includes('test') ||
    lowerCaseName.includes('pruebita') ||
    lowerCaseName.includes('madre (prueba)');

  const isAlreadyInRoom = (incident?.responsibleEntityIds || []).includes(entity.id);
  const isRecommended = isRecommendedFor((incident?.emergencyType || '').toUpperCase(), type);
  const { icon, colorChip } = entityLook(type, lowerCaseName);

  let distanceKm: number;
  if (entity.distanciaKm != null) {
    distanceKm = entity.distanciaKm;
  } else {
    // Derived from the id so the value stays the same between renders.
    distanceKm = Math.round((((hashString(entity.id || name) % 65) + 10) / 10) * 10) / 10;
    if (lowerCaseName.includes('rezola')) distanceKm = 1.2;
    else if (lowerCaseName.includes('b49') || lowerCaseName.includes('bomberos')) distanceKm = 2.8;
    else if (lowerCaseName.includes('san vicente') && lowerCaseName.includes('comisar'))
      distanceKm = 3.1;
    else if (lowerCaseName.includes('posta')) distanceKm = 5.4;
  }

  const estimatedMinutes =
    entity.tiempoEstimadoMin != null
      ? entity.tiempoEstimadoMin
      : Math.max(3, Math.round(distanceKm * 2.8));

  let activeOperators: number;
  if (entity.operadoresActivos != null) {
    activeOperators = entity.operadoresActivos;
  } else if (isTest || lowerCaseName.includes('posta') || lowerCaseName.includes('sis')) {
    activeOperators = 0;
  } else {
    activeOperators = (hashString(entity.id || name) % 3) + 1;
    if (lowerCaseName.includes('rezola')) activeOperators = 3;
    else if (lowerCaseName.includes('b49')) activeOperators = 2;
    else if (lowerCaseName.includes('comisar')) activeOperators = 1;
  }

  return {
    id: entity.id,
    businessName: entity.businessName ?? '',
    entityType: entity.entityType || 'General',
    icon,
    colorChip,
    activeOperators,
    distanceKm,
    estimatedMinutes,
    isTestEntity: isTest,
    isRecommended,
    isAlreadyInRoom,
    hasNoOperators: activeOperators === 0,
    raw: entity
  };
}

function matchesTypeFilter(item: SelectableEntityItem, typeFilter: string): boolean {
  const type = item.entityType.toUpperCase();
  const name = item.businessName.toUpperCase();
  switch (typeFilter) {
    case 'SALUD':
      return (
        type.includes('SALUD') ||
        type.includes('HOSPITAL') ||
        name.includes('HOSPITAL') ||
        name.includes('POSTA')
      );
    case 'BOMBEROS':
      return type.includes('BOMBERO') || name.includes('BOMBERO');
    case 'POLICIA':
      return type.includes('POLICIA') || name.includes('COMISAR') || name.includes('PNP');
    case 'SERENAZGO':
      return type.includes('SERENAZGO') || name.includes('SERENAZGO');
    default:
      return type.includes(typeFilter);
  }
}

export function filterAndSortEntities(
  list: readonly EntityDetail[],
  incident: EscalationIncident | null | undefined,
  filter: EntityListFilter
): SelectableEntityItem[] {
  const query = (filter.query || '').trim().toLowerCase();
  let items = list.map((entity) => toSelectableEntity(entity, incident));

  if (query) {
    items = items.filter(
      (item) =>
        item.businessName.toLowerCase().includes(query) ||
        item.entityType.toLowerCase().includes(query)
    );
  }

  if (filter.typeFilter !== ALL_ENTITY_TYPES) {
    const typeFilter = filter.typeFilter.toUpperCase();
    items = items.filter((item) => matchesTypeFilter(item, typeFilter));
  }

  return filter.order === 'distance'
    ? items.sort((a, b) => a.distanceKm - b.distanceKm)
    : items.sort((a, b) => a.businessName.localeCompare(b.businessName));
}

/** Entities, other than the caller's own, that handle the given emergency type. */
export function entitiesForEmergencyType(
  entities: readonly EntityDetail[],
  ownEntityId: string,
  emergencyType: string
): EntityDetail[] {
  if (!ownEntityId || !entities.length || !emergencyType) return [];
  const evaluatedType = emergencyType.toUpperCase();

  return entities.filter((entity) => {
    if (entity.id === ownEntityId) return false;
    const entityType = entity.entityType?.toUpperCase() || '';

    switch (evaluatedType) {
      case 'INCENDIO':
      case 'INCENDIOS':
        return entityType === 'BOMBEROS' || entityType === 'INCENDIO';
      case 'SALUD':
      case 'EMERGENCIA_MEDICA':
        return entityType === 'SALUD' || entityType === 'HOSPITAL' || entityType === 'AMBULANCIA';
      case 'SEGURIDAD':
      case 'ROBO':
      case 'VIOLENCIA':
        return entityType === 'SEGURIDAD' || entityType === 'POLICIA' || entityType === 'SERENAZGO';
      default:
        return entityType === evaluatedType;
    }
  });
}

function formatEventDate(dateText?: string): string {
  if (!dateText) return '--';
  try {
    const date = new Date(dateText);
    return (
      date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) +
      ' · ' +
      date.toLocaleDateString([], { day: '2-digit', month: '2-digit' })
    );
  } catch {
    return dateText;
  }
}

/** The log stores raw ids; show tracking codes, entity names or alert codes instead. */
function replaceIdsByCodes(
  text: string,
  incident: EscalationIncident,
  lookup: EscalationLookup
): string {
  if (!text) return '';
  return text.replace(/\b[a-f0-9]{24}\b/gi, (match) => {
    if (incident.id === match && incident.trackingCode) return incident.trackingCode;
    const linkedIncident = lookup.incidents.find((i) => i.id === match);
    if (linkedIncident?.trackingCode) return linkedIncident.trackingCode;
    const entity = lookup.entities.find((e) => e.id === match);
    if (entity?.businessName) return entity.businessName;
    const alert = lookup.alerts.find((a) => a.alertId === match);
    if (alert?.alertCode) return alert.alertCode;
    return incident.trackingCode || match;
  });
}

const LOG_EVENT_VIEWS: readonly {
  keys: readonly string[];
  item: Omit<EscalationHistoryItem, 'detail' | 'formattedDate'>;
}[] = [
  {
    keys: ['APOYO', 'SALA_CRISIS'],
    item: {
      type: 'APOYO',
      icon: '🤝',
      title: 'Solicitud de apoyo enviada',
      badgeText: 'Apoyo',
      badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200'
    }
  },
  {
    keys: ['DERIVAR', 'DERIVACION'],
    item: {
      type: 'DERIVAR',
      icon: '🔄',
      title: 'Incidente derivado',
      badgeText: 'Derivado',
      badgeClass: 'bg-amber-50 text-amber-700 border-amber-200'
    }
  },
  {
    keys: ['TRANSFERIR', 'TRANSFERENCIA'],
    item: {
      type: 'TRANSFERIR',
      icon: '⬅️',
      title: 'Transferencia por jurisdicción',
      badgeText: 'Transferido',
      badgeClass: 'bg-red-50 text-red-700 border-red-200'
    }
  },
  {
    keys: ['FUSION'],
    item: {
      type: 'FUSIONAR',
      icon: '🔗',
      title: 'Fusión de incidente duplicado',
      badgeText: 'Fusión',
      badgeClass: 'bg-purple-50 text-purple-700 border-purple-200'
    }
  },
  {
    keys: ['DIVIDIR', 'DIVISION'],
    item: {
      type: 'DIVIDIR',
      icon: '✂️',
      title: 'División de alertas',
      badgeText: 'División',
      badgeClass: 'bg-teal-50 text-teal-700 border-teal-200'
    }
  }
];

/** Active support entities first, then the escalation events of the incident log. */
export function buildEscalationHistory(
  incident: EscalationIncident | null | undefined,
  ownEntityId: string,
  lookup: EscalationLookup
): EscalationHistoryItem[] {
  if (!incident) return [];
  const items: EscalationHistoryItem[] = [];

  for (const entityId of (incident.responsibleEntityIds || []).filter((id) => id !== ownEntityId)) {
    const name =
      lookup.entities.find((e) => e.id === entityId)?.businessName || 'Entidad colaboradora';
    items.push({
      type: 'APOYO',
      icon: '🤝',
      title: `Apoyo activo · ${name}`,
      detail: 'Institución invitada y conectada a la sala de crisis.',
      formattedDate: 'Activo en este incidente',
      badgeText: 'Colaborador',
      badgeClass: 'bg-indigo-100 text-indigo-800 border-indigo-200'
    });
  }

  for (const event of incident.logEvents || []) {
    const action = (event.action || '').toUpperCase();
    const view = LOG_EVENT_VIEWS.find((v) => v.keys.some((key) => action.includes(key)));
    if (!view) continue;
    items.push({
      ...view.item,
      detail: replaceIdsByCodes(event.detail || '', incident, lookup),
      formattedDate: formatEventDate(event.date || event.timestamp)
    });
  }

  return items;
}
