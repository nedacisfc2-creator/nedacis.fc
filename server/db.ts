import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  Announcement,
  AppNotification,
  AttendanceRecord,
  ClubSettings,
  Coach,
  CoachActivityPhoto,
  CoachSpecialty,
  FutStats,
  FutsalPosition,
  GalleryCategory,
  GalleryItem,
  Player,
  SemesterReport,
  SkillEvaluation,
  TrainingDrill,
  TrainingProgram,
  TrainingSchedule,
} from '../src/types.ts';
import { calculateFutOvr } from '../src/lib/futAttributes.ts';
import { inferCoachPriority } from '../src/lib/coachOrder.ts';

function resolveWritableDataDir(): string {
  const candidates = [
    process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : '',
    path.resolve(process.cwd(), 'data'),
    path.join(os.tmpdir(), 'nedacis-futsal-data'),
  ].filter(Boolean);

  for (const dir of candidates) {
    try {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const probe = path.join(dir, '.write_probe');
      fs.writeFileSync(probe, 'ok');
      fs.unlinkSync(probe);
      return dir;
    } catch {
      // try next writable directory
    }
  }
  return path.resolve(process.cwd(), 'data');
}

export const DATA_DIR = resolveWritableDataDir();
export const DB_PATH = path.join(DATA_DIR, 'nedacis_futsal.sqlite');
export const db = new DatabaseSync(DB_PATH);

