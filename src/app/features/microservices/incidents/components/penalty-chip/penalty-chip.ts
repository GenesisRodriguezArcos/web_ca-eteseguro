import { Component, computed, input, ChangeDetectionStrategy } from '@angular/core';

import { getPenaltyLevelLabel } from '../../../../../core/models/user';

export type PenaltyChipSize = 'sm' | 'md';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-penalty-chip',
  templateUrl: './penalty-chip.html',
  styleUrl: './penalty-chip.scss'
})
export class PenaltyChipComponent {
  readonly level = input<number>(0);
  readonly label = input<string | null>(null);
  readonly size = input<PenaltyChipSize>('md');

  readonly normalizedLevel = computed(() => {
    const n = Number(this.level());
    if (Number.isNaN(n)) return 0;
    return Math.min(Math.max(n, 0), 3);
  });

  readonly text = computed(() => {
    const custom = this.label()?.trim();
    return custom || getPenaltyLevelLabel(this.normalizedLevel());
  });
}
