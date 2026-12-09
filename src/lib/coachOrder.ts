import type {
  CoachSpecialty,
  Player,
  ScheduleTargetGroup,
  TeamSelection,
  TeamTargetGroup,
  TrainingSchedule,
  UserRole,
} from '../types.ts';

export function normalizeCoachSpecialty(
  val: unknown
): 'putra' | 'putri' | 'asisten_putra' | 'asisten_putri' | 'gk' {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'gk') return 'gk';
  if (s === 'putri') return 'putri';
  if (s === 'asisten_putra') return 'asisten_putra';
  if (s === 'asisten_putri') return 'asisten_putri';
  return 'putra';
}

export function coachSpecialtyLabel(specialty?: CoachSpecialty): string {
  switch (specialty) {
    case 'gk':
      return 'Pelatih Penjaga Gawang';
    case 'putri':
      return 'Tim Putri';
    case 'asisten_putra':
      return 'Asisten Pelatih Putra';
    case 'asisten_putri':
      return 'Asisten Pelatih Putri';
    case 'putra':
    case 'all':
    default:
      return 'Tim Putra';
  }
}

export function isAssistantSpecialty(specialty?: CoachSpecialty): boolean {
  return specialty === 'asisten_putra' || specialty === 'asisten_putri';
}

export function canInputReport(role: UserRole, specialty?: CoachSpecialty): boolean {
  if (role === 'admin') return true;
  if (role !== 'coach') return false;
  return specialty === 'putra' || specialty === 'putri' || specialty === 'all';
}

export function canManageTeamSchedules(role: UserRole, specialty?: CoachSpecialty): boolean {
  if (role === 'admin') return true;
  if (role !== 'coach') return false;
  return specialty === 'putra' || specialty === 'putri' || specialty === 'all';
}

export function canManageGkSchedules(role: UserRole, specialty?: CoachSpecialty): boolean {
  return role === 'coach' && specialty === 'gk';
}

export function coachTeamScope(specialty?: CoachSpecialty): TeamTargetGroup {
  if (specialty === 'gk') return 'gk';
  if (specialty === 'putri' || specialty === 'asisten_putri') return 'putri';
  if (specialty === 'putra' || specialty === 'asisten_putra') return 'putra';
  return 'all';
}

export function scheduleTargetLabel(
  targetGroup?: ScheduleTargetGroup,
  targetSelectionTitle?: string | null
): string {
  switch (targetGroup) {
    case 'gk':
      return 'Khusus Penjaga Gawang (GK)';
    case 'putra':
      return 'Tim Putra';
    case 'putri':
      return 'Tim Putri';
    case 'seleksi': {
      const clean = (targetSelectionTitle || '').trim();
      return clean ? `Tim Seleksi (${clean})` : 'Tim Seleksi';
    }
    case 'all':
    default:
      return 'Semua Tim';
  }
}

export function isPlayerTargetedBySchedule(
  player: Pick<Player, 'id' | 'gender' | 'position'>,
  schedule: Pick<TrainingSchedule, 'targetGroup' | 'targetSelectionId'>,
  teamSelections: Pick<TeamSelection, 'id' | 'entries' | 'selectedPlayerIds'>[] = []
): boolean {
  const tg = schedule.targetGroup || 'all';
  if (tg === 'gk') return player.position === 'GK';
  if (tg === 'putra') return player.gender !== 'Putri';
  if (tg === 'putri') return player.gender === 'Putri';
  if (tg === 'seleksi') {
    const matchesSelection = (sel: Pick<TeamSelection, 'entries' | 'selectedPlayerIds'>) =>
      (Array.isArray(sel.selectedPlayerIds) && sel.selectedPlayerIds.includes(player.id)) ||
      sel.entries.some((e) => e.playerId === player.id);

    if (schedule.targetSelectionId) {
      const targetSel = teamSelections.find((ts) => ts.id === schedule.targetSelectionId);
      if (!targetSel) return false;
      return matchesSelection(targetSel);
    }
    return teamSelections.some(matchesSelection);
  }
  return true;
}

export function inferCoachPriority(title: string, specialty: CoachSpecialty): number {
  const lower = (title || '').toLowerCase();
  if (specialty === 'asisten_putra' || specialty === 'asisten_putri') return 2;
  if (specialty === 'gk' || lower.includes('penjaga gawang') || lower.includes('kiper')) return 3;
  if (lower.includes('kepala') || specialty === 'putra' || specialty === 'putri' || specialty === 'all') return 1;
  if (lower.includes('asisten') || lower.includes('assiten')) return 2;
  return 4;
}

export function sortCoaches<
  T extends { displayOrder?: number; title: string; specialty: CoachSpecialty; createdAt?: string },
>(list: T[]): T[] {
  return [...list].sort((a, b) => {
    const orderDiff = (a.displayOrder ?? 100) - (b.displayOrder ?? 100);
    if (orderDiff !== 0) return orderDiff;
    const prioDiff = inferCoachPriority(a.title, a.specialty) - inferCoachPriority(b.title, b.specialty);
    if (prioDiff !== 0) return prioDiff;
    return (a.createdAt || '').localeCompare(b.createdAt || '');
  });
}
