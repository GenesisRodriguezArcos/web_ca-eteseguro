import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { toSignal } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';

/** Código UBIGEO INEI → nombre. Claves de 2 (departamento), 4 (provincia) y 6 dígitos (distrito). */
export type UbigeoMap = Record<string, string>;
export interface UbigeoOption {
  code: string;
  name: string;
}

export interface UbigeoLevel {
  label: string;
  digits: number;
  value: string;
  isFixed: boolean;
  options: UbigeoOption[];
}

const UBIGEO_LEVELS = [
  ['Departamento', 2],
  ['Provincia', 4],
  ['Distrito', 6]
] as const;

/**
 * Catálogo UBIGEO INEI (public/assets/ubigeo.json, fuente: github.com/jmcastagnetto/ubigeo-peru-aumentado).
 * Se descarga una vez por sesión, al primer uso del servicio.
 */
@Injectable({ providedIn: 'root' })
export class UbigeoService {
  private readonly http = inject(HttpClient);
  /** Empty until the catalog arrives, and also if it cannot be downloaded. */
  readonly ubigeoMap = toSignal(
    this.http.get<UbigeoMap>('assets/ubigeo.json').pipe(catchError(() => of({} as UbigeoMap))),
    { initialValue: {} as UbigeoMap }
  );

  /** Hijos directos de `padre` ('' = departamentos), ordenados por nombre. */
  static getChildren(ubigeoMap: UbigeoMap, parent: string): UbigeoOption[] {
    const digits = parent.length + 2;
    return Object.keys(ubigeoMap)
      .filter((c) => c.length === digits && c.startsWith(parent))
      .map((code) => ({ code: code, name: ubigeoMap[code] }))
      .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  /** Prefijo que cubre una municipalidad: igual que Municipality.jurisdiction() del backend. */
  static getJurisdiction(
    m: { ubigeo?: string | null; type?: string | null } | null | undefined
  ): string {
    if (!m?.ubigeo) return '';
    return m.type === 'PROVINCIAL' ? m.ubigeo.slice(0, 4) : m.ubigeo;
  }

  /** Normaliza el valor UBIGEO respetando el prefijo jurisdiccional activo. */
  static normalizeCode(value: string | null | undefined, prefix = ''): string {
    const normalizedValue = value ?? '';
    const normalizedPrefix = prefix ?? '';
    return normalizedValue && normalizedValue.startsWith(normalizedPrefix)
      ? normalizedValue
      : normalizedPrefix;
  }

  /** Calcula los niveles y opciones del selector jerárquico UBIGEO (regla de dominio en core/). */
  static buildLevels(
    ubigeoMap: UbigeoMap,
    value: string | null | undefined,
    prefix = ''
  ): UbigeoLevel[] {
    const current = UbigeoService.normalizeCode(value, prefix);
    const normalizedPrefix = prefix ?? '';
    return UBIGEO_LEVELS.map(([label, digits]) => {
      const parent = current.slice(0, digits - 2);
      return {
        label,
        digits,
        value: current.length >= digits ? current.slice(0, digits) : '',
        isFixed: normalizedPrefix.length >= digits,
        options: parent.length === digits - 2 ? UbigeoService.getChildren(ubigeoMap, parent) : []
      };
    });
  }

  /** Resuelve el nuevo código UBIGEO al seleccionar o limpiar un nivel jerárquico. */
  static resolveSelection(
    value: string | null | undefined,
    prefix: string,
    digits: number,
    code: string
  ): string {
    const current = UbigeoService.normalizeCode(value, prefix);
    return code || current.slice(0, digits - 2);
  }
}
