import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';

import { API_PATHS, buildApiUrl } from '../config/api-config';
import { Entity } from '../models/entity';
import { EntityDetail } from '../models/incident';

@Injectable({
  providedIn: 'root'
})
export class EntityService {
  private readonly apiUrl = buildApiUrl(API_PATHS.entities);
  private readonly http = inject(HttpClient);

  listEntities(): Observable<Entity[]> {
    return this.http.get<Entity[]>(this.apiUrl);
  }

  /** Directorio de entidades activas de la misma municipalidad para coordinación y escalamiento. */
  listDirectory(): Observable<Entity[]> {
    return this.http.get<Entity[]>(`${this.apiUrl}/directory`);
  }

  getById(id: string): Observable<Entity> {
    return this.http.get<Entity>(`${this.apiUrl}/${id}`);
  }

  getByRuc(ruc: string): Observable<Entity> {
    return this.http.get<Entity>(`${this.apiUrl}/ruc/${ruc}`);
  }

  getByType(entityType: string): Observable<Entity[]> {
    return this.http.get<Entity[]>(`${this.apiUrl}/type/${entityType}`);
  }

  getByStatus(status: string): Observable<Entity[]> {
    return this.http.get<Entity[]>(`${this.apiUrl}/status/${status}`);
  }

  searchByBusinessName(businessName: string): Observable<Entity[]> {
    const params = new HttpParams().set('businessName', businessName);
    return this.http.get<Entity[]>(`${this.apiUrl}/search`, { params });
  }

  createEntity(entity: Entity): Observable<Entity> {
    return this.http.post<Entity>(this.apiUrl, entity);
  }

  updateEntity(id: string, entity: Entity): Observable<Entity> {
    return this.http.put<Entity>(`${this.apiUrl}/${id}`, entity);
  }

  deactivateEntity(id: string): Observable<Entity> {
    return this.http.patch<Entity>(`${this.apiUrl}/${id}/deactivate`, {});
  }

  activateEntity(id: string): Observable<Entity> {
    return this.http.patch<Entity>(`${this.apiUrl}/${id}/activate`, {});
  }

  existsByRuc(ruc: string): Observable<boolean> {
    return this.http.get<boolean>(`${this.apiUrl}/exists/ruc/${ruc}`);
  }
}

/** /api/entities responde en inglés; EntidadDetalle es la forma que usan emergencias y escalamiento. */
export function toEntityDetail(e: Entity): EntityDetail {
  return {
    id: e.id as string,
    ruc: e.ruc,
    businessName: e.businessName,
    entityType: e.entityType,
    handledEmergencyTypes: e.handledEmergencyTypes,
    status: e.status,
    baseLocation: e.baseLocation as EntityDetail['baseLocation']
  };
}
