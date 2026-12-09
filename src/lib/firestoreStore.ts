import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import {
  signInAnonymously,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import {
  calculateFutOvr,
  DEFAULT_GK_CONFIG,
  DEFAULT_OUTFIELD_CONFIG,
  normalizeFutAttributeConfigs,
} from './futAttributes';
import { inferCoachPriority, normalizeCoachSpecialty, sortCoaches } from './coachOrder';
import { buildReportDescriptionTemplate } from './reportTemplates';
import type {
  ActivityType,
  Announcement,
  AnnouncementCategory,
  AppNotification,
  AttendanceMethod,
  AttendanceRecord,
  AttendanceStatus,
  ClubSettings,
  Coach,
  CoachActivityPhoto,
  CoachSpecialty,
  EvaluationContext,
  FutStats,
  FutsalPosition,
  GalleryCategory,
  GalleryItem,
  GradePredicate,
  MatchAnalysis,
  MatchAnalysisMoment,
  MatchAnalysisMomentCategory,
  MatchAnalysisMomentMode,
  Player,
  PlayerGender,
  ScheduleStatus,
  ScheduleTargetGroup,
  SelectedPlayerEntry,
  SelectionEventType,
  SelectionSquadGroup,
  SelectionStatus,
  SemesterReport,
  SessionUser,
  SkillEvaluation,
  TeamSelection,
  TeamTargetGroup,
  TrainingDrill,
  TrainingProgram,
  TrainingSchedule,
} from '../types';

export const ADMIN_EMAIL = 'nedacis.fc2@gmail.com';
export const SEMESTERS = ['Ganjil 2026/2027', 'Genap 2025/2026'];
export const DEFAULT_SEMESTER = 'Ganjil 2026/2027';

export const DEFAULT_CLUB_SETTINGS: ClubSettings = {
  schoolName: 'SMP Negeri 2 Ciamis',
  teamName: 'Nedacis Futsal',
  tagline: 'Ekstrakurikuler Futsal',
  schoolAddress: 'Jl. Jend. Sudirman No. 23, Kab. Ciamis, Jawa Barat',
  advisorName: 'Galih Cipta Setia, S.Pd.',
  advisorNip: 'NIP. 19890526 202221 1 006',
  advisorTitle: 'Pembina Ekstrakurikuler Futsal',
  advisorPhotoUrl: '',
  advisorBio: '',
  advisorHistory: [],
  headCoachTitle: 'Pelatih Ekstrakurikuler Futsal',
  logoUrl: '/src/assets/images/futsal_club_crest_1796372630246.jpg',
  heroImageUrl: '/src/assets/images/hero_futsal_court_1796372631744.jpg',
  instagram: '@nedacis.futsal',
  tiktok: '@nedacis.futsal',
  youtube: 'Nedacis Futsal Official',
  whatsapp: '0265-771234',
  currentSemester: DEFAULT_SEMESTER,
  accentTheme: 'emerald',
  futOutfieldAttributes: DEFAULT_OUTFIELD_CONFIG,
  futGkAttributes: DEFAULT_GK_CONFIG,
};

const STRIKER_AVATAR = '/src/assets/images/player_avatar_striker_1796372632093.jpg';
const KEEPER_AVATAR = '/src/assets/images/player_avatar_keeper_1796372632249.jpg';

export function makeId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

export function sanitizeDocId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return makeId(fallbackPrefix);
  return cleaned.slice(0, 128);
}

export function maskCodeHint(code: string): string {
  const trimmed = code.trim();
  if (trimmed.length <= 4) return '••••';
  return `${trimmed.slice(0, 2)}••••${trimmed.slice(-2)}`;
}

function toIsoString(value: unknown, fallback = ''): string {
  if (!value) return fallback;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'object' && value !== null && 'toDate' in value && typeof (value as { toDate: () => Date }).toDate === 'function') {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  return String(value);
}

function clampStat(val: unknown, fallback = 65): number {
  const num = Number(val);
  if (Number.isNaN(num)) return fallback;
  return Math.max(30, Math.min(99, Math.round(num)));
}

function normalizeStats(raw: unknown): FutStats {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    pac: clampStat(s.pac, 70),
    sho: clampStat(s.sho, 70),
    pas: clampStat(s.pas, 70),
    dri: clampStat(s.dri, 70),
    def: clampStat(s.def, 70),
    phy: clampStat(s.phy, 70),
  };
}

function docToClubSettings(raw: Record<string, unknown> | undefined): ClubSettings {
  if (!raw) return { ...DEFAULT_CLUB_SETTINGS };
  const theme = raw.accentTheme === 'gold' || raw.accentTheme === 'crimson' ? raw.accentTheme : 'emerald';
  const rawAdvisor = String(raw.advisorName || '').trim();
  const advisorName =
    !rawAdvisor || rawAdvisor === 'Pembina Ekstrakurikuler Futsal'
      ? DEFAULT_CLUB_SETTINGS.advisorName
      : rawAdvisor;
  return {
    schoolName: String(raw.schoolName || DEFAULT_CLUB_SETTINGS.schoolName),
    teamName: String(raw.teamName || DEFAULT_CLUB_SETTINGS.teamName),
    tagline: String(raw.tagline || DEFAULT_CLUB_SETTINGS.tagline),
    schoolAddress: String(raw.schoolAddress ?? DEFAULT_CLUB_SETTINGS.schoolAddress),
    advisorName,
    advisorNip: String(raw.advisorNip ?? DEFAULT_CLUB_SETTINGS.advisorNip),
    advisorTitle: String(raw.advisorTitle || DEFAULT_CLUB_SETTINGS.advisorTitle),
    advisorPhotoUrl: String(raw.advisorPhotoUrl ?? ''),
    advisorBio: String(raw.advisorBio ?? ''),
    advisorHistory: Array.isArray(raw.advisorHistory) ? raw.advisorHistory.map((x) => String(x)) : [],
    headCoachTitle: String(raw.headCoachTitle ?? DEFAULT_CLUB_SETTINGS.headCoachTitle),
    logoUrl: String(raw.logoUrl ?? DEFAULT_CLUB_SETTINGS.logoUrl),
    heroImageUrl: String(raw.heroImageUrl ?? DEFAULT_CLUB_SETTINGS.heroImageUrl),
    instagram: String(raw.instagram ?? DEFAULT_CLUB_SETTINGS.instagram),
    tiktok: String(raw.tiktok ?? DEFAULT_CLUB_SETTINGS.tiktok),
    youtube: String(raw.youtube ?? DEFAULT_CLUB_SETTINGS.youtube),
    whatsapp: String(raw.whatsapp ?? DEFAULT_CLUB_SETTINGS.whatsapp),
    currentSemester: String(raw.currentSemester || DEFAULT_SEMESTER),
    accentTheme: theme,
    playerCount: typeof raw.playerCount === 'number' ? raw.playerCount : undefined,
    futOutfieldAttributes: normalizeFutAttributeConfigs(raw.futOutfieldAttributes, DEFAULT_OUTFIELD_CONFIG),
    futGkAttributes: normalizeFutAttributeConfigs(raw.futGkAttributes, DEFAULT_GK_CONFIG),
  };
}

function normalizePlayerGenderValue(val: unknown): PlayerGender {
  const norm = String(val || '').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (['putri', 'p', 'perempuan', 'pr', 'wanita', 'cewek', 'female', 'f', 'w'].includes(norm)) {
    return 'Putri';
  }
  return 'Putra';
}

function docToPlayer(id: string, d: Record<string, unknown>): Player {
  const pos = (['GK', 'ANC', 'FLK', 'PIV'].includes(String(d.position)) ? d.position : 'FLK') as FutsalPosition;
  const stats = normalizeStats(d.stats);
  return {
    id: String(d.id || id),
    nisn: String(d.nisn || ''),
    name: String(d.name || ''),
    gender: normalizePlayerGenderValue(d.gender),
    className: String(d.className || ''),
    position: pos,
    jerseyNumber: Math.max(1, Math.min(99, Number(d.jerseyNumber) || 10)),
    avatarUrl: String(d.avatarUrl || ''),
    status: (['aktif', 'cedera', 'nonaktif'].includes(String(d.status)) ? d.status : 'aktif') as Player['status'],
    ovr: Math.max(30, Math.min(99, Number(d.ovr) || calculateFutOvr(pos, stats))),
    stats,
    goals: Math.max(0, Number(d.goals) || 0),
    assists: Math.max(0, Number(d.assists) || 0),
    matchesPlayed: Math.max(0, Number(d.matchesPlayed) || 0),
    cleanSheets: Math.max(0, Number(d.cleanSheets) || 0),
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
    updatedAt: toIsoString(d.updatedAt, new Date().toISOString()),
  };
}

function docToCoach(
  id: string,
  d: Record<string, unknown>,
  photos: CoachActivityPhoto[] = [],
  codeHint = ''
): Coach {
  const specialty: CoachSpecialty = normalizeCoachSpecialty(d.specialty);
  return {
    id: String(d.id || id),
    name: String(d.name || ''),
    title: String(d.title || 'Pelatih Futsal'),
    specialty,
    codeHint,
    avatarUrl: String(d.avatarUrl || ''),
    bio: String(d.bio || ''),
    license: String(d.license || ''),
    playingHistory: Array.isArray(d.playingHistory) ? d.playingHistory.map((x) => String(x)) : [],
    coachingHistory: Array.isArray(d.coachingHistory) ? d.coachingHistory.map((x) => String(x)) : [],
    activityPhotos: photos,
    displayOrder: Number(d.displayOrder ?? 100),
    active: Boolean(d.active),
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
  };
}

function docToGallery(id: string, d: Record<string, unknown>): GalleryItem {
  const cat = String(d.category || 'latihan');
  const category = (['latihan', 'pertandingan', 'prestasi', 'kebersamaan'].includes(cat) ? cat : 'latihan') as GalleryCategory;
  return {
    id: String(d.id || id),
    title: String(d.title || ''),
    caption: String(d.caption || ''),
    category,
    eventDate: String(d.eventDate || ''),
    imageUrl: String(d.imageUrl || ''),
    uploadedBy: String(d.uploadedBy || 'Admin'),
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
  };
}

function normalizeTargetGroup(val: unknown): ScheduleTargetGroup {
  const raw = String(val || '').trim().toLowerCase();
  if (raw === 'putra' || raw === 'putri' || raw === 'gk' || raw === 'seleksi') return raw;
  return 'all';
}

function normalizeTeamTargetGroup(val: unknown): TeamTargetGroup {
  const raw = String(val || '').trim().toLowerCase();
  if (raw === 'putra' || raw === 'putri' || raw === 'gk') return raw;
  return 'all';
}

