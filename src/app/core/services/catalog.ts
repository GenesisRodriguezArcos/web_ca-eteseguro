import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';

import { API_PATHS, buildApiUrl } from '../config/api-config';
import { Catalog } from '../models/catalog';

const JSON_HEADERS = new HttpHeaders({
  'Content-Type': 'application/json',
  Accept: 'application/json'
});

export interface RawCatalog {
  id?: string;
  _id?: string;
  group?: string;
  grupo?: string;
  key?: string;
  clave?: string;
  displayLabel?: string;
  etiquetaVisual?: string;
  etiqueta_visual?: string;
  parentCategory?: string;
  categoriaPadre?: string;
  categoria_padre?: string;
  resourceType?: string;
  tipoRecurso?: string;
  tipo_recurso?: string;
  mapIcon?: string;
  iconoMapa?: string;
  Icono_mapa?: string;
  status?: string;
  estado?: string;
  createdAt?: string;
  creadoEn?: string;
  creado_en?: string;
}

export function normalizeCatalog(c: RawCatalog | Catalog): Catalog {
  if (!c) return c as Catalog;
  const key = c.key ?? c.clave ?? null;
  const displayLabel = c.displayLabel ?? c.etiquetaVisual ?? c.etiqueta_visual ?? null;
  const parentCategory = c.parentCategory ?? c.categoriaPadre ?? c.categoria_padre ?? null;
  const resourceType = c.resourceType ?? c.tipoRecurso ?? c.tipo_recurso ?? null;
  const mapIcon = c.mapIcon ?? c.iconoMapa ?? c.Icono_mapa ?? null;
  const status = c.status ?? c.estado ?? null;
  const group = c.group ?? c.grupo ?? null;
  const createdAt = c.createdAt ?? c.creadoEn ?? c.creado_en ?? null;

  return {
    id: c.id ?? c._id,
    group,
    key,
    displayLabel,
    parentCategory,
    resourceType,
    mapIcon,
    status,
    createdAt,
    // Compatibilidad dual
    grupo: group,
    clave: key,
    etiquetaVisual: displayLabel,
    categoriaPadre: parentCategory,
    tipoRecurso: resourceType,
    iconoMapa: mapIcon,
    estado: status,
    creadoEn: createdAt
  };
}

@Injectable({
  providedIn: 'root'
})
export class CatalogService {
  private readonly apiUrl = buildApiUrl(API_PATHS.catalogs);
  private readonly http = inject(HttpClient);

  listCatalogs(): Observable<Catalog[]> {
    return this.http
      .get<Catalog[]>(this.apiUrl, { headers: JSON_HEADERS })
      .pipe(map((list) => (list ?? []).map((c) => normalizeCatalog(c))));
  }

  getById(id: string): Observable<Catalog> {
    return this.http
      .get<Catalog>(`${this.apiUrl}/${id}`, { headers: JSON_HEADERS })
      .pipe(map((c) => normalizeCatalog(c)));
  }

  getByGroup(group: string): Observable<Catalog[]> {
    return this.http
      .get<Catalog[]>(`${this.apiUrl}/group/${group}`, { headers: JSON_HEADERS })
      .pipe(map((list) => (list ?? []).map((c) => normalizeCatalog(c))));
  }

  createCatalog(catalog: Catalog): Observable<Catalog> {
    const payload = {
      ...catalog,
      grupo: catalog.group ?? catalog.grupo,
      clave: catalog.key ?? catalog.clave,
      etiquetaVisual: catalog.displayLabel ?? catalog.etiquetaVisual,
      categoriaPadre: catalog.parentCategory ?? catalog.categoriaPadre,
      tipoRecurso: catalog.resourceType ?? catalog.tipoRecurso,
      iconoMapa: catalog.mapIcon ?? catalog.iconoMapa,
      estado: catalog.status ?? catalog.estado ?? 'ACTIVO'
    };
    return this.http
      .post<Catalog>(this.apiUrl, payload, { headers: JSON_HEADERS })
      .pipe(map((c) => normalizeCatalog(c)));
  }

  updateCatalog(id: string, catalog: Catalog): Observable<Catalog> {
    const payload = {
      ...catalog,
      grupo: catalog.group ?? catalog.grupo,
      clave: catalog.key ?? catalog.clave,
      etiquetaVisual: catalog.displayLabel ?? catalog.etiquetaVisual,
      categoriaPadre: catalog.parentCategory ?? catalog.categoriaPadre,
      tipoRecurso: catalog.resourceType ?? catalog.tipoRecurso,
      iconoMapa: catalog.mapIcon ?? catalog.iconoMapa,
      estado: catalog.status ?? catalog.estado
    };
    return this.http
      .put<Catalog>(`${this.apiUrl}/${id}`, payload, { headers: JSON_HEADERS })
      .pipe(map((c) => normalizeCatalog(c)));
  }

  deactivateCatalog(id: string): Observable<Catalog> {
    return this.http
      .patch<Catalog>(`${this.apiUrl}/${id}/deactivate`, {}, { headers: JSON_HEADERS })
      .pipe(map((c) => normalizeCatalog(c)));
  }

  activateCatalog(id: string): Observable<Catalog> {
    return this.http
      .patch<Catalog>(`${this.apiUrl}/${id}/activate`, {}, { headers: JSON_HEADERS })
      .pipe(map((c) => normalizeCatalog(c)));
  }
}
