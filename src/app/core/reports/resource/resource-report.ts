import { ReportTable } from '../template/report';

/**
 * Fila de reporte de recursos operativos.
 * Representa la información ya resuelta (nombres de catálogo, entidad, zona)
 * tal como se ve en la pantalla de recursos operativos.
 *
 * Incluye campos del modelo híbrido (catálogo + operativo).
 */
export interface ResourceReportRow {
  // Identificación
  identifier: string;

  // Responsable
  manager: string;

  // Datos del catálogo
  resource: string;
  category: string;
  type: string;

  // Entidad propietaria
  entity: string;

  // Ubicación operativa
  zone?: string | null;
  zoneCode?: string | null;
  district?: string | null;

  // Estados
  status: string;
  substatus: string;
}

/**
 * Filtros aplicados al reporte.
 */
export interface ResourceReportFilters {
  status: string;
  search: string;
}

/**
 * Genera la configuración del reporte de recursos operativos.
 *
 * Según estándar oficial (estandar-reports/02-formatos/formatos-reporte.md):
 *
 * PDF:
 * - Orientación landscape A4
 * - Encabezado: Banda REPORT_HEADER_COLOR con logo, institución, título, fecha ISO
 * - Cuerpo: autoTable tema striped, cabecera REPORT_HEADER_COLOR
 * - Pie: "Cañete Seguro · Sistema de Gestión de Seguridad Ciudadana" + REPORT_PDF_FOOTER
 * - Fechas: YYYY-MM-DD HH:mm
 * - Vacíos: "—"
 * - Nombre: Reporte_Recursos_Operativos_{YYYY-MM-DD}.pdf
 *
 * XLSX:
 * - Motor: exceljs (actualmente usa SheetJS, pendiente migración)
 * - Hoja 1 "Recursos Operativos": fila 1 negrita, texto blanco sobre REPORT_HEADER_COLOR, fija con autofiltro
 * - Hoja 2 "Resumen": institución, título, fecha, autor, total, filtros
 * - Fechas: YYYY-MM-DD HH:mm
 * - Vacíos: celda vacía
 * - Nombre: Reporte_Recursos_Operativos_{YYYY-MM-DD}.xlsx
 *
 * @param filas - Array de recursos con datos ya resueltos
 * @param filtros - Filtros aplicados (estado y búsqueda)
 * @returns Configuración del reporte
 *
 * Fuente: GET /api/v1/resources (vg-ms-recursos, alcance por tenant)
 */
export function buildResourcesReport(
  rows: ResourceReportRow[],
  filters: ResourceReportFilters
): ReportTable {
  return {
    title: 'Reporte de Recursos Operativos',
    documentName: 'Reporte_Recursos_Operativos',
    orientation: 'landscape',
    sheet: 'Recursos Operativos',
    filters: [
      { label: 'Estado', value: filters.status },
      { label: 'Búsqueda', value: filters.search || '—' }
    ],
    columns: [
      { title: 'Identificador', width: 24 },
      { title: 'Encargado', width: 32 },
      { title: 'Recurso', width: 30 },
      { title: 'Categoría', width: 22 },
      { title: 'Tipo', width: 22 },
      { title: 'Entidad', width: 34 },
      { title: 'Zona', width: 26 },
      { title: 'Código Zona', width: 20 },
      { title: 'Distrito', width: 24 },
      { title: 'Estado', width: 22, isStatus: true },
      { title: 'Subestado', width: 28 }
    ],
    rows: rows.map((f) => [
      f.identifier || '—',
      f.manager || '—',
      f.resource || '—',
      f.category || '—',
      f.type || '—',
      f.entity || '—',
      f.zone ?? '—',
      f.zoneCode ?? '—',
      f.district ?? '—',
      f.status || '—',
      f.substatus || '—'
    ])
  };
}
