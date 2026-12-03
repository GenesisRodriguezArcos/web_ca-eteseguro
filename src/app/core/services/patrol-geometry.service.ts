import { Injectable } from '@angular/core';
import { Subassignment } from '../models/subassignment';

export interface NearbySubassignment extends Subassignment {
  distanceKm: number;
  hasLocation: boolean;
}

@Injectable({
  providedIn: 'root'
})
export class PatrolGeometryService {
  haversine(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const EARTH_RADIUS_KM = 6371.0;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLng = ((lng2 - lng1) * Math.PI) / 180;
    const a =
      Math.sin(dLat / 2) ** 2 +
      Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
    return EARTH_RADIUS_KM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  filterNearby(
    subassignments: Subassignment[],
    lat: number,
    lng: number,
    radiusKm: number
  ): NearbySubassignment[] {
    const withGps = (subassignments || []).filter(
      (s) => s.status === 'ACTIVA' && s.latitude != null && s.longitude != null
    );

    return withGps
      .map((s) => {
        const dist = this.haversine(lat, lng, s.latitude!, s.longitude!);
        return { ...s, distanceKm: dist, hasLocation: true };
      })
      .filter((s) => s.distanceKm <= radiusKm)
      .sort((a, b) => a.distanceKm - b.distanceKm);
  }
}
