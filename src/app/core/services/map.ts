import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { API_PATHS, buildApiUrl } from '../config/api-config';
import { DrivingRoute, GeocodingResult, ReverseGeocodingResult } from '../models/map';

interface LatLng {
  lat: number;
  lng: number;
}

/** Direcciones (Nominatim) y rutas por calles (OSRM), siempre a través del gateway (STD-006). */
@Injectable({ providedIn: 'root' })
export class MapService {
  private readonly http = inject(HttpClient);
  private readonly geocodingUrl = buildApiUrl(API_PATHS.geocoding);
  private readonly routingUrl = buildApiUrl(API_PATHS.routing);

  searchAddress(
    query: string,
    options: Record<string, string | number> = {}
  ): Observable<GeocodingResult[]> {
    return this.http.get<GeocodingResult[]>(`${this.geocodingUrl}/search`, {
      params: { format: 'json', limit: 1, ...options, q: query }
    });
  }

  getAddress({ lat, lng }: LatLng): Observable<ReverseGeocodingResult> {
    return this.http.get<ReverseGeocodingResult>(`${this.geocodingUrl}/reverse`, {
      params: { format: 'json', lat, lon: lng }
    });
  }

  getDrivingRoute(from: LatLng, to: LatLng): Observable<DrivingRoute> {
    return this.http.get<DrivingRoute>(
      `${this.routingUrl}/driving/${from.lng},${from.lat}/${to.lng},${to.lat}`,
      { params: { overview: 'full', geometries: 'geojson' } }
    );
  }
}
