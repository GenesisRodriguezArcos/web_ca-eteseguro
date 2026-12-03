import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { AuthService, ROLES } from '../../core/auth/auth.service';
import { NotificationStoreService } from '../../core/services/notification-store.service';
import { MainLayoutComponent } from './main-layout';

const MUNICIPALITY = 'Municipalidad de Prueba';
const RUC = '20111111111';

@Component({ template: '' })
class EmptyPage {}

function buildToken(claims: Record<string, unknown>): string {
  const body = btoa(JSON.stringify({ exp: Math.floor(Date.now() / 1000) + 3600, ...claims }));
  return `e30.${body.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}.x`;
}

describe('Panel lateral: cuenta de la sesión', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      imports: [MainLayoutComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: '**', component: EmptyPage }]),
        {
          provide: NotificationStoreService,
          useValue: {
            start: () => undefined,
            stop: () => undefined,
            notifications: signal([]),
            unreadCount: signal(0),
            entityChatUnreadCount: signal(0),
            activeToast: signal(null)
          }
        }
      ]
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => localStorage.clear());

  /** Keycloak guarda la razón social como nombre y el tipo como apellido (vg-ms-auth). */
  function signIn(kind: 'municipalidad' | 'entidad', isOwner = kind === 'municipalidad') {
    const isMunicipality = kind === 'municipalidad';
    const name = isMunicipality ? MUNICIPALITY : 'Comisaria Central';
    const type = isMunicipality ? 'MUNICIPALIDAD' : 'POLICIA';
    const roles = [isMunicipality ? ROLES.MUNICIPALIDAD_ADMIN : ROLES.ENTIDAD_ADMIN];
    TestBed.inject(AuthService).loginWithRuc({ ruc: RUC, password: 'x' }, kind).subscribe();
    http
      .expectOne((request) => request.method === 'POST')
      .flush({
        token: buildToken({
          roles,
          mid: 'm1',
          given_name: name,
          family_name: type,
          ...(isOwner ? { titular: true } : {})
        }),
        roles,
        entityId: isMunicipality ? null : 'e1',
        ruc: RUC,
        businessName: name,
        entityType: type,
        municipalityId: 'm1'
      });
  }

  async function setup() {
    const fixture = TestBed.createComponent(MainLayoutComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    http
      .match((request) => request.url.includes('/public/m1'))
      .forEach((request) => request.flush({ id: 'm1', businessName: MUNICIPALITY, logoUrl: null }));
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const trigger = root.querySelector<HTMLButtonElement>('[aria-controls="civic-account-menu"]')!;
    const menu = () => root.querySelector<HTMLElement>('#civic-account-menu');
    const click = (element: HTMLElement) => {
      element.click();
      fixture.detectChanges();
    };
    const option = (text: string) =>
      Array.from(menu()?.querySelectorAll('button') ?? []).find((button) =>
        button.textContent?.includes(text)
      );
    return { fixture, root, trigger, menu, click, option };
  }

  it('la titular ve el nombre de su municipalidad una sola vez', async () => {
    signIn('municipalidad');
    const { root, trigger } = await setup();

    const sidebar = root.querySelector('#civic-sidebar')!.textContent!;
    expect(sidebar.match(/municipalidad/gi)?.length).toBe(1);
    expect(sidebar).toContain(MUNICIPALITY);
    expect(trigger.textContent).toContain('Cuenta institucional');
    expect(trigger.textContent).toContain(`RUC ${RUC}`);
  });

  it('una entidad ve su razón social sin el tipo repetido', async () => {
    signIn('entidad');
    const { root } = await setup();
    expect(TestBed.inject(AuthService).getDisplayName()).toBe('Comisaria Central');
    expect(root.querySelector('.civic-sidebar__user-name')?.textContent?.trim()).toBe(
      'Comisaria Central'
    );
  });

  it('el menú se abre y Escape lo cierra y devuelve el foco', async () => {
    signIn('municipalidad');
    const { fixture, trigger, menu, click } = await setup();
    expect(menu()).toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');

    click(trigger);
    expect(menu()).not.toBeNull();
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    menu()!.querySelector('button')!.focus();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('el menú se cierra al hacer clic fuera o al salir con Tab', async () => {
    signIn('municipalidad');
    const { fixture, root, trigger, menu, click } = await setup();
    const outside = root.querySelector<HTMLElement>('#main-content')!;

    click(trigger);
    click(outside);
    expect(menu()).toBeNull();

    click(trigger);
    trigger.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: outside }));
    fixture.detectChanges();
    expect(menu()).toBeNull();
  });

  it('"Cambiar contraseña" cierra el menú y abre el diálogo', async () => {
    signIn('municipalidad');
    const { root, trigger, menu, click, option } = await setup();
    click(trigger);
    click(option('Cambiar contraseña')!);

    expect(menu()).toBeNull();
    expect(root.querySelector('app-change-password')).not.toBeNull();
  });

  it('sin ser titular, el menú solo permite cerrar sesión', async () => {
    signIn('municipalidad', false);
    const { trigger, click, option } = await setup();
    click(trigger);

    expect(option('Cambiar contraseña')).toBeUndefined();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    click(option('Cerrar sesión')!);
    expect(TestBed.inject(AuthService).session()).toBeNull();
    expect(navigate).toHaveBeenCalledWith(['/login']);
  });

  it('el título de la página usa el nombre del menú que ve cada rol', async () => {
    signIn('municipalidad');
    await TestBed.inject(Router).navigateByUrl('/municipalidades');
    const { root } = await setup();
    expect(root.querySelector('.civic-topbar__title')?.textContent).toBe('Mi institución');
  });
});
