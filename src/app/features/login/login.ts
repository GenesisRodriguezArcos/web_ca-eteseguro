import { HttpErrorResponse } from '@angular/common/http';
import {
  afterNextRender,
  Component,
  computed,
  DestroyRef,
  inject,
  OnInit,
  signal,
  ChangeDetectionStrategy
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';

type LoginMode = 'dni' | 'entidad' | 'municipalidad';
type LoginField = 'dni' | 'ruc' | 'password';

const REGEX_DNI = /^\d{8}$/;
const REGEX_RUC = /^[12]\d{10}$/;
const MIN_PASSWORD_LENGTH = 4;
const MAX_PASSWORD_LENGTH = 128;
const DOC_LENGTH: Record<LoginMode, number> = { dni: 8, entidad: 11, municipalidad: 11 };

const LIMA_TIME = new Intl.DateTimeFormat('es-PE', {
  timeZone: 'America/Lima',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false
});

/**
 * Líneas nacionales de emergencia, en el orden de la ilustración del panel
 * (enfermera, bombero, policía, sereno). `img` es cada figura recortada sobre el mismo lienzo;
 * `srcset` ofrece una variante liviana (400 px de alto) para pantallas pequeñas; `w`/`h` son las
 * dimensiones intrínsecas para reservar espacio y evitar saltos de layout.
 * `alto` es su estatura relativa (todas comparten escala), `centro` el eje de su columna
 * (adonde se mueve el foco) y `color` tiñe el panel cuando está activa.
 */
const LINES = [
  {
    number: '106',
    name: 'Salud',
    task: 'SAMU: urgencias médicas y traslados',
    img: 'assets/brand/login-crew-salud.webp',
    srcset: 'assets/brand/login-crew-salud-sm.webp 135w, assets/brand/login-crew-salud.webp 246w',
    w: 246,
    h: 732,
    alto: '89.6%',
    centro: 9.1,
    color: 'oklch(0.56 0.1 175)'
  },
  {
    number: '116',
    name: 'Bomberos',
    task: 'Incendios, rescates y materiales peligrosos',
    img: 'assets/brand/login-crew-bomberos.webp',
    srcset:
      'assets/brand/login-crew-bomberos-sm.webp 171w, assets/brand/login-crew-bomberos.webp 340w',
    w: 340,
    h: 799,
    alto: '97.8%',
    centro: 34,
    color: 'oklch(0.56 0.17 30)'
  },
  {
    number: '105',
    name: 'Policía Nacional',
    task: 'Patrullaje, robos y alteraciones del orden',
    img: 'assets/brand/login-crew-policia.webp',
    srcset:
      'assets/brand/login-crew-policia-sm.webp 160w, assets/brand/login-crew-policia.webp 313w',
    w: 313,
    h: 785,
    alto: '96.1%',
    centro: 61.4,
    color: 'oklch(0.42 0.1 262)'
  },
  // shortcut: sin número de Serenazgo Cañete confirmado; reemplazar '—' cuando se tenga.
  {
    number: '—',
    name: 'Serenazgo',
    task: 'Seguridad ciudadana: patrullaje municipal y vigilancia',
    img: 'assets/brand/login-crew-serenazgo.webp',
    srcset:
      'assets/brand/login-crew-serenazgo-sm.webp 172w, assets/brand/login-crew-serenazgo.webp 330w',
    w: 330,
    h: 770,
    alto: '94.2%',
    centro: 87.7,
    color: 'oklch(0.52 0.13 135)'
  }
] as const;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-login',
  imports: [FormsModule],
  templateUrl: './login.html',
  styleUrl: './login.scss'
})
export class LoginPageComponent implements OnInit {
  private readonly authService = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly mode = signal<LoginMode>('dni');
  readonly isSubmitting = signal(false);
  readonly isPasswordVisible = signal(false);
  get isSending() {
    return this.isSubmitting;
  }
  get shouldShowPassword() {
    return this.isPasswordVisible;
  }
  readonly errorMessage = signal<string | null>(null);

  /** Documento del modo activo (DNI u RUC), solo dígitos. */
  readonly documentNumber = signal('');
  readonly docLength = computed(() => DOC_LENGTH[this.mode()]);

  /** Hora local de Cañete; solo en el navegador. */
  readonly caneteTime = signal<string | null>(null);

  readonly lines = LINES;
  readonly activeLine = signal(0);

  dni = '';
  ruc = '';
  password = '';

