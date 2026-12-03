import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { API_PATHS, buildApiUrl } from '../../../core/config/api-config';
import { ChangePasswordComponent } from './change-password';

const URL = buildApiUrl(`${API_PATHS.authCredentials}/me`);
const CURRENT = 'Temporal12345';
const CHOSEN = 'ClavePropia2026';

describe('Cambio de contraseña de la cuenta titular', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [ChangePasswordComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function setup() {
    const fixture = TestBed.createComponent(ChangePasswordComponent);
    const events: string[] = [];
    fixture.componentInstance.dialogClose.subscribe(() => events.push('closed'));
    fixture.componentInstance.passwordChanged.subscribe(() => events.push('changed'));
    fixture.detectChanges();
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;

    const type = async (current: string, next: string, confirmation: string) => {
      const values: Record<string, string> = {
        'password-current': current,
        'password-new': next,
        'password-confirmation': confirmation
      };
      for (const [id, value] of Object.entries(values)) {
        const input = root.querySelector<HTMLInputElement>('#' + id)!;
        input.value = value;
        input.dispatchEvent(new Event('input'));
      }
      fixture.detectChanges();
      await fixture.whenStable();
    };

    const submit = async (current: string, next: string, confirmation: string) => {
      await type(current, next, confirmation);
      root.querySelector('form')!.dispatchEvent(new Event('submit'));
      fixture.detectChanges();
      await fixture.whenStable();
    };
    return { fixture, root, events, type, submit };
  }

  const invalidCases: [string, string, string, string, string][] = [
    ['sin la actual', '', CHOSEN, CHOSEN, 'password-current'],
    ['nueva demasiado corta', CURRENT, 'Corta123456', 'Corta123456', 'password-new'],
    ['nueva igual a la actual', CURRENT, CURRENT, CURRENT, 'password-new'],
    ['confirmación distinta', CURRENT, CHOSEN, 'OtraClave2026', 'password-confirmation']
  ];
  for (const [name, current, next, confirmation, field] of invalidCases) {
    it(`${name}: marca el campo y no llama al servidor`, async () => {
      const { root, submit } = await setup();
      await submit(current, next, confirmation);

      http.expectNone(URL);
      const input = root.querySelector(`#${field}`)!;
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(root.querySelector('#' + input.getAttribute('aria-describedby'))).not.toBeNull();
    });
  }

  it('envía solo las contraseñas y, al cerrar, avisa que hay que volver a ingresar', async () => {
    const { fixture, root, events, submit } = await setup();
    await submit(CURRENT, CHOSEN, CHOSEN);

    const request = http.expectOne(URL);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({ currentPassword: CURRENT, newPassword: CHOSEN });
    request.flush(null, { status: 204, statusText: 'No Content' });
    fixture.detectChanges();

    expect(root.querySelector('[role="status"]')?.textContent).toContain('actualizada');
    expect(root.querySelector('form')).toBeNull();
    fixture.componentInstance.onClose();
    expect(events).toEqual(['changed']);
  });

  it('si la contraseña actual es incorrecta, muestra el mensaje y mantiene el formulario', async () => {
    const { fixture, root, events, submit } = await setup();
    await submit('Equivocada123', CHOSEN, CHOSEN);
    http
      .expectOne(URL)
      .flush(
        { message: 'La contraseña actual no es correcta' },
        { status: 400, statusText: 'Bad Request' }
      );
    fixture.detectChanges();

    expect(root.querySelector('[role="alert"]')?.textContent).toContain(
      'La contraseña actual no es correcta'
    );
    fixture.componentInstance.onClose();
    expect(events).toEqual(['closed']);
  });

  it('no se puede cerrar mientras se guarda', async () => {
    const { fixture, events, submit } = await setup();
    await submit(CURRENT, CHOSEN, CHOSEN);
    fixture.componentInstance.onClose();
    expect(events).toEqual([]);
    http.expectOne(URL).flush(null);
  });

  it('muestra y oculta cada contraseña por separado, sin enviar el formulario', async () => {
    const { fixture, root } = await setup();
    const typeOf = (id: string) => root.querySelector<HTMLInputElement>('#' + id)!.type;
    const toggle = root.querySelector<HTMLButtonElement>('[aria-controls="password-new"]')!;
    expect(toggle.getAttribute('aria-label')).toBe('Mostrar: Nueva contraseña');

    toggle.click();
    fixture.detectChanges();
    expect(typeOf('password-new')).toBe('text');
    expect(typeOf('password-current')).toBe('password');
    expect(toggle.getAttribute('aria-label')).toBe('Ocultar: Nueva contraseña');
    expect(root.querySelector('[aria-invalid="true"]')).toBeNull();

    toggle.click();
    fixture.detectChanges();
    expect(typeOf('password-new')).toBe('password');
  });

  const ruleCases: [string, string, string, string, boolean[]][] = [
    ['todo vacío', '', '', '', [false, false, false]],
    ['nueva corta que coincide', CURRENT, 'Corta', 'Corta', [false, true, true]],
    ['nueva igual a la actual', CURRENT, CURRENT, '', [true, false, false]],
    ['sin la actual', '', CHOSEN, CHOSEN, [true, false, true]],
    ['solo espacios', CURRENT, ' '.repeat(12), '', [false, true, false]],
    ['todo correcto', CURRENT, CHOSEN, CHOSEN, [true, true, true]]
  ];
  for (const [name, current, next, confirmation, expected] of ruleCases) {
    it(`requisitos mientras se escribe, ${name}`, async () => {
      const { root, type } = await setup();
      await type(current, next, confirmation);

      const rules = Array.from(root.querySelectorAll('#password-rules li'));
      expect(rules.map((rule) => rule.textContent?.includes('Cumplido'))).toEqual(expected);
    });
  }
});
