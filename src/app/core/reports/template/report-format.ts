/** Fecha local en ISO-8601 (YYYY-MM-DD), placeholder {YYYY-MM-DD}. */
export function getTodayIso(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/**
 * Patrón único de archivos del proyecto (§6.4): `Nombre_Documento_{Placeholder}.ext`.
 * Ej.: `Reporte_Recursos_Operativos_2026-10-21.pdf`, `Reporte_Incidente_INC-2026-AB12C.xlsx`.
 */
export function getReportFileName(
  documentNumber: string,
  ext: 'pdf' | 'xlsx' | 'csv',
  placeholder = getTodayIso()
): string {
  const clean = (t: string) =>
    t
      .trim()
      .replace(/[^\p{L}\p{N}-]+/gu, '_')
      .replace(/^_+|_+$/g, '');
  return `${clean(documentNumber)}_${clean(placeholder) || getTodayIso()}.${ext}`;
}

/** Fecha y hora local en ISO-8601 sin segundos (YYYY-MM-DD HH:mm); '—' si no hay fecha válida. */
export function getIsoDateTime(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—';
  const d = new Date(value);
  if (isNaN(d.getTime())) return '—';
  const p = (n: number) => String(n).padStart(2, '0');
  return `${getTodayIso(d)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Código único del documento emitido: `REP-YYYYMMDD-HHmmss` (hora local). */
export function getReportCode(date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `REP-${getTodayIso(date).replace(/-/g, '')}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}
