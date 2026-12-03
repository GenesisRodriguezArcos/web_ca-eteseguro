import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';

import { API_PATHS, buildApiUrl } from '../config/api-config';
import { Catalog } from '../models/catalog';
import { OperationalResource } from '../models/operational-resource';
import { CatalogService } from './catalog';
import { Envelope, unwrapData } from '../utils/envelope';

/** Contrato real de vg-ms-recursos (JSON en inglés) - Actualizado con todos los campos */
interface ResourceApi {
  id?: string;
  entityId?: string;
  municipalityId?: string;

  // Campos maestros (catálogo)
  key?: string;
  name?: string;
  type?: string;
  category?: string;
  icon?: string | null;

  // Campos transaccionales (operativos)
  internalCode?: string;
  responsible?: string | null;
  location?: { zone?: string | null; code?: string | null; district?: string | null } | null;
  availability?: string | null;
  statusDetail?: string | null;

  // Estado y auditoría
  active?: boolean | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  createdBy?: string | null;
  updatedBy?: string | null;
}

/**
 * Adapta la API de recursos al modelo que usan las pantallas (identificador, catalogoId, encargadoNombre…).
 * El recurso guarda la `key` del catálogo, no su id: se resuelve con la lista de catálogos.
 */
@Injectable({
  providedIn: 'root'
})
export class OperationalResourceService {
  private readonly apiUrl = buildApiUrl(API_PATHS.operationalResources);
  private readonly http = inject(HttpClient);
  private readonly catalogService = inject(CatalogService);

  listResources(): Observable<OperationalResource[]> {
    return this.mapResources(this.http.get<unknown>(this.apiUrl));
  }

  getById(id: string): Observable<OperationalResource> {
    return this.mapResource(this.http.get<Envelope<ResourceApi>>(`${this.apiUrl}/${id}`));
  }

  getByEntity(entityId: string): Observable<OperationalResource[]> {
    return this.mapResources(this.http.get<unknown>(`${this.apiUrl}/entities/${entityId}`));
  }

  getByCodeZone(code: string): Observable<OperationalResource[]> {
    return this.mapResources(this.http.get<unknown>(`${this.apiUrl}/location/zone/${code}`));
  }

  getByStatus(availability: string): Observable<OperationalResource[]> {
    return this.mapResources(
      this.http.get<unknown>(`${this.apiUrl}/availabilities/${availability}`)
    );
  }

  createResource(resource: OperationalResource): Observable<OperationalResource> {
    return this.addCatalog(resource).pipe(
      switchMap((body) =>
        this.mapResource(this.http.post<Envelope<ResourceApi>>(this.apiUrl, body))
      )
    );
  }

  updateResource(id: string, resource: OperationalResource): Observable<OperationalResource> {
    return this.addCatalog(resource).pipe(
      switchMap((body) =>
        this.mapResource(this.http.put<Envelope<ResourceApi>>(`${this.apiUrl}/${id}`, body))
      )
    );
  }

  /** PATCH /{id}/availability?availability=DISPONIBLE */
  changeStatus(id: string, availability: string): Observable<OperationalResource> {
    const params = new HttpParams().set('availability', availability);
    return this.mapResource(
      this.http.patch<Envelope<ResourceApi>>(`${this.apiUrl}/${id}/availability`, {}, { params })
    );
  }

  // ── Adaptación API <-> pantalla ────────────────────────────────────────────

  private getCatalogs(): Observable<Catalog[]> {
    // Sin catálogos el recurso se muestra igual, solo sin enlazar su catálogo.
    return this.catalogService.listCatalogs().pipe(catchError(() => of([] as Catalog[])));
  }

  private mapResources(source: Observable<unknown>): Observable<OperationalResource[]> {
    return forkJoin([source, this.getCatalogs()]).pipe(
      map(([payload, catalogs]) => extractResourceList(payload).map((r) => fromApi(r, catalogs)))
    );
  }

  /** Detalle, alta y edición vienen envueltos en `{ success, data, message }`; los listados no. */
  private mapResource(source: Observable<Envelope<ResourceApi>>): Observable<OperationalResource> {
    return forkJoin([source, this.getCatalogs()]).pipe(
      map(([response, catalogs]) => fromApi(unwrapData(response), catalogs))
    );
  }

