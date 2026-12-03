import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  EmergencyType,
  IncidentSeverity,
  IncidentStatus,
  IncidentWithEntities
} from '../../../../../core/models/incident';
import { getIconMaterialTypeEmergency } from '../../../../../core/utils/emergency-type-ui';
import { KeyClickDirective } from '../../../../../shared/directives/key-click-directive';

export type IncidentFilterStatus = IncidentStatus | 'TODOS';
export type IncidentFilterType = EmergencyType | 'TODOS';
export type IncidentFilterSeverity = IncidentSeverity | 'TODOS';
export type IncidentTab = 'PENDIENTES' | 'MIS_INCIDENTES' | 'HISTORIAL';

/** Componente presentacional puro del listado de incidentes (STD-053 / STD-054). */
@Component({
  selector: 'app-incident-list',
  imports: [KeyClickDirective, CommonModule, FormsModule],
  templateUrl: './incident-list.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IncidentListComponent {
  readonly isAdmin = input<boolean>(false);
  readonly currentEntityType = input<string | null>(null);
  readonly emergencyTypes = input<readonly { value: EmergencyType; label: string }[]>([]);
  readonly incidentStatuses = input<readonly { value: IncidentFilterStatus; label: string }[]>([]);
  readonly entityTypes = input<readonly { value: string; label: string }[]>([]);
  readonly severities = input<readonly { value: IncidentFilterSeverity; label: string }[]>([]);
  readonly incidents = input<IncidentWithEntities[]>([]);
  readonly filteredIncidents = input<IncidentWithEntities[]>([]);
  readonly activeTab = input<IncidentTab>('PENDIENTES');
  readonly typeFilter = input<IncidentFilterType>('TODOS');
  readonly statusFilter = input<IncidentFilterStatus>('TODOS');
  readonly entityTypeFilter = input<string>('TODOS');
  readonly severityFilter = input<IncidentFilterSeverity>('TODOS');
  readonly searchTerm = input<string>('');
  readonly pendingCount = input<number>(0);
  readonly myIncidentsCount = input<number>(0);
  readonly historyCount = input<number>(0);
  readonly isLoading = input<boolean>(false);
  readonly hasLoadingError = input<boolean>(false);
  readonly notificationsCount = input<number>(0);

  readonly refresh = output<void>();
  readonly detailSelected = output<IncidentWithEntities>();
  readonly createIncident = output<void>();
  readonly openNotifications = output<void>();
  readonly tabChanged = output<IncidentTab>();
  readonly searchTermChanged = output<string>();
  readonly typeFilterChanged = output<IncidentFilterType>();
  readonly entityTypeFilterChanged = output<string>();
  readonly statusFilterChanged = output<IncidentFilterStatus>();
  readonly severityFilterChanged = output<IncidentFilterSeverity>();
  readonly filtersCleared = output<void>();

  onChangeTab(tab: IncidentTab): void {
    if (this.activeTab() === tab) return;
    this.tabChanged.emit(tab);
  }

  onSearchTermChange(value: string): void {
    this.searchTermChanged.emit(value);
  }

  onTypeFilterChange(value: IncidentFilterType): void {
    this.typeFilterChanged.emit(value);
  }

  onEntityTypeFilterChange(value: string): void {
    this.entityTypeFilterChanged.emit(value);
  }

  onStatusFilterChange(value: IncidentFilterStatus): void {
    this.statusFilterChanged.emit(value);
  }

  onSeverityFilterChange(value: IncidentFilterSeverity): void {
    this.severityFilterChanged.emit(value);
  }

  onLoadData(): void {
    this.refresh.emit();
  }

  onClearFilters(): void {
    this.filtersCleared.emit();
  }

  onOpenDetail(incident: IncidentWithEntities): void {
    this.detailSelected.emit(incident);
  }

  getEmergencyIcon(type: EmergencyType): string {
    return getIconMaterialTypeEmergency(type);
  }

  trackByIncidentId(index: number, inc: IncidentWithEntities): string {
    return inc?.id || String(index);
  }

  trackByValue(index: number, item: { value: string } | null | undefined): string {
    return item?.value || String(index);
  }

  onOpenNotifications(): void {
    this.openNotifications.emit();
  }

  onCreateIncident(): void {
    this.createIncident.emit();
  }
}
