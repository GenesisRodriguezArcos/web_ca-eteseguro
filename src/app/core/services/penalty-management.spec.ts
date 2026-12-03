import { AdminUser, PenaltyHistoryEntry, PenaltyResponse } from '../models/user';
import { buildPenaltyBoard, filterCitizens, groupHistoryByDay } from './penalty-management';

const user = (id: string, extra: Partial<AdminUser> = {}): AdminUser => ({
  id,
  dni: `4000000${id}`,
  nombres: `Nombre ${id}`,
  apellidos: 'Apellido',
  estado: 'ACTIVO',
  ...extra
});

const entry = (
  userId: string,
  recordedAt: string,
  extra: Partial<PenaltyHistoryEntry> = {}
): PenaltyHistoryEntry =>
  ({
    id: `${userId}-${recordedAt}`,
    userId,
    dni: `4000000${userId}`,
    fullName: `Nombre ${userId}`,
    action: 'APLICAR',
    newLevel: 1,
    reason: 'Falsa alarma',
    recordedAt,
    ...extra
  }) as PenaltyHistoryEntry;

const level = (n: number) => ({ nivelCastigo: n }) as PenaltyResponse;

describe('penalty-management', () => {
  const users = [user('1'), user('2'), user('3'), user('4', { entidadId: 'e-1' })];
  const penalties = { '1': level(1), '2': level(3), '4': level(2) };

  it('groups active citizens by ladder step, most severe first, without staff', () => {
    const board = buildPenaltyBoard(users, [], penalties, {
      query: '',
      level: 'TODOS',
      action: 'TODOS'
    });
    expect(board.activePenalties.map((u) => u.id)).toEqual(['1', '2']);
    expect(board.activeGroups.map((g) => g.level.code)).toEqual([3, 1]);
  });

  it('filters history by action, level and text, and indexes it per user newest first', () => {
    const history = [
      entry('1', '2026-12-01T10:00:00Z'),
      entry('1', '2026-12-02T10:00:00Z', { action: 'LEVANTAR', newLevel: 0 }),
      entry('2', '2026-12-02T09:00:00Z', { newLevel: 3, reason: 'Broma' })
    ];
    const board = buildPenaltyBoard(users, history, penalties, {
      query: 'broma',
      level: '3',
      action: 'APLICAR'
    });
    expect(board.filteredHistory.map((h) => h.userId)).toEqual(['2']);
    expect(board.historyByUser['1'].map((h) => h.action)).toEqual(['LEVANTAR', 'APLICAR']);
  });

  it('searches citizens by DNI, name or level label', () => {
    expect(filterCitizens(users, '40000002', penalties).map((u) => u.id)).toEqual(['2']);
    expect(filterCitizens(users, '', penalties).length).toBe(3);
  });

  it('groups history by local day with today and yesterday labels', () => {
    const today = new Date(2026, 11, 2, 12);
    const groups = groupHistoryByDay(
      [
        entry('1', new Date(2026, 11, 2, 9).toISOString()),
        entry('2', new Date(2026, 11, 1, 9).toISOString()),
        entry('3', '')
      ],
      today
    );
    expect(groups.map((g) => g.label.split(' ·')[0])).toEqual(['Hoy', 'Ayer', 'Sin fecha']);
  });
});
