import type { FutStats, FutsalPosition } from '../types';

export interface FutAttributeMeta {
  key: keyof FutStats;
  code: string;
  label: string;
  shortDesc: string;
}

export const OUTFIELD_ATTRIBUTES: FutAttributeMeta[] = [
  { key: 'pac', code: 'PAC', label: 'PAC · Kecepatan', shortDesc: 'Akselerasi & sprint lapangan' },
  { key: 'sho', code: 'SHO', label: 'SHO · Tembakan', shortDesc: 'Akurasi & kekuatan finishing' },
  { key: 'pas', code: 'PAS', label: 'PAS · Umpan', shortDesc: 'Distribusi pendek & visi bermain' },
  { key: 'dri', code: 'DRI', label: 'DRI · Dribbling', shortDesc: 'Kontrol sol & olah bola' },
  { key: 'def', code: 'DEF', label: 'DEF · Bertahan', shortDesc: 'Marking, intersep & blok' },
  { key: 'phy', code: 'PHY', label: 'PHY · Fisik & Stamina', shortDesc: 'Daya tahan & duel bodi' },
];

export const GK_ATTRIBUTES: FutAttributeMeta[] = [
  { key: 'pac', code: 'DIV', label: 'DIV · Diving', shortDesc: 'Jangkauan penyelamatan terbang' },
  { key: 'sho', code: 'HAN', label: 'HAN · Handling', shortDesc: 'Tangkapan & pengamanan bola' },
  { key: 'pas', code: 'KIC', label: 'KIC · Kicking', shortDesc: 'Lemparan & distribusi tendangan' },
  { key: 'dri', code: 'REF', label: 'REF · Reflexes', shortDesc: 'Reaksi cepat tembakan jarak dekat' },
  { key: 'def', code: 'SPD', label: 'SPD · Speed', shortDesc: 'Keluar sarang & tutup sudut' },
  { key: 'phy', code: 'POS', label: 'POS · Positioning', shortDesc: 'Penempatan posisi & komando gawang' },
];

export function getFutAttributesForPosition(position: FutsalPosition): FutAttributeMeta[] {
  return position === 'GK' ? GK_ATTRIBUTES : OUTFIELD_ATTRIBUTES;
}

export function getFutCardGridAttributes(position: FutsalPosition): FutAttributeMeta[] {
  const list = getFutAttributesForPosition(position);
  // 2-column FUT card layout: [pac/DIV, dri/REF, sho/HAN, def/SPD, pas/KIC, phy/POS]
  return [list[0], list[3], list[1], list[4], list[2], list[5]];
}

export function calculateFutOvr(position: FutsalPosition, stats: FutStats): number {
  let raw = 0;
  switch (position) {
    case 'GK':
      // GK slots: pac=DIV, sho=HAN, pas=KIC, dri=REF, def=SPD, phy=POS
      raw =
        stats.dri * 0.24 +
        stats.pac * 0.22 +
        stats.sho * 0.2 +
        stats.phy * 0.18 +
        stats.pas * 0.1 +
        stats.def * 0.06;
      break;
    case 'ANC':
      raw = stats.def * 0.28 + stats.pas * 0.24 + stats.phy * 0.2 + stats.dri * 0.14 + stats.pac * 0.08 + stats.sho * 0.06;
      break;
    case 'FLK':
      raw = stats.pac * 0.24 + stats.dri * 0.24 + stats.pas * 0.2 + stats.sho * 0.16 + stats.def * 0.08 + stats.phy * 0.08;
      break;
    case 'PIV':
    default:
      raw = stats.sho * 0.28 + stats.phy * 0.22 + stats.dri * 0.2 + stats.pas * 0.14 + stats.pac * 0.1 + stats.def * 0.06;
      break;
  }
  return Math.max(40, Math.min(99, Math.round(raw)));
}
