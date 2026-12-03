import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { API_PATHS, buildApiUrl } from '../config/api-config';
import { Subassignment, NearbySubassignment } from '../models/subassignment';

@Injectable({
  providedIn: 'root'
})
export class SubassignmentService {
  private readonly apiUrl = buildApiUrl(API_PATHS.subassignments);
  private readonly http = inject(HttpClient);

  listSubassignments(): Observable<Subassignment[]> {
    return this.http.get<Subassignment[]>(this.apiUrl);
  }

  getById(id: string): Observable<Subassignment> {
    return this.http.get<Subassignment>(`${this.apiUrl}/${id}`);
  }

  getByResource(resourceId: string): Observable<Subassignment[]> {
    return this.http.get<Subassignment[]>(`${this.apiUrl}/resource/${resourceId}`);
  }

  getByDestinationEntity(destinationEntityId: string): Observable<Subassignment[]> {
    return this.http.get<Subassignment[]>(`${this.apiUrl}/entity/${destinationEntityId}`);
  }

  getByStatus(status: string): Observable<Subassignment[]> {
    return this.http.get<Subassignment[]>(`${this.apiUrl}/status/${status}`);
  }

  getByShift(shift: string): Observable<Subassignment[]> {
    return this.http.get<Subassignment[]>(`${this.apiUrl}/shift/${shift}`);
  }

  createSubassignment(subassignment: Subassignment): Observable<Subassignment> {
    return this.http.post<Subassignment>(this.apiUrl, subassignment);
  }

  updateSubassignment(id: string, subassignment: Subassignment): Observable<Subassignment> {
    return this.http.put<Subassignment>(`${this.apiUrl}/${id}`, subassignment);
  }

  changeStatus(id: string, status: string): Observable<Subassignment> {
    return this.http.patch<Subassignment>(`${this.apiUrl}/${id}/status`, { status: status });
  }

  removeSubassignment(id: string): Observable<void> {
    return this.http.delete<void>(`${this.apiUrl}/${id}`);
  }

  /**
   * Busca patrulleros ACTIVOS más cercanos a un punto de incidente.
   * Llama a GET /api/subasignaciones/nearby?lat=X&lon=Y&radiusKm=Z
   */
  searchNearbySubassignments(
    lat: number,
    lon: number,
    radiusKm = 5
  ): Observable<NearbySubassignment[]> {
    return this.http.get<NearbySubassignment[]>(`${this.apiUrl}/nearby`, {
      params: { lat: lat.toString(), lon: lon.toString(), radiusKm: radiusKm.toString() }
    });
  }
}
