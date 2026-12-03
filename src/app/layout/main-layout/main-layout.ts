import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { MainLayoutShellComponent } from '../../features/layout/main-layout-shell/main-layout-shell';

/**
 * Routing frame only (STD-028, STD-029): its template is just the router outlet inside the shell.
 * The visual layout lives in `features/layout/main-layout-shell/` (STD-123).
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-main-layout',
  imports: [RouterOutlet, MainLayoutShellComponent],
  host: { class: 'block min-h-dvh' },
  template: '<app-main-layout-shell><router-outlet /></app-main-layout-shell>'
})
export class MainLayoutComponent {}
