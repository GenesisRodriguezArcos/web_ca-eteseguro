/** DTOs alineados con vg-ms-municipalidades (`MunicipalityResponse` / `SaveMunicipalityRequest`). */

export type MunicipalityStatus = 'ACTIVA' | 'SUSPENDIDA';
/** PROVINCIAL cubre su provincia (4 dígitos del UBIGEO); DISTRITAL solo su distrito (6). */
export type MunicipalityType = 'PROVINCIAL' | 'DISTRITAL';

export interface Municipality {
  id: string;
  ruc: string;
  businessName: string;
  logoUrl?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  location?: { lat: number; lng: number } | null;
  /** UBIGEO INEI del distrito sede (6 dígitos). */
  ubigeo?: string | null;
  type?: MunicipalityType | null;
  status: MunicipalityStatus;
}

export interface SaveMunicipalityRequest {
  ruc: string;
  businessName: string;
  logoUrl?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  location: { lat: number; lng: number };
  ubigeo: string;
  type: MunicipalityType;
}