  /** Los datos maestros (clave, nombre, tipo, categoría, ícono) se copian del catálogo elegido. */
  private addCatalog(resource: OperationalResource): Observable<ResourceApi> {
    const catalogId = resource.catalogoId ?? '';
    const catalog$: Observable<Catalog | null> = catalogId
      ? this.catalogService.getById(catalogId)
      : of(null);
    return catalog$.pipe(map((catalog) => toApi(resource, catalog)));
  }
}

function fromApi(r: ResourceApi, catalogs: Catalog[]): OperationalResource {
  const catalog = catalogs.find((c) => c.key === r.key);
  const location = r.location;

  return {
    // Campos principales del API
    id: r.id,
    entityId: r.entityId,
    municipalityId: r.municipalityId,

    // Campos maestros (catálogo)
    key: r.key,
    name: r.name,
    type: r.type,
    category: r.category,
    icon: r.icon,

    // Campos transaccionales (operativos)
    internalCode: r.internalCode,
    responsible: r.responsible,
    location: location,
    availability: r.availability,
    statusDetail: r.statusDetail,

    // Estado y auditoría
    isActive: r.active,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    createdBy: r.createdBy,
    updatedBy: r.updatedBy,

    // ══════════════════════════════════════════════════════════════════
    // MAPEO DE COMPATIBILIDAD CON FRONTEND LEGACY
    // ══════════════════════════════════════════════════════════════════

    entidadId: r.entityId,
    catalogoId: catalog?.id,
    identificador: r.internalCode ?? '',
    encargadoNombre: r.responsible ?? null,
    zonaOperativa: location
      ? {
          zone: location.zone ?? null,
          code: location.code ?? null,
          district: location.district ?? null
        }
      : null,
    estadoDisponibilidad: r.availability ?? null,
    subestadoOperativo: r.statusDetail ?? null,
    estado: r.active === false ? 'INACTIVO' : 'ACTIVO',
    creadoEn: r.createdAt ?? null,
    actualizadoEn: r.updatedAt ?? null
  };
}

function toApi(r: OperationalResource, catalog: Catalog | null): ResourceApi {
  // Resolver zona operativa (puede venir como location o zonaOperativa por compatibilidad)
  const zone = r.location ?? r.zonaOperativa;

  // vg-ms-recursos exige zona, código y distrito juntos; si falta alguno no se envía la ubicación
  const hasZone = zone && (zone.zone || zone.code || zone.district);
  const fullLocation = hasZone
    ? {
        zone: zone.zone ?? zone.nombre ?? null,
        code: zone.code ?? zone.codigo ?? null,
        district: zone.district ?? zone.distrito ?? null
      }
    : null;

  return {
    entityId: r.entityId ?? r.entidadId,
    key: catalog?.key ?? r.key,
    name: catalog?.displayLabel ?? r.name,
    type: catalog?.resourceType ?? r.type,
    category: catalog?.parentCategory ?? r.category,
    icon: catalog?.mapIcon ?? r.icon ?? null,
    internalCode: r.internalCode ?? r.identificador,
    responsible: r.responsible ?? r.encargadoNombre ?? null,
    location: fullLocation, // ✅ USA LOCATION (no zonaOperativa)
    availability: r.availability ?? r.estadoDisponibilidad ?? null,
    statusDetail: r.statusDetail ?? r.subestadoOperativo ?? null,
    active: r.isActive !== undefined ? r.isActive : r.estado !== 'INACTIVO'
  };
}

/** Soporta tanto `ResourceApi[]` como `ApiResponse<PageResponse<ResourceApi>>` (`{ data: { content: [...] } }`). */
function extractResourceList(payload: unknown): ResourceApi[] {
  if (Array.isArray(payload)) return payload as ResourceApi[];
  if (!payload || typeof payload !== 'object') return [];
  const unwrapped = unwrapData(payload as Envelope<unknown>);
  if (Array.isArray(unwrapped)) return unwrapped as ResourceApi[];
  if (unwrapped && typeof unwrapped === 'object' && 'content' in unwrapped) {
    const content = (unwrapped as { content?: unknown }).content;
    return Array.isArray(content) ? (content as ResourceApi[]) : [];
  }
  return [];
}
