import type { CoachSpecialty } from '../types.ts';

export function normalizeCoachSpecialty(val: unknown): 'putra' | 'putri' | 'gk' {
  const s = String(val || '').trim().toLowerCase();
  if (s === 'gk') return 'gk';
  if (s === 'putri') return 'putri';
  return 'putra';
}

export function coachSpecialtyLabel(specialty?: CoachSpecialty): string {
  switch (specialty) {
    case 'gk':
      return 'Pelatih Penjaga Gawang';
    case 'putri':
      return 'Tim Putri';
    case 'putra':
    case 'all':
    default:
      return 'Tim Putra';
  }
}

export function inferCoachPriority(title: string, specialty: CoachSpecialty): number {
  const lower = (title || '').toLowerCase();
  if (lower.includes('kepala')) return 1;
  if (lower.includes('asisten') || lower.includes('assiten')) return 2;
  if (specialty === 'gk' || lower.includes('penjaga gawang') || lower.includes('kiper')) return 3;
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
