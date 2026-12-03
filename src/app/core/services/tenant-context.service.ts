import { inject, Injectable, PLATFORM_ID, signal, computed } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

export interface TenantInfo {
  id: string;
  slug: string;
  name: string;
  /** null cuando el tenant es una entidad sin municipalidad. */
  municipalityId?: string | null;
  primaryColor?: string;
  logoUrl?: string;
}

/** Datos de la sesión de los que sale el tenant; solo TenantContextService los interpreta (STD-128). */
export interface TenantSource {
  claims: Record<string, unknown> | null;
  municipalityId?: string | null;
  entityId?: string | null;
  municipalityName?: string | null;
}

const TENANT_CONTEXT_KEY = 'context';
const TENANT_CONTEXT_KEY_PATTERN = /^t:([^:]+):context$/;

@Injectable({
  providedIn: 'root'
})
export class TenantContextService {
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  private readonly _currentTenant = signal<TenantInfo | null>(null);
  readonly currentTenant = this._currentTenant.asReadonly();

  readonly tenantId = computed(() => this._currentTenant()?.id ?? 'default');
  readonly slug = computed(() => this._currentTenant()?.slug ?? this.tenantId());

  constructor() {
    this.restoreTenantFromStorage();
  }

  setTenant(tenant: TenantInfo | null): void {
    const previous = this._currentTenant();
    const hasChanged = previous?.id !== tenant?.id || previous?.slug !== tenant?.slug;
    if (hasChanged) {
      this.resetTenantTheme();
      if (previous) this.removeTenantScopedData(previous.slug);
    }

    this._currentTenant.set(tenant);
    if (this.isBrowser) {
      if (tenant) {
        try {
          localStorage.setItem(this.formatStorageKey(TENANT_CONTEXT_KEY), JSON.stringify(tenant));
        } catch (error) {
          console.warn('No se pudo persistir el contexto del tenant.', error);
        }
        this.applyTenantTheme(tenant);
      } else {
        this.removePersistedTenantContexts();
        this.resetTenantTheme();
      }
    }
  }

  /** Tenant de una sesión: su municipalidad (login o claim `mid`) o, si no tiene, su entidad. */
  resolveTenant(source: TenantSource): TenantInfo | null {
    const mid = source.claims?.['mid'];
    const claim: unknown = Array.isArray(mid) ? mid[0] : mid;
    const municipalityId =
      source.municipalityId?.trim() || (claim == null ? '' : String(claim).trim()) || null;
    const id = municipalityId ?? (source.entityId?.trim() || null);
    if (!id) return null;
    return { id, slug: id, name: source.municipalityName || `Tenant ${id}`, municipalityId };
  }

  /** El contexto refleja siempre la sesión: sin tenant en ella no se conserva el de un usuario anterior. */
  syncTenant(source: TenantSource): void {
    const tenant = this.resolveTenant(source);
    const previous = this._currentTenant();
    if (tenant && previous?.id === tenant.id) {
      if (previous.municipalityId !== tenant.municipalityId) {
        this.setTenant({ ...previous, municipalityId: tenant.municipalityId });
      }
      return;
    }
    this.setTenant(tenant);
  }

  /** Identidad visual de la institución; se ignora si el tenant cambió mientras se consultaba. */
  setBranding(municipalityId: string, branding: Pick<TenantInfo, 'name' | 'logoUrl'>): void {
    const tenant = this._currentTenant();
    if (tenant?.municipalityId === municipalityId) this.setTenant({ ...tenant, ...branding });
  }

  getTenantId(): string {
    return this.tenantId();
  }

  getSlug(): string {
    return this.slug();
  }

  formatStorageKey(key: string): string {
    const s = this.slug();
    return `t:${s}:${key}`;
  }

  formatCacheKey(resource: string): string {
    const tid = this.tenantId();
    return `t:${tid}:${resource}`;
  }

  clearTenantState(): void {
    const tenant = this._currentTenant();
    if (this.isBrowser) {
      this.removeTenantScopedData(tenant?.slug ?? 'default');
      this.removePersistedTenantContexts();
      this.removeLegacyStorage();
    }
    this._currentTenant.set(null);
    this.resetTenantTheme();
  }

  private removeTenantScopedData(slug: string): void {
    if (!this.isBrowser) return;

    const prefix = `t:${slug}:`;
    try {
      const localKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(prefix)) localKeys.push(key);
      }
      localKeys.forEach((key) => localStorage.removeItem(key));

