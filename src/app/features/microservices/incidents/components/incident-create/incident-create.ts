import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { OsmMapComponent, GeoPoint } from '../../../../../shared/components/osm-map/osm-map';
import { EmergencyType } from '../../../../../core/models/incident';
import { DialogDirective } from '../../../../../shared/directives/dialog-directive';

export interface CreateIncidentPayload {
  severity: string;
  location: { lat: number; lng: number };
  emergencyType?: EmergencyType;
  description?: string;
}

export interface CreateIncidentFormState {
  hasTriedSubmit: boolean;
  severityLevel: string;
  emergencyType: EmergencyType;
  description: string;
  mapCenter: GeoPoint;
  selectedLocation: { lat: number | null; lng: number | null };
}

export const INITIAL_CREATE_INCIDENT_FORM_STATE: CreateIncidentFormState = {
  hasTriedSubmit: false,
  severityLevel: 'ALTA',
  emergencyType: 'SEGURIDAD',
  description: '',
  mapCenter: { lat: -13.0829, lng: -76.3706 },
  selectedLocation: { lat: null, lng: null }
};

const SEVERITY_OPTIONS = [
  { v: 'ALTA', label: 'Alta', cls: 'border-red-400 bg-red-50 text-red-700', dot: 'bg-red-500' },
  {
    v: 'MEDIA',
    label: 'Media',
    cls: 'border-orange-400 bg-orange-50 text-orange-700',
    dot: 'bg-orange-500'
  },
  {
    v: 'BAJA',
    label: 'Baja',
    cls: 'border-emerald-400 bg-emerald-50 text-emerald-700',
    dot: 'bg-emerald-500'
  }
] as const;

const EMERGENCY_TYPE_OPTIONS: readonly { v: EmergencyType; label: string; icon: string }[] = [
  { v: 'SEGURIDAD', label: 'Seguridad', icon: 'shield' },
  { v: 'ROBO', label: 'Robo', icon: 'lock' },
  { v: 'ACCIDENTE_TRANSITO', label: 'Accidente de Tránsito', icon: 'car_crash' },
  { v: 'INCENDIO', label: 'Incendio', icon: 'local_fire_department' },
  { v: 'EMERGENCIA_MEDICA', label: 'Emergencia Médica', icon: 'medical_services' },
  { v: 'SALUD', label: 'Salud', icon: 'health_and_safety' },
  { v: 'VIOLENCIA', label: 'Violencia', icon: 'warning' },
  { v: 'DESASTRE_NATURAL', label: 'Desastre Natural', icon: 'flood' },
  { v: 'EXPLOSION', label: 'Explosión', icon: 'bomb' },
  { v: 'OTRO', label: 'Otro', icon: 'more_horiz' }
];

/**
 * Componente presentacional puro para el modal de creación manual de incidencias (STD-053, STD-054).
 * No mantiene estado mutable propio ni inyecta servicios globales.
 */
@Component({
  selector: 'app-incident-create',
  imports: [DialogDirective, CommonModule, FormsModule, OsmMapComponent],
  templateUrl: './incident-create.html',
  changeDetection: ChangeDetectionStrategy.OnPush
})
export class IncidentCreateComponent {
  readonly isOpen = input<boolean>(false);
  readonly isSaving = input<boolean>(false);
  readonly formState = input<CreateIncidentFormState>(INITIAL_CREATE_INCIDENT_FORM_STATE);

  readonly closed = output<void>();
  readonly formStateChange = output<CreateIncidentFormState>();
  readonly incidentCreated = output<CreateIncidentPayload>();

  readonly severities = SEVERITY_OPTIONS;
  readonly emergencyTypes = EMERGENCY_TYPE_OPTIONS;

  onSelectEmergencyType(emergencyType: EmergencyType): void {
    this.formStateChange.emit({ ...this.formState(), emergencyType });
  }

  onSelectSeverity(severityLevel: string): void {
    this.formStateChange.emit({ ...this.formState(), severityLevel });
  }

  onDescriptionChange(description: string): void {
    this.formStateChange.emit({ ...this.formState(), description });
  }

  onMapClick(point: GeoPoint): void {
    this.formStateChange.emit({
      ...this.formState(),
      selectedLocation: { ...point },
      mapCenter: { ...point }
    });
  }

  onConfirm(): void {
    const state = this.formState();
    this.formStateChange.emit({ ...state, hasTriedSubmit: true });
    if (!state.selectedLocation.lat || !state.selectedLocation.lng) return;
    this.incidentCreated.emit({
      severity: state.severityLevel,
      location: { lat: state.selectedLocation.lat, lng: state.selectedLocation.lng },
      emergencyType: state.emergencyType,
      description: state.description?.trim() || undefined
    });
  }

  onClose(): void {
    this.closed.emit();
  }
}
