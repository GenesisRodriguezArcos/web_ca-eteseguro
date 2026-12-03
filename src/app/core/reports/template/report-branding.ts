import { Injectable, effect, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../auth/auth.service';
import { MunicipalityService } from '../../services/municipality';
import { TenantContextService } from '../../services/tenant-context.service';
import { Letterhead } from './report';
import { PERMISSION_CONSTANTS, REPORT_CONSTANTS } from './report-constants';

/**
 * Membrete del reporte según el tenant del JWT (claim mid): logo y nombre de la municipalidad del usuario
 * (también para el personal de sus entidades). SUPER_ADMIN o sin mid resuelve la municipalidad activa.
 */
@Injectable({ providedIn: 'root' })
export class ReportBrandingService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);
  private readonly municipalities = inject(MunicipalityService);
  private readonly tenantContext = inject(TenantContextService);
  private readonly cache = new Map<string, Promise<Omit<Letterhead, 'generatedBy'>>>();

  constructor() {
    // Cambio de tenant o cierre de sesión (clearTenantState deja el tenant en null): el membrete en memoria
    // no debe sobrevivir con el logo o nombre de otra institución.
    effect(() => {
      this.tenantContext.tenantId();
      this.cache.clear();
    });
  }

  canExport(): boolean {
    return this.auth.hasRole(...PERMISSION_CONSTANTS.REPORTS_EXPORT);
  }

  async getLetterhead(): Promise<Letterhead> {
    const mid = this.resolveMid();
    const tenantId = mid || 'plataforma';
    const key = `t:${tenantId}:report-branding`;
    if (!this.cache.has(key)) {
      this.cache.set(key, this.resolveLetterhead(mid));
    }
    const baseLetterhead = await this.cache.get(key)!;
    return { ...baseLetterhead, generatedBy: this.auth.getDisplayName() };
  }

  private resolveMid(): string | null {
    const tenantMid =
      this.tenantContext.currentTenant()?.municipalityId ??
      (this.tenantContext.currentTenant()?.id || null);
    // Sin claim mid (SUPER_ADMIN): membrete de la plataforma, no el de una municipalidad cualquiera.
    return tenantMid || null;
  }

  private async resolveLetterhead(mid: string | null): Promise<Omit<Letterhead, 'generatedBy'>> {
    const platform = async () => ({
      institution: REPORT_CONSTANTS.PLATAFORMA,
      logoDataUrl: await this.getPlatformLogo()
    });

    if (!mid) return platform();

    try {
      const m = await firstValueFrom(this.municipalities.getPublic(mid));
      let logo: string | null = null;
      if (m.logoUrl) {
        logo = await this.convertUrlToDataUrl(m.logoUrl).catch((err: unknown) => {
          console.warn('[ReportBranding] urlADataUrl fallo:', err);
          return null;
        });
      }
      return {
        institution: m.businessName || REPORT_CONSTANTS.PLATAFORMA,
        logoDataUrl: logo ?? (await platform()).logoDataUrl
      };
    } catch (err) {
      console.warn('[ReportBranding] Error al obtener datos de municipalidad:', err);
      return platform();
    }
  }

  /** REPORT_LOGO_URL si está definido y carga; si no, el escudo embebido. */
  private async getPlatformLogo(): Promise<string> {
    const url = REPORT_CONSTANTS.LOGO_PLATAFORMA_URL;
    const remote = url ? await this.convertUrlToDataUrl(url).catch(() => null) : null;
    return remote ?? convertSvgToPng(REPORT_CONSTANTS.LOGO_PLATAFORMA_SVG);
  }

  /** Logo remoto (Cloudinary, con CORS) a data-URI; se pide en PNG para que jsPDF lo acepte siempre. */
  private async convertUrlToDataUrl(url: string): Promise<string> {
    const pngUrl = url.includes('/upload/') ? url.replace('/upload/', '/upload/f_png,w_256/') : url;

    // 1. Intentar con HttpClient (RxJS)
    try {
      const blob = await firstValueFrom(this.http.get(pngUrl, { responseType: 'blob' }));
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
    } catch {
      // Si falla por CORS o red, intentar con elemento Image + canvas
    }

    // 2. Fallback: cargar vía Image y renderizar en Canvas a data:image/png
    return await new Promise<string>((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = img.naturalWidth || 192;
          canvas.height = img.naturalHeight || 192;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0);
            resolve(canvas.toDataURL('image/png'));
          } else {
            reject(new Error('Canvas 2D context no disponible'));
          }
        } catch (err) {
          reject(err);
        }
      };
      img.onerror = () => reject(new Error('No se pudo cargar imagen: ' + pngUrl));
      img.src = pngUrl;
    });
  }
}

/** jsPDF no dibuja SVG: se rasteriza en un canvas. */
function convertSvgToPng(svg: string, px = 192): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: px, height: px });
      canvas.getContext('2d')!.drawImage(img, 0, 0, px, px);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
}
