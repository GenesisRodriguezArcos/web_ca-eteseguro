import { getIsoDateTime } from '../template/report-format';
import { ReportTable } from '../template/report';

/**
 * Fila de reporte de entidades.
 * Representa la información de las entidades operativas registradas en el sistema.
 *
 * Incluye información básica, contacto, ubicación y estado operativo.
 */
export interface EntityReportRow {
  // Identificación
  ruc: string;
  businessName: string;
  entityType: string;

  // Estado
  status: string;

  // Contacto
  phone?: string | null;
  email?: string | null;
  address?: string | null;

  // Ubicación administrativa
  district?: string | null;
  province?: string | null;
  department?: string | null;

  // Municipalidad
  municipality?: string | null;

  // Auditoría
  registrationDate?: string | null;
}

/**
 * Filtros aplicados al reporte.
 */
export interface EntityReportFilters {
  status: string;
  entityType: string;
}

/**
 * Genera la configuración del reporte de entidades.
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
 * - Nombre: Reporte_Entidades_{YYYY-MM-DD}.pdf
 *
 * XLSX:
 * - Motor: exceljs (actualmente usa SheetJS, pendiente migración)
 * - Hoja 1 "Entidades": fila 1 negrita, texto blanco sobre REPORT_HEADER_COLOR, fija con autofiltro
 * - Hoja 2 "Resumen": institución, título, fecha, autor, total, filtros
 * - Fechas: YYYY-MM-DD HH:mm
 * - Vacíos: celda vacía
 * - Nombre: Reporte_Entidades_{YYYY-MM-DD}.xlsx
 *
 * @param filas - Array de entidades con datos ya resueltos
 * @param filtros - Filtros aplicados (estado, tipoEntidad)
 * @returns Configuración del reporte
 *
 * Fuente: GET /api/entities (vg-ms-entidad)
 */
export function buildEntitiesReport(
  rows: EntityReportRow[],
  filters: EntityReportFilters
): ReportTable {
  return {
    title: 'Reporte de Entidades Operativas',
    documentName: 'Reporte_Entidades',
    orientation: 'landscape',
    sheet: 'Entidades',
    filters: [
      { label: 'Estado', value: filters.status || '—' },
      { label: 'Tipo de Entidad', value: filters.entityType || '—' }
    ],
    columns: [
      { title: 'N°', width: 9 },
      { title: 'RUC', width: 22 },
      { title: 'Razón Social', width: 40 },
      { title: 'Tipo', width: 25 },
      { title: 'Estado', width: 18, isStatus: true },
      { title: 'Teléfono', width: 22 },
      { title: 'Email', width: 35 },
      { title: 'Dirección', width: 45 },
      { title: 'Distrito', width: 28 },
      { title: 'Municipalidad', width: 35 },
      { title: 'Fecha Registro', width: 28 }
    ],
    rows: rows.map((f, i) => [
      i + 1,
      f.ruc || '—',
      f.businessName || '—',
      f.entityType || '—',
      f.status || '—',
      f.phone || '—',
      f.email || '—',
      f.address || '—',
      f.district || '—',
      f.municipality || '—',
      getIsoDateTime(f.registrationDate)
    ])
  };
}
