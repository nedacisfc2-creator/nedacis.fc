import type { ClubSettings, FutAttributeConfigItem, FutStats, FutsalPosition } from '../types';

export interface FutAttributeMeta {
  key: keyof FutStats;
  code: string;
  name: string;
  label: string;
  shortDesc: string;
}

export const FUT_STAT_KEYS: Array<keyof FutStats> = ['pac', 'sho', 'pas', 'dri', 'def', 'phy'];

export const DEFAULT_OUTFIELD_CONFIG: FutAttributeConfigItem[] = [
  { key: 'pac', code: 'PAC', name: 'Kecepatan', shortDesc: 'Akselerasi & sprint lapangan' },
  { key: 'sho', code: 'SHO', name: 'Tembakan', shortDesc: 'Akurasi & kekuatan finishing' },
  { key: 'pas', code: 'PAS', name: 'Umpan', shortDesc: 'Distribusi pendek & visi bermain' },
  { key: 'dri', code: 'DRI', name: 'Dribbling', shortDesc: 'Kontrol sol & olah bola' },
  { key: 'def', code: 'DEF', name: 'Bertahan', shortDesc: 'Marking, intersep & blok' },
  { key: 'phy', code: 'PHY', name: 'Fisik & Stamina', shortDesc: 'Daya tahan & duel bodi' },
];

export const DEFAULT_GK_CONFIG: FutAttributeConfigItem[] = [
  { key: 'pac', code: 'DIV', name: 'Diving', shortDesc: 'Jangkauan penyelamatan terbang' },
  { key: 'sho', code: 'HAN', name: 'Handling', shortDesc: 'Tangkapan & pengamanan bola' },
  { key: 'pas', code: 'KIC', name: 'Kicking', shortDesc: 'Lemparan & distribusi tendangan' },
  { key: 'dri', code: 'REF', name: 'Reflexes', shortDesc: 'Reaksi cepat tembakan jarak dekat' },
  { key: 'def', code: 'SPD', name: 'Speed', shortDesc: 'Keluar sarang & tutup sudut' },
  { key: 'phy', code: 'POS', name: 'Positioning', shortDesc: 'Penempatan posisi & komando gawang' },
];

function toAttributeMetaList(items: FutAttributeConfigItem[]): FutAttributeMeta[] {
  return items.map((item) => ({
    key: item.key,
    code: item.code,
    name: item.name,
    label: `${item.code} · ${item.name}`,
    shortDesc: item.shortDesc,
  }));
}

export const OUTFIELD_ATTRIBUTES: FutAttributeMeta[] = toAttributeMetaList(DEFAULT_OUTFIELD_CONFIG);
export const GK_ATTRIBUTES: FutAttributeMeta[] = toAttributeMetaList(DEFAULT_GK_CONFIG);

export function normalizeFutAttributeConfigs(
  raw: unknown,
  fallback: FutAttributeConfigItem[]
): FutAttributeConfigItem[] {
  const byKey = new Map<string, Record<string, unknown>>();
  if (Array.isArray(raw)) {
    raw.forEach((entry) => {
      if (entry && typeof entry === 'object' && 'key' in entry) {
        const rec = entry as Record<string, unknown>;
        byKey.set(String(rec.key), rec);
      }
    });
  }

  return FUT_STAT_KEYS.map((slotKey, index) => {
    const def = fallback[index];
    const match = byKey.get(slotKey) || (Array.isArray(raw) && raw[index] && typeof raw[index] === 'object' ? (raw[index] as Record<string, unknown>) : undefined);
    const rawCode = match && typeof match.code === 'string' ? match.code.trim().toUpperCase() : '';
    const rawName = match && typeof match.name === 'string' ? match.name.trim() : '';
    const rawDesc = match && typeof match.shortDesc === 'string' ? match.shortDesc.trim() : undefined;

    return {
      key: slotKey,
      code: (rawCode || def.code).slice(0, 8),
      name: (rawName || def.name).slice(0, 40),
      shortDesc: (rawDesc !== undefined ? rawDesc : def.shortDesc).slice(0, 100),
    };
  });
}

export function getFutAttributesByGroup(isGk: boolean, clubSettings?: ClubSettings): FutAttributeMeta[] {
  const raw = isGk ? clubSettings?.futGkAttributes : clubSettings?.futOutfieldAttributes;
  const fallback = isGk ? DEFAULT_GK_CONFIG : DEFAULT_OUTFIELD_CONFIG;
  return toAttributeMetaList(normalizeFutAttributeConfigs(raw, fallback));
}

export function getFutAttributesForPosition(
  position: FutsalPosition,
  clubSettings?: ClubSettings
): FutAttributeMeta[] {
  return getFutAttributesByGroup(position === 'GK', clubSettings);
}

export function getFutCardGridAttributes(
  position: FutsalPosition,
  clubSettings?: ClubSettings
): FutAttributeMeta[] {
  const list = getFutAttributesForPosition(position, clubSettings);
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
