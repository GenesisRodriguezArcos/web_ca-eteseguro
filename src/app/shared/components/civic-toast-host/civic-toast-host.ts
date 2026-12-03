import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';

import { CivicToast } from '../../services/civic-toast.service';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-civic-toast-host',
  imports: [],
  template: `
    @if (toast(); as t) {
      <div
        class="civic-toast"
        [class.civic-toast--success]="t.type === 'success'"
        [class.civic-toast--error]="t.type === 'error'"
        [class.civic-toast--info]="t.type === 'info'"
        role="status"
        aria-live="polite"
      >
        @if (t.type === 'success') {
          <svg
            class="civic-toast__icon"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M9 12.75 11.25 15 15 9.75M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
            />
          </svg>
        } @else if (t.type === 'error') {
          <svg
            class="civic-toast__icon"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="M12 9v3.75m9-.75a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9 3.75h.008v.008H12v-.008Z"
            />
          </svg>
        } @else {
          <svg
            class="civic-toast__icon"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path
              stroke-linecap="round"
              stroke-linejoin="round"
              d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z"
            />
          </svg>
        }
        <span>{{ t.message }}</span>
        <button
          type="button"
          class="civic-toast__close"
          (click)="onDismissToast()"
          aria-label="Cerrar aviso"
        >
          <svg
            class="civic-toast__close-icon"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path stroke-linecap="round" stroke-linejoin="round" d="M6 18 18 6M6 6l12 12" />
          </svg>
        </button>
      </div>
    }
  `
})
export class CivicToastHostComponent {
  readonly toast = input<CivicToast | null>(null);
  readonly dismiss = output<void>();

  onDismissToast(): void {
    this.dismiss.emit();
  }
}
