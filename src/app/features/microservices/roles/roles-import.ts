/** Fila a importar: mismo cuerpo que espera POST /api/auth/admin/roles/import. */
export interface ImportedRole {
  roleName: string;
  description?: string;
}

// Encabezados aceptados (sin tildes ni mayúsculas) para cada campo.
const NAME = ['rolename', 'rol', 'role', 'nombre_rol', 'nombre', 'name'];
const DESCRIPTION = ['description', 'descripcion', 'detalle'];

function normalizeKey(s: unknown): string {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .toLowerCase();
}

/** Lee CSV, JSON o XLSX y devuelve las filas con nombre; el backend valida cada rol. */
export async function readRolesFile(file: File): Promise<ImportedRole[]> {
  const ext = file.name.split('.').pop()?.toLowerCase();
  if (ext === 'json') return fromObjects(parseJsonRows(await file.text()));
  if (ext === 'csv' || ext === 'txt') return fromTable(parseCsvRows(await file.text()));
  if (ext === 'xlsx') return fromTable(await parseXlsxRows(await file.arrayBuffer()));
  throw new Error('Formato no soportado: use .csv, .json o .xlsx');
}

/** Acepta un arreglo, `{ "roles": [...] }`, objetos o solo nombres. */
function parseJsonRows(text: string): unknown[] {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data?.roles;
  if (!Array.isArray(list))
    throw new Error('El JSON debe ser un arreglo de roles o { "roles": [...] }');
  return list.map((x) => (typeof x === 'string' ? { roleName: x } : x));
}

function fromObjects(list: unknown[]): ImportedRole[] {
  return list
    .map((o) => {
      const fields = Object.entries((o ?? {}) as Record<string, unknown>);
      const search = (firstNames: string[]) =>
        fields.find(([k]) => firstNames.includes(normalizeKey(k)))?.[1];
      return buildRow(search(NAME), search(DESCRIPTION));
    })
    .filter((r): r is ImportedRole => !!r);
}

/** Primera fila = encabezados; sin encabezado reconocido, columna 1 = rol y 2 = descripción. */
export function fromTable(rows: unknown[][]): ImportedRole[] {
  if (!rows.length) return [];
  const cab = rows[0].map(normalizeKey);
  let nameIdx = cab.findIndex((c) => NAME.includes(c));
  let descIdx = cab.findIndex((c) => DESCRIPTION.includes(c));
  let data = rows.slice(1);
  if (nameIdx < 0) {
    nameIdx = 0;
    descIdx = 1;
    data = rows;
  }
  return data
    .map((f) => buildRow(f[nameIdx], descIdx >= 0 ? f[descIdx] : undefined))
    .filter((r): r is ImportedRole => !!r);
}

function buildRow(name: unknown, rawDescription: unknown): ImportedRole | null {
  const roleName = String(name ?? '').trim();
  if (!roleName) return null;
  const description = String(rawDescription ?? '').trim();
  return description ? { roleName, description } : { roleName };
}

/** CSV con `,` o `;` (Excel en español) y comillas dobles. */
export function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const first = clean.split(/\r?\n/, 1)[0];
  const sep = (first.match(/;/g)?.length ?? 0) > (first.match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    isQuoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i];
    if (isQuoted) {
      if (c === '"' && clean[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') isQuoted = false;
      else field += c;
    } else if (c === '"') isQuoted = true;
    else if (c === sep) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((f) => f.some((v) => v.trim()));
}

async function parseXlsxRows(buffer: ArrayBuffer): Promise<unknown[][]> {
  const ExcelJS = (await import('exceljs')).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const rows: unknown[][] = [];
  ws.eachRow((r) => {
    const vals = Array.isArray(r.values) ? r.values : Object.values(r.values ?? {});
    rows.push(
      (vals as unknown[])
        .slice(1)
        .map((v) => (v && typeof v === 'object' && 'text' in v ? (v as { text: unknown }).text : v))
    );
  });
  return rows;
}
