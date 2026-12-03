/** Encabezado institucional resuelto para quien genera el reporte. */
export interface Letterhead {
  institution: string;
  /** PNG/JPEG en data-URI, listo para jsPDF. */
  logoDataUrl: string;
  generatedBy: string;
}

export interface ReportFilter {
  label: string;
  value: string;
}

export interface ReportColumn {
  title: string;
  /** Ancho en mm (PDF); en Excel se usa como caracteres aproximados. */
  width?: number;
  /** Columna de estado: se pinta como etiqueta de color y se resume en tarjetas (PDF) y en el Resumen (Excel). */
  isStatus?: boolean;
}

export type ReportCell = string | number | null | undefined;

/** Reporte tabular: lo que se ve en pantalla (filtros incluidos) es lo que se exporta. */
export interface ReportTable {
  title: string;
  /** Prefijo del nombre de archivo, p. ej. 'Reporte_Recursos_Operativos'. */
  documentName: string;
  /** Placeholder del nombre (§6.4): fecha ISO por defecto, o un código. */
  placeholder?: string;
  filters?: ReportFilter[];
  columns: ReportColumn[];
  rows: ReportCell[][];
  orientation?: 'portrait' | 'landscape';
  /** Nombre de la hoja de detalle en Excel. */
  sheet?: string;
}
