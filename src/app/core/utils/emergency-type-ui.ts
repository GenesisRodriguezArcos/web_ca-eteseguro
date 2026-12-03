import { EmergencyType } from '../models/incident';

const LABELS: Record<EmergencyType, string> = {
  ACCIDENTE_TRANSITO: 'Accidente de tránsito',
  INCENDIO: 'Incendio',
  SALUD: 'Salud',
  EMERGENCIA_MEDICA: 'Emergencia médica',
  ROBO: 'Robo',
  VIOLENCIA: 'Violencia',
  SEGURIDAD: 'Seguridad',
  DESASTRE_NATURAL: 'Desastre natural',
  EXPLOSION: 'Explosión',
  OTRO: 'Otro'
};

export function getEmergencyTypeLabel(type: EmergencyType): string {
  return LABELS[type] ?? type;
}

const ICONS_EMOJI: Record<EmergencyType, string> = {
  ACCIDENTE_TRANSITO: '🚗',
  INCENDIO: '🔥',
  SALUD: '⚕️',
  EMERGENCIA_MEDICA: '🚑',
  ROBO: '🔒',
  VIOLENCIA: '⚠️',
  SEGURIDAD: '👮',
  DESASTRE_NATURAL: '🌊',
  EXPLOSION: '💥',
  OTRO: '📋'
};

const ICONS_MATERIAL: Record<EmergencyType, string> = {
  ACCIDENTE_TRANSITO: 'car_crash',
  INCENDIO: 'local_fire_department',
  SALUD: 'medical_services',
  EMERGENCIA_MEDICA: 'emergency',
  ROBO: 'lock',
  VIOLENCIA: 'warning',
  SEGURIDAD: 'shield',
  DESASTRE_NATURAL: 'flood',
  EXPLOSION: 'explosion',
  OTRO: 'emergency'
};

export function getEmergencyTypeIcon(type: EmergencyType): string {
  return ICONS_EMOJI[type] ?? '⚠️';
}

export function getIconMaterialTypeEmergency(type: EmergencyType): string {
  return ICONS_MATERIAL[type] ?? 'warning';
}

export function getEmergencyTypeClassName(type: EmergencyType): string {
  switch (type) {
    case 'INCENDIO':
    case 'EXPLOSION':
      return 'civic-type-icon--fire';
    case 'EMERGENCIA_MEDICA':
    case 'SALUD':
      return 'civic-type-icon--health';
    case 'ROBO':
    case 'VIOLENCIA':
    case 'SEGURIDAD':
      return 'civic-type-icon--security';
    case 'DESASTRE_NATURAL':
      return 'civic-type-icon--nature';
    case 'ACCIDENTE_TRANSITO':
      return 'civic-type-icon--transit';
    default:
      return 'civic-type-icon--other';
  }
}