  private shouldRotate = false;
  private rotation?: ReturnType<typeof setInterval>;

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      this.updateClock();
      const intervalId = setInterval(() => this.updateClock(), 30_000);
      // Rota la línea activa cada 7 s salvo con movimiento reducido.
      this.shouldRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.restartRotation();
      destroyRef.onDestroy(() => {
        clearInterval(intervalId);
        clearInterval(this.rotation);
      });
    });
  }

  /** Errores por campo. Vacío = válido. */
  errors: Partial<Record<LoginField, string>> = {};
  /** Campos ya "tocados" (blur o submit) para no mostrar errores antes de tiempo. */
  touched: Partial<Record<LoginField, boolean>> = {};

  private returnUrl = '/dashboard';

  ngOnInit(): void {
    const candidate = this.route.snapshot.queryParamMap.get('returnUrl');
    if (candidate && candidate.startsWith('/') && !candidate.startsWith('/login')) {
      this.returnUrl = candidate;
    }
  }

  onSelectMode(mode: LoginMode): void {
    if (this.isSending()) {
      return;
    }
    this.mode.set(mode);
    this.documentNumber.set(mode === 'dni' ? this.dni : this.ruc);
    this.errorMessage.set(null);
    // Limpiamos errores del campo no aplicable y reseteamos su estado tocado.
    this.errors = {};
    this.touched = {};
  }

  onTogglePassword(): void {
    this.shouldShowPassword.update((isCurrent) => !isCurrent);
  }

  /** Deja solo dígitos hasta la longitud del documento y sincroniza el input. */
  onUpdateDocument(input: HTMLInputElement): void {
    const clean = input.value.replace(/\D/g, '').slice(0, DOC_LENGTH[this.mode()]);
    if (input.value !== clean) input.value = clean;
    this.documentNumber.set(clean);
    const field: LoginField = this.mode() === 'dni' ? 'dni' : 'ruc';
    if (field === 'dni') this.dni = clean;
    else this.ruc = clean;
    this.onValidateField(field);
  }

  onLeaveDocument(): void {
    this.onValidateField(this.mode() === 'dni' ? 'dni' : 'ruc');
  }

  /** Selección manual: reinicia el ciclo para que la línea elegida dure 7 s completos. */
  onChooseLine(i: number): void {
    this.activeLine.set(i);
    this.restartRotation();
  }

  private restartRotation(): void {
    clearInterval(this.rotation);
    if (this.shouldRotate) {
      this.rotation = setInterval(
        () => this.activeLine.update((i) => (i + 1) % LINES.length),
        7_000
      );
    }
  }

  private updateClock(): void {
    this.caneteTime.set(LIMA_TIME.format(new Date()));
  }

  /** Devuelve mensaje de error de un campo o '' si es válido. */
  private reviewField(field: LoginField): string {
    switch (field) {
      case 'dni': {
        const value = (this.dni ?? '').trim();
        if (!value) return 'Ingresa tu DNI.';
        if (!/^\d+$/.test(value)) return 'El DNI solo puede contener dígitos.';
        if (value.length !== 8) return 'El DNI debe tener exactamente 8 dígitos.';
        if (!REGEX_DNI.test(value)) return 'DNI inválido.';
        return '';
      }
      case 'ruc': {
        const value = (this.ruc ?? '').trim();
        if (!value) return 'Ingresa el RUC de la entidad.';
        if (!/^\d+$/.test(value)) return 'El RUC solo puede contener dígitos.';
        if (value.length !== 11) return 'El RUC debe tener exactamente 11 dígitos.';
        if (!REGEX_RUC.test(value)) return 'El RUC peruano debe iniciar con 1 o 2.';
        return '';
      }
      case 'password': {
        const value = this.password ?? '';
        if (!value) return 'Ingresa tu contraseña.';
        if (value.length < MIN_PASSWORD_LENGTH)
          return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
        if (value.length > MAX_PASSWORD_LENGTH)
          return `La contraseña es demasiado larga (máx ${MAX_PASSWORD_LENGTH}).`;
        return '';
      }
    }
  }

  onValidateField(field: LoginField): void {
    this.touched[field] = true;
    const message = this.reviewField(field);
    if (message) this.errors[field] = message;
    else delete this.errors[field];
  }

  /** Solo muestra error si el campo ya fue tocado (mejor UX). */
  hasError(field: LoginField): boolean {
    return !!this.touched[field] && !!this.errors[field];
  }

  /** Estado global del formulario, sin requerir "tocar" cada campo. */
  get isFormValid(): boolean {
    const relevantFields: LoginField[] =
      this.mode() === 'dni' ? ['dni', 'password'] : ['ruc', 'password'];
    return relevantFields.every((c) => !this.reviewField(c));
  }

  onSend(): void {
    if (this.isSending()) {
      return;
    }

    const relevantFields: LoginField[] =
      this.mode() === 'dni' ? ['dni', 'password'] : ['ruc', 'password'];
    relevantFields.forEach((c) => this.onValidateField(c));

    // El error ya se muestra bajo el campo; el banner queda para errores del servidor.
    const firstError = relevantFields.find((c) => this.errors[c]);
    if (firstError) {
      this.errorMessage.set(null);
      const id = firstError === 'password' ? 'login-password' : 'login-documento';
      document.getElementById(id)?.focus();
      return;
    }

    this.errorMessage.set(null);
    this.isSending.set(true);

    // SUPER_ADMIN usa contexto APP; personal de entidad PANEL_ENTIDAD; personal municipal PANEL_MUNICIPALIDAD.
    // AuthService hace fallback automático si el contexto no coincide con el rol.
    const mode = this.mode();
    const observable =
      mode === 'dni'
        ? this.authService.loginWithDni({
            dni: this.dni.trim(),
            password: this.password,
            context: 'APP'
          })
        : this.authService.loginWithRuc(
            {
              ruc: this.ruc.trim(),
              password: this.password
            },
            mode
          );

    observable.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.isSending.set(false);
        this.router.navigateByUrl(this.returnUrl);
      },
      error: (err: unknown) => {
        this.isSending.set(false);
        this.errorMessage.set(this.extractErrorMessage(err));
      }
    });
  }

  private extractErrorMessage(err: unknown): string {
    if (err instanceof HttpErrorResponse) {
      if (err.status === 0) {
        return 'No se pudo conectar con el servidor. Verifica que el API Gateway esté activo en :9000.';
      }

      const payload = err.error;
      if (payload && typeof payload === 'object') {
        const data = payload as Record<string, unknown>;
        if (typeof data['message'] === 'string') return data['message'];
        if (typeof data['error'] === 'string') return data['error'];
      }

      if (err.status === 401) {
        return 'Credenciales incorrectas. Revisa tus datos e intenta de nuevo.';
      }

      return `Error ${err.status}: no se pudo iniciar sesión.`;
    }

    return 'Ocurrió un error inesperado al iniciar sesión.';
  }
}
