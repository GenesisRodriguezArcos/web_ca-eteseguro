import { Component, input, output, ChangeDetectionStrategy } from '@angular/core';

export interface CascadingOption {
  code: string;
  name: string;
}

export interface CascadingLevel {
  label: string;
  digits: number;
  value: string;
  isFixed: boolean;
  options: readonly CascadingOption[];
}

export interface CascadingSelectionEvent {
  digits: number;
  code: string;
}

/**
 * Selectores en cascada (padre → hijo) a partir de niveles ya calculados por quien lo usa.
 * Qué opciones hay y qué nivel queda fijo lo decide el servicio de dominio, no este componente.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-cascading-select',
  template: `
    <div class="cascading-select">
      @for (level of levels(); track level.label) {
        <label class="cascading-select__field">
          <span>{{ level.label }}</span>
          <select
            [class]="selectClass()"
            [value]="level.value"
            [disabled]="isDisabled() || level.isFixed || !level.options.length"
            (change)="onSelectLevel(level.digits, $any($event.target).value)"
            [attr.aria-invalid]="isInvalid()"
          >
            <option value="">{{ level.options.length ? 'Seleccionar' : '—' }}</option>
            @for (option of level.options; track option.code) {
              <option [value]="option.code" [selected]="option.code === level.value">
                {{ option.name }}
              </option>
            }
          </select>
        </label>
      }
    </div>
  `,
  styles: [
    `
      .cascading-select {
        display: grid;
        gap: 0.75rem;
        grid-template-columns: repeat(auto-fit, minmax(10rem, 1fr));
      }
      .cascading-select__field {
        display: flex;
        flex-direction: column;
        gap: 0.25rem;
        font-size: 0.8rem;
        font-weight: 600;
      }
    `
  ]
})
export class CascadingSelectComponent {
  readonly levels = input<readonly CascadingLevel[]>([]);
  readonly isDisabled = input(false);
  readonly isInvalid = input(false);
  readonly selectClass = input('');
  readonly levelChange = output<CascadingSelectionEvent>();

  onSelectLevel(digits: number, code: string): void {
    this.levelChange.emit({ digits, code });
  }
}
