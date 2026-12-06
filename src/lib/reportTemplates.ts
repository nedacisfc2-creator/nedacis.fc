import type { GradePredicate } from '../types';

export function buildReportDescriptionTemplate(
  predicate: GradePredicate,
  schoolName = 'SMP Negeri 2 Ciamis'
): string {
  const school = schoolName.trim() || 'SMP Negeri 2 Ciamis';
  switch (predicate) {
    case 'Sangat Baik (A)':
      return `Peserta didik sangat aktif mengikuti ekstrakurikuler Futsal ${school} dengan kehadiran di atas 90%, Menguasai teknik dasar yang Sangat Baik, dan dapat berkontribusi Sangat Baik untuk TIM.`;
    case 'Baik (B)':
      return `Peserta didik aktif mengikuti ekstrakurikuler Futsal ${school} dengan kehadiran di atas 80%, Menguasai teknik dasar yang Baik, dan dapat berkontribusi Baik untuk TIM.`;
    case 'Cukup (C)':
      return `Peserta didik cukup aktif mengikuti ekstrakurikuler Futsal ${school} dengan kehadiran di bawah 70%, Menguasai teknik dasar yang Cukup, dan Cukup berkontribusi untuk TIM.`;
    case 'Kurang (D)':
      return `Peserta didik kurang aktif mengikuti ekstrakurikuler Futsal ${school} dengan kehadiran di bawah 60%, Menguasai teknik dasar yang Kurang, dan Kurang berkontribusi untuk TIM.`;
  }
}

export function isAutoReportDescription(
  description: string,
  schoolName = 'SMP Negeri 2 Ciamis'
): boolean {
  const trimmed = description.trim();
  if (!trimmed) return true;
  const predicates: GradePredicate[] = [
    'Sangat Baik (A)',
    'Baik (B)',
    'Cukup (C)',
    'Kurang (D)',
  ];
  return predicates.some((p) => buildReportDescriptionTemplate(p, schoolName) === trimmed);
}
