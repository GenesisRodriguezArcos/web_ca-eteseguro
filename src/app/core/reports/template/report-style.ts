import { ReportCell } from './report';

type Rgb = [number, number, number];
export interface Tone {
  background: Rgb;
  text: Rgb;
}

const GREEN: Tone = { background: [220, 252, 231], text: [22, 101, 52] };
const AMBER: Tone = { background: [254, 243, 199], text: [146, 64, 14] };
const RED: Tone = { background: [254, 226, 226], text: [153, 27, 27] };
const NEUTRAL: Tone = { background: [226, 232, 240], text: [51, 65, 85] };

// Primera coincidencia gana: "desbloqueado" antes que "bloque", "inactivo" antes que "activ".
const RULES: [RegExp, Tone][] = [
  [/desbloq|levant|reactiv|permitid|habilitad/, GREEN],
  [/bloque|inactiv|suspend|cancel|critic|permanent|rechaz|deneg|fuera de servicio|alta/, RED],
  [
    /pendient|aviso|advert|temporal|manten|en curso|en ruta|asignad|ocupad|media|escal|proceso|atencion/,
    AMBER
  ],
  [/activ|disponib|complet|resuelt|finaliz|cerrad|normal|baja|aplicad|operativ/, GREEN]
];

/** Color semántico de un estado por palabra clave (sin tildes ni mayúsculas); desconocido = neutro. */
export function getStatusTone(value: ReportCell): Tone {
  const t = String(value ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/_/g, ' ');
  return RULES.find(([re]) => re.test(t))?.[1] ?? NEUTRAL;
}

/** Conteo por valor de una columna, de mayor a menor. */
export function getDistribution(rows: ReportCell[][], column: number): [string, number][] {
  const count = new Map<string, number>();
  for (const f of rows) {
    const v = String(f[column] ?? '').trim() || 'Sin dato';
    count.set(v, (count.get(v) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1]);
}

export function convertRgbToArgb(rgb: readonly number[]): string {
  return (
    'FF' +
    rgb
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}
