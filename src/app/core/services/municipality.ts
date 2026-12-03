import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';

import { API_PATHS, buildApiUrl } from '../config/api-config';
import { MunicipalityStatus, SaveMunicipalityRequest, Municipality } from '../models/municipality';

@Injectable({ providedIn: 'root' })
export class MunicipalityService {
  private readonly apiUrl = buildApiUrl(API_PATHS.municipalities);
  private readonly http = inject(HttpClient);

  /** Solo SUPER_ADMIN. */
  listMunicipalities(): Observable<Municipality[]> {
    return this.http.get<Municipality[]>(this.apiUrl);
  }

  /** SUPER_ADMIN o MUNICIPALIDAD_ADMIN de esa misma municipalidad. */
  getMunicipality(id: string): Observable<Municipality> {
    return this.http.get<Municipality>(`${this.apiUrl}/${id}`);
  }

  /** Sin token: nombre y logo de una municipalidad ACTIVA (branding de login y reportes). */
  getPublic(id: string): Observable<Pick<Municipality, 'id' | 'businessName' | 'logoUrl'>> {
    return this.http.get<Pick<Municipality, 'id' | 'businessName' | 'logoUrl'>>(
      `${this.apiUrl}/public/${id}`
    );
  }

  createMunicipality(body: SaveMunicipalityRequest): Observable<Municipality> {
    return this.http.post<Municipality>(this.apiUrl, body);
  }

  updateMunicipality(id: string, body: SaveMunicipalityRequest): Observable<Municipality> {
    return this.http.put<Municipality>(`${this.apiUrl}/${id}`, body);
  }

  /** Solo SUPER_ADMIN: vg-ms-auth genera una contraseña temporal y la envía al email de la municipalidad. */
  resendPassword(id: string): Observable<void> {
    return this.http.post<void>(`${this.apiUrl}/${id}/owner-password`, {});
  }

  changeStatus(id: string, status: MunicipalityStatus): Observable<Municipality> {
    return this.http.patch<Municipality>(`${this.apiUrl}/${id}/status`, { status: status });
  }

  /**
   * Sube el logo a Cloudinary a través del gateway, con la firma de vg-ms-municipalidades (carpeta de logos),
   * y devuelve su URL https.
   */
  async uploadLogo(file: File): Promise<string> {
    const signature = await firstValueFrom(
      this.http.post<CloudinarySignature>(`${this.apiUrl}/logo/signature`, {})
    );
    const data = new FormData();
    data.append('file', file);
    data.append('api_key', signature.apiKey);
    data.append('timestamp', String(signature.timestamp));
    data.append('signature', signature.signature);
    data.append('folder', signature.folder);
    const res = await firstValueFrom(
      this.http.post<{ secure_url: string }>(buildApiUrl(API_PATHS.logoUpload), data)
    );
    return res.secure_url;
  }
}

interface CloudinarySignature {
  signature: string;
  timestamp: number;
  cloudName: string;
  apiKey: string;
  folder: string;
}
