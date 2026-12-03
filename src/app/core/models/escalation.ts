import type { EscalationAction } from '../services/incident-escalation';
import type { EntityDetail } from './incident';

export type EscalationMode = EscalationAction;

export interface EscalationHistoryItem {
  type: EscalationMode | 'SISTEMA';
  icon: string;
  title: string;
  detail: string;
  formattedDate: string;
  badgeText: string;
  badgeClass: string;
}

export interface SelectableEntityItem {
  id: string;
  businessName: string;
  entityType: string;
  icon: string;
  colorChip: string;
  activeOperators: number;
  distanceKm: number;
  estimatedMinutes: number;
  isTestEntity: boolean;
  isRecommended: boolean;
  isAlreadyInRoom: boolean;
  hasNoOperators: boolean;
  raw: EntityDetail;
}

export type EntitySortOrder = 'distance' | 'name';

/** Type chip that shows every entity; the other chips match entity types. */
export const ALL_ENTITY_TYPES = 'all';
