import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { DialogDirective } from '../../../../../shared/directives/dialog-directive';

export interface IncidentNotificationItem {
  id?: string | number;
  gravedad?: string;
  hora?: string | Date;
  titulo?: string;
  mensaje?: string;
  codigo?: string;
  alertasCount?: number;
  isRead?: boolean;
  [key: string]: unknown;
}

@Component({
  selector: 'app-incident-history',
  imports: [DialogDirective, CommonModule],
  templateUrl: './incident-history.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IncidentHistoryComponent {
  readonly isOpen = input<boolean>(false);
  readonly notifications = input<IncidentNotificationItem[]>([]);
  readonly closed = output<void>();

  onClose(): void {
    this.closed.emit();
  }
}
