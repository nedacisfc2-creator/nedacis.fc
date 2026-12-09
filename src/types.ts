export type UserRole = 'player' | 'coach' | 'admin';

export type FutsalPosition = 'GK' | 'ANC' | 'FLK' | 'PIV';
export type PlayerGender = 'Putra' | 'Putri';

export interface FutStats {
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  phy: number;
}

export interface FutAttributeConfigItem {
  key: keyof FutStats;
  code: string;
  name: string;
  shortDesc: string;
}

export interface ClubSettings {
  schoolName: string;
  teamName: string;
  tagline: string;
  schoolAddress: string;
  advisorName: string;
  advisorNip?: string;
  advisorTitle?: string;
  advisorPhotoUrl?: string;
  advisorBio?: string;
  advisorHistory?: string[];
  headCoachTitle: string;
  logoUrl: string;
  heroImageUrl: string;
  instagram: string;
  tiktok: string;
  youtube: string;
  whatsapp: string;
  currentSemester: string;
  accentTheme: 'emerald' | 'gold' | 'crimson';
  playerCount?: number;
  futOutfieldAttributes?: FutAttributeConfigItem[];
  futGkAttributes?: FutAttributeConfigItem[];
}

export interface Player {
  id: string;
  nisn: string;
  name: string;
  gender: PlayerGender;
  className: string;
  position: FutsalPosition;
  jerseyNumber: number;
  avatarUrl: string;
  status: 'aktif' | 'cedera' | 'nonaktif';
  ovr: number;
  stats: FutStats;
  goals: number;
  assists: number;
  matchesPlayed: number;
  cleanSheets: number;
  createdAt: string;
  updatedAt: string;
}

export type CoachSpecialty = 'putra' | 'putri' | 'asisten_putra' | 'asisten_putri' | 'gk' | 'all';
export type TeamTargetGroup = 'all' | 'putra' | 'putri' | 'gk';
export type ScheduleTargetGroup = TeamTargetGroup | 'seleksi';

export interface CoachActivityPhoto {
  id: string;
  imageUrl: string;
  caption: string;
  date: string;
}

export interface Coach {
  id: string;
  name: string;
  title: string;
  specialty: CoachSpecialty;
  codeHint: string;
  avatarUrl: string;
  bio: string;
  license: string;
  playingHistory: string[];
  coachingHistory: string[];
  activityPhotos: CoachActivityPhoto[];
  displayOrder: number;
  active: boolean;
  createdAt: string;
}

export type GalleryCategory = 'latihan' | 'pertandingan' | 'prestasi' | 'kebersamaan';

export interface GalleryItem {
  id: string;
  title: string;
  caption: string;
  category: GalleryCategory;
  eventDate: string;
  imageUrl: string;
  uploadedBy: string;
  createdAt: string;
}

export type ActivityType = 'latihan_rutin' | 'sparring' | 'tes_berkala' | 'latihan_fisik';
export type ScheduleStatus = 'terjadwal' | 'berlangsung' | 'diubah' | 'dibatalkan' | 'selesai';

export interface TrainingSchedule {
  id: string;
  title: string;
  activityType: ActivityType;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  coachName: string;
  notes: string;
  status: ScheduleStatus;
  semester: string;
  targetGroup?: ScheduleTargetGroup;
  targetSelectionId?: string | null;
  targetSelectionTitle?: string | null;
  programId?: string | null;
  activeSessionToken: string | null;
  sessionActivatedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type DrillPhase = 'Pemanasan' | 'Inti Teknik' | 'Taktik & Sistem' | 'Game Situasional' | 'Pendinginan';

export interface TrainingDrill {
  phase: DrillPhase;
  title: string;
  durationMinutes: number;
  description: string;
  coachingPoints: string;
}

export interface TrainingProgram {
  id: string;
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
  createdAt: string;
  updatedAt: string;
}

export type AttendanceStatus = 'hadir' | 'izin' | 'sakit' | 'alpa';
export type AttendanceMethod = 'barcode_siswa' | 'barcode_pelatih' | 'manual';

export interface AttendanceRecord {
  id: string;
  scheduleId: string;
  playerId: string;
  status: AttendanceStatus;
  method: AttendanceMethod;
  recordedBy: string;
  recordedAt: string;
  notes: string;
}

export type EvaluationContext = 'latihan' | 'pertandingan' | 'tes_berkala';

export interface SkillEvaluation {
  id: string;
  playerId: string;
  evaluatorName: string;
  evaluatorRole: 'coach' | 'admin';
  context: EvaluationContext;
  matchTitle: string;
  previousOvr: number;
  newOvr: number;
  stats: FutStats;
  goalsAdded: number;
  assistsAdded: number;
  cleanSheetsAdded: number;
  notes: string;
  createdAt: string;
}

export type AnnouncementCategory = 'penting' | 'jadwal' | 'pertandingan' | 'umum';

export interface Announcement {
  id: string;
  title: string;
  content: string;
  category: AnnouncementCategory;
  pinned: boolean;
  authorName: string;
  authorRole: 'coach' | 'admin';
  createdAt: string;
}

export type GradePredicate = 'Sangat Baik (A)' | 'Baik (B)' | 'Cukup (C)' | 'Kurang (D)';

export interface SemesterReport {
  id: string;
  semester: string;
  playerId: string;
  attendancePct: number;
  totalSessions: number;
  presentCount: number;
  ovrScore: number;
  predicate: GradePredicate;
  description: string;
  coachName: string;
  status: 'draft' | 'final';
  publishedAt: string | null;
  updatedAt: string;
}

export interface AppNotification {
  id: string;
  targetRole: 'all' | 'player' | 'coach' | 'admin';
  targetPlayerId: string | null;
  type: 'jadwal' | 'absensi' | 'fut_update' | 'pengumuman' | 'raport' | 'seleksi' | 'analisis';
  title: string;
  message: string;
  readBy: string[];
  createdAt: string;
}

export type SelectionEventType = 'turnamen' | 'pertandingan' | 'ujicoba';
export type SelectionSquadGroup = 'inti' | 'cadangan' | 'standby';
export type SelectionStatus = 'draft' | 'final';

export interface SelectedPlayerEntry {
  playerId: string;
  group: SelectionSquadGroup;
  roleNote?: string;
}

export interface TeamSelection {
  id: string;
  title: string;
  eventType: SelectionEventType;
  eventDate: string;
  location: string;
  targetGroup: TeamTargetGroup;
  status: SelectionStatus;
  notes: string;
  entries: SelectedPlayerEntry[];
  selectedPlayerIds?: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type MatchAnalysisMomentMode = 'live_jeda' | 'pasca_pertandingan';
export type MatchAnalysisMomentCategory = 'kelemahan_lawan' | 'kesalahan_tim' | 'peluang' | 'transisi';

export interface MatchAnalysisMoment {
  timestamp: string;
  seconds: number;
  category: MatchAnalysisMomentCategory;
  title: string;
  detail: string;
}

export interface MatchAnalysis {
  id: string;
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
  createdAt: string;
  updatedAt: string;
}

export interface SessionUser {
  userKey: string;
  role: UserRole;
  name: string;
  playerId?: string;
  coachId?: string;
  coachSpecialty?: CoachSpecialty;
  nisn?: string;
  avatarUrl?: string;
}

export interface BootstrapData {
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
  semesters: string[];
  currentSemester: string;
  clubSettings: ClubSettings;
}