// Flush any pending WAL frames into the main .sqlite file and use single-file DELETE journal mode
// so container restarts or snapshots never leave data stranded in an uncheckpointed -wal file.
try {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
} catch {
  // ignore if database is not currently in WAL mode
}
db.exec('PRAGMA journal_mode = DELETE;');
db.exec('PRAGMA synchronous = NORMAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY,
    user_key TEXT NOT NULL,
    role TEXT NOT NULL,
    name TEXT NOT NULL,
    player_id TEXT,
    coach_id TEXT,
    nisn TEXT,
    avatar_url TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS players (
    id TEXT PRIMARY KEY,
    nisn TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    class_name TEXT NOT NULL,
    position TEXT NOT NULL,
    jersey_number INTEGER NOT NULL,
    avatar_url TEXT NOT NULL,
    status TEXT NOT NULL,
    ovr INTEGER NOT NULL,
    pac INTEGER NOT NULL,
    sho INTEGER NOT NULL,
    pas INTEGER NOT NULL,
    dri INTEGER NOT NULL,
    def INTEGER NOT NULL,
    phy INTEGER NOT NULL,
    goals INTEGER NOT NULL DEFAULT 0,
    assists INTEGER NOT NULL DEFAULT 0,
    matches_played INTEGER NOT NULL DEFAULT 0,
    clean_sheets INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS coaches (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    title TEXT NOT NULL,
    specialty TEXT NOT NULL DEFAULT 'all',
    code_hash TEXT NOT NULL,
    code_salt TEXT NOT NULL,
    code_hint TEXT NOT NULL,
    avatar_url TEXT NOT NULL,
    bio TEXT NOT NULL DEFAULT '',
    license TEXT NOT NULL DEFAULT '',
    playing_history TEXT NOT NULL DEFAULT '[]',
    coaching_history TEXT NOT NULL DEFAULT '[]',
    activity_photos TEXT NOT NULL DEFAULT '[]',
    display_order INTEGER NOT NULL DEFAULT 100,
    active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS gallery_items (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    caption TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'latihan',
    event_date TEXT NOT NULL,
    image_url TEXT NOT NULL,
    uploaded_by TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS schedules (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    activity_type TEXT NOT NULL,
    date TEXT NOT NULL,
    start_time TEXT NOT NULL,
    end_time TEXT NOT NULL,
    location TEXT NOT NULL,
    coach_name TEXT NOT NULL,
    notes TEXT NOT NULL,
    status TEXT NOT NULL,
    semester TEXT NOT NULL,
    program_id TEXT,
    active_session_token TEXT,
    session_activated_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS training_programs (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    focus_area TEXT NOT NULL,
    target_attributes TEXT NOT NULL,
    level TEXT NOT NULL,
    duration_minutes INTEGER NOT NULL,
    equipment TEXT NOT NULL,
    objective TEXT NOT NULL,
    progression_note TEXT NOT NULL,
    drills TEXT NOT NULL,
    created_by TEXT NOT NULL,
    source TEXT NOT NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS attendance (
    id TEXT PRIMARY KEY,
    schedule_id TEXT NOT NULL,
    player_id TEXT NOT NULL,
    status TEXT NOT NULL,
    method TEXT NOT NULL,
    recorded_by TEXT NOT NULL,
    recorded_at TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    UNIQUE(schedule_id, player_id)
  );

  CREATE TABLE IF NOT EXISTS evaluations (
    id TEXT PRIMARY KEY,
    player_id TEXT NOT NULL,
    evaluator_name TEXT NOT NULL,
    evaluator_role TEXT NOT NULL,
    context TEXT NOT NULL,
    match_title TEXT NOT NULL,
    previous_ovr INTEGER NOT NULL,
    new_ovr INTEGER NOT NULL,
    pac INTEGER NOT NULL,
    sho INTEGER NOT NULL,
    pas INTEGER NOT NULL,
    dri INTEGER NOT NULL,
    def INTEGER NOT NULL,
    phy INTEGER NOT NULL,
    goals_added INTEGER NOT NULL DEFAULT 0,
    assists_added INTEGER NOT NULL DEFAULT 0,
    clean_sheets_added INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS announcements (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    content TEXT NOT NULL,
    category TEXT NOT NULL,
    pinned INTEGER NOT NULL DEFAULT 0,
    author_name TEXT NOT NULL,
    author_role TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS semester_reports (
    id TEXT PRIMARY KEY,
    semester TEXT NOT NULL,
    player_id TEXT NOT NULL,
    attendance_pct REAL NOT NULL,
    total_sessions INTEGER NOT NULL,
    present_count INTEGER NOT NULL,
    ovr_score INTEGER NOT NULL,
    predicate TEXT NOT NULL,
    description TEXT NOT NULL,
    coach_name TEXT NOT NULL,
    status TEXT NOT NULL,
    published_at TEXT,
    updated_at TEXT NOT NULL,
    UNIQUE(semester, player_id)
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id TEXT PRIMARY KEY,
    target_role TEXT NOT NULL,
    target_player_id TEXT,
    type TEXT NOT NULL,
    title TEXT NOT NULL,
    message TEXT NOT NULL,
    read_by TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL
  );
`);

// Safe migrations for existing SQLite databases
try {
  const cols = db.prepare('PRAGMA table_info(schedules)').all() as Array<{ name: string }>;
  if (!cols.some((c) => c.name === 'program_id')) {
    db.exec('ALTER TABLE schedules ADD COLUMN program_id TEXT;');
  }
} catch {
  // ignore
}

try {
  const coachCols = db.prepare('PRAGMA table_info(coaches)').all() as Array<{ name: string }>;
  const existing = new Set(coachCols.map((c) => c.name));
  const migrations: Array<[string, string]> = [
    ['specialty', "TEXT NOT NULL DEFAULT 'all'"],
    ['bio', "TEXT NOT NULL DEFAULT ''"],
    ['license', "TEXT NOT NULL DEFAULT ''"],
    ['playing_history', "TEXT NOT NULL DEFAULT '[]'"],
    ['coaching_history', "TEXT NOT NULL DEFAULT '[]'"],
    ['activity_photos', "TEXT NOT NULL DEFAULT '[]'"],
    ['display_order', 'INTEGER NOT NULL DEFAULT 100'],
  ];
  for (const [col, def] of migrations) {
    if (!existing.has(col)) {
      db.exec(`ALTER TABLE coaches ADD COLUMN ${col} ${def};`);
    }
  }
} catch {
  // ignore
}

export const COACH_ORDER_SQL = `
  display_order ASC,
  CASE
    WHEN LOWER(title) LIKE '%kepala%' THEN 1
    WHEN LOWER(title) LIKE '%asisten%' OR LOWER(title) LIKE '%assiten%' THEN 2
    WHEN specialty = 'gk' OR LOWER(title) LIKE '%penjaga gawang%' OR LOWER(title) LIKE '%kiper%' THEN 3
    ELSE 4
  END ASC,
  created_at ASC
`;

export const SEMESTERS = ['Ganjil 2026/2027', 'Genap 2025/2026'];
export const DEFAULT_SEMESTER = 'Ganjil 2026/2027';

export const DEFAULT_CLUB_SETTINGS: ClubSettings = {
  schoolName: 'SMP Negeri 2 Ciamis',
  teamName: 'Nedacis Futsal',
  tagline: 'Ekstrakurikuler Futsal',
  schoolAddress: 'Jl. Jend. Sudirman No. 23, Kab. Ciamis, Jawa Barat',
  advisorName: 'Pembina Ekstrakurikuler Futsal',
  headCoachTitle: 'Pelatih Ekstrakurikuler Futsal',
  logoUrl: '/src/assets/images/futsal_club_crest_1796372630246.jpg',
  heroImageUrl: '/src/assets/images/hero_futsal_court_1796372631744.jpg',
  instagram: '@nedacis.futsal',
  tiktok: '@nedacis.futsal',
  youtube: 'Nedacis Futsal Official',
  whatsapp: '0265-771234',
  currentSemester: DEFAULT_SEMESTER,
  accentTheme: 'emerald',
};

export function calculateOvr(position: FutsalPosition, stats: FutStats): number {
  return calculateFutOvr(position, stats);
}

export function uid(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
}

export function getSetting(key: string): string | null {
  const row = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? row.value : null;
}

export function setSetting(key: string, value: string): void {
  db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, value);
}

export function getClubSettings(): ClubSettings {
  const raw = getSetting('club_settings');
  if (!raw) return { ...DEFAULT_CLUB_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<ClubSettings>;
    return {
      ...DEFAULT_CLUB_SETTINGS,
      ...parsed,
      currentSemester: parsed.currentSemester || getSetting('current_semester') || DEFAULT_SEMESTER,
    };
  } catch {
    return { ...DEFAULT_CLUB_SETTINGS };
  }
}

export function saveClubSettings(next: ClubSettings): ClubSettings {
  setSetting('club_settings', JSON.stringify(next));
  setSetting('current_semester', next.currentSemester);
  return next;
}

export function mapPlayer(row: Record<string, unknown>): Player {
  return {
    id: String(row.id),
    nisn: String(row.nisn),
    name: String(row.name),
    className: String(row.class_name),
    position: row.position as FutsalPosition,
    jerseyNumber: Number(row.jersey_number),
    avatarUrl: String(row.avatar_url),
    status: row.status as Player['status'],
    ovr: Number(row.ovr),
    stats: {
      pac: Number(row.pac),
      sho: Number(row.sho),
      pas: Number(row.pas),
      dri: Number(row.dri),
      def: Number(row.def),
      phy: Number(row.phy),
    },
    goals: Number(row.goals),
    assists: Number(row.assists),
    matchesPlayed: Number(row.matches_played),
    cleanSheets: Number(row.clean_sheets),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapCoach(row: Record<string, unknown>): Coach {
  let playingHistory: string[] = [];
  let coachingHistory: string[] = [];
  let activityPhotos: CoachActivityPhoto[] = [];
  try {
    const parsed = JSON.parse(String(row.playing_history || '[]'));
    if (Array.isArray(parsed)) playingHistory = parsed.map((x) => String(x));
  } catch {
    playingHistory = [];
  }
  try {
    const parsed = JSON.parse(String(row.coaching_history || '[]'));
    if (Array.isArray(parsed)) coachingHistory = parsed.map((x) => String(x));
  } catch {
    coachingHistory = [];
  }
  try {
    const parsed = JSON.parse(String(row.activity_photos || '[]'));
    if (Array.isArray(parsed)) {
      activityPhotos = parsed
        .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
        .map((x) => ({
          id: String(x.id || uid('cph')),
          imageUrl: String(x.imageUrl || ''),
          caption: String(x.caption || ''),
          date: String(x.date || ''),
        }))
        .filter((x) => Boolean(x.imageUrl));
    }
  } catch {
    activityPhotos = [];
  }

  return {
    id: String(row.id),
    name: String(row.name),
    title: String(row.title),
    specialty: (row.specialty === 'gk' ? 'gk' : 'all') as CoachSpecialty,
    codeHint: String(row.code_hint),
    avatarUrl: String(row.avatar_url),
    bio: String(row.bio ?? ''),
    license: String(row.license ?? ''),
    playingHistory,
    coachingHistory,
    activityPhotos,
    displayOrder: Number(row.display_order ?? 100),
    active: Number(row.active) === 1,
    createdAt: String(row.created_at),
  };
}

export function mapGalleryItem(row: Record<string, unknown>): GalleryItem {
  const cat = String(row.category || 'latihan');
  const category: GalleryCategory = (['latihan', 'pertandingan', 'prestasi', 'kebersamaan'].includes(cat)
    ? cat
    : 'latihan') as GalleryCategory;
  return {
    id: String(row.id),
    title: String(row.title),
    caption: String(row.caption ?? ''),
    category,
    eventDate: String(row.event_date),
    imageUrl: String(row.image_url),
    uploadedBy: String(row.uploaded_by),
    createdAt: String(row.created_at),
  };
}

export function mapSchedule(row: Record<string, unknown>): TrainingSchedule {
  return {
    id: String(row.id),
    title: String(row.title),
    activityType: row.activity_type as TrainingSchedule['activityType'],
    date: String(row.date),
    startTime: String(row.start_time),
    endTime: String(row.end_time),
    location: String(row.location),
    coachName: String(row.coach_name),
    notes: String(row.notes),
    status: row.status as TrainingSchedule['status'],
    semester: String(row.semester),
    programId: row.program_id ? String(row.program_id) : null,
    activeSessionToken: row.active_session_token ? String(row.active_session_token) : null,
    sessionActivatedAt: row.session_activated_at ? String(row.session_activated_at) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapProgram(row: Record<string, unknown>): TrainingProgram {
  let targetAttributes: string[] = [];
  let drills: TrainingDrill[] = [];
  try {
    targetAttributes = JSON.parse(String(row.target_attributes || '[]'));
  } catch {
    targetAttributes = [];
  }
  try {
    drills = JSON.parse(String(row.drills || '[]'));
  } catch {
    drills = [];
  }
  return {
    id: String(row.id),
    title: String(row.title),
    focusArea: String(row.focus_area),
    targetAttributes,
    level: row.level as TrainingProgram['level'],
    durationMinutes: Number(row.duration_minutes),
    equipment: String(row.equipment),
    objective: String(row.objective),
    progressionNote: String(row.progression_note),
    drills,
    createdBy: String(row.created_by),
    source: row.source === 'ai' ? 'ai' : 'manual',
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function mapAttendance(row: Record<string, unknown>): AttendanceRecord {
  return {
    id: String(row.id),
    scheduleId: String(row.schedule_id),
    playerId: String(row.player_id),
    status: row.status as AttendanceRecord['status'],
    method: row.method as AttendanceRecord['method'],
    recordedBy: String(row.recorded_by),
    recordedAt: String(row.recorded_at),
    notes: String(row.notes ?? ''),
  };
}

export function mapEvaluation(row: Record<string, unknown>): SkillEvaluation {
  return {
    id: String(row.id),
    playerId: String(row.player_id),
    evaluatorName: String(row.evaluator_name),
    evaluatorRole: row.evaluator_role as 'coach' | 'admin',
    context: row.context as SkillEvaluation['context'],
    matchTitle: String(row.match_title),
    previousOvr: Number(row.previous_ovr),
    newOvr: Number(row.new_ovr),
    stats: {
      pac: Number(row.pac),
      sho: Number(row.sho),
      pas: Number(row.pas),
      dri: Number(row.dri),
      def: Number(row.def),
      phy: Number(row.phy),
    },
    goalsAdded: Number(row.goals_added),
    assistsAdded: Number(row.assists_added),
    cleanSheetsAdded: Number(row.clean_sheets_added),
    notes: String(row.notes),
    createdAt: String(row.created_at),
  };
}

export function mapAnnouncement(row: Record<string, unknown>): Announcement {
  return {
    id: String(row.id),
    title: String(row.title),
    content: String(row.content),
    category: row.category as Announcement['category'],
    pinned: Number(row.pinned) === 1,
    authorName: String(row.author_name),
    authorRole: row.author_role as 'coach' | 'admin',
    createdAt: String(row.created_at),
  };
}

export function mapReport(row: Record<string, unknown>): SemesterReport {
  return {
    id: String(row.id),
    semester: String(row.semester),
    playerId: String(row.player_id),
    attendancePct: Number(row.attendance_pct),
    totalSessions: Number(row.total_sessions),
    presentCount: Number(row.present_count),
    ovrScore: Number(row.ovr_score),
    predicate: row.predicate as SemesterReport['predicate'],
    description: String(row.description),
    coachName: String(row.coach_name),
    status: row.status as 'draft' | 'final',
    publishedAt: row.published_at ? String(row.published_at) : null,
    updatedAt: String(row.updated_at),
  };
}

export function mapNotification(row: Record<string, unknown>): AppNotification {
  let readBy: string[] = [];
  try {
    readBy = JSON.parse(String(row.read_by || '[]'));
  } catch {
    readBy = [];
  }
  return {
    id: String(row.id),
    targetRole: row.target_role as AppNotification['targetRole'],
    targetPlayerId: row.target_player_id ? String(row.target_player_id) : null,
    type: row.type as AppNotification['type'],
    title: String(row.title),
    message: String(row.message),
    readBy,
    createdAt: String(row.created_at),
  };
}

function seedTrainingPrograms(): void {
  const cnt = (db.prepare('SELECT COUNT(*) as cnt FROM training_programs').get() as { cnt: number }).cnt;
  if (cnt > 0) return;

  const now = new Date().toISOString();
  const insertProg = db.prepare(`
    INSERT INTO training_programs (
      id, title, focus_area, target_attributes, level, duration_minutes,
      equipment, objective, progression_note, drills, created_by, source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const prog1Drills: TrainingDrill[] = [
    {
      phase: 'Pemanasan',
      title: 'Dynamic Mobility & Rondo 4v1 Sentuhan Sol',
      durationMinutes: 20,
      description: 'Jogging ringan keliling lapangan diikuti peregangan dinamis pinggul/pergelangan kaki, lalu rondo 4v1 menggunakan kontrol telapak kaki (sole control) wajib maksimal 2 sentuhan.',
      coachingPoints: 'Jaga badan selalu terbuka ke arah ruang kosong dan komunikasi sebelum bola datang.',
    },
    {
      phase: 'Inti Teknik',
      title: 'Segitiga Passing & Rotasi Flank–Pivot',
      durationMinutes: 30,
      description: 'Latihan umpan kombinasi 3 pemain (Anchor-Flank-Pivot) dengan pergerakan wall-pass dan diagonal run ke tiang jauh.',
      coachingPoints: 'Umpan datar keras mengarah ke kaki terjauh rekan; ikuti bola dengan lari tanpa bola (support angle).',
    },
    {
      phase: 'Taktik & Sistem',
      title: 'Pola Diamond 1-2-1 Menghadapi High Press',
      durationMinutes: 30,
      description: 'Simulasi keluar dari tekanan tinggi lawan dari kick-in dan build-up kiper dengan memanfaatkan pergerakan turunnya Pivot.',
      coachingPoints: 'Kiper siap menjadi opsi back-pass; hindari dribel berisiko di zona pertahanan sendiri.',
    },
    {
      phase: 'Game Situasional',
      title: 'Small-Sided Game 4v4 + Kiper (Aturan 2 Sentuhan)',
      durationMinutes: 30,
      description: 'Permainan penuh intensitas tinggi 2x12 menit dengan syarat gol sah setelah minimal 4 umpan beruntun.',
      coachingPoints: 'Disiplin transisi bertahan seketika kehilangan bola (5-second pressing rule).',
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
      description: 'Latihan kelincahan kaki di ladder dilanjutkan sprint pendek 5–10 meter merespons aba-aba visual pelatih.',
      coachingPoints: 'Pusat gravitasi rendah saat mengubah arah.',
    },
    {
      phase: 'Inti Teknik',
      title: 'First-Touch Turn & Finishing Tiang Kedua',
      durationMinutes: 35,
      description: 'Pivot menerima bola membelakangi gawang, melakukan roll-turn atau lay-off ke Flank yang menusuk untuk finishing cepat ke tiang kedua.',
      coachingPoints: 'Gunakan ujung kaki (toe-poke) atau punggung kaki saat ruang tembak sempit.',
    },
    {
      phase: 'Taktik & Sistem',
      title: 'Transisi Defensif 3v2 & Cover Zona Tengah',
      durationMinutes: 25,
      description: 'Latihan menghadapi serangan balik cepat lawan (underload 2v3) agar memperlambat tempo dan menutup jalur umpan tiang jauh.',
      coachingPoints: 'Bek pertama mengulur waktu (delay), bek kedua menutup garis umpan silang.',
    },
    {
      phase: 'Game Situasional',
      title: 'Simulasi Pertandingan & Situasi Power Play',
      durationMinutes: 30,
      description: 'Simulasi 5v4 kiper terbang selama 10 menit terakhir untuk melatih ketenangan rotasi bola dan blok tembakan.',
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

  insertProg.run(
    'prg_1',
    'Fondasi Rondo, Kontrol Sol & Rotasi Diamond 1-2-1',
    'Passing, Kontrol Bola & Build-up',
    JSON.stringify(['PAS', 'DRI']),
    'Menengah',
    120,
    '20 cone, 8 bola futsal ukuran 4, 2 set rompi warna, peluit, stopwatch',
    'Meningkatkan akurasi umpan pendek satu-dua sentuhan dan kelancaran sirkulasi bola formasi 1-2-1.',
    'Tahap 1 (Fondasi): Membangun kualitas penguasaan bola dan komunikasi dasar sebelum masuk ke materi transisi cepat.',
    JSON.stringify(prog1Drills),
    'Coach Deden Pratama',
    'manual',
    now,
    now
  );

  insertProg.run(
    'prg_2',
    'Transisi Cepat, Finishing Tiang Kedua & Power Play',
    'Transisi Bertahan-Menyerang & Penyelesaian Akhir',
    JSON.stringify(['SHO', 'DEF', 'PHY']),
    'Kompetitif',
    120,
    '16 cone, agility ladder, 10 bola futsal, gawang portable, papan taktik',
    'Mempertajam penyelesaian akhir tiang kedua serta ketangguhan transisi bertahan saat kalah jumlah.',
    'Tahap 2 (Lanjutan dari Program Fondasi): Mengaplikasikan akurasi passing ke dalam kecepatan transisi dan situasi pertandingan nyata.',
    JSON.stringify(prog2Drills),
    'Coach Deden Pratama',
    'manual',
    now,
    now
  );
}

function seedGalleryItems(): void {
  const cnt = (db.prepare('SELECT COUNT(*) as cnt FROM gallery_items').get() as { cnt: number }).cnt;
  if (cnt > 0) return;
  const now = new Date().toISOString();
  const insert = db.prepare(`
    INSERT INTO gallery_items (id, title, caption, category, event_date, image_url, uploaded_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insert.run(
    uid('gal'),
    'Latihan Taktik & Rotasi Diamond 1-2-1',
    'Sesi latihan sore tim inti Nedacis Futsal di lapangan SMPN 2 Ciamis menjelang Liga Pelajar.',
    'latihan',
    '2026-11-24',
    '/src/assets/images/hero_futsal_court_1796372631744.jpg',
    'Administrator',
    now
  );
  insert.run(
    uid('gal'),
    'Program Khusus Penjaga Gawang (GK)',
    'Latihan refleks jarak dekat, diving, dan distribusi bola cepat bagi kiper skuad utama & junior.',
    'latihan',
    '2026-11-26',
    '/src/assets/images/player_avatar_keeper_1796372632249.jpg',
    'Administrator',
    now
  );
  insert.run(
    uid('gal'),
    'Sparring Kemenangan 4-2 di GOR Galuh Taruna',
    'Momen pertandingan persahabatan antarsekolah Kabupaten Ciamis dengan performa tajam lini serang.',
    'pertandingan',
    '2026-11-21',
    '/src/assets/images/player_avatar_striker_1796372632093.jpg',
    'Administrator',
    now
  );
}

function seedInitialData(): void {
  if (!getSetting('current_semester')) {
    setSetting('current_semester', DEFAULT_SEMESTER);
  }
  if (!getSetting('club_settings')) {
    saveClubSettings(DEFAULT_CLUB_SETTINGS);
  }

  seedTrainingPrograms();
  seedGalleryItems();

  if (!getSetting('coach_order_migrated_v1')) {
    const coachRows = db.prepare('SELECT id, title, specialty, created_at FROM coaches').all() as Array<{
      id: string;
      title: string;
      specialty: string;
      created_at: string;
    }>;
    coachRows.sort((a, b) => {
      const spA: CoachSpecialty = a.specialty === 'gk' ? 'gk' : 'all';
      const spB: CoachSpecialty = b.specialty === 'gk' ? 'gk' : 'all';
      const pDiff = inferCoachPriority(a.title, spA) - inferCoachPriority(b.title, spB);
      if (pDiff !== 0) return pDiff;
      return a.created_at.localeCompare(b.created_at);
    });
    const updOrder = db.prepare('UPDATE coaches SET display_order = ? WHERE id = ?');
    coachRows.forEach((c, idx) => {
      updOrder.run(idx + 1, c.id);
    });
    setSetting('coach_order_migrated_v1', '1');
  }

  if (!getSetting('gk_attr_migrated_v1')) {
    const gkRows = db.prepare("SELECT * FROM players WHERE position = 'GK'").all() as Array<Record<string, unknown>>;
    for (const r of gkRows) {
      const p = mapPlayer(r);
      if (p.stats.sho < 60 && p.stats.def >= 72) {
        const nextStats: FutStats = {
          pac: Math.max(60, Math.min(99, p.stats.def - 2)), // DIV
          sho: Math.max(60, Math.min(99, p.stats.def - 1)), // HAN
          pas: p.stats.pas,                                   // KIC
          dri: Math.max(60, Math.min(99, p.stats.def)),     // REF
          def: p.stats.pac,                                   // SPD
          phy: p.stats.phy,                                   // POS
        };
        const nextOvr = calculateOvr('GK', nextStats);
        db.prepare(`
          UPDATE players SET ovr = ?, pac = ?, sho = ?, pas = ?, dri = ?, def = ?, phy = ? WHERE id = ?
        `).run(nextOvr, nextStats.pac, nextStats.sho, nextStats.pas, nextStats.dri, nextStats.def, nextStats.phy, p.id);
      }
    }
    setSetting('gk_attr_migrated_v1', '1');
  }

  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM players').get() as { cnt: number };
  if (countRow.cnt > 0) return;

  const now = new Date().toISOString();
  const strikerAvatar = '/src/assets/images/player_avatar_striker_1796372632093.jpg';
  const keeperAvatar = '/src/assets/images/player_avatar_keeper_1796372632249.jpg';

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
      avatarUrl: strikerAvatar,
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
      avatarUrl: keeperAvatar,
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
      avatarUrl: strikerAvatar,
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
      avatarUrl: keeperAvatar,
      stats: { pac: 75, sho: 76, pas: 72, dri: 78, def: 66, phy: 76 },
      goals: 0,
      assists: 0,
      matchesPlayed: 5,
      cleanSheets: 2,
    },
  ];

  const insertPlayer = db.prepare(`
    INSERT INTO players (
      id, nisn, name, class_name, position, jersey_number, avatar_url, status,
      ovr, pac, sho, pas, dri, def, phy, goals, assists, matches_played, clean_sheets, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'aktif', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  for (const p of initialPlayers) {
    const ovr = calculateOvr(p.position, p.stats);
    insertPlayer.run(
      p.id,
      p.nisn,
      p.name,
      p.className,
      p.position,
      p.jerseyNumber,
      p.avatarUrl,
      ovr,
      p.stats.pac,
      p.stats.sho,
      p.stats.pas,
      p.stats.dri,
      p.stats.def,
      p.stats.phy,
      p.goals,
      p.assists,
      p.matchesPlayed,
      p.cleanSheets,
      now,
      now
    );
  }

  const schedules: Array<{
    id: string;
    title: string;
    activityType: TrainingSchedule['activityType'];
    date: string;
    startTime: string;
    endTime: string;
    location: string;
    coachName: string;
    notes: string;
    status: TrainingSchedule['status'];
    programId: string | null;
  }> = [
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
      programId: null,
    },
  ];

  const insertSch = db.prepare(`
    INSERT INTO schedules (
      id, title, activity_type, date, start_time, end_time, location,
      coach_name, notes, status, semester, program_id, active_session_token, session_activated_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)
  `);

  for (const s of schedules) {
    insertSch.run(
      s.id,
      s.title,
      s.activityType,
      s.date,
      s.startTime,
      s.endTime,
      s.location,
      s.coachName,
      s.notes,
      s.status,
      DEFAULT_SEMESTER,
      s.programId,
      now,
      now
    );
  }

  const insertAtt = db.prepare(`
    INSERT INTO attendance (id, schedule_id, player_id, status, method, recorded_by, recorded_at, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const pastIds = ['sch_1', 'sch_2', 'sch_3', 'sch_4'];
  initialPlayers.forEach((p, idx) => {
    pastIds.forEach((sid, sIdx) => {
      let status: AttendanceRecord['status'] = 'hadir';
      if (idx === 3 && sIdx === 1) status = 'izin';
      if (idx === 5 && sIdx === 2) status = 'sakit';
      if (idx === 6 && sIdx === 0) status = 'izin';
      if (idx === 7 && sIdx === 1) status = 'alpa';
      insertAtt.run(
        uid('att'),
        sid,
        p.id,
        status,
        sIdx % 2 === 0 ? 'barcode_siswa' : 'manual',
        'Coach Deden Pratama',
        `${schedules[sIdx].date}T15:35:00.000Z`,
        status === 'izin' ? 'Izin acara keluarga' : status === 'sakit' ? 'Surat keterangan sakit' : ''
      );
    });
  });

  const insertEval = db.prepare(`
    INSERT INTO evaluations (
      id, player_id, evaluator_name, evaluator_role, context, match_title,
      previous_ovr, new_ovr, pac, sho, pas, dri, def, phy,
      goals_added, assists_added, clean_sheets_added, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const evalSeeds = [
    {
      playerId: 'ply_1',
      context: 'latihan',
      matchTitle: 'Evaluasi Awal Semester',
      prev: 79,
      next: 81,
      stats: { pac: 82, sho: 83, pas: 76, dri: 82, def: 56, phy: 78 },
      g: 2,
      a: 1,
      cs: 0,
      notes: 'Penempatan posisi pivot sangat baik, tingkatkan akurasi kaki kiri.',
      at: '2026-11-10T17:40:00.000Z',
    },
    {
      playerId: 'ply_1',
      context: 'pertandingan',
      matchTitle: 'Sparring vs SMPN 1 Ciamis (4-2)',
      prev: 81,
      next: 83,
      stats: { pac: 84, sho: 87, pas: 79, dri: 85, def: 58, phy: 81 },
      g: 3,
      a: 1,
      cs: 0,
      notes: 'Mencetak hat-trick dan menjaga tempo serangan tim.',
      at: '2026-11-21T17:45:00.000Z',
    },
    {
      playerId: 'ply_2',
      context: 'pertandingan',
      matchTitle: 'Sparring vs SMPN 1 Ciamis (4-2)',
      prev: 77,
      next: 79,
      stats: { pac: 71, sho: 52, pas: 78, dri: 68, def: 86, phy: 84 },
      g: 0,
      a: 1,
      cs: 1,
      notes: 'Refleks penyelamatan jarak dekat meningkat drastis dan distribusi bola akurat.',
      at: '2026-11-21T17:50:00.000Z',
    },
    {
      playerId: 'ply_3',
      context: 'tes_berkala',
      matchTitle: 'Tes Berkala November 2026',
      prev: 80,
      next: 83,
      stats: { pac: 88, sho: 79, pas: 82, dri: 86, def: 64, phy: 75 },
      g: 2,
      a: 3,
      cs: 0,
      notes: 'Kecepatan sprint dan dribel 1v1 di sisi flank sangat eksplosif.',
      at: '2026-11-28T17:35:00.000Z',
    },
  ];

  for (const e of evalSeeds) {
    insertEval.run(
      uid('evl'),
      e.playerId,
      'Coach Deden Pratama',
      'coach',
      e.context,
      e.matchTitle,
      e.prev,
      e.next,
      e.stats.pac,
      e.stats.sho,
      e.stats.pas,
      e.stats.dri,
      e.stats.def,
      e.stats.phy,
      e.g,
      e.a,
      e.cs,
      e.notes,
      e.at
    );
  }

  const insertAnn = db.prepare(`
    INSERT INTO announcements (id, title, content, category, pinned, author_name, author_role, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);
  insertAnn.run(
    uid('ann'),
    'Persiapan Seleksi Tim Inti Gala Siswa Ciamis 2026',
    'Seluruh anggota aktif ekstrakurikuler Futsal SMPN 2 Ciamis diharapkan menjaga kedisiplinan kehadiran minimal 85% serta mengikuti tes fisik & teknik berkala. Kartu FUT terbaru menjadi salah satu pertimbangan penentuan line-up turnamen.',
    'penting',
    1,
    'Coach Deden Pratama',
    'coach',
    '2026-11-29T09:00:00.000Z'
  );
  insertAnn.run(
    uid('ann'),
    'Wajib Membawa Perlengkapan Latihan Lengkap & Air Minum',
    'Setiap sesi latihan di Lapangan SMPN 2 Ciamis maupun GOR, pemain wajib memakai sepatu futsal sol karet (non-marking), kaus kaki panjang, dan deker (shin guard).',
    'umum',
    0,
    'Admin Ekskul Futsal',
    'admin',
    '2026-11-25T14:00:00.000Z'
  );

  const insertNotif = db.prepare(`
    INSERT INTO notifications (id, target_role, target_player_id, type, title, message, read_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, '[]', ?)
  `);
  insertNotif.run(
    uid('ntf'),
    'all',
    null,
    'jadwal',
    'Pengingat Jadwal Latihan Taktik',
    'Latihan Transisi Cepat & Power Play dijadwalkan pada 5 Desember 2026 pukul 15:30 WIB di Lapangan Futsal SMPN 2 Ciamis.',
    '2026-12-03T08:00:00.000Z'
  );
}

seedInitialData();
