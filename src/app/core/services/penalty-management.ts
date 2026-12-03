import { Injectable, inject } from '@angular/core';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map, switchMap, timeout } from 'rxjs/operators';

import { IncidentWithEntities, LinkedAlertDTO } from '../models/incident';
import {
  AdminUser,
  ApplyPenaltyRequest,
  PenaltyHistoryEntry,
  PenaltyResponse,
  getPenaltyLevelLabel
} from '../models/user';
import { IncidentService } from './incident';
import { PenaltyPolicyService } from './penalty-policy';
import { UserAdminService } from './user-admin';

export interface PenaltyLadderLevel {
  code: number;
  title: string;
  description: string;
  consequence: string;
}

export const PENALTY_LADDER: readonly PenaltyLadderLevel[] = [
  {
    code: 1,
    title: 'Aviso',
    description: 'Primera falta',
    consequence: 'Conserva acceso a la app'
  },
  {
    code: 2,
    title: 'Bloqueo temporal',
    description: 'Segunda falta',
    consequence: 'Sin acceso hasta vencimiento'
  },
  {
    code: 3,
    title: 'Bloqueo permanente',
    description: 'Tercera falta',
    consequence: 'Acceso revocado'
  }
];

export type PenaltyLevelFilter = 'TODOS' | '0' | '1' | '2' | '3';
export type PenaltyActionFilter = 'TODOS' | 'APLICAR' | 'LEVANTAR' | 'ACTUALIZAR';

export interface PenaltyHistoryDayGroup {
  key: string;
  label: string;
  entries: PenaltyHistoryEntry[];
}

export interface PenaltyBoardFilters {
  query: string;
  level: PenaltyLevelFilter;
  action: PenaltyActionFilter;
}

export interface PenaltyBoard {
  activePenalties: AdminUser[];
  filteredActivePenalties: AdminUser[];
  /** Active penalties grouped by ladder step, most severe first. */
  activeGroups: { level: PenaltyLadderLevel; users: AdminUser[] }[];
  /** Latest movements per citizen, newest first. */
  historyByUser: Record<string, PenaltyHistoryEntry[]>;
  filteredHistory: PenaltyHistoryEntry[];
}

export interface PenaltySnapshot {
  users: AdminUser[];
  history: PenaltyHistoryEntry[];
  userHistory?: PenaltyHistoryEntry[];
  penalties: Map<string, PenaltyResponse>;
}

export function isCitizen(u: AdminUser): boolean {
  return !u.entidadId;
}

export function getPenaltyLevel(
  u: AdminUser,
  penaltiesByUser: Record<string, PenaltyResponse>
): number {
  return penaltiesByUser[u.id]?.nivelCastigo ?? 0;
}

export function matchesCitizenSearch(u: AdminUser, query: string, level: number): boolean {
  return (
    u.dni.includes(query) ||
    u.nombres.toLowerCase().includes(query) ||
    u.apellidos.toLowerCase().includes(query) ||
    (u.email ?? '').toLowerCase().includes(query) ||
    (u.telefono ?? '').includes(query) ||
    getPenaltyLevelLabel(level).toLowerCase().includes(query)
  );
}

export function filterCitizens(
  users: AdminUser[],
  query: string,
  penaltiesByUser: Record<string, PenaltyResponse>
): AdminUser[] {
  const q = query.trim().toLowerCase();
  const citizens = users.filter(isCitizen);
  return q
    ? citizens.filter((u) => matchesCitizenSearch(u, q, getPenaltyLevel(u, penaltiesByUser)))
    : citizens;
}

export function buildPenaltyBoard(
  users: AdminUser[],
  history: PenaltyHistoryEntry[],
  penaltiesByUser: Record<string, PenaltyResponse>,
  filters: PenaltyBoardFilters
): PenaltyBoard {
  const q = filters.query.trim().toLowerCase();
  const levelOf = (u: AdminUser) => getPenaltyLevel(u, penaltiesByUser);

  const activePenalties = users.filter((u) => isCitizen(u) && levelOf(u) > 0);
  const filteredActivePenalties = activePenalties.filter((u) => {
    if (q && !matchesCitizenSearch(u, q, levelOf(u))) return false;
    return filters.level === 'TODOS' || levelOf(u) === Number(filters.level);
  });
  const activeGroups = [...PENALTY_LADDER]
    .reverse()
    .map((level) => ({
      level,
      users: filteredActivePenalties.filter((u) => levelOf(u) === level.code)
    }))
    .filter((g) => g.users.length > 0);

  const historyByUser: Record<string, PenaltyHistoryEntry[]> = {};
  for (const h of [...history].sort((a, b) => b.recordedAt.localeCompare(a.recordedAt))) {
    (historyByUser[h.userId] ??= []).push(h);
  }

  const filteredHistory = history.filter((h) => {
    if (filters.action !== 'TODOS' && h.action !== filters.action) return false;
    if (filters.level !== 'TODOS' && h.newLevel !== Number(filters.level)) return false;
    if (!q) return true;
    return (
      h.dni.includes(q) ||
      h.fullName.toLowerCase().includes(q) ||
      (h.reason ?? '').toLowerCase().includes(q) ||
      h.action.toLowerCase().includes(q)
    );
  });

  return { activePenalties, filteredActivePenalties, activeGroups, historyByUser, filteredHistory };
}

export function groupHistoryByDay(
  entries: PenaltyHistoryEntry[],
  today = new Date()
): PenaltyHistoryDayGroup[] {
  const groups = new Map<string, PenaltyHistoryDayGroup>();
  for (const entry of entries) {
    const d = entry.recordedAt ? new Date(entry.recordedAt) : null;
    const key =
      d && !Number.isNaN(d.getTime())
        ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
        : 'sin-fecha';
    let group = groups.get(key);
    if (!group) {
      group = { key, label: getDayGroupLabel(d, today), entries: [] };
      groups.set(key, group);
    }
    group.entries.push(entry);
  }
  return Array.from(groups.values());
}

