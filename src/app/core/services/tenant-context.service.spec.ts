import { TestBed } from '@angular/core/testing';

import { TenantContextService } from './tenant-context.service';

describe('TenantContextService (STD-128, STD-083)', () => {
  let service: TenantContextService;

  beforeEach(() => {
    localStorage.clear();
    service = TestBed.inject(TenantContextService);
  });
  afterEach(() => localStorage.clear());

  it('resuelve el tenant: municipalidad del login, claim mid y, al final, la entidad', () => {
    const claims = { mid: ['m-claim'] };
    expect(service.resolveTenant({ claims, municipalityId: 'm-login', entityId: 'e-1' })?.id).toBe(
      'm-login'
    );
    expect(service.resolveTenant({ claims, entityId: 'e-1' })?.id).toBe('m-claim');
    expect(service.resolveTenant({ claims: { mid: ' m-2 ' } })?.municipalityId).toBe('m-2');
    const entity = service.resolveTenant({ claims: { mid: [] }, entityId: 'e-1' });
    expect(entity?.id).toBe('e-1');
    expect(entity?.municipalityId).toBeNull();
    expect(service.resolveTenant({ claims: null })).toBeNull();
  });

  it('completa un tenant guardado sin municipalityId y no borra sus datos', () => {
    service.setTenant({ id: 'm-1', slug: 'm-1', name: 'Uno', logoUrl: 'logo.png' });
    localStorage.setItem('t:m-1:session', 'x');
    service.syncTenant({ claims: { mid: 'm-1' } });
    expect(service.currentTenant()).toEqual({
      id: 'm-1',
      slug: 'm-1',
      name: 'Uno',
      logoUrl: 'logo.png',
      municipalityId: 'm-1'
    });
    expect(localStorage.getItem('t:m-1:session')).toBe('x');
  });

  it('al cambiar de institución borra los datos y la marca de la anterior', () => {
    service.syncTenant({ claims: { mid: 'm-1' } });
    service.setBranding('m-1', { name: 'Uno', logoUrl: 'uno.png' });
    localStorage.setItem('t:m-1:session', 'x');

    service.syncTenant({ claims: { mid: 'm-2' } });
    service.setBranding('m-1', { name: 'Uno', logoUrl: 'uno.png' });

    expect(localStorage.getItem('t:m-1:session')).toBeNull();
    expect(service.currentTenant()?.id).toBe('m-2');
    expect(service.currentTenant()?.logoUrl).toBeUndefined();

    service.syncTenant({ claims: null });
    expect(service.currentTenant()).toBeNull();
    expect(localStorage.getItem('t:m-2:context')).toBeNull();
  });

  it('persiste y limpia el contexto bajo la clave prefijada con el slug activo (STD-088, STD-130)', () => {
    service.setTenant({ id: 'm-1', slug: 'm-1', name: 'Uno' });
    expect(localStorage.getItem('t:m-1:context')).not.toBeNull();

    service.clearTenantState();
    expect(localStorage.getItem('t:m-1:context')).toBeNull();
  });

  it('aísla datos de almacenamiento e identidad visual entre instituciones en una sola instancia (STD-083, STD-132)', () => {
    service.setTenant({
      id: 'muni-a',
      slug: 'muni-a',
      name: 'Municipalidad A',
      municipalityId: 'muni-a',
      primaryColor: '#0f766e',
      logoUrl: 'https://cdn.example/a.png'
    });
    localStorage.setItem(service.formatStorageKey('session'), 'token-a');
    sessionStorage.setItem(service.formatStorageKey('filters'), 'a');
    expect(document.documentElement.style.getPropertyValue('--color-civic-primary')).toBe(
      '#0f766e'
    );

    service.setTenant({
      id: 'muni-b',
      slug: 'muni-b',
      name: 'Municipalidad B',
      municipalityId: 'muni-b',
      primaryColor: '#1b4fd8',
      logoUrl: 'https://cdn.example/b.png'
    });
    expect(localStorage.getItem('t:muni-a:session')).toBeNull();
    expect(localStorage.getItem('t:muni-a:context')).toBeNull();
    expect(sessionStorage.getItem('t:muni-a:filters')).toBeNull();
    expect(localStorage.getItem('t:muni-b:context')).not.toBeNull();
    expect(service.currentTenant()?.logoUrl).toBe('https://cdn.example/b.png');
    expect(document.documentElement.style.getPropertyValue('--color-civic-primary')).toBe(
      '#1b4fd8'
    );
  });
});
