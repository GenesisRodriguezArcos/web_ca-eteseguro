import { IncidentWithEntities } from '../../models/incident';
import { ReportCell, ReportColumn, ReportFilter, ReportTable } from '../template/report';
import { getIsoDateTime } from '../template/report-format';

export const INCIDENT_REPORT = {
  TITLE_DETAIL: 'Reporte de Atención de Incidente',
  DOCUMENT_DETAIL: 'Reporte_Incidente',
  TITLE_LIST: 'Reporte de Gestión de Emergencias',
  DOCUMENT_LIST: 'Reporte_Gestion_Emergencias',
  SHEET_LIST: 'Emergencias',

  DETAIL_COLUMNS: [
    { title: 'Campo', width: 40 },
    { title: 'Detalle Registrado', width: 140 }
  ] as ReportColumn[],

  BINNACLE_COLUMNS: [
    { title: 'Fecha y Hora', width: 38 },
    { title: 'Acción Táctica', width: 45 },
    { title: 'Origen', width: 30 },
    { title: 'Detalle Operativo', width: 75 }
  ] as ReportColumn[],

  LIST_COLUMNS: [
    { title: 'Código', width: 28 },
    { title: 'Fecha Registro', width: 35 },
    { title: 'Tipo', width: 28 },
    { title: 'Gravedad', width: 20, isStatus: true },
    { title: 'Estado', width: 24, isStatus: true },
    { title: 'Operador', width: 32 },
    { title: 'Entidades Responsables', width: 40 }
  ] as ReportColumn[]
} as const;

export interface IncidentListFilterOptions {
  status?: string;
  severity?: string;
  emergencyType?: string;
  search?: string;
}

export function getIncidentCode(incident: IncidentWithEntities): string {
  return incident.trackingCode || incident.id || 'SIN_CODIGO';
}

export function getIncidentFilters(incident: IncidentWithEntities): ReportFilter[] {
  return [{ label: 'Código', value: getIncidentCode(incident) }];
}

export function formatResponsibleEntities(
  incident: IncidentWithEntities,
  entityMap?: Map<string, string>
): string {
  const list = incident.responsibleEntities ?? [];
  const names: string[] = [];

  for (const e of list) {
    const rawName = e?.businessName || e?.razonSocial || e?.name;
    if (rawName && typeof rawName === 'string' && rawName.trim().length > 0) {
      names.push(rawName.trim());
    } else if (e?.id && entityMap?.has(e.id)) {
      names.push(entityMap.get(e.id)!);
    }
  }

  // Si no se extrajeron nombres pero hay IDs de entidades responsables
  if (!names.length && incident.responsibleEntityIds?.length) {
    for (const id of incident.responsibleEntityIds) {
      if (entityMap?.has(id)) {
        names.push(entityMap.get(id)!);
      }
    }
  }

  const validNames = names.filter((n) => typeof n === 'string' && n.trim().length > 0);
  return validNames.length > 0 ? validNames.join(', ') : 'Ninguna';
}

export function buildIncidentDetailRows(
  incident: IncidentWithEntities,
  entityMap?: Map<string, string>
): ReportCell[][] {
  const operatorName = incident.assignedOperator?.fullName || 'No asignado';
  const entities = formatResponsibleEntities(incident, entityMap);
  const alerts = (incident.alertIds?.filter(Boolean) || []).join(', ') || 'Ninguna';
  const units =
    (incident.assignedUnits?.map((u) => u.resourceId).filter(Boolean) || []).join(', ') ||
    'Ninguno';

  return [
    ['Código de seguimiento', incident.trackingCode || '—'],
    ['Estado actual', (incident.currentStatus || '—').replace(/_/g, ' ')],
    ['Tipo de emergencia', (incident.emergencyType || '—').replace(/_/g, ' ')],
    ['Nivel de gravedad', incident.severity || '—'],
    ['Fecha de creación', getIsoDateTime(incident.createdAt)],
    ['Operador asignado', operatorName],
    ['Entidades responsables', entities],
    ['Alertas vinculadas', alerts],
    ['Recursos asignados', units]
  ];
}

export interface BinnacleEventEntry {
  date?: string;
  timestamp?: string;
  action?: string;
  source?: string;
  origin?: string;
  detail?: string;
  detalle?: string;
}

/**
 * Transforms the incident event binnacle into table rows.
 * If empty, provides an explicit placeholder row so the section is never blank.
 */
export function buildIncidentBinnacleRows(incident: IncidentWithEntities): ReportCell[][] {
  const rawEvents =
    incident.logEvents ??
    (incident as unknown as { eventLog?: BinnacleEventEntry[] }).eventLog ??
    [];
  const events = rawEvents as BinnacleEventEntry[];
  if (!events.length) {
    return [['—', 'Sin eventos registrados', '—', '—']];
  }
  return events.map((event: BinnacleEventEntry) => [
    getIsoDateTime(event.date || event.timestamp),
    (event.action || '').replace(/_/g, ' '),
    event.source || event.origin || 'SISTEMA',
    event.detail || event.detalle || ''
  ]);
}

/**
 * Builds the tabular report structure for a list of incidents respecting screen filters.
 */
export function buildIncidentListReport(
  incidents: IncidentWithEntities[],
  filters: IncidentListFilterOptions = {},
  entityMap?: Map<string, string>
): ReportTable {
  const reportFilters: ReportFilter[] = [];

  if (filters.search && filters.search.trim()) {
    reportFilters.push({ label: 'Búsqueda', value: filters.search.trim() });
  }
  if (filters.status && filters.status !== 'TODOS') {
    reportFilters.push({ label: 'Estado', value: filters.status.replace(/_/g, ' ') });
  }
  if (filters.severity && filters.severity !== 'TODOS') {
    reportFilters.push({ label: 'Gravedad', value: filters.severity });
  }
  if (filters.emergencyType && filters.emergencyType !== 'TODOS') {
    reportFilters.push({
      label: 'Tipo de Emergencia',
      value: filters.emergencyType.replace(/_/g, ' ')
    });
  }

  const rows: ReportCell[][] = incidents.map((item) => [
    item.trackingCode || item.id,
    getIsoDateTime(item.createdAt),
    (item.emergencyType || '—').replace(/_/g, ' '),
    item.severity || '—',
    (item.currentStatus || '—').replace(/_/g, ' '),
    item.assignedOperator?.fullName || 'No asignado',
    formatResponsibleEntities(item, entityMap)
  ]);

  return {
    title: INCIDENT_REPORT.TITLE_LIST,
    documentName: INCIDENT_REPORT.DOCUMENT_LIST,
    sheet: INCIDENT_REPORT.SHEET_LIST,
    filters: reportFilters,
    columns: [...INCIDENT_REPORT.LIST_COLUMNS],
    rows: rows,
    orientation: 'landscape'
  };
}