function getDayGroupLabel(d: Date | null, today: Date): string {
  if (!d || Number.isNaN(d.getTime())) return 'Sin fecha';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const isSameDate = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const brief = new Intl.DateTimeFormat('es-PE', {
    day: 'numeric',
    month: 'short',
    year: 'numeric'
  }).format(d);
  if (isSameDate(d, today)) return `Hoy · ${brief}`;
  if (isSameDate(d, yesterday)) return `Ayer · ${brief}`;
  const week = new Intl.DateTimeFormat('es-PE', { weekday: 'short' }).format(d);
  return `${week} · ${brief}`;
}

/** Penalized citizens in scope, built from the history (staff cannot list every user). */
export function getUsersFromHistory(history: PenaltyHistoryEntry[]): AdminUser[] {
  const byId = new Map<string, AdminUser>();
  for (const h of history) {
    if (h.userId && !byId.has(h.userId)) {
      byId.set(h.userId, {
        id: h.userId,
        dni: h.dni,
        nombres: h.fullName,
        apellidos: '',
        estado: 'ACTIVO'
      });
    }
  }
  return [...byId.values()];
}

/**
 * Penalty desk use cases: loads users, history and penalty states through the gateway and
 * runs the penalty actions, so the page only keeps view state.
 */
@Injectable({ providedIn: 'root' })
export class PenaltyManagementService {
  private readonly userAdmin = inject(UserAdminService);
  private readonly incidents = inject(IncidentService);
  private readonly policy = inject(PenaltyPolicyService);

  /**
   * Users, history and the penalty of every citizen involved. On timeout or failure the
   * `previous` data is kept, and penalties are still refreshed for it.
   */
  loadSnapshot(
    previous: Omit<PenaltySnapshot, 'penalties'>,
    knownPenalties: Record<string, PenaltyResponse>,
    historyUserId?: string
  ): Observable<PenaltySnapshot> {
    const canListUsers = this.policy.canApplyManually();
    const requests: {
      users: Observable<AdminUser[]>;
      history: Observable<PenaltyHistoryEntry[]>;
      userHistory?: Observable<PenaltyHistoryEntry[]>;
    } = {
      // Only SUPER_ADMIN lists users; staff build the list from the history in their scope.
      users: canListUsers
        ? this.userAdmin.listUsers().pipe(catchError(() => of([] as AdminUser[])))
        : of([] as AdminUser[]),
      history: this.userAdmin
        .listPenaltyHistory()
        .pipe(catchError(() => of([] as PenaltyHistoryEntry[])))
    };
    if (historyUserId) {
      requests.userHistory = this.userAdmin
        .listUserHistory(historyUserId)
        .pipe(catchError(() => of([] as PenaltyHistoryEntry[])));
    }

    return forkJoin(requests).pipe(
      timeout(15000),
      catchError(() => of(previous)),
      switchMap((data: Omit<PenaltySnapshot, 'penalties'>) => {
        const users = canListUsers ? data.users : getUsersFromHistory(data.history);
        const ids = this.resolvePenaltyIds(users, data.history, knownPenalties);
        const penalties$ = ids.length
          ? this.userAdmin
              .listPenalties(ids)
              .pipe(catchError(() => of(new Map<string, PenaltyResponse>())))
          : of(new Map<string, PenaltyResponse>());
        return penalties$.pipe(map((penalties) => ({ ...data, users, penalties })));
      })
    );
  }

  getPenalty(userId: string): Observable<PenaltyResponse> {
    return this.userAdmin.getPenalty(userId);
  }

  listUserHistory(userId: string): Observable<PenaltyHistoryEntry[]> {
    return this.userAdmin.listUserHistory(userId);
  }

  applyPenalty(userId: string, body: ApplyPenaltyRequest): Observable<PenaltyResponse> {
    return this.userAdmin.applyPenalty(userId, body);
  }

  liftPenalty(userId: string): Observable<PenaltyResponse> {
    return this.userAdmin.liftPenalty(userId);
  }

  penalizeAlert(incidentId: string, alertId: string, reason: string): Observable<PenaltyResponse> {
    return this.userAdmin.penalizeAlert(incidentId, alertId, reason);
  }

  /** Incidents with linked alerts, newest first. */
  listIncidentsWithAlerts(): Observable<IncidentWithEntities[]> {
    return this.incidents
      .listIncidents()
      .pipe(
        map((list) =>
          list
            .filter((i) => i.alertIds?.length)
            .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))
        )
      );
  }

  /** Only alerts with a reporting citizen: without one there is nobody to penalize. */
  listPenalizableAlerts(incidentId: string): Observable<LinkedAlertDTO[]> {
    return this.incidents
      .getLinkedAlerts(incidentId)
      .pipe(map((alerts) => alerts.filter((a) => a.reporter)));
  }

  private resolvePenaltyIds(
    users: AdminUser[],
    history: PenaltyHistoryEntry[],
    knownPenalties: Record<string, PenaltyResponse>
  ): string[] {
    const citizenIds = users.filter(isCitizen).map((u) => u.id);
    const historyIds = history.map((h) => h.userId).filter(Boolean);
    const previousActive = Object.entries(knownPenalties)
      .filter(([, penalty]) => (penalty?.nivelCastigo ?? 0) > 0)
      .map(([id]) => id);
    return [...new Set([...citizenIds, ...historyIds, ...previousActive])];
  }
}
