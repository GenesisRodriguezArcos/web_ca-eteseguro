import { ReportSheet } from '../template/report-excel';
import { ReportTable } from '../template/report';

/** Municipalidad ya formateada por la página (jurisdicción en nombres, no códigos UBIGEO). */
export interface MunicipalityReportRow {
  name: string;
  ruc: string;
  type: string;
  jurisdiction: string;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  entities: number;
  status: string;
}

export interface EntityReportRow {
  municipality: string;
  name: string;
  ruc: string;
  type: string;
  district: string;
  status: string;
}

export interface MunicipalityReportFilters {
  status: string;
  search: string;
}

const ENTITY_COLUMNS = ['Entidad', 'RUC', 'Tipo', 'Distrito', 'Estado'];

/** Padrón: lo que se ve en la lista (filtro y búsqueda incluidos). Solo SUPER_ADMIN. */
export function buildMunicipalityRegistryReport(
  rows: MunicipalityReportRow[],
  filters: MunicipalityReportFilters
): ReportTable {
  return {
    title: 'Padrón de Municipalidades',
    documentName: 'Reporte_Municipalidades',
    sheet: 'Municipalidades',
    orientation: 'landscape',
    filters: [
      { label: 'Estado', value: filters.status },
      { label: 'Búsqueda', value: filters.search }
    ],
    columns: [
      { title: 'Municipalidad', width: 52 },
      { title: 'RUC', width: 26 },
      { title: 'Tipo', width: 22 },
      { title: 'Jurisdicción', width: 50 },
      { title: 'Teléfono', width: 26 },
      { title: 'Correo' },
      { title: 'Entidades', width: 20 },
      { title: 'Estado', width: 24, isStatus: true }
    ],
    rows: rows.map((f) => [
      f.name,
      f.ruc,
      f.type,
      f.jurisdiction,
      f.phone,
      f.email,
      f.entities,
      f.status
    ])
  };
}

/** Hoja extra del Excel del padrón: todas las entidades de las municipalidades exportadas. */
export function buildEntitiesSheet(entities: EntityReportRow[]): ReportSheet {
  return {
    name: 'Entidades',
    columns: ['Municipalidad', ...ENTITY_COLUMNS],
    rows: entities.map((e) => [e.municipality, e.name, e.ruc, e.type, e.district, e.status]),
    widths: [34, 40, 16, 20, 26, 14],
    statuses: [5]
  };
}

/** Ficha de una municipalidad: sus datos de registro como cabecera y sus entidades como detalle. */
export function buildMunicipalityRecordReport(
  m: MunicipalityReportRow,
  entities: EntityReportRow[]
): ReportTable {
  return {
    title: `Ficha de Municipalidad — ${m.name}`,
    documentName: 'Ficha_Municipalidad',
    placeholder: m.ruc,
    sheet: 'Entidades',
    orientation: 'portrait',
    filters: [
      { label: 'RUC', value: m.ruc },
      { label: 'Tipo', value: m.type },
      { label: 'Estado', value: m.status },
      { label: 'Jurisdicción', value: m.jurisdiction },
      { label: 'Teléfono', value: m.phone ?? '' },
      { label: 'Correo', value: m.email ?? '' },
      { label: 'Dirección', value: m.address ?? '' }
    ],
    columns: [
      { title: 'Entidad' },
      { title: 'RUC', width: 24 },
      { title: 'Tipo', width: 26 },
      { title: 'Distrito', width: 38 },
      { title: 'Estado', width: 22, isStatus: true }
    ],
    rows: entities.map((e) => [e.name, e.ruc, e.type, e.district, e.status])
  };
}