function sanitizeMatchMoments(raw: unknown): MatchAnalysisMoment[] {
  if (!Array.isArray(raw)) return [];
  const validCats = new Set<MatchAnalysisMomentCategory>([
    'kelemahan_lawan',
    'kesalahan_tim',
    'peluang',
    'transisi',
  ]);
  return raw
    .map((m) => {
      if (!m || typeof m !== 'object') return null;
      const obj = m as Record<string, unknown>;
      const title = String(obj.title || '').trim().slice(0, 160);
      if (!title) return null;
      const sec = Math.max(0, Math.min(36000, Number(obj.seconds) || 0));
      const mins = Math.floor(sec / 60);
      const rem = Math.round(sec % 60);
      const fallbackTs = `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
      const catRaw = String(obj.category || '');
      const category: MatchAnalysisMomentCategory = validCats.has(catRaw as MatchAnalysisMomentCategory)
        ? (catRaw as MatchAnalysisMomentCategory)
        : 'peluang';
      return {
        timestamp: String(obj.timestamp || fallbackTs).slice(0, 16),
        seconds: sec,
        category,
        title,
        detail: String(obj.detail || '').trim().slice(0, 600),
      };
    })
    .filter((item): item is MatchAnalysisMoment => Boolean(item))
    .slice(0, 20);
}

function docToMatchAnalysis(id: string, d: Record<string, unknown>): MatchAnalysis {
  const cleanList = (arr: unknown): string[] =>
    Array.isArray(arr) ? arr.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 20) : [];
  return {
    id: String(d.id || id),
    matchTitle: String(d.matchTitle || ''),
    opponentName: String(d.opponentName || ''),
    matchDate: String(d.matchDate || ''),
    momentMode: (d.momentMode === 'live_jeda' ? 'live_jeda' : 'pasca_pertandingan') as MatchAnalysisMomentMode,
    targetGroup: normalizeTargetGroup(d.targetGroup),
    customGuidance: String(d.customGuidance || ''),
    videoId: String(d.videoId || ''),
    videoMimeType: String(d.videoMimeType || 'video/mp4'),
    videoSizeBytes: Math.max(0, Number(d.videoSizeBytes) || 0),
    durationSeconds: Math.max(0, Number(d.durationSeconds) || 0),
    sourceType: d.sourceType === 'live_camera' ? 'live_camera' : 'upload',
    summary: String(d.summary || ''),
    opponentPatterns: cleanList(d.opponentPatterns),
    opponentWeaknesses: cleanList(d.opponentWeaknesses),
    teamMistakes: cleanList(d.teamMistakes),
    tacticalStrategy: cleanList(d.tacticalStrategy),
    customInsights: String(d.customInsights || ''),
    keyMoments: sanitizeMatchMoments(d.keyMoments),
    coachNotes: String(d.coachNotes || ''),
    sharedWithPlayers: Boolean(d.sharedWithPlayers),
    createdBy: String(d.createdBy || 'Pelatih'),
    createdByRole: d.createdByRole === 'admin' ? 'admin' : 'coach',
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
    updatedAt: toIsoString(d.updatedAt, new Date().toISOString()),
  };
}

function docToSchedule(id: string, d: Record<string, unknown>): TrainingSchedule {
  const targetGroup = normalizeTargetGroup(d.targetGroup);
  return {
    id: String(d.id || id),
    title: String(d.title || ''),
    activityType: (['latihan_rutin', 'sparring', 'tes_berkala', 'latihan_fisik'].includes(String(d.activityType))
      ? d.activityType
      : 'latihan_rutin') as ActivityType,
    date: String(d.date || ''),
    startTime: String(d.startTime || '15:30'),
    endTime: String(d.endTime || '17:30'),
    location: String(d.location || ''),
    coachName: String(d.coachName || ''),
    notes: String(d.notes || ''),
    status: (['terjadwal', 'berlangsung', 'diubah', 'dibatalkan', 'selesai'].includes(String(d.status))
      ? d.status
      : 'terjadwal') as ScheduleStatus,
    semester: String(d.semester || DEFAULT_SEMESTER),
    targetGroup,
    targetSelectionId:
      targetGroup === 'seleksi' && d.targetSelectionId ? String(d.targetSelectionId) : null,
    targetSelectionTitle:
      targetGroup === 'seleksi' && d.targetSelectionTitle ? String(d.targetSelectionTitle) : null,
    programId: d.programId ? String(d.programId) : null,
    activeSessionToken: d.activeSessionToken ? String(d.activeSessionToken) : null,
    sessionActivatedAt: d.sessionActivatedAt ? String(d.sessionActivatedAt) : null,
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
    updatedAt: toIsoString(d.updatedAt, new Date().toISOString()),
  };
}

function docToProgram(id: string, d: Record<string, unknown>): TrainingProgram {
  return {
    id: String(d.id || id),
    title: String(d.title || ''),
    focusArea: String(d.focusArea || ''),
    targetAttributes: Array.isArray(d.targetAttributes) ? d.targetAttributes.map((x) => String(x)) : [],
    level: (['Dasar', 'Menengah', 'Kompetitif'].includes(String(d.level)) ? d.level : 'Menengah') as TrainingProgram['level'],
    durationMinutes: Number(d.durationMinutes) || 90,
    equipment: String(d.equipment || ''),
    objective: String(d.objective || ''),
    progressionNote: String(d.progressionNote || ''),
    drills: Array.isArray(d.drills) ? (d.drills as TrainingDrill[]) : [],
    createdBy: String(d.createdBy || ''),
    source: d.source === 'ai' ? 'ai' : 'manual',
    targetGroup: normalizeTargetGroup(d.targetGroup),
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
    updatedAt: toIsoString(d.updatedAt, new Date().toISOString()),
  };
}

function sanitizeSelectionEntries(raw: unknown): SelectedPlayerEntry[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: SelectedPlayerEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const pid = sanitizeDocId(String(rec.playerId || ''), '');
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    const grpRaw = String(rec.group || '').trim();
    const group: SelectionSquadGroup =
      grpRaw === 'inti' || grpRaw === 'cadangan' || grpRaw === 'standby' ? grpRaw : 'cadangan';
    const note = typeof rec.roleNote === 'string' ? rec.roleNote.trim().slice(0, 80) : '';
    out.push(note ? { playerId: pid, group, roleNote: note } : { playerId: pid, group });
    if (out.length >= 60) break;
  }
  return out;
}

function docToTeamSelection(id: string, d: Record<string, unknown>): TeamSelection {
  const evtRaw = String(d.eventType || 'turnamen');
  const eventType: SelectionEventType =
    evtRaw === 'pertandingan' || evtRaw === 'ujicoba' ? evtRaw : 'turnamen';
  const stRaw = String(d.status || 'draft');
  const status: SelectionStatus = stRaw === 'final' ? 'final' : 'draft';
  const entries = sanitizeSelectionEntries(d.entries);
  const selectedPlayerIds = Array.isArray(d.selectedPlayerIds)
    ? d.selectedPlayerIds.map((x) => String(x)).filter(Boolean)
    : entries.map((e) => e.playerId);
  return {
    id: String(d.id || id),
    title: String(d.title || ''),
    eventType,
    eventDate: String(d.eventDate || ''),
    location: String(d.location || ''),
    targetGroup: normalizeTeamTargetGroup(d.targetGroup),
    status,
    notes: String(d.notes || ''),
    entries,
    selectedPlayerIds,
    createdBy: String(d.createdBy || ''),
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
    updatedAt: toIsoString(d.updatedAt, new Date().toISOString()),
  };
}

function docToAttendance(id: string, d: Record<string, unknown>): AttendanceRecord {
  return {
    id: String(d.id || id),
    scheduleId: String(d.scheduleId || ''),
    playerId: String(d.playerId || ''),
    status: (['hadir', 'izin', 'sakit', 'alpa'].includes(String(d.status)) ? d.status : 'hadir') as AttendanceStatus,
    method: (['barcode_siswa', 'barcode_pelatih', 'manual'].includes(String(d.method))
      ? d.method
      : 'manual') as AttendanceMethod,
    recordedBy: String(d.recordedBy || ''),
    recordedAt: String(d.recordedAt || ''),
    notes: String(d.notes || ''),
  };
}

function docToEvaluation(id: string, d: Record<string, unknown>): SkillEvaluation {
  return {
    id: String(d.id || id),
    playerId: String(d.playerId || ''),
    evaluatorName: String(d.evaluatorName || ''),
    evaluatorRole: d.evaluatorRole === 'admin' ? 'admin' : 'coach',
    context: (['latihan', 'pertandingan', 'tes_berkala'].includes(String(d.context))
      ? d.context
      : 'latihan') as EvaluationContext,
    matchTitle: String(d.matchTitle || ''),
    previousOvr: Number(d.previousOvr) || 70,
    newOvr: Number(d.newOvr) || 70,
    stats: normalizeStats(d.stats),
    goalsAdded: Number(d.goalsAdded) || 0,
    assistsAdded: Number(d.assistsAdded) || 0,
    cleanSheetsAdded: Number(d.cleanSheetsAdded) || 0,
    notes: String(d.notes || ''),
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
  };
}

function docToAnnouncement(id: string, d: Record<string, unknown>): Announcement {
  return {
    id: String(d.id || id),
    title: String(d.title || ''),
    content: String(d.content || ''),
    category: (['penting', 'jadwal', 'pertandingan', 'umum'].includes(String(d.category))
      ? d.category
      : 'umum') as AnnouncementCategory,
    pinned: Boolean(d.pinned),
    authorName: String(d.authorName || ''),
    authorRole: d.authorRole === 'coach' ? 'coach' : 'admin',
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
  };
}

function docToReport(id: string, d: Record<string, unknown>): SemesterReport {
  return {
    id: String(d.id || id),
    semester: String(d.semester || DEFAULT_SEMESTER),
    playerId: String(d.playerId || ''),
    attendancePct: Number(d.attendancePct) || 0,
    totalSessions: Number(d.totalSessions) || 0,
    presentCount: Number(d.presentCount) || 0,
    ovrScore: Number(d.ovrScore) || 70,
    predicate: String(d.predicate || 'Baik (B)') as GradePredicate,
    description: String(d.description || ''),
    coachName: String(d.coachName || ''),
    status: d.status === 'final' ? 'final' : 'draft',
    publishedAt: d.publishedAt ? String(d.publishedAt) : null,
    updatedAt: toIsoString(d.updatedAt, new Date().toISOString()),
  };
}

function docToNotification(id: string, d: Record<string, unknown>): AppNotification {
  return {
    id: String(d.id || id),
    targetRole: (['all', 'player', 'coach', 'admin'].includes(String(d.targetRole))
      ? d.targetRole
      : 'all') as AppNotification['targetRole'],
    targetPlayerId: d.targetPlayerId ? String(d.targetPlayerId) : null,
    type: (['jadwal', 'absensi', 'fut_update', 'pengumuman', 'raport', 'seleksi', 'analisis'].includes(String(d.type))
      ? d.type
      : 'pengumuman') as AppNotification['type'],
    title: String(d.title || ''),
    message: String(d.message || ''),
    readBy: Array.isArray(d.readBy) ? d.readBy.map((x) => String(x)) : [],
    createdAt: toIsoString(d.createdAt, new Date().toISOString()),
  };
}

// ---------- AUTH & LINKING ----------
export function isGoogleVerifiedUser(firebaseUser: User | null): boolean {
  if (!firebaseUser || firebaseUser.isAnonymous || !firebaseUser.emailVerified) return false;
  return firebaseUser.providerData.some((p) => p.providerId === 'google.com') || Boolean(firebaseUser.email);
}

export async function isAdminUser(firebaseUser: User | null): Promise<boolean> {
  if (!isGoogleVerifiedUser(firebaseUser) || !firebaseUser) return false;
  if (firebaseUser.email?.toLowerCase() === ADMIN_EMAIL && firebaseUser.emailVerified) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', firebaseUser.uid));
    return snap.exists();
  } catch {
    return false;
  }
}

async function derivePasscodeHashHex(code: string, saltHex: string): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(code),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const saltBytes = new Uint8Array(saltHex.match(/.{1,2}/g)?.map((b) => parseInt(b, 16)) || []);
  const bits = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    256
  );
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

function constantTimeEqualHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export type AdminPasscodeMode = 'env' | 'firestore_configured' | 'needs_setup';

export async function getAdminPasscodeSetupState(firebaseUser: User): Promise<{ mode: AdminPasscodeMode }> {
  try {
    const idToken = await firebaseUser.getIdToken();
    const res = await fetch('/api/admin/passcode-status', {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (res.ok) {
      const data = (await res.json()) as { envConfigured?: boolean };
      if (data.envConfigured) {
        return { mode: 'env' };
      }
    }
  } catch {
    // Fallback to Firestore passcode state check
  }

  const snap = await getDoc(doc(db, 'adminConfig', 'passcode'));
  if (snap.exists()) {
    const d = snap.data() as { salt?: string; hashHex?: string };
    if (d.salt && d.hashHex) {
      return { mode: 'firestore_configured' };
    }
  }
  return { mode: 'needs_setup' };
}

export async function claimInitialAdminPasscode(firebaseUser: User, newCodeInput: string): Promise<void> {
  const newCode = newCodeInput.trim();
  if (newCode.length < 6 || newCode.length > 64) {
    throw new Error('Kode akses Admin minimal 6 karakter dan maksimal 64 karakter.');
  }

  const saltBytes = new Uint8Array(16);
  window.crypto.getRandomValues(saltBytes);
  const salt = Array.from(saltBytes, (b) => b.toString(16).padStart(2, '0')).join('');
  const hashHex = await derivePasscodeHashHex(newCode, salt);

  await setDoc(doc(db, 'adminConfig', 'passcode'), {
    salt,
    hashHex,
    updatedByEmail: (firebaseUser.email || ADMIN_EMAIL).slice(0, 160),
    updatedAt: serverTimestamp(),
  });
}

export async function verifyAdminPasscode(firebaseUser: User, suppliedInput: string): Promise<void> {
  const supplied = suppliedInput.trim();
  if (!supplied) {
    throw new Error('Masukkan kode akses Admin.');
  }

  const state = await getAdminPasscodeSetupState(firebaseUser);
  if (state.mode === 'env') {
    const idToken = await firebaseUser.getIdToken();
    const res = await fetch('/api/admin/verify-code', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ accessCode: supplied }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!res.ok || !data.ok) {
      throw new Error(data.error || 'Kode akses Admin tidak sesuai.');
    }
    return;
  }

  if (state.mode === 'needs_setup') {
    throw new Error('Kode akses Admin belum dibuat. Silakan atur kode akses terlebih dahulu.');
  }

  const snap = await getDoc(doc(db, 'adminConfig', 'passcode'));
  const d = (snap.data() || {}) as { salt?: string; hashHex?: string };
  if (!d.salt || !d.hashHex) {
    throw new Error('Konfigurasi kode akses Admin tidak ditemukan.');
  }
  const computed = await derivePasscodeHashHex(supplied, d.salt);
  if (!constantTimeEqualHex(computed, d.hashHex)) {
    throw new Error('Kode akses Admin tidak sesuai.');
  }
}

export async function updateAdminPasscode(
  firebaseUser: User,
  currentCodeInput: string,
  newCodeInput: string
): Promise<void> {
  const state = await getAdminPasscodeSetupState(firebaseUser);
  if (state.mode === 'env') {
    throw new Error('Kode akses Admin dikelola melalui Secrets / Environment server.');
  }
  if (state.mode === 'firestore_configured') {
    await verifyAdminPasscode(firebaseUser, currentCodeInput);
  }
  await claimInitialAdminPasscode(firebaseUser, newCodeInput);
}

export async function resolveSessionAccount(firebaseUser: User): Promise<SessionUser | null> {
  if (await isAdminUser(firebaseUser)) {
    return {
      userKey: 'admin',
      role: 'admin',
      name: firebaseUser.displayName || 'Administrator',
      avatarUrl: firebaseUser.photoURL || undefined,
    };
  }

  let accSnap;
  try {
    accSnap = await getDoc(doc(db, 'userAccounts', firebaseUser.uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `userAccounts/${firebaseUser.uid}`);
  }

  if (!accSnap.exists()) return null;
  const data = accSnap.data() as Record<string, unknown>;

  if (data.role === 'player' && typeof data.playerId === 'string') {
    try {
      const playerSnap = await getDoc(doc(db, 'players', data.playerId));
      if (!playerSnap.exists()) {
        await unlinkAccount(firebaseUser.uid).catch(() => {});
        return null;
      }
      const p = docToPlayer(playerSnap.id, playerSnap.data() as Record<string, unknown>);
      if (p.status === 'nonaktif') {
        await unlinkAccount(firebaseUser.uid).catch(() => {});
        return null;
      }
      return {
        userKey: p.id,
        role: 'player',
        name: p.name,
        playerId: p.id,
        nisn: p.nisn,
        avatarUrl: p.avatarUrl,
      };
    } catch {
      await unlinkAccount(firebaseUser.uid).catch(() => {});
      return null;
    }
  }

  if (data.role === 'coach' && typeof data.coachId === 'string') {
    try {
      const coachSnap = await getDoc(doc(db, 'coaches', data.coachId));
      if (!coachSnap.exists()) {
        await unlinkAccount(firebaseUser.uid).catch(() => {});
        return null;
      }
      const c = docToCoach(coachSnap.id, coachSnap.data() as Record<string, unknown>);
      if (!c.active) {
        await unlinkAccount(firebaseUser.uid).catch(() => {});
        return null;
      }
      return {
        userKey: c.id,
        role: 'coach',
        name: c.name,
        coachId: c.id,
        coachSpecialty: c.specialty,
        avatarUrl: c.avatarUrl,
      };
    } catch {
      await unlinkAccount(firebaseUser.uid).catch(() => {});
      return null;
    }
  }

  return null;
}

async function ensureAnonymousSession(): Promise<User> {
  if (auth.currentUser && !auth.currentUser.isAnonymous) {
    await signOut(auth).catch(() => {});
  }
  if (auth.currentUser && auth.currentUser.isAnonymous) {
    return auth.currentUser;
  }
  try {
    const cred = await signInAnonymously(auth);
    return cred.user;
  } catch (err) {
    const code = (err as { code?: string } | undefined)?.code || '';
    if (code.includes('operation-not-allowed') || code.includes('admin-restricted-operation')) {
      throw new Error(
        'Metode login "Anonymous" belum diaktifkan di Firebase Console (Authentication → Sign-in method → Anonymous → Enable).'
      );
    }
    throw err;
  }
}

export async function loginWithNisnDirect(nisnInput: string): Promise<SessionUser> {
  const trimmed = nisnInput.trim();
  if (!trimmed || !/^[a-zA-Z0-9_-]{3,30}$/.test(trimmed)) {
    throw new Error('Format NISN tidak valid. Gunakan angka/huruf tanpa spasi.');
  }
  const fbUser = await ensureAnonymousSession();
  return linkPlayerAccount(fbUser, trimmed);
}

export async function loginWithCoachCodeDirect(claimCodeInput: string): Promise<SessionUser> {
  const trimmed = claimCodeInput.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(trimmed)) {
    throw new Error('Kode akses pelatih minimal 4 karakter (huruf, angka, - atau _).');
  }
  const fbUser = await ensureAnonymousSession();
  return linkCoachAccount(fbUser, trimmed);
}

export async function linkPlayerAccount(firebaseUser: User, nisnInput: string): Promise<SessionUser> {
  const nisn = sanitizeDocId(nisnInput, '');
  if (!nisnInput.trim() || !/^[a-zA-Z0-9_-]{3,30}$/.test(nisnInput.trim())) {
    throw new Error('Format NISN tidak valid. Gunakan angka/huruf tanpa spasi.');
  }

  const lookupRef = doc(db, 'playerLookups', nisn);
  const lookupSnap = await getDoc(lookupRef);
  if (!lookupSnap.exists()) {
    throw new Error('NISN tidak ditemukan. Pastikan NISN sudah didaftarkan oleh Admin.');
  }
  const lookup = lookupSnap.data() as { playerId?: string; active?: boolean };
  if (!lookup.active || !lookup.playerId) {
    throw new Error('Status akun siswa tidak aktif. Hubungi Admin.');
  }

  const accountRef = doc(db, 'userAccounts', firebaseUser.uid);
  const existingAcc = await getDoc(accountRef);
  if (existingAcc.exists()) {
    await deleteDoc(accountRef);
  }

  await setDoc(accountRef, {
    uid: firebaseUser.uid,
    role: 'player',
    playerId: lookup.playerId,
    nisn,
    displayName: (firebaseUser.displayName || `Siswa ${nisn}`).slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const playerSnap = await getDoc(doc(db, 'players', lookup.playerId));
    if (!playerSnap.exists()) {
      await deleteDoc(accountRef).catch(() => {});
      throw new Error('Profil pemain tidak ditemukan.');
    }
    const p = docToPlayer(playerSnap.id, playerSnap.data() as Record<string, unknown>);
    if (p.status === 'nonaktif') {
      await deleteDoc(accountRef).catch(() => {});
      throw new Error('Status akun siswa tidak aktif. Hubungi Admin.');
    }
    return {
      userKey: p.id,
      role: 'player',
      name: p.name,
      playerId: p.id,
      nisn: p.nisn,
      avatarUrl: p.avatarUrl,
    };
  } catch (err) {
    await deleteDoc(accountRef).catch(() => {});
    if (err instanceof Error && (err.message.includes('nonaktif') || err.message.includes('tidak ditemukan'))) {
      throw err;
    }
    throw new Error('Status akun siswa tidak aktif atau tidak ditemukan. Hubungi Admin.');
  }
}

export async function linkCoachAccount(firebaseUser: User, claimCodeInput: string): Promise<SessionUser> {
  const claimCode = claimCodeInput.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(claimCode)) {
    throw new Error('Kode akses pelatih minimal 4 karakter (huruf, angka, - atau _).');
  }

  const claimSnap = await getDoc(doc(db, 'coachClaims', claimCode));
  if (!claimSnap.exists()) {
    throw new Error('Kode akses pelatih tidak ditemukan.');
  }
  const claim = claimSnap.data() as { coachId?: string; coachSpecialty?: CoachSpecialty; active?: boolean };
  if (!claim.active || !claim.coachId) {
    throw new Error('Akun pelatih sedang dinonaktifkan oleh Admin.');
  }
  const rawSpec = String(claim.coachSpecialty || '').trim().toLowerCase();
  const coachSpecialty: CoachSpecialty =
    rawSpec === 'gk' ||
    rawSpec === 'putra' ||
    rawSpec === 'putri' ||
    rawSpec === 'asisten_putra' ||
    rawSpec === 'asisten_putri' ||
    rawSpec === 'all'
      ? (rawSpec as CoachSpecialty)
      : 'all';

  const accountRef = doc(db, 'userAccounts', firebaseUser.uid);
  const existingAcc = await getDoc(accountRef);
  if (existingAcc.exists()) {
    await deleteDoc(accountRef);
  }

  await setDoc(accountRef, {
    uid: firebaseUser.uid,
    role: 'coach',
    coachId: claim.coachId,
    coachSpecialty,
    claimCode,
    displayName: (firebaseUser.displayName || 'Pelatih').slice(0, 120),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  try {
    const coachSnap = await getDoc(doc(db, 'coaches', claim.coachId));
    if (!coachSnap.exists()) {
      await deleteDoc(accountRef).catch(() => {});
      throw new Error('Profil pelatih tidak ditemukan.');
    }
    const c = docToCoach(coachSnap.id, coachSnap.data() as Record<string, unknown>);
    if (!c.active) {
      await deleteDoc(accountRef).catch(() => {});
      throw new Error('Akun pelatih sedang dinonaktifkan oleh Admin.');
    }
    return {
      userKey: c.id,
      role: 'coach',
      name: c.name,
      coachId: c.id,
      coachSpecialty: c.specialty,
      avatarUrl: c.avatarUrl,
    };
  } catch (err) {
    await deleteDoc(accountRef).catch(() => {});
    if (err instanceof Error && (err.message.includes('dinonaktifkan') || err.message.includes('tidak ditemukan'))) {
      throw err;
    }
    throw new Error('Akun pelatih sedang dinonaktifkan atau tidak ditemukan.');
  }
}

export async function unlinkAccount(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'userAccounts', uid));
}

// ---------- PUBLIC SHOWCASE ----------
export interface PublicShowcaseData {
  clubSettings: ClubSettings;
  gallery: GalleryItem[];
  coaches: Coach[];
}

export async function fetchPublicShowcase(): Promise<PublicShowcaseData> {
  let clubSettings = { ...DEFAULT_CLUB_SETTINGS };
  let gallery: GalleryItem[] = [];
  let coaches: Coach[] = [];

  try {
    const settingsSnap = await getDoc(doc(db, 'clubSettings', 'main'));
    if (settingsSnap.exists()) {
      clubSettings = docToClubSettings(settingsSnap.data() as Record<string, unknown>);
    }
  } catch {
    // Fallback to default settings if unseeded
  }

  try {
    const galSnap = await getDocs(query(collection(db, 'gallery'), where('isPublic', '==', true), limit(40)));
    gallery = galSnap.docs
      .map((d) => docToGallery(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.createdAt.localeCompare(a.createdAt));
  } catch {
    gallery = [];
  }

  try {
    const coachSnap = await getDocs(
      query(collection(db, 'coaches'), where('isPublic', '==', true), where('active', '==', true), limit(30))
    );
    const loaded = await Promise.all(
      coachSnap.docs.map(async (cDoc) => {
        let photos: CoachActivityPhoto[] = [];
        try {
          const pSnap = await getDocs(query(collection(db, 'coaches', cDoc.id, 'activityPhotos'), limit(20)));
          photos = pSnap.docs.map((p) => {
            const pd = p.data() as Record<string, unknown>;
            return {
              id: String(pd.id || p.id),
              imageUrl: String(pd.imageUrl || ''),
              caption: String(pd.caption || ''),
              date: String(pd.date || ''),
            };
          });
        } catch {
          photos = [];
        }
        return docToCoach(cDoc.id, cDoc.data() as Record<string, unknown>, photos);
      })
    );
    coaches = sortCoaches(loaded);
  } catch {
    coaches = [];
  }

  return { clubSettings, gallery, coaches };
}

export function subscribePublicShowcase(
  onUpdate: (patch: Partial<PublicShowcaseData>) => void
): Unsubscribe {
  const unsubs: Unsubscribe[] = [];

  unsubs.push(
    onSnapshot(
      doc(db, 'clubSettings', 'main'),
      (snap) => {
        if (snap.exists()) {
          onUpdate({ clubSettings: docToClubSettings(snap.data() as Record<string, unknown>) });
        }
      },
      () => {
        // Ignore transient offline/unseeded error on public screen
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'gallery'), where('isPublic', '==', true), limit(40)),
      (snap) => {
        const gallery = snap.docs
          .map((d) => docToGallery(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.createdAt.localeCompare(a.createdAt));
        onUpdate({ gallery });
      },
      () => {
        onUpdate({ gallery: [] });
      }
    )
  );

  unsubs.push(
    onSnapshot(
      query(collection(db, 'coaches'), where('isPublic', '==', true), where('active', '==', true), limit(30)),
      (snap) => {
        void Promise.all(
          snap.docs.map(async (cDoc) => {
            let photos: CoachActivityPhoto[] = [];
            try {
              const pSnap = await getDocs(
                query(collection(db, 'coaches', cDoc.id, 'activityPhotos'), limit(20))
              );
              photos = pSnap.docs.map((p) => {
                const pd = p.data() as Record<string, unknown>;
                return {
                  id: String(pd.id || p.id),
                  imageUrl: String(pd.imageUrl || ''),
                  caption: String(pd.caption || ''),
                  date: String(pd.date || ''),
                };
              });
            } catch {
              photos = [];
            }
            return docToCoach(cDoc.id, cDoc.data() as Record<string, unknown>, photos);
          })
        )
          .then((loaded) => onUpdate({ coaches: sortCoaches(loaded) }))
          .catch(() => onUpdate({ coaches: [] }));
      },
      () => {
        onUpdate({ coaches: [] });
      }
    )
  );

  return () => {
    unsubs.forEach((u) => u());
  };
}

export async function syncPublicPlayerCount(knownCurrentCount?: number): Promise<number> {
  const countSnap = await getCountFromServer(collection(db, 'players'));
  const count = Math.max(0, Math.min(5000, countSnap.data().count));
  if (typeof knownCurrentCount === 'number' && knownCurrentCount === count) {
    return count;
  }
  await setDoc(
    doc(db, 'clubSettings', 'main'),
    { playerCount: count, updatedAt: serverTimestamp() },
    { merge: true }
  );
  return count;
}

// ---------- INITIAL SEEDING (ADMIN ONLY, GUARDED BY appMeta/seed) ----------
export async function seedFirestoreIfNeeded(): Promise<void> {
  const seedSnap = await getDoc(doc(db, 'appMeta', 'seed'));
  if (seedSnap.exists() && seedSnap.data()?.seeded === true) {
    const settingsSnap = await getDoc(doc(db, 'clubSettings', 'main')).catch(() => null);
    const currentCount = settingsSnap?.exists() ? settingsSnap.data()?.playerCount : undefined;
    await syncPublicPlayerCount(typeof currentCount === 'number' ? currentCount : undefined).catch(() => {});
    return;
  }

  // Double-check if both clubSettings and players already exist to stay idempotent
  const [existingSettings, existingPlayers] = await Promise.all([
    getDoc(doc(db, 'clubSettings', 'main')),
    getDocs(query(collection(db, 'players'), limit(1))),
  ]);
  if (existingSettings.exists() && !existingPlayers.empty) {
    await setDoc(doc(db, 'appMeta', 'seed'), { seeded: true, seededAt: serverTimestamp() });
    const currentCount = existingSettings.data()?.playerCount;
    await syncPublicPlayerCount(typeof currentCount === 'number' ? currentCount : undefined).catch(() => {});
    return;
  }

  const batch = writeBatch(db);

  // 1. Club settings (playerCount synced right below after initialPlayers defined)
  batch.set(doc(db, 'clubSettings', 'main'), {
    ...DEFAULT_CLUB_SETTINGS,
    playerCount: 16,
    updatedAt: serverTimestamp(),
  });

  // 2. Initial Players + Lookups
  const initialPlayers: Array<{
    id: string;
    nisn: string;
    name: string;
    className: string;
    position: FutsalPosition;
    jerseyNumber: number;
    avatarUrl: string;
    stats: FutStats;
    goals: number;
    assists: number;
    matchesPlayed: number;
    cleanSheets: number;
  }> = [
    {
      id: 'ply_1',
      nisn: '0091234001',
      name: 'Raka Pratama Wijaya',
      className: 'IX-A',
      position: 'PIV',
      jerseyNumber: 9,
      avatarUrl: STRIKER_AVATAR,
      stats: { pac: 84, sho: 87, pas: 79, dri: 85, def: 58, phy: 81 },
      goals: 14,
      assists: 6,
      matchesPlayed: 11,
      cleanSheets: 0,
    },
    {
      id: 'ply_2',
      nisn: '0091234002',
      name: 'Bagas Maulana',
      className: 'IX-B',
      position: 'GK',
      jerseyNumber: 1,
      avatarUrl: KEEPER_AVATAR,
      stats: { pac: 83, sho: 85, pas: 78, dri: 86, def: 71, phy: 84 },
      goals: 0,
      assists: 2,
      matchesPlayed: 11,
      cleanSheets: 5,
    },
    {
      id: 'ply_3',
      nisn: '0091234003',
      name: 'Fajar Ramadhan',
      className: 'VIII-A',
      position: 'FLK',
      jerseyNumber: 7,
      avatarUrl: STRIKER_AVATAR,
      stats: { pac: 88, sho: 79, pas: 82, dri: 86, def: 64, phy: 75 },
      goals: 9,
      assists: 11,
      matchesPlayed: 11,
      cleanSheets: 0,
    },
    {
      id: 'ply_4',
      nisn: '0091234004',
      name: 'Dimas Aditya Putra',
      className: 'IX-C',
      position: 'ANC',
      jerseyNumber: 4,
      avatarUrl: '',
      stats: { pac: 74, sho: 70, pas: 84, dri: 76, def: 85, phy: 83 },
      goals: 3,
      assists: 8,
      matchesPlayed: 10,
      cleanSheets: 0,
    },
    {
      id: 'ply_5',
      nisn: '0091234005',
      name: 'Alif Hidayatullah',
      className: 'VIII-B',
      position: 'FLK',
      jerseyNumber: 11,
      avatarUrl: '',
      stats: { pac: 83, sho: 75, pas: 78, dri: 82, def: 62, phy: 74 },
      goals: 7,
      assists: 7,
      matchesPlayed: 10,
      cleanSheets: 0,
    },
    {
      id: 'ply_6',
      nisn: '0091234006',
      name: 'Naufal Hakim',
      className: 'VIII-C',
      position: 'ANC',
      jerseyNumber: 5,
      avatarUrl: '',
      stats: { pac: 72, sho: 65, pas: 79, dri: 73, def: 81, phy: 80 },
      goals: 2,
      assists: 5,
      matchesPlayed: 9,
      cleanSheets: 0,
    },
    {
      id: 'ply_7',
      nisn: '0091234007',
      name: 'Zaki Permana',
      className: 'VII-A',
      position: 'PIV',
      jerseyNumber: 10,
      avatarUrl: '',
      stats: { pac: 76, sho: 78, pas: 72, dri: 77, def: 52, phy: 73 },
      goals: 6,
      assists: 3,
      matchesPlayed: 8,
      cleanSheets: 0,
    },
    {
      id: 'ply_8',
      nisn: '0091234008',
      name: 'Rizky Fathurrahman',
      className: 'VII-B',
      position: 'GK',
      jerseyNumber: 12,
      avatarUrl: KEEPER_AVATAR,
      stats: { pac: 75, sho: 76, pas: 72, dri: 78, def: 66, phy: 76 },
      goals: 0,
      assists: 0,
      matchesPlayed: 5,
      cleanSheets: 2,
    },
  ];

  for (const p of initialPlayers) {
    const ovr = calculateFutOvr(p.position, p.stats);
    batch.set(doc(db, 'players', p.id), {
      ...p,
      gender: 'Putra',
      status: 'aktif',
      ovr,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'playerLookups', p.nisn), {
      playerId: p.id,
      active: true,
      updatedAt: serverTimestamp(),
    });
  }

  // 3. Initial Coaches (Tim Putra, Tim Putri / Asisten, Pelatih Penjaga Gawang)
  const initialCoaches: Array<{
    id: string;
    name: string;
    title: string;
    specialty: CoachSpecialty;
    claimCode: string;
    avatarUrl: string;
    bio: string;
    license: string;
    playingHistory: string[];
    coachingHistory: string[];
    displayOrder: number;
  }> = [
    {
      id: 'coach_kepala',
      name: 'Coach Deden Pratama',
      title: 'Pelatih Kepala',
      specialty: 'putra',
      claimCode: 'PELATIH01',
      avatarUrl: '',
      bio: 'Pelatih kepala ekstrakurikuler futsal SMPN 2 Ciamis yang berfokus pada pembinaan teknik dasar, rotasi 1-2-1, dan pembentukan karakter pelajar berprestasi.',
      license: 'Lisensi Pelatih Futsal Nasional Level 1 PSSI / FFI',
      playingHistory: ['PSGC Ciamis U-21 (2015–2017)', 'Tim Futsal Kab. Ciamis Porprov Jabar (2018)'],
      coachingHistory: ['Pelatih Kepala Nedacis Futsal SMPN 2 Ciamis (2022–Sekarang)', 'Juara Liga Pelajar Priangan Timur (2024)'],
      displayOrder: 1,
    },
    {
      id: 'coach_asisten',
      name: 'Coach Rizki Fauzan',
      title: 'Asisten Pelatih',
      specialty: 'putra',
      claimCode: 'ASISTEN01',
      avatarUrl: '',
      bio: 'Mendampingi pelatih kepala dalam menyusun latihan fisik, pemanasan spesifik, dan analisis transisi pertandingan.',
      license: 'Sertifikat Kepelatihan Futsal Dasar FFI',
      playingHistory: ['UKM Futsal Universitas Galuh (2018–2021)'],
      coachingHistory: ['Asisten Pelatih Nedacis Futsal SMPN 2 Ciamis (2023–Sekarang)'],
      displayOrder: 2,
    },
    {
      id: 'coach_gk',
      name: 'Coach Hendra Gunawan',
      title: 'Pelatih Penjaga Gawang',
      specialty: 'gk',
      claimCode: 'KIPER01',
      avatarUrl: KEEPER_AVATAR,
      bio: 'Spesialis pembinaan penjaga gawang futsal meliputi refleks jarak dekat, teknik blok split-save, serta distribusi bola cepat.',
      license: 'Kursus Pelatih Kiper Futsal Regional Jawa Barat',
      playingHistory: ['Kiper Futsal Liga Nusantara Jabar (2017–2020)'],
      coachingHistory: ['Pelatih Kiper Nedacis Futsal SMPN 2 Ciamis (2024–Sekarang)'],
      displayOrder: 3,
    },
  ];

  for (const c of initialCoaches) {
    const hint = maskCodeHint(c.claimCode);
    batch.set(doc(db, 'coaches', c.id), {
      id: c.id,
      name: c.name,
      title: c.title,
      specialty: c.specialty,
      avatarUrl: c.avatarUrl,
      bio: c.bio,
      license: c.license,
      playingHistory: c.playingHistory,
      coachingHistory: c.coachingHistory,
      displayOrder: c.displayOrder,
      active: true,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'coachClaims', c.claimCode), {
      coachId: c.id,
      coachSpecialty: c.specialty,
      codeHint: hint,
      active: true,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'coachSecrets', c.id), {
      coachId: c.id,
      claimCode: c.claimCode,
      codeHint: hint,
      updatedAt: serverTimestamp(),
    });
  }

  // 4. Gallery items
  const gallerySeeds = [
    {
      id: 'gal_seed_1',
      title: 'Latihan Taktik & Rotasi Diamond 1-2-1',
      caption: 'Sesi latihan sore tim inti Nedacis Futsal di lapangan SMPN 2 Ciamis menjelang Liga Pelajar.',
      category: 'latihan',
      eventDate: '2026-11-24',
      imageUrl: '/src/assets/images/hero_futsal_court_1796372631744.jpg',
      uploadedBy: 'Administrator',
      isPublic: true,
    },
    {
      id: 'gal_seed_2',
      title: 'Program Khusus Penjaga Gawang (GK)',
      caption: 'Latihan refleks jarak dekat, diving, dan distribusi bola cepat bagi kiper skuad utama & junior.',
      category: 'latihan',
      eventDate: '2026-11-26',
      imageUrl: KEEPER_AVATAR,
      uploadedBy: 'Administrator',
      isPublic: true,
    },
    {
      id: 'gal_seed_3',
      title: 'Sparring Kemenangan 4-2 di GOR Galuh Taruna',
      caption: 'Momen pertandingan persahabatan antarsekolah Kabupaten Ciamis dengan performa tajam lini serang.',
      category: 'pertandingan',
      eventDate: '2026-11-21',
      imageUrl: STRIKER_AVATAR,
      uploadedBy: 'Administrator',
      isPublic: true,
    },
  ];
  for (const g of gallerySeeds) {
    batch.set(doc(db, 'gallery', g.id), {
      ...g,
      createdAt: serverTimestamp(),
    });
  }

  // 5. Training Programs
  const prog1Drills: TrainingDrill[] = [
    {
      phase: 'Pemanasan',
      title: 'Dynamic Mobility & Rondo 4v1 Sentuhan Sol',
      durationMinutes: 20,
      description: 'Jogging ringan keliling lapangan diikuti peregangan dinamis, lalu rondo 4v1 menggunakan kontrol telapak kaki (sole control).',
      coachingPoints: 'Jaga badan terbuka ke ruang kosong dan komunikasi sebelum bola datang.',
    },
    {
      phase: 'Inti Teknik',
      title: 'Segitiga Passing & Rotasi Flank–Pivot',
      durationMinutes: 30,
      description: 'Latihan umpan kombinasi 3 pemain (Anchor-Flank-Pivot) dengan wall-pass dan diagonal run ke tiang jauh.',
      coachingPoints: 'Umpan datar keras mengarah ke kaki terjauh rekan; ikuti bola dengan support angle.',
    },
    {
      phase: 'Taktik & Sistem',
      title: 'Pola Diamond 1-2-1 Menghadapi High Press',
      durationMinutes: 30,
      description: 'Simulasi keluar dari tekanan tinggi lawan dari kick-in dan build-up kiper dengan memanfaatkan turunnya Pivot.',
      coachingPoints: 'Kiper siap menjadi opsi back-pass; hindari dribel berisiko di zona pertahanan sendiri.',
    },
    {
      phase: 'Game Situasional',
      title: 'Small-Sided Game 4v4 + Kiper (Aturan 2 Sentuhan)',
      durationMinutes: 30,
      description: 'Permainan penuh 2x12 menit dengan syarat gol sah setelah minimal 4 umpan beruntun.',
      coachingPoints: 'Disiplin transisi bertahan seketika kehilangan bola.',
    },
    {
      phase: 'Pendinginan',
      title: 'Jogging Pelan & Static Stretching + Evaluasi',
      durationMinutes: 10,
      description: 'Pendinginan otot paha, hamstring, betis, serta sesi umpan balik singkat pelatih.',
      coachingPoints: 'Pastikan hidrasi terpenuhi dan catat aspek perbaikan individu.',
    },
  ];

  const prog2Drills: TrainingDrill[] = [
    {
      phase: 'Pemanasan',
      title: 'Agility Ladder & Reaksi Sprint 10 Meter',
      durationMinutes: 20,
      description: 'Latihan kelincahan kaki di ladder dilanjutkan sprint pendek 5–10 meter merespons aba-aba visual.',
      coachingPoints: 'Pusat gravitasi rendah saat mengubah arah.',
    },
    {
      phase: 'Inti Teknik',
      title: 'First-Touch Turn & Finishing Tiang Kedua',
      durationMinutes: 35,
      description: 'Pivot menerima bola membelakangi gawang, melakukan roll-turn atau lay-off ke Flank untuk finishing tiang kedua.',
      coachingPoints: 'Gunakan toe-poke atau punggung kaki saat ruang tembak sempit.',
    },
    {
      phase: 'Taktik & Sistem',
      title: 'Transisi Defensif 3v2 & Cover Zona Tengah',
      durationMinutes: 25,
      description: 'Latihan menghadapi serangan balik cepat lawan agar memperlambat tempo dan menutup jalur tiang jauh.',
      coachingPoints: 'Bek pertama mengulur waktu (delay), bek kedua menutup garis umpan silang.',
    },
    {
      phase: 'Game Situasional',
      title: 'Simulasi Pertandingan & Situasi Power Play',
      durationMinutes: 30,
      description: 'Simulasi 5v4 kiper terbang selama 10 menit terakhir untuk melatih ketenangan rotasi bola.',
      coachingPoints: 'Jaga jarak antar pemain maksimal 6–7 meter agar tidak mudah dipotong.',
    },
    {
      phase: 'Pendinginan',
      title: 'Recovery Stretching & Review Taktik',
      durationMinutes: 10,
      description: 'Peregangan statis menyeluruh dan penguatan mental menjelang uji coba.',
      coachingPoints: 'Jaga pola istirahat dan nutrisi menjelang laga.',
    },
  ];

  batch.set(doc(db, 'trainingPrograms', 'prg_1'), {
    id: 'prg_1',
    title: 'Fondasi Rondo, Kontrol Sol & Rotasi Diamond 1-2-1',
    focusArea: 'Passing, Kontrol Bola & Build-up',
    targetAttributes: ['PAS', 'DRI'],
    level: 'Menengah',
    durationMinutes: 120,
    equipment: '20 cone, 8 bola futsal ukuran 4, 2 set rompi warna, peluit, stopwatch',
    objective: 'Meningkatkan akurasi umpan pendek satu-dua sentuhan dan kelancaran sirkulasi bola formasi 1-2-1.',
    progressionNote: 'Tahap 1 (Fondasi): Membangun kualitas penguasaan bola dan komunikasi dasar sebelum masuk ke materi transisi cepat.',
    drills: prog1Drills,
    createdBy: 'Coach Deden Pratama',
    source: 'manual',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'trainingPrograms', 'prg_2'), {
    id: 'prg_2',
    title: 'Transisi Cepat, Finishing Tiang Kedua & Power Play',
    focusArea: 'Transisi Bertahan-Menyerang & Penyelesaian Akhir',
    targetAttributes: ['SHO', 'DEF', 'PHY'],
    level: 'Kompetitif',
    durationMinutes: 120,
    equipment: '16 cone, agility ladder, 10 bola futsal, gawang portable, papan taktik',
    objective: 'Mempertajam penyelesaian akhir tiang kedua serta ketangguhan transisi bertahan saat kalah jumlah.',
    progressionNote: 'Tahap 2 (Lanjutan dari Program Fondasi): Mengaplikasikan akurasi passing ke dalam kecepatan transisi.',
    drills: prog2Drills,
    createdBy: 'Coach Deden Pratama',
    source: 'manual',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 6. Schedules
  const schedulesSeeds = [
    {
      id: 'sch_1',
      title: 'Latihan Teknik Dasar & Passing Segitiga',
      activityType: 'latihan_rutin',
      date: '2026-11-10',
      startTime: '15:30',
      endTime: '17:30',
      location: 'Lapangan Futsal SMPN 2 Ciamis',
      coachName: 'Coach Deden Pratama',
      notes: 'Fokus kontrol sol sepatu dan akurasi umpan pendek satu sentuhan.',
      status: 'selesai',
      semester: DEFAULT_SEMESTER,
      programId: 'prg_1',
    },
    {
      id: 'sch_2',
      title: 'Latihan Fisik & Daya Tahan Interval',
      activityType: 'latihan_fisik',
      date: '2026-11-14',
      startTime: '15:30',
      endTime: '17:30',
      location: 'Lapangan Futsal SMPN 2 Ciamis',
      coachName: 'Coach Deden Pratama',
      notes: 'Bawa sepatu running dan botol minum pribadi.',
      status: 'selesai',
      semester: DEFAULT_SEMESTER,
      programId: null,
    },
    {
      id: 'sch_3',
      title: 'Sparring Persahabatan vs SMPN 1 Ciamis',
      activityType: 'sparring',
      date: '2026-11-21',
      startTime: '15:00',
      endTime: '17:30',
      location: 'GOR Gelanggang Galuh Taruna Ciamis',
      coachName: 'Coach Deden Pratama',
      notes: 'Menggunakan jersey utama Navy-Gold. Kumpul 30 menit sebelum kick-off.',
      status: 'selesai',
      semester: DEFAULT_SEMESTER,
      programId: null,
    },
    {
      id: 'sch_4',
      title: 'Tes Berkala Skill & Finishing Quarter',
      activityType: 'tes_berkala',
      date: '2026-11-28',
      startTime: '15:30',
      endTime: '17:30',
      location: 'Lapangan Futsal SMPN 2 Ciamis',
      coachName: 'Coach Deden Pratama',
      notes: 'Evaluasi pembaruan kartu FUT bulan November.',
      status: 'selesai',
      semester: DEFAULT_SEMESTER,
      programId: null,
    },
    {
      id: 'sch_5',
      title: 'Transisi Cepat, Finishing Tiang Kedua & Power Play',
      activityType: 'latihan_rutin',
      date: '2026-12-05',
      startTime: '15:30',
      endTime: '17:30',
      location: 'Lapangan Futsal SMPN 2 Ciamis',
      coachName: 'Coach Deden Pratama',
      notes: 'Wajib membawa shin guard (pelindung tulang kering). Mengacu pada Program Tahap 2.',
      status: 'terjadwal',
      semester: DEFAULT_SEMESTER,
      programId: 'prg_2',
    },
    {
      id: 'sch_6',
      title: 'Uji Coba Liga Pelajar Ciamis U-15',
      activityType: 'sparring',
      date: '2026-12-12',
      startTime: '08:30',
      endTime: '11:30',
      location: 'GOR Ciamis Arena',
      coachName: 'Coach Deden Pratama',
      notes: 'Skuad inti dan pelapis wajib hadir tepat waktu.',
      status: 'terjadwal',
      semester: DEFAULT_SEMESTER,
      programId: null,
    },
  ];
  for (const s of schedulesSeeds) {
    batch.set(doc(db, 'schedules', s.id), {
      ...s,
      activeSessionToken: null,
      sessionActivatedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // Commit base entities (players, schedules, coaches, clubSettings, gallery, programs) first
  await batch.commit();

  const batch2 = writeBatch(db);

  // 7. Attendance for past 4 sessions
  const pastSchedules = schedulesSeeds.slice(0, 4);
  initialPlayers.forEach((p, idx) => {
    pastSchedules.forEach((sch, sIdx) => {
      let status: AttendanceStatus = 'hadir';
      if (idx === 3 && sIdx === 1) status = 'izin';
      if (idx === 5 && sIdx === 2) status = 'sakit';
      if (idx === 6 && sIdx === 0) status = 'izin';
      if (idx === 7 && sIdx === 1) status = 'alpa';
      const attId = `${sch.id}__${p.id}`;
      batch2.set(doc(db, 'attendance', attId), {
        id: attId,
        scheduleId: sch.id,
        playerId: p.id,
        status,
        method: sIdx % 2 === 0 ? 'barcode_siswa' : 'manual',
        sessionToken: null,
        recordedBy: 'Coach Deden Pratama',
        recordedAt: `${sch.date}T15:35:00.000Z`,
        notes: status === 'izin' ? 'Izin acara keluarga' : status === 'sakit' ? 'Surat keterangan sakit' : '',
      });
    });
  });

  // 8. Evaluations
  const evalSeeds = [
    {
      id: 'evl_seed_1',
      playerId: 'ply_1',
      context: 'latihan',
      matchTitle: 'Evaluasi Awal Semester',
      previousOvr: 79,
      newOvr: 81,
      stats: { pac: 82, sho: 83, pas: 76, dri: 82, def: 56, phy: 78 },
      goalsAdded: 2,
      assistsAdded: 1,
      cleanSheetsAdded: 0,
      notes: 'Penempatan posisi pivot sangat baik, tingkatkan akurasi kaki kiri.',
    },
    {
      id: 'evl_seed_2',
      playerId: 'ply_1',
      context: 'pertandingan',
      matchTitle: 'Sparring vs SMPN 1 Ciamis (4-2)',
      previousOvr: 81,
      newOvr: 83,
      stats: { pac: 84, sho: 87, pas: 79, dri: 85, def: 58, phy: 81 },
      goalsAdded: 3,
      assistsAdded: 1,
      cleanSheetsAdded: 0,
      notes: 'Mencetak hat-trick dan menjaga tempo serangan tim.',
    },
    {
      id: 'evl_seed_3',
      playerId: 'ply_2',
      context: 'pertandingan',
      matchTitle: 'Sparring vs SMPN 1 Ciamis (4-2)',
      previousOvr: 81,
      newOvr: 83,
      stats: { pac: 83, sho: 85, pas: 78, dri: 86, def: 71, phy: 84 },
      goalsAdded: 0,
      assistsAdded: 1,
      cleanSheetsAdded: 1,
      notes: 'Refleks penyelamatan jarak dekat meningkat drastis dan distribusi bola akurat.',
    },
    {
      id: 'evl_seed_4',
      playerId: 'ply_3',
      context: 'tes_berkala',
      matchTitle: 'Tes Berkala November 2026',
      previousOvr: 80,
      newOvr: 83,
      stats: { pac: 88, sho: 79, pas: 82, dri: 86, def: 64, phy: 75 },
      goalsAdded: 2,
      assistsAdded: 3,
      cleanSheetsAdded: 0,
      notes: 'Kecepatan sprint dan dribel 1v1 di sisi flank sangat eksplosif.',
    },
  ];
  for (const ev of evalSeeds) {
    batch2.set(doc(db, 'evaluations', ev.id), {
      ...ev,
      evaluatorName: 'Coach Deden Pratama',
      evaluatorRole: 'coach',
      createdAt: serverTimestamp(),
    });
  }

  // 9. Announcements
  batch2.set(doc(db, 'announcements', 'ann_seed_1'), {
    id: 'ann_seed_1',
    title: 'Persiapan Seleksi Tim Inti Gala Siswa Ciamis 2026',
    content:
      'Seluruh anggota aktif ekstrakurikuler Futsal SMPN 2 Ciamis diharapkan menjaga kedisiplinan kehadiran minimal 85% serta mengikuti tes fisik & teknik berkala. Kartu FUT terbaru menjadi salah satu pertimbangan penentuan line-up turnamen.',
    category: 'penting',
    pinned: true,
    authorName: 'Coach Deden Pratama',
    authorRole: 'coach',
    createdAt: serverTimestamp(),
  });
  batch2.set(doc(db, 'announcements', 'ann_seed_2'), {
    id: 'ann_seed_2',
    title: 'Wajib Membawa Perlengkapan Latihan Lengkap & Air Minum',
    content:
      'Setiap sesi latihan di Lapangan SMPN 2 Ciamis maupun GOR, pemain wajib memakai sepatu futsal sol karet (non-marking), kaus kaki panjang, dan deker (shin guard).',
    category: 'umum',
    pinned: false,
    authorName: 'Admin Ekskul Futsal',
    authorRole: 'admin',
    createdAt: serverTimestamp(),
  });

  // 10. Initial Notification
  batch2.set(doc(db, 'notifications', 'ntf_seed_1'), {
    id: 'ntf_seed_1',
    targetRole: 'all',
    targetPlayerId: null,
    type: 'jadwal',
    title: 'Pengingat Jadwal Latihan Taktik',
    message: 'Latihan Transisi Cepat & Power Play dijadwalkan pada sesi berikutnya pukul 15:30 WIB di Lapangan Futsal SMPN 2 Ciamis.',
    readBy: [],
    createdAt: serverTimestamp(),
  });

  // 11. Sentinel
  batch2.set(doc(db, 'appMeta', 'seed'), {
    seeded: true,
    seededAt: serverTimestamp(),
  });

  await batch2.commit();
}

// ---------- REAL-TIME ROLE-SCOPED SUBSCRIPTIONS ----------
export interface LiveStoreState {
  clubSettings: ClubSettings;
  players: Player[];
  coaches: Coach[];
  gallery: GalleryItem[];
  schedules: TrainingSchedule[];
  programs: TrainingProgram[];
  teamSelections: TeamSelection[];
  matchAnalyses: MatchAnalysis[];
  attendance: AttendanceRecord[];
  evaluations: SkillEvaluation[];
  announcements: Announcement[];
  reports: SemesterReport[];
  notifications: AppNotification[];
}

export function createEmptyStoreState(): LiveStoreState {
  return {
    clubSettings: { ...DEFAULT_CLUB_SETTINGS },
    players: [],
    coaches: [],
    gallery: [],
    schedules: [],
    programs: [],
    teamSelections: [],
    matchAnalyses: [],
    attendance: [],
    evaluations: [],
    announcements: [],
    reports: [],
    notifications: [],
  };
}

export function subscribeAllData(
  user: SessionUser,
  onUpdate: (patch: Partial<LiveStoreState>) => void,
  onSessionInvalidated?: (reason: string) => void,
  onSessionSynced?: (updatedUser: SessionUser) => void
): () => void {
  const unsubs: Unsubscribe[] = [];
  const photoUnsubs = new Map<string, Unsubscribe>();
  let disposed = false;
  let sessionInvalidated = false;
  let checkingSession = false;

  const cleanupAll = () => {
    if (disposed) return;
    disposed = true;
    unsubs.forEach((u) => u());
    for (const u of photoUnsubs.values()) u();
    photoUnsubs.clear();
  };

  const handleListenerError = (err: unknown, opType: OperationType, path: string) => {
    if (disposed || sessionInvalidated) return;
    const errCode = (err as { code?: string } | undefined)?.code || '';
    const errMsg = err instanceof Error ? err.message : String(err);
    const isPermDenied = errCode === 'permission-denied' || errMsg.includes('Missing or insufficient permissions');

    if (isPermDenied && user.role !== 'admin' && onSessionInvalidated) {
      const fbUser = auth.currentUser;
      if (!fbUser) {
        sessionInvalidated = true;
        cleanupAll();
        onSessionInvalidated('Sesi login Anda telah berakhir. Silakan masuk kembali.');
        return;
      }
      if (checkingSession) return;
      checkingSession = true;
      // Verify whether the player/coach account was deleted, deactivated, or switched in another tab
      void resolveSessionAccount(fbUser)
        .then((validSession) => {
          checkingSession = false;
          if (disposed || sessionInvalidated) return;
          if (!validSession) {
            sessionInvalidated = true;
            cleanupAll();
            onSessionInvalidated('Data akun Anda telah diperbarui atau dinonaktifkan oleh Admin. Silakan masuk kembali.');
            return;
          }
          if (validSession.role !== user.role || validSession.userKey !== user.userKey) {
            sessionInvalidated = true;
            cleanupAll();
            onSessionInvalidated('Sesi akun berubah karena login baru di tab atau perangkat lain. Silakan masuk kembali.');
            return;
          }
          if (validSession.coachSpecialty !== user.coachSpecialty) {
            sessionInvalidated = true;
            cleanupAll();
            if (onSessionSynced) {
              onSessionSynced(validSession);
            } else {
              onSessionInvalidated('Peran pelatih Anda telah diperbarui oleh Admin. Silakan masuk kembali.');
            }
            return;
          }
          sessionInvalidated = true;
          cleanupAll();
          onSessionInvalidated('Akses sesi Anda berubah atau memerlukan verifikasi ulang. Silakan masuk kembali.');
        })
        .catch(() => {
          checkingSession = false;
          if (!disposed && !sessionInvalidated) {
            sessionInvalidated = true;
            cleanupAll();
            onSessionInvalidated('Sesi login Anda tidak valid atau telah berubah. Silakan masuk kembali.');
          }
        });
      return;
    }

    handleFirestoreError(err, opType, path);
  };

  // 0. Watch own userAccounts/{uid} doc so cross-tab login/logout transitions tear down listeners cleanly
  if (user.role !== 'admin' && auth.currentUser && onSessionInvalidated) {
    const expectedUid = auth.currentUser.uid;
    unsubs.push(
      onSnapshot(
        doc(db, 'userAccounts', expectedUid),
        (accSnap) => {
          if (disposed || sessionInvalidated) return;
          if (!accSnap.exists()) {
            sessionInvalidated = true;
            cleanupAll();
            onSessionInvalidated('Sesi login Anda telah berakhir. Silakan masuk kembali.');
            return;
          }
          const accData = accSnap.data() as Record<string, unknown>;
          const nextRole = accData.role;
          const nextKey = nextRole === 'player' ? accData.playerId : nextRole === 'coach' ? accData.coachId : null;
          if (nextRole !== user.role || nextKey !== user.userKey) {
            sessionInvalidated = true;
            cleanupAll();
            onSessionInvalidated('Sesi akun berubah karena login baru di tab atau perangkat lain. Silakan masuk kembali.');
          }
        },
        () => {
          // Non-fatal: collection listener error handler will also verify and clean up if needed
        }
      )
    );
  }

  // 1. Club Settings
  unsubs.push(
    onSnapshot(
      doc(db, 'clubSettings', 'main'),
      (snap) => {
        if (snap.exists()) {
          onUpdate({ clubSettings: docToClubSettings(snap.data() as Record<string, unknown>) });
        }
      },
      (err) => handleListenerError(err, OperationType.GET, 'clubSettings/main')
    )
  );

  // 2. Players (GK coach filtered strictly to GK position so rules pass!)
  const playersQuery =
    user.role === 'coach' && user.coachSpecialty === 'gk'
      ? query(collection(db, 'players'), where('position', '==', 'GK'), limit(100))
      : query(collection(db, 'players'), limit(200));

  unsubs.push(
    onSnapshot(
      playersQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => docToPlayer(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.ovr - a.ovr || a.name.localeCompare(b.name));
        onUpdate({ players: list });
      },
      (err) => handleListenerError(err, OperationType.LIST, 'players')
    )
  );

  // 3. Coaches + per-coach activityPhotos subcollection + Admin coachSecrets
  let rawCoaches: Array<{ id: string; data: Record<string, unknown> }> = [];
  const coachPhotosMap = new Map<string, CoachActivityPhoto[]>();
  const coachHintsMap = new Map<string, string>();

  const emitCoaches = () => {
    const built = rawCoaches.map(({ id, data }) =>
      docToCoach(id, data, coachPhotosMap.get(id) || [], coachHintsMap.get(id) || '')
    );
    onUpdate({ coaches: sortCoaches(built) });
  };

  const coachesQuery =
    user.role === 'admin' || user.role === 'coach'
      ? query(collection(db, 'coaches'), limit(50))
      : query(collection(db, 'coaches'), where('isPublic', '==', true), where('active', '==', true), limit(30));

  unsubs.push(
    onSnapshot(
      coachesQuery,
      (snap) => {
        const activeIds = new Set<string>();
        rawCoaches = snap.docs.map((d) => {
          activeIds.add(d.id);
          return { id: d.id, data: d.data() as Record<string, unknown> };
        });

        // Clean up subcollection listeners for removed coaches
        for (const [cid, unsub] of photoUnsubs.entries()) {
          if (!activeIds.has(cid)) {
            unsub();
            photoUnsubs.delete(cid);
            coachPhotosMap.delete(cid);
          }
        }

        // Attach subcollection listener for any newly seen coach
        for (const cid of activeIds) {
          if (!photoUnsubs.has(cid)) {
            const pUnsub = onSnapshot(
              query(collection(db, 'coaches', cid, 'activityPhotos'), limit(25)),
              (pSnap) => {
                const photos = pSnap.docs
                  .map((pd) => {
                    const pdata = pd.data() as Record<string, unknown>;
                    return {
                      id: String(pdata.id || pd.id),
                      imageUrl: String(pdata.imageUrl || ''),
                      caption: String(pdata.caption || ''),
                      date: String(pdata.date || ''),
                    };
                  })
                  .sort((a, b) => b.date.localeCompare(a.date));
                coachPhotosMap.set(cid, photos);
                emitCoaches();
              },
              (err) => handleListenerError(err, OperationType.LIST, `coaches/${cid}/activityPhotos`)
            );
            photoUnsubs.set(cid, pUnsub);
          }
        }

        emitCoaches();
      },
      (err) => handleListenerError(err, OperationType.LIST, 'coaches')
    )
  );

  if (user.role === 'admin') {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'coachSecrets'), limit(50)),
        (snap) => {
          coachHintsMap.clear();
          snap.docs.forEach((d) => {
            const sd = d.data() as Record<string, unknown>;
            const claimCode = String(sd.claimCode || '');
            const hint = String(sd.codeHint || '');
            coachHintsMap.set(d.id, claimCode ? `${claimCode} (${hint})` : hint);
          });
          emitCoaches();
        },
        (err) => handleListenerError(err, OperationType.LIST, 'coachSecrets')
      )
    );
  }

  // 4. Gallery
  unsubs.push(
    onSnapshot(
      query(collection(db, 'gallery'), limit(100)),
      (snap) => {
        const list = snap.docs
          .map((d) => docToGallery(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.createdAt.localeCompare(a.createdAt));
        onUpdate({ gallery: list });
      },
      (err) => handleListenerError(err, OperationType.LIST, 'gallery')
    )
  );

  // 5. Schedules
  unsubs.push(
    onSnapshot(
      query(collection(db, 'schedules'), limit(150)),
      (snap) => {
        const list = snap.docs
          .map((d) => docToSchedule(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.date.localeCompare(a.date) || b.startTime.localeCompare(a.startTime));
        onUpdate({ schedules: list });
      },
      (err) => handleListenerError(err, OperationType.LIST, 'schedules')
    )
  );

  // 6. Training Programs (Admin & Coach) & Team Selections (Admin, Coach, or Selected Player)
  if (user.role === 'admin' || user.role === 'coach') {
    unsubs.push(
      onSnapshot(
        query(collection(db, 'trainingPrograms'), limit(100)),
        (snap) => {
          const list = snap.docs
            .map((d) => docToProgram(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
          onUpdate({ programs: list });
        },
        (err) => handleListenerError(err, OperationType.LIST, 'trainingPrograms')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'teamSelections'), limit(100)),
        (snap) => {
          const list = snap.docs
            .map((d) => docToTeamSelection(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.updatedAt.localeCompare(a.updatedAt));
          onUpdate({ teamSelections: list });
        },
        (err) => handleListenerError(err, OperationType.LIST, 'teamSelections')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'matchAnalyses'), limit(80)),
        (snap) => {
          const list = snap.docs
            .map((d) => docToMatchAnalysis(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.matchDate.localeCompare(a.matchDate) || b.createdAt.localeCompare(a.createdAt));
          onUpdate({ matchAnalyses: list });
        },
        (err) => handleListenerError(err, OperationType.LIST, 'matchAnalyses')
      )
    );
  } else if (user.role === 'player' && user.playerId) {
    onUpdate({ programs: [] });
    unsubs.push(
      onSnapshot(
        query(
          collection(db, 'teamSelections'),
          where('selectedPlayerIds', 'array-contains', user.playerId),
          limit(50)
        ),
        (snap) => {
          const list = snap.docs
            .map((d) => docToTeamSelection(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || b.updatedAt.localeCompare(a.updatedAt));
          onUpdate({ teamSelections: list });
        },
        (err) => handleListenerError(err, OperationType.LIST, 'teamSelections')
      )
    );
    unsubs.push(
      onSnapshot(
        query(collection(db, 'matchAnalyses'), where('sharedWithPlayers', '==', true), limit(50)),
        (snap) => {
          const list = snap.docs
            .map((d) => docToMatchAnalysis(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => b.matchDate.localeCompare(a.matchDate) || b.createdAt.localeCompare(a.createdAt));
          onUpdate({ matchAnalyses: list });
        },
        (err) => handleListenerError(err, OperationType.LIST, 'matchAnalyses')
      )
    );
  } else {
    onUpdate({ programs: [], teamSelections: [], matchAnalyses: [] });
  }

  // 7. Attendance
  const attQuery =
    user.role === 'player' && user.playerId
      ? query(collection(db, 'attendance'), where('playerId', '==', user.playerId), limit(300))
      : query(collection(db, 'attendance'), limit(600));
  unsubs.push(
    onSnapshot(
      attQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => docToAttendance(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.recordedAt.localeCompare(a.recordedAt));
        onUpdate({ attendance: list });
      },
      (err) => handleListenerError(err, OperationType.LIST, 'attendance')
    )
  );

  // 8. Evaluations
  const evalQuery =
    user.role === 'player' && user.playerId
      ? query(collection(db, 'evaluations'), where('playerId', '==', user.playerId), limit(100))
      : query(collection(db, 'evaluations'), limit(300));
  unsubs.push(
    onSnapshot(
      evalQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => docToEvaluation(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        onUpdate({ evaluations: list });
      },
      (err) => handleListenerError(err, OperationType.LIST, 'evaluations')
    )
  );

  // 9. Announcements
  unsubs.push(
    onSnapshot(
      query(collection(db, 'announcements'), limit(80)),
      (snap) => {
        const list = snap.docs
          .map((d) => docToAnnouncement(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
        onUpdate({ announcements: list });
      },
      (err) => handleListenerError(err, OperationType.LIST, 'announcements')
    )
  );

  // 10. Semester Reports
  const repQuery =
    user.role === 'player' && user.playerId
      ? query(
          collection(db, 'semesterReports'),
          where('playerId', '==', user.playerId),
          where('status', '==', 'final'),
          limit(30)
        )
      : query(collection(db, 'semesterReports'), limit(300));
  unsubs.push(
    onSnapshot(
      repQuery,
      (snap) => {
        const list = snap.docs
          .map((d) => docToReport(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        onUpdate({ reports: list });
      },
      (err) => handleListenerError(err, OperationType.LIST, 'semesterReports')
    )
  );

  // 11. Targeted Notifications (matches security rules filters strictly)
  const notifBuckets = new Map<string, Map<string, AppNotification>>();
  const emitNotifs = () => {
    const merged = new Map<string, AppNotification>();
    for (const bucket of notifBuckets.values()) {
      for (const [id, n] of bucket.entries()) {
        merged.set(id, n);
      }
    }
    const list = Array.from(merged.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    onUpdate({ notifications: list });
  };

  const attachNotifQuery = (key: string, q: ReturnType<typeof query>) => {
    unsubs.push(
      onSnapshot(
        q,
        (snap) => {
          const map = new Map<string, AppNotification>();
          snap.docs.forEach((d) => map.set(d.id, docToNotification(d.id, d.data() as Record<string, unknown>)));
          notifBuckets.set(key, map);
          emitNotifs();
        },
        (err) => handleListenerError(err, OperationType.LIST, 'notifications')
      )
    );
  };

  if (user.role === 'admin') {
    attachNotifQuery('admin', query(collection(db, 'notifications'), limit(80)));
  } else if (user.role === 'coach') {
    attachNotifQuery('all', query(collection(db, 'notifications'), where('targetRole', '==', 'all'), limit(40)));
    attachNotifQuery('coach', query(collection(db, 'notifications'), where('targetRole', '==', 'coach'), limit(40)));
  } else if (user.role === 'player' && user.playerId) {
    attachNotifQuery('all', query(collection(db, 'notifications'), where('targetRole', '==', 'all'), limit(40)));
    attachNotifQuery(
      'player_broadcast',
      query(collection(db, 'notifications'), where('targetRole', '==', 'player'), where('targetPlayerId', '==', null), limit(40))
    );
    attachNotifQuery(
      'player_direct',
      query(collection(db, 'notifications'), where('targetRole', '==', 'player'), where('targetPlayerId', '==', user.playerId), limit(40))
    );
  }

  return cleanupAll;
}

// ---------- HELPER: NOTIFICATIONS ----------
async function pushNotification(params: {
  targetRole: 'all' | 'player' | 'coach' | 'admin';
  targetPlayerId?: string | null;
  type: AppNotification['type'];
  title: string;
  message: string;
}): Promise<void> {
  const id = makeId('ntf');
  await setDoc(doc(db, 'notifications', id), {
    id,
    targetRole: params.targetRole,
    targetPlayerId: params.targetPlayerId ?? null,
    type: params.type,
    title: params.title.slice(0, 160),
    message: params.message.slice(0, 600),
    readBy: [],
    createdAt: serverTimestamp(),
  });
}

export async function markNotificationRead(notifId: string, userKey: string): Promise<void> {
  await updateDoc(doc(db, 'notifications', notifId), {
    readBy: arrayUnion(userKey),
  });
}

export async function markAllNotificationsRead(notifications: AppNotification[], userKey: string): Promise<void> {
  const unread = notifications.filter(
    (n) => !n.readBy.includes(userKey) && n.readBy.length < 200
  );
  if (unread.length === 0) return;
  const batch = writeBatch(db);
  for (const n of unread.slice(0, 100)) {
    batch.update(doc(db, 'notifications', n.id), {
      readBy: arrayUnion(userKey),
    });
  }
  await batch.commit();
}

// ---------- CLUB SETTINGS ----------
export async function updateClubSettings(next: ClubSettings): Promise<ClubSettings> {
  const clean: ClubSettings = {
    schoolName: next.schoolName.trim().slice(0, 120) || DEFAULT_CLUB_SETTINGS.schoolName,
    teamName: next.teamName.trim().slice(0, 80) || DEFAULT_CLUB_SETTINGS.teamName,
    tagline: next.tagline.trim().slice(0, 80) || DEFAULT_CLUB_SETTINGS.tagline,
    schoolAddress: (next.schoolAddress || '').trim().slice(0, 200),
    advisorName: (next.advisorName || '').trim().slice(0, 100) || DEFAULT_CLUB_SETTINGS.advisorName,
    advisorNip: (next.advisorNip || '').trim().slice(0, 60),
    advisorTitle: (next.advisorTitle || '').trim().slice(0, 100) || DEFAULT_CLUB_SETTINGS.advisorTitle,
    advisorPhotoUrl: (next.advisorPhotoUrl || '').slice(0, 350000),
    advisorBio: (next.advisorBio || '').trim().slice(0, 1500),
    advisorHistory: Array.isArray(next.advisorHistory)
      ? next.advisorHistory.map((x) => x.trim().slice(0, 200)).filter(Boolean).slice(0, 25)
      : [],
    headCoachTitle: (next.headCoachTitle || '').trim().slice(0, 100),
    logoUrl: (next.logoUrl || '').slice(0, 300000),
    heroImageUrl: (next.heroImageUrl || '').slice(0, 450000),
    instagram: (next.instagram || '').trim().slice(0, 160),
    tiktok: (next.tiktok || '').trim().slice(0, 160),
    youtube: (next.youtube || '').trim().slice(0, 160),
    whatsapp: (next.whatsapp || '').trim().slice(0, 160),
    currentSemester: next.currentSemester.trim().slice(0, 40) || DEFAULT_SEMESTER,
    accentTheme: next.accentTheme === 'gold' || next.accentTheme === 'crimson' ? next.accentTheme : 'emerald',
    ...(typeof next.playerCount === 'number' ? { playerCount: next.playerCount } : {}),
    futOutfieldAttributes: normalizeFutAttributeConfigs(next.futOutfieldAttributes, DEFAULT_OUTFIELD_CONFIG),
    futGkAttributes: normalizeFutAttributeConfigs(next.futGkAttributes, DEFAULT_GK_CONFIG),
  };

  await setDoc(
    doc(db, 'clubSettings', 'main'),
    {
      ...clean,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
  return clean;
}

// ---------- PLAYERS ----------
export async function createPlayer(input: {
  nisn: string;
  name: string;
  gender?: PlayerGender;
  className: string;
  position: FutsalPosition;
  jerseyNumber: number;
  avatarUrl?: string;
  status?: Player['status'];
  stats?: Partial<FutStats>;
  goals?: number;
  assists?: number;
  matchesPlayed?: number;
  cleanSheets?: number;
}): Promise<Player> {
  const nisn = input.nisn.trim();
  if (!/^[a-zA-Z0-9_-]{3,30}$/.test(nisn)) {
    throw new Error('NISN wajib 3-30 karakter (huruf/angka tanpa spasi).');
  }
  const existingLookup = await getDoc(doc(db, 'playerLookups', nisn));
  if (existingLookup.exists()) {
    throw new Error(`NISN ${nisn} sudah digunakan oleh pemain lain.`);
  }

  const id = makeId('ply');
  const gender: PlayerGender = normalizePlayerGenderValue(input.gender);
  const pos: FutsalPosition = ['GK', 'ANC', 'FLK', 'PIV'].includes(input.position) ? input.position : 'FLK';
  const defaultStats: FutStats =
    pos === 'GK'
      ? { pac: 75, sho: 76, pas: 72, dri: 78, def: 66, phy: 76 }
      : { pac: 72, sho: 70, pas: 72, dri: 72, def: 68, phy: 72 };
  const stats: FutStats = {
    pac: clampStat(input.stats?.pac, defaultStats.pac),
    sho: clampStat(input.stats?.sho, defaultStats.sho),
    pas: clampStat(input.stats?.pas, defaultStats.pas),
    dri: clampStat(input.stats?.dri, defaultStats.dri),
    def: clampStat(input.stats?.def, defaultStats.def),
    phy: clampStat(input.stats?.phy, defaultStats.phy),
  };
  const ovr = calculateFutOvr(pos, stats);
  const status = input.status || 'aktif';
  const avatarUrl = (input.avatarUrl ?? (pos === 'GK' ? KEEPER_AVATAR : '')).slice(0, 350000);
  const clampMatchCount = (val?: number) =>
    val !== undefined && Number.isFinite(val) ? Math.max(0, Math.min(5000, Math.round(val))) : 0;
  const goals = clampMatchCount(input.goals);
  const assists = clampMatchCount(input.assists);
  const matchesPlayed = clampMatchCount(input.matchesPlayed);
  const cleanSheets = clampMatchCount(input.cleanSheets);

  const batch = writeBatch(db);
  batch.set(doc(db, 'players', id), {
    id,
    nisn,
    name: input.name.trim().slice(0, 100),
    gender,
    className: input.className.trim().slice(0, 40),
    position: pos,
    jerseyNumber: Math.max(1, Math.min(99, Number(input.jerseyNumber) || 10)),
    avatarUrl,
    status,
    ovr,
    stats,
    goals,
    assists,
    matchesPlayed,
    cleanSheets,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'playerLookups', nisn), {
    playerId: id,
    active: status !== 'nonaktif',
    updatedAt: serverTimestamp(),
  });
  await batch.commit();
  await syncPublicPlayerCount().catch(() => {});

  return {
    id,
    nisn,
    name: input.name.trim(),
    gender,
    className: input.className.trim(),
    position: pos,
    jerseyNumber: Math.max(1, Math.min(99, Number(input.jerseyNumber) || 10)),
    avatarUrl,
    status,
    ovr,
    stats,
    goals,
    assists,
    matchesPlayed,
    cleanSheets,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function updatePlayer(
  existing: Player,
  patch: {
    nisn?: string;
    name?: string;
    gender?: PlayerGender;
    className?: string;
    position?: FutsalPosition;
    jerseyNumber?: number;
    avatarUrl?: string;
    status?: Player['status'];
    stats?: Partial<FutStats>;
    goals?: number;
    assists?: number;
    matchesPlayed?: number;
    cleanSheets?: number;
  }
): Promise<void> {
  const nextNisn = (patch.nisn ?? existing.nisn).trim();
  if (!/^[a-zA-Z0-9_-]{3,30}$/.test(nextNisn)) {
    throw new Error('NISN wajib 3-30 karakter (huruf/angka tanpa spasi).');
  }
  if (nextNisn !== existing.nisn) {
    const dup = await getDoc(doc(db, 'playerLookups', nextNisn));
    if (dup.exists() && dup.data()?.playerId !== existing.id) {
      throw new Error(`NISN ${nextNisn} sudah terdaftar pada pemain lain.`);
    }
  }

  const nextPos = patch.position && ['GK', 'ANC', 'FLK', 'PIV'].includes(patch.position) ? patch.position : existing.position;
  const nextGender: PlayerGender = normalizePlayerGenderValue(patch.gender ?? existing.gender);
  const nextStats: FutStats = {
    pac: clampStat(patch.stats?.pac, existing.stats.pac),
    sho: clampStat(patch.stats?.sho, existing.stats.sho),
    pas: clampStat(patch.stats?.pas, existing.stats.pas),
    dri: clampStat(patch.stats?.dri, existing.stats.dri),
    def: clampStat(patch.stats?.def, existing.stats.def),
    phy: clampStat(patch.stats?.phy, existing.stats.phy),
  };
  const nextOvr = calculateFutOvr(nextPos, nextStats);
  const nextStatus = patch.status ?? existing.status;
  const clampMatchStat = (val: number | undefined, fallback: number) =>
    val !== undefined && Number.isFinite(val) ? Math.max(0, Math.min(5000, Math.round(val))) : fallback;

  let nextAvatar = patch.avatarUrl !== undefined ? patch.avatarUrl.slice(0, 350000) : existing.avatarUrl;
  if (patch.avatarUrl === undefined && nextPos === 'GK' && (!existing.avatarUrl || existing.avatarUrl === STRIKER_AVATAR)) {
    nextAvatar = KEEPER_AVATAR;
  }

  const batch = writeBatch(db);
  batch.update(doc(db, 'players', existing.id), {
    nisn: nextNisn,
    name: (patch.name ?? existing.name).trim().slice(0, 100),
    gender: nextGender,
    className: (patch.className ?? existing.className).trim().slice(0, 40),
    position: nextPos,
    jerseyNumber: Math.max(1, Math.min(99, Number(patch.jerseyNumber ?? existing.jerseyNumber) || 10)),
    avatarUrl: nextAvatar,
    status: nextStatus,
    stats: nextStats,
    ovr: nextOvr,
    goals: clampMatchStat(patch.goals, existing.goals),
    assists: clampMatchStat(patch.assists, existing.assists),
    matchesPlayed: clampMatchStat(patch.matchesPlayed, existing.matchesPlayed),
    cleanSheets: clampMatchStat(patch.cleanSheets, existing.cleanSheets),
    updatedAt: serverTimestamp(),
  });

  if (nextNisn !== existing.nisn) {
    batch.delete(doc(db, 'playerLookups', existing.nisn));
  }
  batch.set(doc(db, 'playerLookups', nextNisn), {
    playerId: existing.id,
    active: nextStatus !== 'nonaktif',
    updatedAt: serverTimestamp(),
  });

  await batch.commit();
}

export async function updateOwnPlayerAvatar(playerId: string, avatarUrl: string): Promise<void> {
  if (avatarUrl.length > 350000) {
    throw new Error('Ukuran foto terlalu besar. Kompres foto sebelum menyimpan.');
  }
  await updateDoc(doc(db, 'players', playerId), {
    avatarUrl,
    updatedAt: serverTimestamp(),
  });
}

export async function updateOwnPlayerPosition(player: Player, position: FutsalPosition): Promise<FutsalPosition> {
  const ovr = calculateFutOvr(position, player.stats);
  let avatarUrl = player.avatarUrl;
  if (position === 'GK' && (!avatarUrl || avatarUrl === STRIKER_AVATAR)) {
    avatarUrl = KEEPER_AVATAR;
  }
  await updateDoc(doc(db, 'players', player.id), {
    position,
    ovr,
    avatarUrl,
    updatedAt: serverTimestamp(),
  });
  return position;
}

export async function updateOwnPlayerBiodata(
  playerId: string,
  patch: {
    name: string;
    className: string;
    jerseyNumber: number;
  }
): Promise<void> {
  const cleanName = patch.name.trim().slice(0, 100);
  const cleanClass = patch.className.trim().slice(0, 40);
  const jersey = Math.round(Number(patch.jerseyNumber));
  if (!cleanName) {
    throw new Error('Nama lengkap wajib diisi.');
  }
  if (!cleanClass) {
    throw new Error('Kelas wajib diisi (misalnya VIII-A).');
  }
  if (!Number.isFinite(jersey) || jersey < 1 || jersey > 99) {
    throw new Error('Nomor punggung harus antara 1 sampai 99.');
  }
  await updateDoc(doc(db, 'players', playerId), {
    name: cleanName,
    className: cleanClass,
    jerseyNumber: jersey,
    updatedAt: serverTimestamp(),
  });
}

export async function updatePlayerPosition(player: Player, position: FutsalPosition): Promise<void> {
  const ovr = calculateFutOvr(position, player.stats);
  let avatarUrl = player.avatarUrl;
  if (position === 'GK' && (!avatarUrl || avatarUrl === STRIKER_AVATAR)) {
    avatarUrl = KEEPER_AVATAR;
  }
  await updateDoc(doc(db, 'players', player.id), {
    position,
    ovr,
    avatarUrl,
    updatedAt: serverTimestamp(),
  });
}

export async function deletePlayer(player: Player): Promise<void> {
  const batch = writeBatch(db);
  batch.delete(doc(db, 'players', player.id));
  if (player.nisn) {
    batch.delete(doc(db, 'playerLookups', player.nisn));
  }
  await batch.commit();
  await syncPublicPlayerCount().catch(() => {});
}

export type PlayerImportMode = 'add_only' | 'upsert' | 'replace_all';

export async function importPlayersBatch(
  existingPlayers: Player[],
  rows: Array<{
    nisn: string;
    name: string;
    gender?: string;
    className: string;
    position: string;
    jerseyNumber: number;
    status?: string;
    goals?: number;
    assists?: number;
    matchesPlayed?: number;
    pac?: number;
    sho?: number;
    pas?: number;
    dri?: number;
    def?: number;
    phy?: number;
    stats?: Partial<FutStats>;
  }>,
  mode: PlayerImportMode = 'add_only'
): Promise<{ inserted: number; updated: number; skipped: number; deleted: number; errors: string[] }> {
  const byNisn = new Map(existingPlayers.map((p) => [p.nisn, p]));
  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  let deleted = 0;
  const errors: string[] = [];

  interface NormalizedImportRow {
    nisn: string;
    name: string;
    hasGender: boolean;
    gender: PlayerGender;
    className: string;
    position: FutsalPosition;
    jerseyNumber: number;
    status: Player['status'];
    goals?: number;
    assists?: number;
    matchesPlayed?: number;
    pac?: number;
    sho?: number;
    pas?: number;
    dri?: number;
    def?: number;
    phy?: number;
  }

  const validRows: NormalizedImportRow[] = [];
  const seenNisn = new Set<string>();

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const nisn = String(r.nisn || '').trim();
    const name = String(r.name || '').trim();
    if (!nisn || !name || !/^[a-zA-Z0-9_-]{3,30}$/.test(nisn)) {
      errors.push(`Baris ${i + 1}: NISN atau nama tidak valid.`);
      continue;
    }
    if (seenNisn.has(nisn)) {
      errors.push(`Baris ${i + 1}: NISN ${nisn} duplikat di dalam file (dilewati).`);
      continue;
    }
    seenNisn.add(nisn);

    const genderNorm = String(r.gender || '').trim();
    const hasGender = genderNorm.length > 0;
    const gender: PlayerGender = normalizePlayerGenderValue(genderNorm);
    const posRaw = String(r.position || 'FLK').toUpperCase();
    const position: FutsalPosition = (['GK', 'ANC', 'FLK', 'PIV'].includes(posRaw) ? posRaw : 'FLK') as FutsalPosition;
    const statusRaw = String(r.status || 'aktif').toLowerCase();
    const status: Player['status'] = (['aktif', 'cedera', 'nonaktif'].includes(statusRaw)
      ? statusRaw
      : 'aktif') as Player['status'];
    const jerseyNumber = Math.max(1, Math.min(99, Number(r.jerseyNumber) || 10));

    validRows.push({
      nisn,
      name,
      hasGender,
      gender,
      className: String(r.className || '').trim(),
      position,
      jerseyNumber,
      status,
      goals: typeof r.goals === 'number' && Number.isFinite(r.goals) ? Math.max(0, Math.round(r.goals)) : undefined,
      assists: typeof r.assists === 'number' && Number.isFinite(r.assists) ? Math.max(0, Math.round(r.assists)) : undefined,
      matchesPlayed:
        typeof r.matchesPlayed === 'number' && Number.isFinite(r.matchesPlayed)
          ? Math.max(0, Math.round(r.matchesPlayed))
          : undefined,
      pac: r.stats?.pac ?? r.pac,
      sho: r.stats?.sho ?? r.sho,
      pas: r.stats?.pas ?? r.pas,
      dri: r.stats?.dri ?? r.dri,
      def: r.stats?.def ?? r.def,
      phy: r.stats?.phy ?? r.phy,
    });
  }

  if (mode === 'replace_all' && validRows.length === 0) {
    throw new Error('Tidak ada baris pemain yang valid untuk menggantikan data yang ada.');
  }

  let batch = writeBatch(db);
  let ops = 0;

  const commitIfFull = async () => {
    if (ops >= 400) {
      await batch.commit();
      batch = writeBatch(db);
      ops = 0;
    }
  };

  if (mode === 'replace_all') {
    const incomingNisnSet = new Set(validRows.map((row) => row.nisn));
    const deletedLookupNisns = new Set<string>();

    for (const old of existingPlayers) {
      batch.delete(doc(db, 'players', old.id));
      deleted++;
      ops++;
      if (old.nisn && !incomingNisnSet.has(old.nisn) && !deletedLookupNisns.has(old.nisn)) {
        batch.delete(doc(db, 'playerLookups', old.nisn));
        deletedLookupNisns.add(old.nisn);
        ops++;
      }
      await commitIfFull();
    }
  }

  for (const r of validRows) {
    const existing = mode === 'replace_all' ? undefined : byNisn.get(r.nisn);

    if (existing) {
      if (mode === 'add_only') {
        skipped++;
        continue;
      }

      const stats: FutStats = {
        pac: clampStat(r.pac, existing.stats.pac),
        sho: clampStat(r.sho, existing.stats.sho),
        pas: clampStat(r.pas, existing.stats.pas),
        dri: clampStat(r.dri, existing.stats.dri),
        def: clampStat(r.def, existing.stats.def),
        phy: clampStat(r.phy, existing.stats.phy),
      };
      const ovr = calculateFutOvr(r.position, stats);
      batch.update(doc(db, 'players', existing.id), {
        name: r.name.slice(0, 100),
        gender: r.hasGender ? r.gender : existing.gender,
        className: (r.className || existing.className).slice(0, 40),
        position: r.position,
        jerseyNumber: r.jerseyNumber,
        status: r.status,
        stats,
        ovr,
        ...(r.goals !== undefined ? { goals: r.goals } : {}),
        ...(r.assists !== undefined ? { assists: r.assists } : {}),
        ...(r.matchesPlayed !== undefined ? { matchesPlayed: r.matchesPlayed } : {}),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'playerLookups', r.nisn), {
        playerId: existing.id,
        active: r.status !== 'nonaktif',
        updatedAt: serverTimestamp(),
      });
      updated++;
      ops += 2;
      await commitIfFull();
    } else {
      const id = makeId('ply');
      const stats: FutStats = {
        pac: clampStat(r.pac, 72),
        sho: clampStat(r.sho, 70),
        pas: clampStat(r.pas, 72),
        dri: clampStat(r.dri, 72),
        def: clampStat(r.def, 68),
        phy: clampStat(r.phy, 72),
      };
      const ovr = calculateFutOvr(r.position, stats);
      batch.set(doc(db, 'players', id), {
        id,
        nisn: r.nisn,
        name: r.name.slice(0, 100),
        gender: r.gender,
        className: (r.className || 'VIII-A').slice(0, 40),
        position: r.position,
        jerseyNumber: r.jerseyNumber,
        avatarUrl: r.position === 'GK' ? KEEPER_AVATAR : '',
        status: r.status,
        ovr,
        stats,
        goals: r.goals ?? 0,
        assists: r.assists ?? 0,
        matchesPlayed: r.matchesPlayed ?? 0,
        cleanSheets: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'playerLookups', r.nisn), {
        playerId: id,
        active: r.status !== 'nonaktif',
        updatedAt: serverTimestamp(),
      });
      inserted++;
      ops += 2;
      await commitIfFull();
    }
  }

  if (ops > 0) {
    await batch.commit();
  }
  if (inserted > 0 || updated > 0 || deleted > 0) {
    await syncPublicPlayerCount().catch(() => {});
  }
  return { inserted, updated, skipped, deleted, errors };
}

// ---------- COACHES ----------
export async function createCoach(
  existingCoaches: Coach[],
  input: {
    name: string;
    title: string;
    specialty: CoachSpecialty;
    accessCode: string;
    displayOrder?: number;
  }
): Promise<Coach> {
  const claimCode = input.accessCode.trim();
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(claimCode)) {
    throw new Error('Kode akses pelatih minimal 4 karakter dan hanya boleh huruf, angka, - atau _.');
  }

  const dupClaim = await getDoc(doc(db, 'coachClaims', claimCode));
  if (dupClaim.exists()) {
    throw new Error(`Kode akses "${claimCode}" sudah digunakan pelatih lain.`);
  }

  const id = makeId('coach');
  const specialty: CoachSpecialty = normalizeCoachSpecialty(input.specialty);
  const defaultTitle =
    specialty === 'gk'
      ? 'Pelatih Penjaga Gawang'
      : specialty === 'putri'
        ? 'Pelatih Tim Putri'
        : specialty === 'asisten_putra'
          ? 'Asisten Pelatih Tim Putra'
          : specialty === 'asisten_putri'
            ? 'Asisten Pelatih Tim Putri'
            : 'Pelatih Tim Putra';
  const title = (input.title || defaultTitle).trim().slice(0, 100);
  const displayOrder =
    Number(input.displayOrder) > 0
      ? Number(input.displayOrder)
      : Math.max(inferCoachPriority(title, specialty), existingCoaches.length + 1);
  const hint = maskCodeHint(claimCode);

  const batch = writeBatch(db);
  batch.set(doc(db, 'coaches', id), {
    id,
    name: input.name.trim().slice(0, 100),
    title,
    specialty,
    avatarUrl: '',
    bio: '',
    license: '',
    playingHistory: [],
    coachingHistory: [],
    displayOrder,
    active: true,
    isPublic: true,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'coachClaims', claimCode), {
    coachId: id,
    coachSpecialty: specialty,
    codeHint: hint,
    active: true,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'coachSecrets', id), {
    coachId: id,
    claimCode,
    codeHint: hint,
    updatedAt: serverTimestamp(),
  });
  await batch.commit();

  return {
    id,
    name: input.name.trim(),
    title,
    specialty,
    codeHint: `${claimCode} (${hint})`,
    avatarUrl: '',
    bio: '',
    license: '',
    playingHistory: [],
    coachingHistory: [],
    activityPhotos: [],
    displayOrder,
    active: true,
    createdAt: new Date().toISOString(),
  };
}

export async function reorderCoaches(orderedIds: string[]): Promise<void> {
  const batch = writeBatch(db);
  orderedIds.forEach((cid, idx) => {
    batch.update(doc(db, 'coaches', cid), {
      displayOrder: idx + 1,
      updatedAt: serverTimestamp(),
    });
  });
  await batch.commit();
}

export async function patchCoach(
  coach: Coach,
  patch: {
    active?: boolean;
    specialty?: CoachSpecialty;
    newCode?: string;
    displayOrder?: number;
  }
): Promise<void> {
  const nextActive = patch.active !== undefined ? patch.active : coach.active;
  const nextSpecialty: CoachSpecialty =
    patch.specialty !== undefined ? normalizeCoachSpecialty(patch.specialty) : normalizeCoachSpecialty(coach.specialty);
  const nextOrder = patch.displayOrder !== undefined ? Math.max(1, Number(patch.displayOrder)) : coach.displayOrder;

  const secretSnap = await getDoc(doc(db, 'coachSecrets', coach.id));
  const oldClaimCode = secretSnap.exists() ? String(secretSnap.data().claimCode || '') : '';

  const batch = writeBatch(db);
  batch.update(doc(db, 'coaches', coach.id), {
    active: nextActive,
    specialty: nextSpecialty,
    displayOrder: nextOrder,
    updatedAt: serverTimestamp(),
  });

  if (patch.newCode && patch.newCode.trim()) {
    const nextCode = patch.newCode.trim();
    if (!/^[a-zA-Z0-9_-]{4,64}$/.test(nextCode)) {
      throw new Error('Kode akses baru minimal 4 karakter (huruf, angka, - atau _).');
    }
    if (nextCode !== oldClaimCode) {
      const dup = await getDoc(doc(db, 'coachClaims', nextCode));
      if (dup.exists()) {
        throw new Error(`Kode akses "${nextCode}" sudah digunakan pelatih lain.`);
      }
      if (oldClaimCode) {
        batch.delete(doc(db, 'coachClaims', oldClaimCode));
      }
    }
    const hint = maskCodeHint(nextCode);
    batch.set(doc(db, 'coachClaims', nextCode), {
      coachId: coach.id,
      coachSpecialty: nextSpecialty,
      codeHint: hint,
      active: nextActive,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'coachSecrets', coach.id), {
      coachId: coach.id,
      claimCode: nextCode,
      codeHint: hint,
      updatedAt: serverTimestamp(),
    });
  } else if (oldClaimCode) {
    batch.set(
      doc(db, 'coachClaims', oldClaimCode),
      {
        coachId: coach.id,
        coachSpecialty: nextSpecialty,
        codeHint: maskCodeHint(oldClaimCode),
        active: nextActive,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();
}

async function syncCoachActivityPhotos(
  coachId: string,
  existingPhotos: CoachActivityPhoto[],
  nextPhotos: CoachActivityPhoto[]
): Promise<void> {
  const existingIds = new Set(existingPhotos.map((p) => p.id));
  const nextIds = new Set<string>();
  const batch = writeBatch(db);

  for (const photo of nextPhotos.slice(0, 20)) {
    const pid = sanitizeDocId(photo.id || makeId('cph'), 'cph');
    nextIds.add(pid);
    const ref = doc(db, 'coaches', coachId, 'activityPhotos', pid);
    if (existingIds.has(pid)) {
      batch.update(ref, {
        imageUrl: photo.imageUrl.slice(0, 350000),
        caption: photo.caption.trim().slice(0, 220),
        date: photo.date.trim().slice(0, 30),
      });
    } else {
      batch.set(ref, {
        id: pid,
        imageUrl: photo.imageUrl.slice(0, 350000),
        caption: photo.caption.trim().slice(0, 220),
        date: photo.date.trim().slice(0, 30),
        createdAt: serverTimestamp(),
      });
    }
  }

  for (const oldPhoto of existingPhotos) {
    if (!nextIds.has(oldPhoto.id)) {
      batch.delete(doc(db, 'coaches', coachId, 'activityPhotos', oldPhoto.id));
    }
  }

  await batch.commit();
}

export async function updateCoachProfile(
  coach: Coach,
  payload: {
    name: string;
    title: string;
    specialty: CoachSpecialty;
    displayOrder: number;
    avatarUrl: string;
    bio: string;
    license: string;
    playingHistory: string[];
    coachingHistory: string[];
    activityPhotos: CoachActivityPhoto[];
  }
): Promise<void> {
  const nextSpecialty = normalizeCoachSpecialty(payload.specialty);
  await updateDoc(doc(db, 'coaches', coach.id), {
    name: payload.name.trim().slice(0, 100),
    title: payload.title.trim().slice(0, 100),
    specialty: nextSpecialty,
    displayOrder: Math.max(1, Math.min(999, Number(payload.displayOrder) || 100)),
    avatarUrl: payload.avatarUrl.slice(0, 350000),
    bio: payload.bio.slice(0, 1500),
    license: payload.license.slice(0, 200),
    playingHistory: payload.playingHistory.slice(0, 25).map((x) => x.slice(0, 200)),
    coachingHistory: payload.coachingHistory.slice(0, 25).map((x) => x.slice(0, 200)),
    updatedAt: serverTimestamp(),
  });

  if (nextSpecialty !== coach.specialty) {
    const secretSnap = await getDoc(doc(db, 'coachSecrets', coach.id));
    if (secretSnap.exists() && secretSnap.data().claimCode) {
      await updateDoc(doc(db, 'coachClaims', String(secretSnap.data().claimCode)), {
        coachSpecialty: nextSpecialty,
        updatedAt: serverTimestamp(),
      });
    }
  }

  await syncCoachActivityPhotos(coach.id, coach.activityPhotos, payload.activityPhotos);
}

export async function updateOwnCoachProfile(
  coach: Coach,
  payload: {
    name: string;
    title: string;
    avatarUrl: string;
    bio: string;
    license: string;
    playingHistory: string[];
    coachingHistory: string[];
    activityPhotos: CoachActivityPhoto[];
  }
): Promise<void> {
  await updateDoc(doc(db, 'coaches', coach.id), {
    name: payload.name.trim().slice(0, 100),
    title: payload.title.trim().slice(0, 100),
    avatarUrl: payload.avatarUrl.slice(0, 350000),
    bio: payload.bio.slice(0, 1500),
    license: payload.license.slice(0, 200),
    playingHistory: payload.playingHistory.slice(0, 25).map((x) => x.slice(0, 200)),
    coachingHistory: payload.coachingHistory.slice(0, 25).map((x) => x.slice(0, 200)),
    updatedAt: serverTimestamp(),
  });

  await syncCoachActivityPhotos(coach.id, coach.activityPhotos, payload.activityPhotos);
}

export async function deleteCoach(coach: Coach): Promise<void> {
  const secretSnap = await getDoc(doc(db, 'coachSecrets', coach.id));
  const photosSnap = await getDocs(collection(db, 'coaches', coach.id, 'activityPhotos'));

  const batch = writeBatch(db);
  photosSnap.docs.forEach((pd) => batch.delete(pd.ref));
  batch.delete(doc(db, 'coaches', coach.id));
  batch.delete(doc(db, 'coachSecrets', coach.id));
  if (secretSnap.exists() && secretSnap.data().claimCode) {
    batch.delete(doc(db, 'coachClaims', String(secretSnap.data().claimCode)));
  }
  await batch.commit();
}

// ---------- GALLERY ----------
export async function createGalleryItem(input: {
  title: string;
  caption: string;
  category: GalleryCategory;
  eventDate: string;
  imageUrl: string;
  uploadedBy: string;
}): Promise<void> {
  const id = makeId('gal');
  await setDoc(doc(db, 'gallery', id), {
    id,
    title: input.title.trim().slice(0, 120),
    caption: input.caption.trim().slice(0, 400),
    category: input.category,
    eventDate: input.eventDate.slice(0, 30),
    imageUrl: input.imageUrl.slice(0, 350000),
    uploadedBy: input.uploadedBy.slice(0, 100),
    isPublic: true,
    createdAt: serverTimestamp(),
  });
}

export async function updateGalleryItem(
  id: string,
  input: {
    title: string;
    caption: string;
    category: GalleryCategory;
    eventDate: string;
    imageUrl: string;
    uploadedBy: string;
  }
): Promise<void> {
  await updateDoc(doc(db, 'gallery', id), {
    title: input.title.trim().slice(0, 120),
    caption: input.caption.trim().slice(0, 400),
    category: input.category,
    eventDate: input.eventDate.slice(0, 30),
    imageUrl: input.imageUrl.slice(0, 350000),
    uploadedBy: input.uploadedBy.slice(0, 100),
    isPublic: true,
  });
}

export async function deleteGalleryItem(id: string): Promise<void> {
  await deleteDoc(doc(db, 'gallery', id));
}

// ---------- TRAINING PROGRAMS + AI ----------
export async function generateAiProgramDraft(params: {
  teamName: string;
  schoolName: string;
  focusGoal: string;
  level: 'Dasar' | 'Menengah' | 'Kompetitif';
  durationMinutes: number;
  specialNotes: string;
  targetFocus?: 'all' | 'putra' | 'putri' | 'gk';
  players: Player[];
  recentPrograms: TrainingProgram[];
  recentEvaluations: SkillEvaluation[];
}): Promise<{
  title: string;
  focusArea: string;
  targetAttributes: string[];
  level: 'Dasar' | 'Menengah' | 'Kompetitif';
  durationMinutes: number;
  equipment: string;
  objective: string;
  progressionNote: string;
  drills: TrainingDrill[];
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Silakan masuk dengan Google terlebih dahulu.');
  }
  const idToken = await currentUser.getIdToken();

  const res = await fetch('/api/programs/generate-ai', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({
      teamName: params.teamName,
      schoolName: params.schoolName,
      focusGoal: params.focusGoal,
      level: params.level,
      durationMinutes: params.durationMinutes,
      specialNotes: params.specialNotes,
      targetFocus: params.targetFocus || 'all',
      players: params.players.map((p) => ({
        status: p.status,
        position: p.position,
        ovr: p.ovr,
        stats: p.stats,
      })),
      recentPrograms: params.recentPrograms.slice(0, 5).map((pr) => ({
        title: pr.title,
        focusArea: pr.focusArea,
        targetAttributes: pr.targetAttributes,
        level: pr.level,
        progressionNote: pr.progressionNote,
      })),
      recentEvaluations: params.recentEvaluations.slice(0, 6).map((e) => ({
        matchTitle: e.matchTitle,
        notes: e.notes,
      })),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    draft?: {
      title: string;
      focusArea: string;
      targetAttributes: string[];
      level: 'Dasar' | 'Menengah' | 'Kompetitif';
      durationMinutes: number;
      equipment: string;
      objective: string;
      progressionNote: string;
      drills: TrainingDrill[];
    };
  };

  if (!res.ok || !data.draft) {
    throw new Error(data.error || 'Gagal menyusun program latihan dengan AI.');
  }
  return data.draft;
}

export async function createTrainingProgram(input: {
  title: string;
  focusArea: string;
  targetAttributes: string[];
  level: 'Dasar' | 'Menengah' | 'Kompetitif';
  durationMinutes: number;
  equipment: string;
  objective: string;
  progressionNote: string;
  drills: TrainingDrill[];
  createdBy: string;
  source: 'manual' | 'ai';
  targetGroup?: ScheduleTargetGroup;
}): Promise<TrainingProgram> {
  const id = makeId('prg');
  const targetGroup = normalizeTargetGroup(input.targetGroup);
  await setDoc(doc(db, 'trainingPrograms', id), {
    id,
    title: input.title.trim().slice(0, 160),
    focusArea: input.focusArea.trim().slice(0, 200),
    targetAttributes: input.targetAttributes.slice(0, 6),
    level: input.level,
    durationMinutes: Math.max(15, Math.min(360, Number(input.durationMinutes) || 90)),
    equipment: input.equipment.slice(0, 400),
    objective: input.objective.slice(0, 600),
    progressionNote: input.progressionNote.slice(0, 600),
    drills: input.drills.slice(0, 15),
    createdBy: input.createdBy.slice(0, 100),
    source: input.source,
    targetGroup,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  return {
    id,
    ...input,
    targetGroup,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export async function deleteTrainingProgram(id: string): Promise<void> {
  await deleteDoc(doc(db, 'trainingPrograms', id));
}

export async function convertProgramToSchedule(
  program: TrainingProgram,
  input: {
    date: string;
    startTime: string;
    endTime: string;
    location: string;
    activityType: ActivityType;
    coachName: string;
    semester: string;
    repeatWeeks?: number;
    targetGroup?: ScheduleTargetGroup;
    targetSelectionId?: string | null;
    targetSelectionTitle?: string | null;
  }
): Promise<void> {
  const weeks = Math.max(1, Math.min(8, Number(input.repeatWeeks) || 1));
  const baseDate = new Date(`${input.date}T00:00:00`);
  const targetGroup = normalizeTargetGroup(input.targetGroup ?? program.targetGroup);
  const targetSelectionId =
    targetGroup === 'seleksi' && input.targetSelectionId
      ? input.targetSelectionId.trim().slice(0, 128)
      : null;
  const targetSelectionTitle =
    targetGroup === 'seleksi' && input.targetSelectionTitle
      ? input.targetSelectionTitle.trim().slice(0, 160)
      : null;
  const notes = `Program: ${program.focusArea} | Target: ${program.targetAttributes.join(', ')} | ${program.objective}`.slice(0, 600);
  const batch = writeBatch(db);

  for (let w = 0; w < weeks; w++) {
    const dt = new Date(baseDate.getTime() + w * 7 * 24 * 60 * 60 * 1000);
    const dateStr = Number.isNaN(dt.getTime()) ? input.date : dt.toISOString().slice(0, 10);
    const scheduleId = makeId('sch');
    batch.set(doc(db, 'schedules', scheduleId), {
      id: scheduleId,
      title: weeks > 1 ? `${program.title} (Pekan ${w + 1})`.slice(0, 160) : program.title.slice(0, 160),
      activityType: input.activityType,
      date: dateStr.slice(0, 30),
      startTime: input.startTime.slice(0, 20),
      endTime: input.endTime.slice(0, 20),
      location: input.location.slice(0, 160),
      coachName: input.coachName.slice(0, 100),
      notes,
      status: 'terjadwal',
      semester: input.semester.slice(0, 40) || DEFAULT_SEMESTER,
      targetGroup,
      targetSelectionId,
      targetSelectionTitle,
      programId: program.id,
      activeSessionToken: null,
      sessionActivatedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }
  await batch.commit();

  await pushNotification({
    targetRole: 'all',
    type: 'jadwal',
    title: `Jadwal Latihan Baru: ${program.title}`,
    message:
      weeks > 1
        ? `${weeks} jadwal latihan mingguan mulai ${input.date} (${input.startTime}–${input.endTime}) di ${input.location}.`
        : `Program latihan dijadwalkan pada ${input.date} (${input.startTime}–${input.endTime}) di ${input.location}.`,
  });
}

// ---------- TEAM SELECTIONS (MATCH / TOURNAMENT SQUAD GROUPING) ----------
function squadGroupLabel(group: SelectionSquadGroup): string {
  if (group === 'inti') return 'Skuad Inti (Lineup Utama)';
  if (group === 'standby') return 'Daftar Tunggu / Standby';
  return 'Pemain Cadangan';
}

async function notifySelectedPlayersBatch(params: {
  title: string;
  eventDate: string;
  location: string;
  status: SelectionStatus;
  entriesToNotify: SelectedPlayerEntry[];
}): Promise<void> {
  if (params.entriesToNotify.length === 0) return;
  const CHUNK = 50;
  const statusText = params.status === 'final' ? 'SKUAD RESMI' : 'KANDIDAT SELEKSI';
  for (let i = 0; i < params.entriesToNotify.length; i += CHUNK) {
    const batch = writeBatch(db);
    for (const entry of params.entriesToNotify.slice(i, i + CHUNK)) {
      const nid = makeId('ntf');
      const rolePart = entry.roleNote ? ` · Peran: ${entry.roleNote}` : '';
      batch.set(doc(db, 'notifications', nid), {
        id: nid,
        targetRole: 'player',
        targetPlayerId: entry.playerId,
        type: 'seleksi',
        title: `Terpilih Seleksi Tim (${statusText}): ${params.title}`.slice(0, 160),
        message: `Anda ditetapkan masuk kelompok ${squadGroupLabel(entry.group)}${rolePart} pada ${params.eventDate || '-'} di ${params.location || '-'}.`.slice(0, 600),
        readBy: [],
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

export async function createTeamSelection(input: {
  title: string;
  eventType: SelectionEventType;
  eventDate: string;
  location: string;
  targetGroup: TeamTargetGroup;
  status: SelectionStatus;
  notes: string;
  entries: SelectedPlayerEntry[];
  createdBy: string;
}): Promise<TeamSelection> {
  const id = makeId('sel');
  const title = input.title.trim().slice(0, 160) || 'Seleksi Skuad Turnamen';
  const eventType: SelectionEventType =
    input.eventType === 'pertandingan' || input.eventType === 'ujicoba' ? input.eventType : 'turnamen';
  const eventDate = input.eventDate.trim().slice(0, 30);
  const location = input.location.trim().slice(0, 160);
  const targetGroup = normalizeTeamTargetGroup(input.targetGroup);
  const status: SelectionStatus = input.status === 'final' ? 'final' : 'draft';
  const notes = input.notes.trim().slice(0, 600);
  const entries = sanitizeSelectionEntries(input.entries);
  const selectedPlayerIds = entries.map((e) => e.playerId);
  const createdBy = (input.createdBy || 'Pelatih').trim().slice(0, 100);

  await setDoc(doc(db, 'teamSelections', id), {
    id,
    title,
    eventType,
    eventDate,
    location,
    targetGroup,
    status,
    notes,
    entries,
    selectedPlayerIds,
    createdBy,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await notifySelectedPlayersBatch({
    title,
    eventDate,
    location,
    status,
    entriesToNotify: entries,
  }).catch(() => {});

  const nowIso = new Date().toISOString();
  return {
    id,
    title,
    eventType,
    eventDate,
    location,
    targetGroup,
    status,
    notes,
    entries,
    selectedPlayerIds,
    createdBy,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export async function updateTeamSelection(
  id: string,
  input: {
    title: string;
    eventType: SelectionEventType;
    eventDate: string;
    location: string;
    targetGroup: TeamTargetGroup;
    status: SelectionStatus;
    notes: string;
    entries: SelectedPlayerEntry[];
  },
  previousSelection?: TeamSelection
): Promise<void> {
  const title = input.title.trim().slice(0, 160) || 'Seleksi Skuad Turnamen';
  const eventType: SelectionEventType =
    input.eventType === 'pertandingan' || input.eventType === 'ujicoba' ? input.eventType : 'turnamen';
  const eventDate = input.eventDate.trim().slice(0, 30);
  const location = input.location.trim().slice(0, 160);
  const status: SelectionStatus = input.status === 'final' ? 'final' : 'draft';
  const entries = sanitizeSelectionEntries(input.entries);
  const selectedPlayerIds = entries.map((e) => e.playerId);

  await updateDoc(doc(db, 'teamSelections', id), {
    title,
    eventType,
    eventDate,
    location,
    targetGroup: normalizeTeamTargetGroup(input.targetGroup),
    status,
    notes: input.notes.trim().slice(0, 600),
    entries,
    selectedPlayerIds,
    updatedAt: serverTimestamp(),
  });

  const prevMap = new Map((previousSelection?.entries || []).map((e) => [e.playerId, e]));
  const becameFinal = previousSelection?.status !== 'final' && status === 'final';
  const entriesToNotify = entries.filter((entry) => {
    const prev = prevMap.get(entry.playerId);
    if (!prev) return true;
    if (prev.group !== entry.group) return true;
    if (becameFinal) return true;
    return false;
  });

  await notifySelectedPlayersBatch({
    title,
    eventDate,
    location,
    status,
    entriesToNotify,
  }).catch(() => {});
}

export async function deleteTeamSelection(id: string): Promise<void> {
  await deleteDoc(doc(db, 'teamSelections', id));
}

// ---------- MATCH VIDEO STORAGE + AI TACTICAL ANALYSIS ----------
export async function uploadMatchVideoFile(
  videoBlob: Blob,
  mimeType: string
): Promise<{ videoId: string; mimeType: string; sizeBytes: number }> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Silakan masuk terlebih dahulu.');
  }
  const idToken = await currentUser.getIdToken();
  const baseMime = (mimeType || videoBlob.type || 'video/mp4').split(';')[0].trim().toLowerCase();

  const res = await fetch('/api/match-videos/upload', {
    method: 'POST',
    headers: {
      'Content-Type': baseMime || 'video/mp4',
      Authorization: `Bearer ${idToken}`,
    },
    body: videoBlob,
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    videoId?: string;
    mimeType?: string;
    sizeBytes?: number;
  };
  if (!res.ok || !data.videoId) {
    throw new Error(data.error || 'Gagal mengunggah video pertandingan ke server.');
  }
  return {
    videoId: data.videoId,
    mimeType: data.mimeType || baseMime,
    sizeBytes: Number(data.sizeBytes) || videoBlob.size,
  };
}

export async function getSignedMatchVideoUrl(
  videoId: string
): Promise<{ exists: boolean; streamUrl: string | null; mimeType?: string }> {
  const currentUser = auth.currentUser;
  if (!currentUser || !videoId) {
    return { exists: false, streamUrl: null };
  }
  const idToken = await currentUser.getIdToken();
  const res = await fetch('/api/match-videos/sign-url', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify({ videoId }),
  });
  const data = (await res.json().catch(() => ({}))) as {
    exists?: boolean;
    streamUrl?: string | null;
    mimeType?: string;
    error?: string;
  };
  if (!res.ok) {
    throw new Error(data.error || 'Gagal memuat tautan video.');
  }
  return {
    exists: Boolean(data.exists),
    streamUrl: data.streamUrl || null,
    mimeType: data.mimeType,
  };
}

export async function analyzeMatchVideoAi(params: {
  videoId: string;
  matchTitle: string;
  opponentName: string;
  matchDate: string;
  momentMode: MatchAnalysisMomentMode;
  targetGroup: ScheduleTargetGroup;
  customGuidance: string;
  teamName: string;
}): Promise<{
  summary: string;
  opponentPatterns: string[];
  opponentWeaknesses: string[];
  teamMistakes: string[];
  tacticalStrategy: string[];
  customInsights: string;
  keyMoments: MatchAnalysisMoment[];
}> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Silakan masuk terlebih dahulu.');
  }
  const idToken = await currentUser.getIdToken();
  const res = await fetch('/api/match-analysis/analyze-ai', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(params),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    analysis?: {
      summary: string;
      opponentPatterns: string[];
      opponentWeaknesses: string[];
      teamMistakes: string[];
      tacticalStrategy: string[];
      customInsights: string;
      keyMoments: MatchAnalysisMoment[];
    };
  };
  if (!res.ok || !data.analysis) {
    throw new Error(data.error || 'Gagal menganalisis video pertandingan dengan AI.');
  }
  return data.analysis;
}

export async function createMatchAnalysis(input: {
  matchTitle: string;
  opponentName: string;
  matchDate: string;
  momentMode: MatchAnalysisMomentMode;
  targetGroup: ScheduleTargetGroup;
  customGuidance: string;
  videoId: string;
  videoMimeType: string;
  videoSizeBytes: number;
  durationSeconds: number;
  sourceType: 'live_camera' | 'upload';
  summary: string;
  opponentPatterns: string[];
  opponentWeaknesses: string[];
  teamMistakes: string[];
  tacticalStrategy: string[];
  customInsights: string;
  keyMoments: MatchAnalysisMoment[];
  coachNotes: string;
  sharedWithPlayers: boolean;
  createdBy: string;
  createdByRole: 'coach' | 'admin';
}): Promise<string> {
  const id = makeId('anl');
  const cleanArr = (arr: string[]) => arr.map((s) => s.trim()).filter(Boolean).slice(0, 20);
  const matchTitle = input.matchTitle.trim().slice(0, 160) || 'Analisis Pertandingan';
  const opponentName = input.opponentName.trim().slice(0, 120);

  await setDoc(doc(db, 'matchAnalyses', id), {
    id,
    matchTitle,
    opponentName,
    matchDate: input.matchDate.trim().slice(0, 30),
    momentMode: input.momentMode === 'live_jeda' ? 'live_jeda' : 'pasca_pertandingan',
    targetGroup: normalizeTargetGroup(input.targetGroup),
    customGuidance: input.customGuidance.trim().slice(0, 1000),
    videoId: input.videoId.trim().slice(0, 128),
    videoMimeType: input.videoMimeType.trim().slice(0, 80) || 'video/mp4',
    videoSizeBytes: Math.max(0, Math.min(200000000, Math.round(input.videoSizeBytes) || 0)),
    durationSeconds: Math.max(0, Math.min(36000, Math.round(input.durationSeconds) || 0)),
    sourceType: input.sourceType === 'live_camera' ? 'live_camera' : 'upload',
    summary: input.summary.trim().slice(0, 3000),
    opponentPatterns: cleanArr(input.opponentPatterns),
    opponentWeaknesses: cleanArr(input.opponentWeaknesses),
    teamMistakes: cleanArr(input.teamMistakes),
    tacticalStrategy: cleanArr(input.tacticalStrategy),
    customInsights: input.customInsights.trim().slice(0, 3000),
    keyMoments: sanitizeMatchMoments(input.keyMoments),
    coachNotes: input.coachNotes.trim().slice(0, 2000),
    sharedWithPlayers: Boolean(input.sharedWithPlayers),
    createdBy: input.createdBy.trim().slice(0, 100) || 'Pelatih',
    createdByRole: input.createdByRole === 'admin' ? 'admin' : 'coach',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (input.sharedWithPlayers) {
    await pushNotification({
      targetRole: 'player',
      targetPlayerId: null,
      type: 'analisis',
      title: `Video Analisis Laga: ${matchTitle}`,
      message: `${input.createdBy} membagikan rekaman video & evaluasi taktik${
        opponentName ? ` vs ${opponentName}` : ''
      }. Putar videonya di menu Video Taktik!`,
    }).catch(() => {});
  }

  return id;
}

export async function updateMatchAnalysis(
  analysis: MatchAnalysis,
  patch: Partial<Pick<MatchAnalysis, 'matchTitle' | 'opponentName' | 'coachNotes' | 'sharedWithPlayers' | 'tacticalStrategy'>>
): Promise<void> {
  const nextTitle = (patch.matchTitle ?? analysis.matchTitle).trim().slice(0, 160) || analysis.matchTitle;
  const nextShared =
    typeof patch.sharedWithPlayers === 'boolean' ? patch.sharedWithPlayers : analysis.sharedWithPlayers;

  await updateDoc(doc(db, 'matchAnalyses', analysis.id), {
    matchTitle: nextTitle,
    opponentName: (patch.opponentName ?? analysis.opponentName).trim().slice(0, 120),
    coachNotes: (patch.coachNotes ?? analysis.coachNotes).trim().slice(0, 2000),
    sharedWithPlayers: nextShared,
    ...(Array.isArray(patch.tacticalStrategy)
      ? { tacticalStrategy: patch.tacticalStrategy.map((s) => s.trim()).filter(Boolean).slice(0, 20) }
      : {}),
    updatedAt: serverTimestamp(),
  });

  if (!analysis.sharedWithPlayers && nextShared) {
    await pushNotification({
      targetRole: 'player',
      targetPlayerId: null,
      type: 'analisis',
      title: `Video Analisis Laga: ${nextTitle}`,
      message: `Video & arahan taktis${
        analysis.opponentName ? ` vs ${analysis.opponentName}` : ''
      } kini dapat diputar di menu Video Taktik.`,
    }).catch(() => {});
  }
}

export async function deleteMatchAnalysis(analysis: MatchAnalysis): Promise<void> {
  await deleteDoc(doc(db, 'matchAnalyses', analysis.id));
  const currentUser = auth.currentUser;
  if (currentUser && analysis.videoId) {
    const idToken = await currentUser.getIdToken().catch(() => '');
    if (idToken) {
      await fetch(`/api/match-videos/${encodeURIComponent(analysis.videoId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${idToken}` },
      }).catch(() => {});
    }
  }
}

// ---------- SCHEDULES & SESSION QR ----------
export async function createSchedule(input: {
  title: string;
  activityType: ActivityType;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  coachName: string;
  notes: string;
  semester: string;
  targetGroup?: ScheduleTargetGroup;
  targetSelectionId?: string | null;
  targetSelectionTitle?: string | null;
}): Promise<void> {
  const id = makeId('sch');
  const targetGroup = normalizeTargetGroup(input.targetGroup);
  const targetSelectionId =
    targetGroup === 'seleksi' && input.targetSelectionId
      ? input.targetSelectionId.trim().slice(0, 128)
      : null;
  const targetSelectionTitle =
    targetGroup === 'seleksi' && input.targetSelectionTitle
      ? input.targetSelectionTitle.trim().slice(0, 160)
      : null;
  await setDoc(doc(db, 'schedules', id), {
    id,
    title: input.title.trim().slice(0, 160),
    activityType: input.activityType,
    date: input.date.slice(0, 30),
    startTime: input.startTime.slice(0, 20),
    endTime: input.endTime.slice(0, 20),
    location: input.location.trim().slice(0, 160),
    coachName: input.coachName.trim().slice(0, 100),
    notes: input.notes.trim().slice(0, 600),
    status: 'terjadwal',
    semester: input.semester.slice(0, 40) || DEFAULT_SEMESTER,
    targetGroup,
    targetSelectionId,
    targetSelectionTitle,
    programId: null,
    activeSessionToken: null,
    sessionActivatedAt: null,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  await pushNotification({
    targetRole: 'all',
    type: 'jadwal',
    title: `Jadwal Baru: ${input.title}`,
    message: `${input.date} pukul ${input.startTime}–${input.endTime} di ${input.location}.`,
  });
}

export async function updateSchedule(
  id: string,
  input: {
    title: string;
    activityType: ActivityType;
    date: string;
    startTime: string;
    endTime: string;
    location: string;
    coachName: string;
    notes: string;
    status: ScheduleStatus;
    targetGroup?: ScheduleTargetGroup;
    targetSelectionId?: string | null;
    targetSelectionTitle?: string | null;
  }
): Promise<void> {
  const targetGroup = normalizeTargetGroup(input.targetGroup);
  const targetSelectionId =
    targetGroup === 'seleksi' && input.targetSelectionId
      ? input.targetSelectionId.trim().slice(0, 128)
      : null;
  const targetSelectionTitle =
    targetGroup === 'seleksi' && input.targetSelectionTitle
      ? input.targetSelectionTitle.trim().slice(0, 160)
      : null;
  await updateDoc(doc(db, 'schedules', id), {
    title: input.title.trim().slice(0, 160),
    activityType: input.activityType,
    date: input.date.slice(0, 30),
    startTime: input.startTime.slice(0, 20),
    endTime: input.endTime.slice(0, 20),
    location: input.location.trim().slice(0, 160),
    coachName: input.coachName.trim().slice(0, 100),
    notes: input.notes.trim().slice(0, 600),
    status: input.status,
    targetGroup,
    targetSelectionId,
    targetSelectionTitle,
    updatedAt: serverTimestamp(),
  });

  await pushNotification({
    targetRole: 'all',
    type: 'jadwal',
    title: `Perubahan Jadwal: ${input.title}`,
    message: `${input.date} pukul ${input.startTime}–${input.endTime} di ${input.location}.`,
  });
}

export async function remindSchedule(schedule: TrainingSchedule): Promise<void> {
  await pushNotification({
    targetRole: 'all',
    type: 'jadwal',
    title: `Pengingat Latihan: ${schedule.title}`,
    message: `Jangan lupa sesi pada ${schedule.date} pukul ${schedule.startTime} WIB di ${schedule.location}.`,
  });
}

export async function deleteSchedule(id: string): Promise<void> {
  await deleteDoc(doc(db, 'schedules', id));
}

export async function activateScheduleSession(schedule: TrainingSchedule): Promise<void> {
  const token = makeId('ses');
  await updateDoc(doc(db, 'schedules', schedule.id), {
    status: 'berlangsung',
    activeSessionToken: token,
    sessionActivatedAt: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });

  await pushNotification({
    targetRole: 'player',
    type: 'absensi',
    title: 'QR Absensi Sesi Dibuka!',
    message: `Pelatih telah membuka QR Absensi untuk "${schedule.title}". Silakan scan sekarang.`,
  });
}

export async function closeScheduleSession(
  schedule: TrainingSchedule,
  activePlayers: Player[],
  existingAttendance: AttendanceRecord[],
  recordedBy: string
): Promise<void> {
  // 1. Tutup sesi pada dokumen jadwal terlebih dahulu agar barcode langsung nonaktif
  await updateDoc(doc(db, 'schedules', schedule.id), {
    status: 'selesai',
    activeSessionToken: null,
    updatedAt: serverTimestamp(),
  });

  // 2. Pastikan seluruh data absensi sesi ini (di atas limit state bila ada) ikut terbaca
  const recordedIds = new Set(
    existingAttendance.filter((a) => a.scheduleId === schedule.id).map((a) => a.playerId)
  );
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'attendance'), where('scheduleId', '==', schedule.id), limit(500))
    );
    existingSnap.docs.forEach((d) => {
      const pid = (d.data() as Record<string, unknown>).playerId;
      if (typeof pid === 'string' && pid) recordedIds.add(pid);
    });
  } catch {
    // Tetap gunakan existingAttendance dari listener bila query tambahan gagal
  }

  const unrecordedPlayers = activePlayers.filter(
    (p) => p.status !== 'nonaktif' && !recordedIds.has(p.id)
  );
  if (unrecordedPlayers.length === 0) return;

  const nowIso = new Date().toISOString();
  const safeRecordedBy = (recordedBy || 'Pelatih').trim().slice(0, 100) || 'Pelatih';

  // 3. Batch maksimal 5 dokumen per writeBatch agar aman di bawah batas 20 existsAfter/get Firestore Rules per batch
  const CHUNK_SIZE = 5;
  for (let i = 0; i < unrecordedPlayers.length; i += CHUNK_SIZE) {
    const chunk = unrecordedPlayers.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    const payloads: Array<{ attId: string; data: Record<string, unknown> }> = [];

    for (const p of chunk) {
      const attId = sanitizeDocId(`${schedule.id}__${p.id}`, 'att');
      const data = {
        id: attId,
        scheduleId: schedule.id,
        playerId: p.id,
        status: 'alpa',
        method: 'manual',
        sessionToken: null,
        recordedBy: safeRecordedBy,
        recordedAt: nowIso,
        notes: 'Otomatis alpa saat sesi ditutup',
      };
      payloads.push({ attId, data });
      batch.set(doc(db, 'attendance', attId), data);
    }

    try {
      await batch.commit();
    } catch {
      // Fallback per dokumen jika salah satu pemain sudah terhapus di server
      await Promise.allSettled(
        payloads.map((item) => setDoc(doc(db, 'attendance', item.attId), item.data))
      );
    }
  }
}

// ---------- ATTENDANCE ----------
export async function scanSessionAttendance(
  rawQrCode: string,
  player: Player
): Promise<{ schedule: TrainingSchedule }> {
  const trimmed = rawQrCode.trim();
  // Expected format: nedacis:session:<scheduleId>:<token>
  let scheduleId = '';
  let token = '';
  if (trimmed.startsWith('nedacis:session:')) {
    const parts = trimmed.split(':');
    scheduleId = parts[2] || '';
    token = parts[3] || '';
  } else {
    try {
      const parsed = JSON.parse(trimmed) as { scheduleId?: string; token?: string };
      scheduleId = parsed.scheduleId || '';
      token = parsed.token || '';
    } catch {
      // ignore
    }
  }

  if (!scheduleId || !token) {
    throw new Error('QR Sesi tidak dikenali. Pastikan memindai QR Absensi yang ditampilkan pelatih.');
  }

  const schSnap = await getDoc(doc(db, 'schedules', scheduleId));
  if (!schSnap.exists()) {
    throw new Error('Sesi jadwal latihan tidak ditemukan.');
  }
  const sch = docToSchedule(schSnap.id, schSnap.data() as Record<string, unknown>);
  if (sch.status !== 'berlangsung' || !sch.activeSessionToken || sch.activeSessionToken !== token) {
    throw new Error('QR Sesi sudah kedaluwarsa atau sesi absensi belum dibuka pelatih.');
  }

  const tg = sch.targetGroup || 'all';
  if (tg === 'gk' && player.position !== 'GK') {
    throw new Error('Sesi absensi ini khusus untuk Penjaga Gawang (GK).');
  }
  if (tg === 'putra' && player.gender === 'Putri') {
    throw new Error('Sesi absensi ini khusus untuk Tim Putra.');
  }
  if (tg === 'putri' && player.gender !== 'Putri') {
    throw new Error('Sesi absensi ini khusus untuk Tim Putri.');
  }
  if (tg === 'seleksi') {
    if (sch.targetSelectionId) {
      let eligible = false;
      try {
        const selSnap = await getDoc(doc(db, 'teamSelections', sch.targetSelectionId));
        if (selSnap.exists()) {
          const selData = selSnap.data() as Record<string, unknown>;
          const ids = Array.isArray(selData.selectedPlayerIds) ? selData.selectedPlayerIds : [];
          eligible = ids.includes(player.id);
        }
      } catch {
        eligible = false;
      }
      if (!eligible) {
        throw new Error(
          sch.targetSelectionTitle
            ? `Sesi absensi ini khusus pemain terpilih pada Tim Seleksi (${sch.targetSelectionTitle}).`
            : 'Sesi absensi ini khusus pemain terpilih pada Tim Seleksi yang ditetapkan.'
        );
      }
    } else {
      const selQ = query(
        collection(db, 'teamSelections'),
        where('selectedPlayerIds', 'array-contains', player.id),
        limit(1)
      );
      const selSnaps = await getDocs(selQ);
      if (selSnaps.empty) {
        throw new Error('Sesi absensi ini khusus pemain yang tergabung dalam Tim Seleksi.');
      }
    }
  }

  const attId = sanitizeDocId(`${scheduleId}__${player.id}`, 'att');
  await setDoc(doc(db, 'attendance', attId), {
    id: attId,
    scheduleId,
    playerId: player.id,
    status: 'hadir',
    method: 'barcode_siswa',
    sessionToken: token,
    recordedBy: player.name.slice(0, 100),
    recordedAt: new Date().toISOString(),
    notes: 'Scan QR Sesi Mandiri',
  });

  return { schedule: sch };
}

function buildAttendanceRecordedAt(attendanceDate?: string): string {
  const trimmed = (attendanceDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    return `${trimmed}T${hh}:${mm}:${ss}`;
  }
  return new Date().toISOString();
}

export async function markAttendance(params: {
  scheduleId: string;
  playerId?: string;
  qrCode?: string;
  players: Player[];
  status: AttendanceStatus;
  method: AttendanceMethod;
  recordedBy: string;
  attendanceDate?: string;
  notes?: string;
}): Promise<void> {
  let resolvedPlayerId = params.playerId || '';
  if (!resolvedPlayerId && params.qrCode) {
    const raw = params.qrCode.trim();
    // Formats: nedacis:player:<id>:<nisn> or raw NISN or raw playerId
    if (raw.startsWith('nedacis:player:')) {
      const parts = raw.split(':');
      const pid = parts[2] || '';
      const nisn = parts[3] || '';
      const match = params.players.find((p) => p.id === pid || p.nisn === nisn);
      if (match) resolvedPlayerId = match.id;
    } else {
      const match = params.players.find((p) => p.nisn === raw || p.id === raw);
      if (match) resolvedPlayerId = match.id;
    }
  }

  if (!resolvedPlayerId) {
    throw new Error('Pemain tidak ditemukan dari QR atau pilihan daftar.');
  }

  const attId = sanitizeDocId(`${params.scheduleId}__${resolvedPlayerId}`, 'att');
  await setDoc(doc(db, 'attendance', attId), {
    id: attId,
    scheduleId: params.scheduleId,
    playerId: resolvedPlayerId,
    status: params.status,
    method: params.method,
    sessionToken: null,
    recordedBy: (params.recordedBy || 'Pelatih').trim().slice(0, 100) || 'Pelatih',
    recordedAt: buildAttendanceRecordedAt(params.attendanceDate),
    notes: (params.notes || '').slice(0, 250),
  });
}

export async function saveManualAttendanceBatch(params: {
  scheduleId: string;
  entries: Array<{ playerId: string; status: AttendanceStatus }>;
  attendanceDate?: string;
  recordedBy: string;
}): Promise<void> {
  if (params.entries.length === 0) return;
  const recordedAt = buildAttendanceRecordedAt(params.attendanceDate);
  const safeRecordedBy = (params.recordedBy || 'Pelatih').trim().slice(0, 100) || 'Pelatih';
  const noteDate = params.attendanceDate && /^\d{4}-\d{2}-\d{2}$/.test(params.attendanceDate)
    ? `Absen manual tanggal ${params.attendanceDate}`
    : 'Absen manual oleh pelatih';

  // Batch max 5 docs per writeBatch to stay well under Firestore's 20 existsAfter/get limit per batch
  const CHUNK_SIZE = 5;
  for (let i = 0; i < params.entries.length; i += CHUNK_SIZE) {
    const chunk = params.entries.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    const payloads: Array<{ attId: string; data: Record<string, unknown> }> = [];

    for (const entry of chunk) {
      const attId = sanitizeDocId(`${params.scheduleId}__${entry.playerId}`, 'att');
      const data = {
        id: attId,
        scheduleId: params.scheduleId,
        playerId: entry.playerId,
        status: entry.status,
        method: 'manual',
        sessionToken: null,
        recordedBy: safeRecordedBy,
        recordedAt,
        notes: noteDate.slice(0, 250),
      };
      payloads.push({ attId, data });
      batch.set(doc(db, 'attendance', attId), data);
    }

    try {
      await batch.commit();
    } catch {
      await Promise.allSettled(
        payloads.map((item) => setDoc(doc(db, 'attendance', item.attId), item.data))
      );
    }
  }
}

export async function resetScheduleAttendance(attendanceIds: string[]): Promise<void> {
  if (attendanceIds.length === 0) return;
  const CHUNK_SIZE = 100;
  for (let i = 0; i < attendanceIds.length; i += CHUNK_SIZE) {
    const chunk = attendanceIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const attId of chunk) {
      batch.delete(doc(db, 'attendance', attId));
    }
    await batch.commit();
  }
}

// ---------- FUT EVALUATIONS ----------
export async function evaluatePlayer(params: {
  player: Player;
  position?: FutsalPosition;
  evaluatorName: string;
  evaluatorRole: 'coach' | 'admin';
  context: EvaluationContext;
  matchTitle: string;
  stats: FutStats;
  goalsAdded: number;
  assistsAdded: number;
  cleanSheetsAdded: number;
  matchesAdded: number;
  notes: string;
}): Promise<Player> {
  const nextPos =
    params.position && ['GK', 'ANC', 'FLK', 'PIV'].includes(params.position) ? params.position : params.player.position;
  let nextAvatar = params.player.avatarUrl;
  if (nextPos === 'GK' && (!nextAvatar || nextAvatar === STRIKER_AVATAR)) {
    nextAvatar = KEEPER_AVATAR;
  }

  const cleanStats: FutStats = {
    pac: clampStat(params.stats.pac, params.player.stats.pac),
    sho: clampStat(params.stats.sho, params.player.stats.sho),
    pas: clampStat(params.stats.pas, params.player.stats.pas),
    dri: clampStat(params.stats.dri, params.player.stats.dri),
    def: clampStat(params.stats.def, params.player.stats.def),
    phy: clampStat(params.stats.phy, params.player.stats.phy),
  };
  const newOvr = calculateFutOvr(nextPos, cleanStats);
  const goalsAdded = Math.max(0, Math.min(50, Math.round(params.goalsAdded || 0)));
  const assistsAdded = Math.max(0, Math.min(50, Math.round(params.assistsAdded || 0)));
  const cleanSheetsAdded = Math.max(0, Math.min(20, Math.round(params.cleanSheetsAdded || 0)));
  const matchesAdded = Math.max(0, Math.min(20, Math.round(params.matchesAdded || 0)));

  const evalId = makeId('evl');
  const batch = writeBatch(db);
  batch.update(doc(db, 'players', params.player.id), {
    position: nextPos,
    avatarUrl: nextAvatar,
    ovr: newOvr,
    stats: cleanStats,
    goals: params.player.goals + goalsAdded,
    assists: params.player.assists + assistsAdded,
    cleanSheets: params.player.cleanSheets + cleanSheetsAdded,
    matchesPlayed: params.player.matchesPlayed + matchesAdded,
    updatedAt: serverTimestamp(),
  });
  batch.set(doc(db, 'evaluations', evalId), {
    id: evalId,
    playerId: params.player.id,
    evaluatorName: params.evaluatorName.slice(0, 100),
    evaluatorRole: params.evaluatorRole,
    context: params.context,
    matchTitle: params.matchTitle.trim().slice(0, 160),
    previousOvr: params.player.ovr,
    newOvr,
    stats: cleanStats,
    goalsAdded,
    assistsAdded,
    cleanSheetsAdded,
    notes: params.notes.trim().slice(0, 500),
    createdAt: serverTimestamp(),
  });
  await batch.commit();

  await pushNotification({
    targetRole: 'player',
    targetPlayerId: params.player.id,
    type: 'fut_update',
    title: `Pembaruan Kartu FUT: OVR ${newOvr}`,
    message: `${params.evaluatorName} memperbarui evaluasi ${params.matchTitle}. OVR Anda kini ${newOvr}.`,
  });

  return {
    ...params.player,
    position: nextPos,
    avatarUrl: nextAvatar,
    ovr: newOvr,
    stats: cleanStats,
    goals: params.player.goals + goalsAdded,
    assists: params.player.assists + assistsAdded,
    cleanSheets: params.player.cleanSheets + cleanSheetsAdded,
    matchesPlayed: params.player.matchesPlayed + matchesAdded,
    updatedAt: new Date().toISOString(),
  };
}

// ---------- ANNOUNCEMENTS ----------
export async function createAnnouncement(input: {
  title: string;
  content: string;
  category: AnnouncementCategory;
  pinned: boolean;
  authorName: string;
  authorRole: 'coach' | 'admin';
}): Promise<void> {
  const id = makeId('ann');
  await setDoc(doc(db, 'announcements', id), {
    id,
    title: input.title.trim().slice(0, 160),
    content: input.content.trim().slice(0, 2000),
    category: input.category,
    pinned: Boolean(input.pinned),
    authorName: input.authorName.slice(0, 100),
    authorRole: input.authorRole,
    createdAt: serverTimestamp(),
  });

  await pushNotification({
    targetRole: 'all',
    type: 'pengumuman',
    title: `Pengumuman: ${input.title.trim().slice(0, 120)}`,
    message: input.content.trim().slice(0, 240),
  });
}

export async function deleteAnnouncement(id: string): Promise<void> {
  await deleteDoc(doc(db, 'announcements', id));
}

// ---------- SEMESTER REPORTS ----------
export function computeAttendanceMetrics(
  playerId: string,
  semester: string,
  schedules: TrainingSchedule[],
  attendance: AttendanceRecord[]
): { totalSessions: number; presentCount: number; attendancePct: number } {
  const relevantIds = new Set(
    schedules
      .filter((s) => s.semester === semester && (s.status === 'selesai' || s.status === 'berlangsung'))
      .map((s) => s.id)
  );
  if (relevantIds.size === 0) {
    return { totalSessions: 0, presentCount: 0, attendancePct: 100 };
  }
  const presentCount = attendance.filter(
    (a) => a.playerId === playerId && relevantIds.has(a.scheduleId) && a.status === 'hadir'
  ).length;
  const totalSessions = relevantIds.size;
  const attendancePct = Math.round((presentCount / totalSessions) * 1000) / 10;
  return { totalSessions, presentCount, attendancePct };
}

export async function saveSemesterReport(input: {
  semester: string;
  player: Player;
  schedules: TrainingSchedule[];
  attendance: AttendanceRecord[];
  predicate: GradePredicate;
  description: string;
  coachName: string;
  status: 'draft' | 'final';
}): Promise<void> {
  const id = sanitizeDocId(`${input.semester}__${input.player.id}`, 'rep');
  const metrics = computeAttendanceMetrics(input.player.id, input.semester, input.schedules, input.attendance);
  const nowIso = new Date().toISOString();

  await setDoc(doc(db, 'semesterReports', id), {
    id,
    semester: input.semester.slice(0, 40),
    playerId: input.player.id,
    attendancePct: metrics.attendancePct,
    totalSessions: metrics.totalSessions,
    presentCount: metrics.presentCount,
    ovrScore: input.player.ovr,
    predicate: input.predicate,
    description: input.description.trim().slice(0, 1000),
    coachName: input.coachName.slice(0, 100),
    status: input.status,
    publishedAt: input.status === 'final' ? nowIso : null,
    updatedAt: serverTimestamp(),
  });

  if (input.status === 'final') {
    await pushNotification({
      targetRole: 'player',
      targetPlayerId: input.player.id,
      type: 'raport',
      title: `Raport Ekskul Semester ${input.semester} Terbit`,
      message: `Predikat Anda: ${input.predicate} (OVR ${input.player.ovr}). Cek menu Raport Semester.`,
    });
  }
}

export async function publishAllDraftReports(
  semester: string,
  players: Player[],
  existingReports: SemesterReport[],
  schedules: TrainingSchedule[],
  attendance: AttendanceRecord[],
  coachName: string,
  schoolName = 'SMP Negeri 2 Ciamis'
): Promise<{ publishedCount: number }> {
  const byPlayer = new Map(
    existingReports.filter((r) => r.semester === semester).map((r) => [r.playerId, r])
  );
  const nowIso = new Date().toISOString();
  const batch = writeBatch(db);
  let publishedCount = 0;

  for (const p of players) {
    if (p.status === 'nonaktif') continue;
    const prev = byPlayer.get(p.id);
    if (prev && prev.status === 'final') continue;

    const id = sanitizeDocId(`${semester}__${p.id}`, 'rep');
    const metrics = computeAttendanceMetrics(p.id, semester, schedules, attendance);
    const autoPredicate: GradePredicate =
      prev?.predicate ||
      (metrics.attendancePct > 90
        ? 'Sangat Baik (A)'
        : metrics.attendancePct > 80
          ? 'Baik (B)'
          : metrics.attendancePct >= 60
            ? 'Cukup (C)'
            : 'Kurang (D)');
    const autoDesc =
      prev?.description ||
      buildReportDescriptionTemplate(autoPredicate, schoolName);

    batch.set(doc(db, 'semesterReports', id), {
      id,
      semester: semester.slice(0, 40),
      playerId: p.id,
      attendancePct: metrics.attendancePct,
      totalSessions: metrics.totalSessions,
      presentCount: metrics.presentCount,
      ovrScore: p.ovr,
      predicate: autoPredicate,
      description: autoDesc.slice(0, 1000),
      coachName: (prev?.coachName || coachName).slice(0, 100),
      status: 'final',
      publishedAt: nowIso,
      updatedAt: serverTimestamp(),
    });
    publishedCount++;
  }

  if (publishedCount > 0) {
    await batch.commit();
    await pushNotification({
      targetRole: 'player',
      type: 'raport',
      title: `Raport Semester ${semester} Resmi Diterbitkan`,
      message: `Semua raport akhir ekstrakurikuler futsal semester ${semester} kini sudah dapat dilihat & diunduh.`,
    });
  }

  return { publishedCount };
}

// ---------- JSON BACKUP & RESTORE (COMPATIBLE WITH V1 SQLITE BACKUPS) ----------
export async function exportFirestoreBackup(state: LiveStoreState): Promise<Record<string, unknown>> {
  const secretSnap = await getDocs(collection(db, 'coachSecrets'));
  const secretByCoach = new Map(
    secretSnap.docs.map((d) => [d.id, d.data() as { claimCode?: string; codeHint?: string }])
  );

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    clubSettings: state.clubSettings,
    players: state.players,
    coaches: state.coaches.map((c) => ({
      ...c,
      claimCode: secretByCoach.get(c.id)?.claimCode || '',
    })),
    gallery: state.gallery,
    schedules: state.schedules,
    programs: state.programs,
    teamSelections: state.teamSelections,
    attendance: state.attendance,
    evaluations: state.evaluations,
    announcements: state.announcements,
    reports: state.reports,
  };
}

export async function restoreFirestoreBackup(payload: Record<string, unknown>): Promise<{
  counts: { players: number; coaches: number; gallery: number; schedules: number };
}> {
  const playersList = Array.isArray(payload.players) ? payload.players : [];
  const coachesList = Array.isArray(payload.coaches) ? payload.coaches : [];
  const galleryList = Array.isArray(payload.gallery) ? payload.gallery : [];
  const schedulesList = Array.isArray(payload.schedules) ? payload.schedules : [];
  const programsList = Array.isArray(payload.programs) ? payload.programs : [];
  const teamSelectionsList = Array.isArray(payload.teamSelections) ? payload.teamSelections : [];
  const attendanceList = Array.isArray(payload.attendance) ? payload.attendance : [];
  const evaluationsList = Array.isArray(payload.evaluations) ? payload.evaluations : [];
  const announcementsList = Array.isArray(payload.announcements) ? payload.announcements : [];
  const reportsList = Array.isArray(payload.reports) ? payload.reports : [];

  let currentBatch = writeBatch(db);
  let pendingOps = 0;
  const queueSet = async (ref: ReturnType<typeof doc>, data: Record<string, unknown>) => {
    currentBatch.set(ref, data);
    pendingOps++;
    if (pendingOps >= 400) {
      await currentBatch.commit();
      currentBatch = writeBatch(db);
      pendingOps = 0;
    }
  };

  if (payload.clubSettings && typeof payload.clubSettings === 'object') {
    const cs = docToClubSettings(payload.clubSettings as Record<string, unknown>);
    await queueSet(doc(db, 'clubSettings', 'main'), {
      ...cs,
      updatedAt: serverTimestamp(),
    });
  }

  for (const item of playersList) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    if (!p.nisn || !p.name) continue;
    const pid = sanitizeDocId(String(p.id || makeId('ply')), 'ply');
    const nisn = sanitizeDocId(String(p.nisn), '');
    const pos = (['GK', 'ANC', 'FLK', 'PIV'].includes(String(p.position)) ? String(p.position) : 'FLK') as FutsalPosition;
    const gender: PlayerGender = normalizePlayerGenderValue(p.gender);
    const stats = normalizeStats(p.stats);
    const status = (['aktif', 'cedera', 'nonaktif'].includes(String(p.status)) ? String(p.status) : 'aktif') as Player['status'];

    await queueSet(doc(db, 'players', pid), {
      id: pid,
      nisn,
      name: String(p.name).slice(0, 100),
      gender,
      className: String(p.className || 'VIII-A').slice(0, 40),
      position: pos,
      jerseyNumber: Math.max(1, Math.min(99, Number(p.jerseyNumber) || 10)),
      avatarUrl: String(p.avatarUrl || '').slice(0, 350000),
      status,
      ovr: calculateFutOvr(pos, stats),
      stats,
      goals: Math.max(0, Number(p.goals) || 0),
      assists: Math.max(0, Number(p.assists) || 0),
      matchesPlayed: Math.max(0, Number(p.matchesPlayed) || 0),
      cleanSheets: Math.max(0, Number(p.cleanSheets) || 0),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await queueSet(doc(db, 'playerLookups', nisn), {
      playerId: pid,
      active: status !== 'nonaktif',
      updatedAt: serverTimestamp(),
    });
  }

  let coachIdx = 0;
  for (const item of coachesList) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    if (!c.name) continue;
    coachIdx++;
    const cid = sanitizeDocId(String(c.id || makeId('coach')), 'coach');
    const specialty: CoachSpecialty = normalizeCoachSpecialty(c.specialty);
    const title = String(c.title || 'Pelatih Futsal').slice(0, 100);
    const claimCodeRaw = String(c.claimCode || '').trim();
    const claimCode = /^[a-zA-Z0-9_-]{4,64}$/.test(claimCodeRaw)
      ? claimCodeRaw
      : `COACH_${cid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 16) || coachIdx}`;
    const hint = maskCodeHint(claimCode);

    await queueSet(doc(db, 'coaches', cid), {
      id: cid,
      name: String(c.name).slice(0, 100),
      title,
      specialty,
      avatarUrl: String(c.avatarUrl || '').slice(0, 350000),
      bio: String(c.bio || '').slice(0, 1500),
      license: String(c.license || '').slice(0, 200),
      playingHistory: Array.isArray(c.playingHistory) ? c.playingHistory.slice(0, 25).map((x) => String(x)) : [],
      coachingHistory: Array.isArray(c.coachingHistory) ? c.coachingHistory.slice(0, 25).map((x) => String(x)) : [],
      displayOrder: Number(c.displayOrder) > 0 ? Number(c.displayOrder) : coachIdx,
      active: c.active !== false,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await queueSet(doc(db, 'coachClaims', claimCode), {
      coachId: cid,
      coachSpecialty: specialty,
      codeHint: hint,
      active: c.active !== false,
      updatedAt: serverTimestamp(),
    });
    await queueSet(doc(db, 'coachSecrets', cid), {
      coachId: cid,
      claimCode,
      codeHint: hint,
      updatedAt: serverTimestamp(),
    });

    if (Array.isArray(c.activityPhotos)) {
      for (const ph of c.activityPhotos.slice(0, 15)) {
        if (!ph || typeof ph !== 'object') continue;
        const pObj = ph as Record<string, unknown>;
        if (!pObj.imageUrl) continue;
        const pid = sanitizeDocId(String(pObj.id || makeId('cph')), 'cph');
        await queueSet(doc(db, 'coaches', cid, 'activityPhotos', pid), {
          id: pid,
          imageUrl: String(pObj.imageUrl).slice(0, 350000),
          caption: String(pObj.caption || '').slice(0, 220),
          date: String(pObj.date || '').slice(0, 30),
          createdAt: serverTimestamp(),
        });
      }
    }
  }

  for (const item of galleryList) {
    if (!item || typeof item !== 'object') continue;
    const g = item as Record<string, unknown>;
    if (!g.title || !g.imageUrl) continue;
    const gid = sanitizeDocId(String(g.id || makeId('gal')), 'gal');
    const cat = ['latihan', 'pertandingan', 'prestasi', 'kebersamaan'].includes(String(g.category))
      ? String(g.category)
      : 'latihan';
    await queueSet(doc(db, 'gallery', gid), {
      id: gid,
      title: String(g.title).slice(0, 120),
      caption: String(g.caption || '').slice(0, 400),
      category: cat,
      eventDate: String(g.eventDate || '').slice(0, 30),
      imageUrl: String(g.imageUrl).slice(0, 350000),
      uploadedBy: String(g.uploadedBy || 'Admin').slice(0, 100),
      isPublic: true,
      createdAt: serverTimestamp(),
    });
  }

  for (const item of programsList) {
    if (!item || typeof item !== 'object') continue;
    const pr = item as Record<string, unknown>;
    if (!pr.title) continue;
    const prId = sanitizeDocId(String(pr.id || makeId('prg')), 'prg');
    await queueSet(doc(db, 'trainingPrograms', prId), {
      id: prId,
      title: String(pr.title).slice(0, 160),
      focusArea: String(pr.focusArea || '').slice(0, 200),
      targetAttributes: Array.isArray(pr.targetAttributes) ? pr.targetAttributes.slice(0, 6).map((x) => String(x)) : [],
      level: ['Dasar', 'Menengah', 'Kompetitif'].includes(String(pr.level)) ? String(pr.level) : 'Menengah',
      durationMinutes: Math.max(15, Math.min(360, Number(pr.durationMinutes) || 90)),
      equipment: String(pr.equipment || '').slice(0, 400),
      objective: String(pr.objective || '').slice(0, 600),
      progressionNote: String(pr.progressionNote || '').slice(0, 600),
      drills: Array.isArray(pr.drills) ? pr.drills.slice(0, 15) : [],
      createdBy: String(pr.createdBy || 'Pelatih').slice(0, 100),
      source: pr.source === 'ai' ? 'ai' : 'manual',
      targetGroup: normalizeTargetGroup(pr.targetGroup),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const item of teamSelectionsList) {
    if (!item || typeof item !== 'object') continue;
    const ts = item as Record<string, unknown>;
    if (!ts.title) continue;
    const selId = sanitizeDocId(String(ts.id || makeId('sel')), 'sel');
    const cleanEntries = sanitizeSelectionEntries(ts.entries);
    await queueSet(doc(db, 'teamSelections', selId), {
      id: selId,
      title: String(ts.title).slice(0, 160),
      eventType: ['turnamen', 'pertandingan', 'ujicoba'].includes(String(ts.eventType))
        ? String(ts.eventType)
        : 'turnamen',
      eventDate: String(ts.eventDate || '').slice(0, 30),
      location: String(ts.location || '').slice(0, 160),
      targetGroup: normalizeTeamTargetGroup(ts.targetGroup),
      status: ts.status === 'final' ? 'final' : 'draft',
      notes: String(ts.notes || '').slice(0, 600),
      entries: cleanEntries,
      selectedPlayerIds: cleanEntries.map((e) => e.playerId),
      createdBy: String(ts.createdBy || 'Pelatih').slice(0, 100),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const item of schedulesList) {
    if (!item || typeof item !== 'object') continue;
    const s = item as Record<string, unknown>;
    if (!s.title) continue;
    const sid = sanitizeDocId(String(s.id || makeId('sch')), 'sch');
    const restoredTargetGroup = normalizeTargetGroup(s.targetGroup);
    await queueSet(doc(db, 'schedules', sid), {
      id: sid,
      title: String(s.title).slice(0, 160),
      activityType: ['latihan_rutin', 'sparring', 'tes_berkala', 'latihan_fisik'].includes(String(s.activityType))
        ? String(s.activityType)
        : 'latihan_rutin',
      date: String(s.date || '').slice(0, 30),
      startTime: String(s.startTime || '15:30').slice(0, 20),
      endTime: String(s.endTime || '17:30').slice(0, 20),
      location: String(s.location || '').slice(0, 160),
      coachName: String(s.coachName || 'Pelatih').slice(0, 100),
      notes: String(s.notes || '').slice(0, 600),
      status: ['terjadwal', 'berlangsung', 'diubah', 'dibatalkan', 'selesai'].includes(String(s.status))
        ? String(s.status)
        : 'terjadwal',
      semester: String(s.semester || DEFAULT_SEMESTER).slice(0, 40),
      targetGroup: restoredTargetGroup,
      targetSelectionId:
        restoredTargetGroup === 'seleksi' && s.targetSelectionId
          ? sanitizeDocId(String(s.targetSelectionId), 'sel')
          : null,
      targetSelectionTitle:
        restoredTargetGroup === 'seleksi' && s.targetSelectionTitle
          ? String(s.targetSelectionTitle).slice(0, 160)
          : null,
      programId: s.programId ? sanitizeDocId(String(s.programId), 'prg') : null,
      activeSessionToken: null,
      sessionActivatedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  for (const item of attendanceList) {
    if (!item || typeof item !== 'object') continue;
    const a = item as Record<string, unknown>;
    if (!a.scheduleId || !a.playerId) continue;
    const schId = sanitizeDocId(String(a.scheduleId), 'sch');
    const plyId = sanitizeDocId(String(a.playerId), 'ply');
    const aid = sanitizeDocId(`${schId}__${plyId}`, 'att');
    await queueSet(doc(db, 'attendance', aid), {
      id: aid,
      scheduleId: schId,
      playerId: plyId,
      status: ['hadir', 'izin', 'sakit', 'alpa'].includes(String(a.status)) ? String(a.status) : 'hadir',
      method: ['barcode_siswa', 'barcode_pelatih', 'manual'].includes(String(a.method)) ? String(a.method) : 'manual',
      sessionToken: null,
      recordedBy: String(a.recordedBy || 'Pelatih').slice(0, 100),
      recordedAt: String(a.recordedAt || new Date().toISOString()).slice(0, 40),
      notes: String(a.notes || '').slice(0, 250),
    });
  }

  for (const item of evaluationsList) {
    if (!item || typeof item !== 'object') continue;
    const ev = item as Record<string, unknown>;
    if (!ev.playerId) continue;
    const eid = sanitizeDocId(String(ev.id || makeId('evl')), 'evl');
    await queueSet(doc(db, 'evaluations', eid), {
      id: eid,
      playerId: sanitizeDocId(String(ev.playerId), 'ply'),
      evaluatorName: String(ev.evaluatorName || 'Pelatih').slice(0, 100),
      evaluatorRole: ev.evaluatorRole === 'admin' ? 'admin' : 'coach',
      context: ['latihan', 'pertandingan', 'tes_berkala'].includes(String(ev.context)) ? String(ev.context) : 'latihan',
      matchTitle: String(ev.matchTitle || '').slice(0, 160),
      previousOvr: Math.max(30, Math.min(99, Number(ev.previousOvr) || 70)),
      newOvr: Math.max(30, Math.min(99, Number(ev.newOvr) || 70)),
      stats: normalizeStats(ev.stats),
      goalsAdded: Math.max(0, Math.min(50, Number(ev.goalsAdded) || 0)),
      assistsAdded: Math.max(0, Math.min(50, Number(ev.assistsAdded) || 0)),
      cleanSheetsAdded: Math.max(0, Math.min(20, Number(ev.cleanSheetsAdded) || 0)),
      notes: String(ev.notes || '').slice(0, 500),
      createdAt: serverTimestamp(),
    });
  }

  for (const item of announcementsList) {
    if (!item || typeof item !== 'object') continue;
    const an = item as Record<string, unknown>;
    if (!an.title) continue;
    const aid = sanitizeDocId(String(an.id || makeId('ann')), 'ann');
    await queueSet(doc(db, 'announcements', aid), {
      id: aid,
      title: String(an.title).slice(0, 160),
      content: String(an.content || '').slice(0, 2000),
      category: ['penting', 'jadwal', 'pertandingan', 'umum'].includes(String(an.category)) ? String(an.category) : 'umum',
      pinned: Boolean(an.pinned),
      authorName: String(an.authorName || 'Admin').slice(0, 100),
      authorRole: an.authorRole === 'coach' ? 'coach' : 'admin',
      createdAt: serverTimestamp(),
    });
  }

  for (const item of reportsList) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (!r.playerId || !r.semester) continue;
    const plyId = sanitizeDocId(String(r.playerId), 'ply');
    const sem = String(r.semester).slice(0, 40);
    const rid = sanitizeDocId(`${sem}__${plyId}`, 'rep');
    await queueSet(doc(db, 'semesterReports', rid), {
      id: rid,
      semester: sem,
      playerId: plyId,
      attendancePct: Math.max(0, Math.min(100, Number(r.attendancePct) || 0)),
      totalSessions: Math.max(0, Math.min(500, Number(r.totalSessions) || 0)),
      presentCount: Math.max(0, Math.min(500, Number(r.presentCount) || 0)),
      ovrScore: Math.max(30, Math.min(99, Number(r.ovrScore) || 70)),
      predicate: ['Sangat Baik (A)', 'Baik (B)', 'Cukup (C)', 'Kurang (D)'].includes(String(r.predicate))
        ? String(r.predicate)
        : 'Baik (B)',
      description: String(r.description || 'Laporan semester dipulihkan dari cadangan.').slice(0, 1000),
      coachName: String(r.coachName || 'Pelatih').slice(0, 100),
      status: r.status === 'final' ? 'final' : 'draft',
      publishedAt: r.publishedAt ? String(r.publishedAt).slice(0, 40) : null,
      updatedAt: serverTimestamp(),
    });
  }

  await queueSet(doc(db, 'appMeta', 'seed'), {
    seeded: true,
    seededAt: serverTimestamp(),
  });

  if (pendingOps > 0) {
    await currentBatch.commit();
  }

  await syncPublicPlayerCount().catch(() => {});

  return {
    counts: {
      players: playersList.length,
      coaches: coachesList.length,
      gallery: galleryList.length,
      schedules: schedulesList.length,
    },
  };
}
