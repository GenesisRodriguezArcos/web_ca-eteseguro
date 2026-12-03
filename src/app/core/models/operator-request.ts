import { IncidentStatus, EmergencyType, IncidentSeverity } from './incident';

export interface TakeIncidentRequest {
  operatorName?: string;
}

export interface VerifyIncidentRequest {
  newSeverity: IncidentSeverity;
  status: IncidentStatus;
}

// DTO para Caso 1: Transferir (Transfer)
export interface TransferIncidentRequest {
  newEntityId: string;
  reason: string;
}

// DTO para Caso 2: Dividir (Split)
export interface SplitIncidentRequest {
  alertIdsToExtract: string[];
  newType: EmergencyType;
  targetEntityId: string;
}

// DTO para Caso 3: Fusionar (Merge / Duplicado)
export interface MergeIncidentRequest {
  duplicateId: string;
  reason: string;
}

// DTO para la Derivación estándar
export interface DeriveIncidentRequest {
  newEmergencyType: EmergencyType;
  targetEntityId: string;
}

export interface SupportRequest {
  newEntityId: string;
  reason: string;
}
