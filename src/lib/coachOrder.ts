import type { CoachSpecialty, ScheduleTargetGroup, UserRole } from '../types.ts';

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

export function coachTeamScope(specialty?: CoachSpecialty): ScheduleTargetGroup {
  if (specialty === 'gk') return 'gk';
  if (specialty === 'putri' || specialty === 'asisten_putri') return 'putri';
  if (specialty === 'putra' || specialty === 'asisten_putra') return 'putra';
  return 'all';
}

export function scheduleTargetLabel(targetGroup?: ScheduleTargetGroup): string {
  switch (targetGroup) {
    case 'gk':
      return 'Khusus Penjaga Gawang (GK)';
    case 'putra':
      return 'Tim Putra';
    case 'putri':
      return 'Tim Putri';
    case 'all':
    default:
      return 'Semua Tim';
  }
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