      const sessionKeys: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key?.startsWith(prefix)) sessionKeys.push(key);
      }
      sessionKeys.forEach((key) => sessionStorage.removeItem(key));
    } catch (error) {
      console.warn('No se pudo limpiar la caché del tenant.', error);
    }
  }

  private removeLegacyStorage(): void {
    if (!this.isBrowser) return;

    try {
      const keysToRemove: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key === 'cs.auth.session' || key?.startsWith('prs_')) keysToRemove.push(key);
      }
      keysToRemove.forEach((key) => localStorage.removeItem(key));
    } catch (error) {
      console.warn('No se pudo limpiar la caché heredada del tenant.', error);
    }
  }

  private static readonly WCAG_AA_NORMAL_TEXT_RATIO = 4.5;
  private static readonly LIGHT_SURFACE_LUMINANCE = 1.0; // #ffffff
  private static readonly CANVAS_SURFACE_LUMINANCE = 0.913; // #f1f5f9

  applyTenantTheme(tenant: TenantInfo): void {
    if (!this.isBrowser) return;
    const root = document.documentElement;
    root.style.removeProperty('--color-civic-primary');
    const color = tenant.primaryColor?.trim();
    if (color && this.hasWcagAaContrast(color)) {
      root.style.setProperty('--color-civic-primary', color);
    }
  }

  /**
   * Valida contraste WCAG 2.2 AA (>= 4.5:1 para texto normal y >= 3:1 para UI/texto grande)
   * frente a superficies claras (#ffffff y #f1f5f9) antes de aplicar un color primario dinámico.
   */
  private hasWcagAaContrast(cssColor: string): boolean {
    const rgb = this.parseRgbColor(cssColor);
    if (!rgb) return false;
    const luminance = this.computeRelativeLuminance(rgb.red, rgb.green, rgb.blue);
    const ratioOnWhite = this.computeContrastRatio(
      TenantContextService.LIGHT_SURFACE_LUMINANCE,
      luminance
    );
    const ratioOnCanvas = this.computeContrastRatio(
      TenantContextService.CANVAS_SURFACE_LUMINANCE,
      luminance
    );
    return (
      ratioOnWhite >= TenantContextService.WCAG_AA_NORMAL_TEXT_RATIO &&
      ratioOnCanvas >= TenantContextService.WCAG_AA_NORMAL_TEXT_RATIO
    );
  }

  private parseRgbColor(cssColor: string): { red: number; green: number; blue: number } | null {
    const hexMatch = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(cssColor);
    if (hexMatch) {
      const hex = hexMatch[1];
      const expanded =
        hex.length === 3 ? `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}` : hex;
      return {
        red: Number.parseInt(expanded.slice(0, 2), 16),
        green: Number.parseInt(expanded.slice(2, 4), 16),
        blue: Number.parseInt(expanded.slice(4, 6), 16)
      };
    }

    const rgbMatch = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/i.exec(cssColor);
    if (rgbMatch) {
      const red = Number(rgbMatch[1]);
      const green = Number(rgbMatch[2]);
      const blue = Number(rgbMatch[3]);
      if (red <= 255 && green <= 255 && blue <= 255) {
        return { red, green, blue };
      }
    }

    return null;
  }

  private computeRelativeLuminance(red: number, green: number, blue: number): number {
    const linearizeChannel = (channel: number): number => {
      const normalized = channel / 255;
      return normalized <= 0.03928
        ? normalized / 12.92
        : Math.pow((normalized + 0.055) / 1.055, 2.4);
    };
    return (
      0.2126 * linearizeChannel(red) +
      0.7152 * linearizeChannel(green) +
      0.0722 * linearizeChannel(blue)
    );
  }

  private computeContrastRatio(luminanceA: number, luminanceB: number): number {
    const lighter = Math.max(luminanceA, luminanceB);
    const darker = Math.min(luminanceA, luminanceB);
    return (lighter + 0.05) / (darker + 0.05);
  }

  resetTenantTheme(): void {
    if (!this.isBrowser) return;
    const root = document.documentElement;
    root.style.removeProperty('--color-civic-primary');
  }

  private removePersistedTenantContexts(): void {
    if (!this.isBrowser) return;

    try {
      const contextKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && TENANT_CONTEXT_KEY_PATTERN.test(key)) contextKeys.push(key);
      }
      contextKeys.forEach((key) => localStorage.removeItem(key));
    } catch (error) {
      console.warn('No se pudo limpiar el contexto persistido del tenant.', error);
    }
  }

  private restoreTenantFromStorage(): void {
    if (!this.isBrowser) return;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        const match = key ? TENANT_CONTEXT_KEY_PATTERN.exec(key) : null;
        if (!key || !match) continue;

        const raw = localStorage.getItem(key);
        if (!raw) continue;

        const tenant: unknown = JSON.parse(raw);
        if (
          typeof tenant === 'object' &&
          tenant !== null &&
          'id' in tenant &&
          typeof tenant.id === 'string' &&
          'slug' in tenant &&
          typeof tenant.slug === 'string' &&
          tenant.slug === match[1] &&
          'name' in tenant &&
          typeof tenant.name === 'string'
        ) {
          this._currentTenant.set(tenant as TenantInfo);
          this.applyTenantTheme(tenant as TenantInfo);
          return;
        }
        localStorage.removeItem(key);
      }
    } catch (error) {
      console.warn('No se pudo restaurar el contexto persistido del tenant.', error);
    }
  }
}
