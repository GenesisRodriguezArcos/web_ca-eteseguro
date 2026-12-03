import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  output,
  signal,
  WritableSignal
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';

import { AuthService } from '../../../core/auth/auth.service';
import { DialogDirective } from '../../../shared/directives/dialog-directive';

/** Mismos límites que vg-ms-auth (ChangePasswordRequest). */
const MIN_LENGTH = 12;
const MAX_LENGTH = 128;

type PasswordField = 'current' | 'new' | 'confirmation';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-change-password',
  imports: [DialogDirective, FormsModule],
  templateUrl: './change-password.html',
  styleUrl: './change-password.scss'
})
export class ChangePasswordComponent {
  private readonly auth = inject(AuthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly dialogClose = output<void>();
  /** Se cerró el diálogo después del cambio: hay que volver a iniciar sesión. */
  readonly passwordChanged = output<void>();

  readonly currentPassword = signal('');
  readonly newPassword = signal('');
  readonly confirmation = signal('');
  readonly isSubmitted = signal(false);
  readonly isSaving = signal(false);
  readonly isChanged = signal(false);
  readonly errorMessage = signal<string | null>(null);

  readonly fields = [
    {
      key: 'current',
      label: 'Contraseña actual',
      autocomplete: 'current-password',
      value: this.currentPassword,
      isVisible: signal(false)
    },
    {
      key: 'new',
      label: 'Nueva contraseña',
      autocomplete: 'new-password',
      value: this.newPassword,
      isVisible: signal(false)
    },
    {
      key: 'confirmation',
      label: 'Confirma la nueva contraseña',
      autocomplete: 'new-password',
      value: this.confirmation,
      isVisible: signal(false)
    }
  ] as const;

  /** Requisitos que se marcan mientras se escribe. */
  readonly rules = computed(() => {
    const next = this.newPassword();
    const current = this.currentPassword();
    return [
      { label: `Entre ${MIN_LENGTH} y ${MAX_LENGTH} caracteres`, isMet: this.hasValidLength(next) },
      { label: 'Distinta de la actual', isMet: !!next && !!current && next !== current },
      { label: 'La confirmación coincide', isMet: !!next && this.confirmation() === next }
    ];
  });

  /** Errores por campo; no se muestran antes del primer envío. */
  readonly errors = computed<Partial<Record<PasswordField, string>>>(() =>
    this.isSubmitted() ? this.review() : {}
  );

  onSubmit(): void {
    if (this.isSaving()) return;
    this.isSubmitted.set(true);
    this.errorMessage.set(null);
    if (Object.keys(this.errors()).length > 0) return;

    this.isSaving.set(true);
    this.auth
      .changePassword(this.currentPassword(), this.newPassword())
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.isSaving.set(false);
          this.isChanged.set(true);
        },
        error: (err: unknown) => {
          this.isSaving.set(false);
          this.errorMessage.set(this.extractErrorMessage(err));
        }
      });
  }

  onClose(): void {
    if (this.isSaving()) return;
    if (this.isChanged()) this.passwordChanged.emit();
    else this.dialogClose.emit();
  }

  private review(): Partial<Record<PasswordField, string>> {
    const errors: Partial<Record<PasswordField, string>> = {};
    const next = this.newPassword();
    if (!this.currentPassword().trim()) errors.current = 'Ingresa tu contraseña actual.';
    if (!this.hasValidLength(next)) {
      errors.new = `Usa entre ${MIN_LENGTH} y ${MAX_LENGTH} caracteres.`;
    } else if (next === this.currentPassword()) {
      errors.new = 'La nueva contraseña debe ser distinta de la actual.';
    }
    if (this.confirmation() !== next) errors.confirmation = 'Las contraseñas no coinciden.';
    return errors;
  }

  private hasValidLength(password: string): boolean {
    return !!password.trim() && password.length >= MIN_LENGTH && password.length <= MAX_LENGTH;
  }

  private extractErrorMessage(err: unknown): string {
    const message = err instanceof HttpErrorResponse ? err.error?.message : null;
    return typeof message === 'string'
      ? message
      : 'No se pudo cambiar la contraseña. Inténtalo de nuevo.';
  }

  onTogglePasswordVisibility(isVisible: WritableSignal<boolean>): void {
    isVisible.set(!isVisible());
  }
}
