/** Respuestas de Nominatim y OSRM, que el gateway entrega sin cambios. */

export interface GeocodingResult {
  display_name: string;
  name?: string;
  lat: string;
  lon: string;
}

export interface GeocodingAddress {
  city?: string;
  town?: string;
  village?: string;
  municipality?: string;
  suburb?: string;
  neighbourhood?: string;
  hamlet?: string;
  region?: string;
  county?: string;
  state_district?: string;
  state?: string;
}

export interface ReverseGeocodingResult {
  display_name?: string;
  address?: GeocodingAddress;
}

export interface DrivingRoute {
  routes?: { geometry?: { coordinates?: [number, number][] } }[];
}
