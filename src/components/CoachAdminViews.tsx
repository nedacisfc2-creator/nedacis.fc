import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Award,
  BellRing,
  Calendar,
  Camera,
  Copy,
  Database,
  Download,
  FileDown,
  FileSpreadsheet,
  Filter,
  Image as ImageIcon,
  Images,
  KeyRound,
  Megaphone,
  Pencil,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  Shield,
  Sliders,
  Square,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ActivityType,
  Announcement,
  AnnouncementCategory,
  AttendanceRecord,
  AttendanceStatus,
  ClubSettings,
  Coach,
  CoachActivityPhoto,
  CoachSpecialty,
  EvaluationContext,
  FutAttributeConfigItem,
  FutStats,
  FutsalPosition,
  GalleryCategory,
  GalleryItem,
  GradePredicate,
  MatchAnalysis,
  Player,
  PlayerGender,
  ScheduleTargetGroup,
  SemesterReport,
  SkillEvaluation,
  TeamSelection,
  TrainingProgram,
  TrainingSchedule,
  UserRole,
} from '../types';
import { FutCard } from './FutCard';
import {
  ClassDistributionChart,
  FutRadarChart,
  OvrTrendChart,
  TeamAnalyticsSection,
} from './PerformanceCharts';
import { QrCameraScanner, QrDisplay } from './QrComponents';
import { IdCardGenerator } from './IdCardGenerator';
import { TrainingProgramStudio } from './TrainingProgramStudio';
import { TeamSelectionView } from './TeamSelectionView';
import { MatchAnalysisView } from './MatchAnalysisView';
import { CoachBiodataView, GalleryView } from './ShowcaseViews';
import {
  type LiveStoreState,
  activateScheduleSession,
  closeScheduleSession,
  createAnnouncement,
  createCoach,
  createGalleryItem,
  createPlayer,
  createSchedule,
  deleteAnnouncement,
  deleteCoach,
  deleteGalleryItem,
  deletePlayer,
  deleteSchedule,
  evaluatePlayer,
  exportFirestoreBackup,
  getAdminPasscodeSetupState,
  importPlayersBatch,
  markAttendance,
  patchCoach,
  publishAllDraftReports,
  remindSchedule,
  reorderCoaches,
  resetScheduleAttendance,
  restoreFirestoreBackup,
  saveManualAttendanceBatch,
  saveSemesterReport,
  updateAdminPasscode,
  updateClubSettings,
  updateCoachProfile,
  updateGalleryItem,
  updatePlayer,
  updatePlayerPosition,
  updateSchedule,
  type AdminPasscodeMode,
  type PlayerImportMode,
} from '../lib/firestoreStore';
import { auth } from '../lib/firebase';
import { compressImageFileToDataUrl } from '../lib/imageUtils';
import {
  canInputReport,
  canManageGkSchedules,
  canManageTeamSchedules,
  coachSpecialtyLabel,
  inferCoachPriority,
  isAssistantSpecialty,
  isPlayerTargetedBySchedule,
  normalizeCoachSpecialty,
  scheduleTargetLabel,
  sortCoaches,
} from '../lib/coachOrder';
import {
  calculateFutOvr,
  DEFAULT_GK_CONFIG,
  DEFAULT_OUTFIELD_CONFIG,
  getFutAttributesByGroup,
  getFutAttributesForPosition,
  normalizeFutAttributeConfigs,
} from '../lib/futAttributes';
import { buildReportDescriptionTemplate, isAutoReportDescription } from '../lib/reportTemplates';
import {
  downloadCollectiveReportExcel,
  downloadCollectiveReportPdf,
  downloadImportTemplate,
  downloadPlayerReportPdf,
  exportAttendanceToSpreadsheet,
  exportPlayersToSpreadsheet,
  parsePlayersSpreadsheet,
  type ParsedImportRow,
} from '../lib/exportUtils';

export type StaffTab =
  | 'overview'
  | 'programs'
  | 'selection'
  | 'analysis'
  | 'fut'
  | 'attendance'
  | 'schedule'
  | 'report'
  | 'idcard'
  | 'gallery'
  | 'coaches'
  | 'admin';

interface CoachAdminViewsProps {
  tab: StaffTab;
  onChangeTab: (t: StaffTab) => void;
  role: UserRole;
  coachId?: string;
  coachSpecialty?: CoachSpecialty;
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
  semesters: string[];
  currentSemester: string;
  clubSettings: ClubSettings;
  storeState: LiveStoreState;
  actorName: string;
  onFeedback: (msg: string, isError?: boolean) => void;
}

function previewOvr(position: FutsalPosition, stats: FutStats): number {
  return calculateFutOvr(position, stats);
}

type ClassGradeTier = 'VII' | 'VIII' | 'IX' | 'Lainnya';

function extractClassGrade(className: string): ClassGradeTier {
  const norm = className.trim().toUpperCase().replace(/^KELAS\s+/, '');
  if (/^(VIII|8)\b|^(VIII|8)[-_\sA-Z]/.test(norm)) return 'VIII';
  if (/^(VII|7)\b|^(VII|7)[-_\sA-Z]/.test(norm)) return 'VII';
  if (/^(IX|9)\b|^(IX|9)[-_\sA-Z]/.test(norm)) return 'IX';
  return 'Lainnya';
}

function getTodayLocalIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const CoachAdminViews: React.FC<CoachAdminViewsProps> = ({
  tab,
  onChangeTab,
  role,
  coachId,
  coachSpecialty,
  players,
  coaches,
  gallery,
  schedules,
  programs,
  teamSelections,
  matchAnalyses,
  attendance,
  evaluations,
  announcements,
  reports,
  semesters,
  currentSemester,
  clubSettings,
  storeState,
  actorName,
  onFeedback,
}) => {
  const sortedCoaches = useMemo(() => sortCoaches(coaches), [coaches]);
  const isGkCoach = role === 'coach' && coachSpecialty === 'gk';
  const isPutriScope =
    role === 'coach' && (coachSpecialty === 'putri' || coachSpecialty === 'asisten_putri');
  const isPutraScope =
    role === 'coach' && (coachSpecialty === 'putra' || coachSpecialty === 'asisten_putra');
  const isAssistant = role === 'coach' && isAssistantSpecialty(coachSpecialty);
  const allowReport = canInputReport(role, coachSpecialty);
  const allowTeamSchedule = canManageTeamSchedules(role, coachSpecialty);
  const allowGkSchedule = canManageGkSchedules(role, coachSpecialty);
  const canManageThisSchedule = (s: TrainingSchedule) =>
    allowTeamSchedule || (allowGkSchedule && s.targetGroup === 'gk');

  const visiblePlayers = useMemo(() => {
    if (isGkCoach) return players.filter((p) => p.position === 'GK');
    if (isPutriScope) return players.filter((p) => p.gender === 'Putri');
    if (isPutraScope) return players.filter((p) => p.gender !== 'Putri');
    return players;
  }, [players, isGkCoach, isPutriScope, isPutraScope]);

  const classBreakdown = useMemo(() => {
    const classCounts = new Map<string, { className: string; grade: ClassGradeTier; total: number; putra: number; putri: number }>();
    const gradeCounts: Record<ClassGradeTier, number> = { VII: 0, VIII: 0, IX: 0, Lainnya: 0 };

    for (const p of visiblePlayers) {
      const cls = (p.className || 'Belum Diisi').trim();
      const grade = extractClassGrade(cls);
      gradeCounts[grade]++;
      const prev = classCounts.get(cls) || { className: cls, grade, total: 0, putra: 0, putri: 0 };
      prev.total++;
      if (p.gender === 'Putri') prev.putri++;
      else prev.putra++;
      classCounts.set(cls, prev);
    }

    const gradeOrder: Record<ClassGradeTier, number> = { VII: 1, VIII: 2, IX: 3, Lainnya: 4 };
    const classes = Array.from(classCounts.values()).sort((a, b) => {
      const gDiff = gradeOrder[a.grade] - gradeOrder[b.grade];
      if (gDiff !== 0) return gDiff;
      return a.className.localeCompare(b.className, 'id', { numeric: true });
    });

    return {
      gradeCounts,
      classes,
      hasLainnya: gradeCounts.Lainnya > 0,
    };
  }, [visiblePlayers]);

  // Overview & FUT Evaluation states
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(visiblePlayers[0]?.id || '');
  const selectedPlayer = visiblePlayers.find((p) => p.id === selectedPlayerId) || visiblePlayers[0];

  const [evalStats, setEvalStats] = useState<FutStats | null>(null);
  const [evalPosition, setEvalPosition] = useState<FutsalPosition | null>(null);
  const [savingEvalPos, setSavingEvalPos] = useState(false);
  const [evalContext, setEvalContext] = useState<EvaluationContext>('latihan');
  const [evalMatchTitle, setEvalMatchTitle] = useState('');
  const [evalGoals, setEvalGoals] = useState(0);
  const [evalAssists, setEvalAssists] = useState(0);
  const [evalCleanSheets, setEvalCleanSheets] = useState(0);
  const [evalNotes, setEvalNotes] = useState('');
  const [savingEval, setSavingEval] = useState(false);

  // Attendance states
  const defaultSchedule =
    schedules.find((s) => s.status === 'berlangsung') ||
    schedules.find((s) => s.status === 'terjadwal') ||
    schedules[0];
  const [selectedScheduleId, setSelectedScheduleId] = useState<string>(defaultSchedule?.id || '');
  const activeSchedule = schedules.find((s) => s.id === selectedScheduleId) || defaultSchedule;
  const [showCoachScanner, setShowCoachScanner] = useState(false);
  const [sessionActionLoading, setSessionActionLoading] = useState<'activate' | 'close' | null>(null);
  const [attendanceSearch, setAttendanceSearch] = useState('');
  const [attendanceClassFilter, setAttendanceClassFilter] = useState('all');
  const [manualAttendanceDate, setManualAttendanceDate] = useState<string>(
    defaultSchedule?.date || getTodayLocalIso()
  );
  const [draftAttendance, setDraftAttendance] = useState<Record<string, AttendanceStatus>>({});
  const [savingAttendance, setSavingAttendance] = useState(false);
  const [confirmResetAttendance, setConfirmResetAttendance] = useState(false);
  const [resettingAttendance, setResettingAttendance] = useState(false);

  useEffect(() => {
    setDraftAttendance({});
    setConfirmResetAttendance(false);
    setManualAttendanceDate(activeSchedule?.date || getTodayLocalIso());
  }, [activeSchedule?.id, activeSchedule?.date]);

  // Schedule form states
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [schTitle, setSchTitle] = useState('');
  const [schType, setSchType] = useState<ActivityType>('latihan_rutin');
  const [schTargetGroup, setSchTargetGroup] = useState<ScheduleTargetGroup>(
    isGkCoach ? 'gk' : isPutriScope ? 'putri' : isPutraScope ? 'putra' : 'all'
  );
  const [schTargetSelectionId, setSchTargetSelectionId] = useState<string>('');
  const [schDate, setSchDate] = useState('2026-12-06');
  const [schStart, setSchStart] = useState('15:30');
  const [schEnd, setSchEnd] = useState('17:30');
  const [schLocation, setSchLocation] = useState(`Lapangan Futsal ${clubSettings.schoolName}`);
  const [schNotes, setSchNotes] = useState('');

  // Announcement form states
  const [annTitle, setAnnTitle] = useState('');
  const [annContent, setAnnContent] = useState('');
  const [annCategory, setAnnCategory] = useState<AnnouncementCategory>('umum');
  const [annPinned, setAnnPinned] = useState(false);

  // Report states
  const [reportSemester, setReportSemester] = useState(currentSemester);
  const [reportGradeFilter, setReportGradeFilter] = useState<'all' | ClassGradeTier>('all');
  const [reportPredicateFilter, setReportPredicateFilter] = useState<'all' | GradePredicate | 'ungraded'>('all');
  const [editingReportPlayerId, setEditingReportPlayerId] = useState<string | null>(null);
  const [repPredicate, setRepPredicate] = useState<GradePredicate>('Sangat Baik (A)');
  const [repDescription, setRepDescription] = useState('');

  // Admin Player & Coach management states
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [confirmDeletePlayer, setConfirmDeletePlayer] = useState<Player | null>(null);
  const [deletingPlayer, setDeletingPlayer] = useState(false);
  const [pNisn, setPNisn] = useState('');
  const [pName, setPName] = useState('');
  const [pGender, setPGender] = useState<PlayerGender>('Putra');
  const [pClass, setPClass] = useState('VIII-A');
  const [pPos, setPPos] = useState<FutsalPosition>('FLK');
  const [pJersey, setPJersey] = useState(10);
  const [pAvatar, setPAvatar] = useState('');
  const [pStats, setPStats] = useState<FutStats>({ pac: 72, sho: 70, pas: 72, dri: 72, def: 68, phy: 72 });
  const [pGoals, setPGoals] = useState(0);
  const [pAssists, setPAssists] = useState(0);
  const [pMatchesPlayed, setPMatchesPlayed] = useState(0);
  const [pCleanSheets, setPCleanSheets] = useState(0);
  const [importPreview, setImportPreview] = useState<ParsedImportRow[] | null>(null);
  const [importMode, setImportMode] = useState<PlayerImportMode>('add_only');
  const [confirmReplaceAll, setConfirmReplaceAll] = useState(false);
  const [importing, setImporting] = useState(false);
  const [adminPlayerSearch, setAdminPlayerSearch] = useState('');
  const [adminPlayerGenderFilter, setAdminPlayerGenderFilter] = useState<'all' | PlayerGender>('all');
  const [adminPlayerGradeFilter, setAdminPlayerGradeFilter] = useState<'all' | ClassGradeTier>('all');
  const [adminPlayerClassFilter, setAdminPlayerClassFilter] = useState('all');
  const [adminPlayerPosFilter, setAdminPlayerPosFilter] = useState<'all' | FutsalPosition>('all');

  const [coachName, setCoachName] = useState('');
  const [coachTitle, setCoachTitle] = useState('Pelatih Kepala');
  const [coachSpecialtyForm, setCoachSpecialtyForm] = useState<CoachSpecialty>('putra');
  const [coachOrderForm, setCoachOrderForm] = useState('');
  const [coachCode, setCoachCode] = useState('');
  const [lastCreatedCoachCode, setLastCreatedCoachCode] = useState<{ name: string; code: string } | null>(null);
  const [reorderingCoaches, setReorderingCoaches] = useState(false);

  // Admin Coach Biodata Editor states
  const [editingCoachId, setEditingCoachId] = useState<string | null>(null);
  const [coachBioForm, setCoachBioForm] = useState<{
    name: string;
    title: string;
    specialty: CoachSpecialty;
    displayOrder: number;
    avatarUrl: string;
    license: string;
    bio: string;
    playingHistoryText: string;
    coachingHistoryText: string;
    activityPhotos: CoachActivityPhoto[];
  }>({
    name: '',
    title: '',
    specialty: 'putra',
    displayOrder: 1,
    avatarUrl: '',
    license: '',
    bio: '',
    playingHistoryText: '',
    coachingHistoryText: '',
    activityPhotos: [],
  });
  const [newActCaption, setNewActCaption] = useState('');
  const [newActDate, setNewActDate] = useState('2026-12-01');
  const [savingCoachProfile, setSavingCoachProfile] = useState(false);

  // Admin Gallery Management states
  const [editingGalleryId, setEditingGalleryId] = useState<string | null>(null);
  const [galTitle, setGalTitle] = useState('');
  const [galCategory, setGalCategory] = useState<GalleryCategory>('latihan');
  const [galEventDate, setGalEventDate] = useState('2026-12-01');
  const [galCaption, setGalCaption] = useState('');
  const [galImageUrl, setGalImageUrl] = useState('');
  const [savingGallery, setSavingGallery] = useState(false);

  // Admin Club & School Settings + Pembina + Backup state
  const [adminSubTab, setAdminSubTab] = useState<'players' | 'coaches' | 'gallery' | 'settings'>('players');
  const [settingsForm, setSettingsForm] = useState<ClubSettings>(clubSettings);
  const [advisorHistoryText, setAdvisorHistoryText] = useState(
    (clubSettings.advisorHistory || []).join('\n')
  );
  const [savingPembina, setSavingPembina] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);
  const [showFutAttrEditor, setShowFutAttrEditor] = useState(false);
  const [futAttrGroupTab, setFutAttrGroupTab] = useState<'outfield' | 'gk'>('outfield');
  const [futOutfieldDraft, setFutOutfieldDraft] = useState<FutAttributeConfigItem[]>(() =>
    normalizeFutAttributeConfigs(clubSettings.futOutfieldAttributes, DEFAULT_OUTFIELD_CONFIG)
  );
  const [futGkDraft, setFutGkDraft] = useState<FutAttributeConfigItem[]>(() =>
    normalizeFutAttributeConfigs(clubSettings.futGkAttributes, DEFAULT_GK_CONFIG)
  );
  const [savingFutAttrs, setSavingFutAttrs] = useState(false);

  // Admin Passcode security card state
  const [adminCodeMode, setAdminCodeMode] = useState<AdminPasscodeMode>('firestore_configured');
  const [curAdminCode, setCurAdminCode] = useState('');
  const [newAdminCode, setNewAdminCode] = useState('');
  const [confirmAdminCode, setConfirmAdminCode] = useState('');
  const [savingAdminCode, setSavingAdminCode] = useState(false);

  React.useEffect(() => {
    setSettingsForm(clubSettings);
    setAdvisorHistoryText((clubSettings.advisorHistory || []).join('\n'));
    setFutOutfieldDraft(
      normalizeFutAttributeConfigs(clubSettings.futOutfieldAttributes, DEFAULT_OUTFIELD_CONFIG)
    );
    setFutGkDraft(
      normalizeFutAttributeConfigs(clubSettings.futGkAttributes, DEFAULT_GK_CONFIG)
    );
  }, [clubSettings]);

  React.useEffect(() => {
    if (role === 'admin' && auth.currentUser) {
      getAdminPasscodeSetupState(auth.currentUser)
        .then((s) => setAdminCodeMode(s.mode))
        .catch(() => {});
    }
  }, [role]);

  const activeStats = evalStats || selectedPlayer?.stats || { pac: 70, sho: 70, pas: 70, dri: 70, def: 70, phy: 70 };
  const activePosition: FutsalPosition = evalPosition || selectedPlayer?.position || 'FLK';

  const selectPlayerForEval = (p: Player) => {
    setSelectedPlayerId(p.id);
    setEvalStats({ ...p.stats });
    setEvalPosition(p.position);
    setEvalGoals(0);
    setEvalAssists(0);
    setEvalCleanSheets(0);
    setEvalNotes('');
  };

  const completedSchedules = useMemo(
    () => schedules.filter((s) => s.semester === currentSemester && (s.status === 'selesai' || s.status === 'berlangsung')),
    [schedules, currentSemester]
  );

  const avgSquadOvr = useMemo(() => {
    if (visiblePlayers.length === 0) return 0;
    return Math.round(visiblePlayers.reduce((acc, p) => acc + p.ovr, 0) / visiblePlayers.length);
  }, [visiblePlayers]);

  const avgAttendancePct = useMemo(() => {
    if (visiblePlayers.length === 0 || completedSchedules.length === 0) return 100;
    const ids = new Set(completedSchedules.map((s) => s.id));
    const playerIds = new Set(visiblePlayers.map((p) => p.id));
    const totalExpected = visiblePlayers.length * completedSchedules.length;
    const presentTotal = attendance.filter(
      (a) => ids.has(a.scheduleId) && playerIds.has(a.playerId) && a.status === 'hadir'
    ).length;
    return Math.round((presentTotal / totalExpected) * 100);
  }, [visiblePlayers, completedSchedules, attendance]);

  const getPlayerAttendancePct = (playerId: string, sem = currentSemester) => {
    const targetPlayer = players.find((pl) => pl.id === playerId);
    const semSchedules = schedules.filter(
      (s) =>
        s.semester === sem &&
        (s.status === 'selesai' || s.status === 'berlangsung') &&
        (!targetPlayer || isPlayerTargetedBySchedule(targetPlayer, s, teamSelections))
    );
    if (semSchedules.length === 0) return { pct: 100, present: 0, total: 0 };
    const idSet = new Set(semSchedules.map((s) => s.id));
    const present = attendance.filter((a) => a.playerId === playerId && idSet.has(a.scheduleId) && a.status === 'hadir').length;
    return {
      pct: Math.round((present / semSchedules.length) * 100),
      present,
      total: semSchedules.length,
    };
  };

  // ---------- HANDLERS ----------
  const handleQuickPositionSync = async (nextPos: FutsalPosition) => {
    if (!selectedPlayer || savingEvalPos) return;
    setSavingEvalPos(true);
    try {
      await updatePlayerPosition(selectedPlayer, nextPos);
      setEvalPosition(nextPos);
      onFeedback(`Posisi ${selectedPlayer.name} diubah ke ${nextPos} & disinkronkan ke semua akun.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal memperbarui posisi pemain.', true);
    } finally {
      setSavingEvalPos(false);
    }
  };

  const handleSaveEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlayer) return;
    setSavingEval(true);
    try {
      const updated = await evaluatePlayer({
        player: selectedPlayer,
        position: activePosition,
        evaluatorName: actorName,
        evaluatorRole: role === 'admin' ? 'admin' : 'coach',
        context: evalContext,
        matchTitle: evalMatchTitle.trim() || 'Evaluasi Latihan',
        stats: activeStats,
        goalsAdded: evalGoals,
        assistsAdded: evalAssists,
        cleanSheetsAdded: evalCleanSheets,
        matchesAdded: 1,
        notes: evalNotes,
      });
      setEvalStats({ ...updated.stats });
      setEvalPosition(updated.position);
      setEvalGoals(0);
      setEvalAssists(0);
      setEvalCleanSheets(0);
      setEvalNotes('');
      setEvalMatchTitle('');
      onFeedback(`Kartu FUT ${updated.name} (${updated.position}) berhasil diperbarui ke OVR ${updated.ovr}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan evaluasi FUT.', true);
    } finally {
      setSavingEval(false);
    }
  };

  const handleActivateSession = async (scheduleId: string) => {
    const target = schedules.find((s) => s.id === scheduleId);
    if (!target || sessionActionLoading) return;
    if (!canManageThisSchedule(target)) {
      onFeedback(
        isGkCoach
          ? 'Pelatih GK hanya dapat mengaktifkan barcode pada jadwal khusus Penjaga Gawang (GK).'
          : 'Akun Asisten Pelatih tidak memiliki izin mengaktifkan sesi jadwal.',
        true
      );
      return;
    }
    setSessionActionLoading('activate');
    setSelectedScheduleId(scheduleId);
    try {
      await activateScheduleSession(target);
      onFeedback('Sesi latihan diaktifkan! Barcode absensi kini muncul untuk siswa terkait.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengaktifkan sesi.', true);
    } finally {
      setSessionActionLoading(null);
    }
  };

  const handleCloseSession = async (scheduleId: string) => {
    const target = schedules.find((s) => s.id === scheduleId);
    if (!target || sessionActionLoading) return;
    if (!canManageThisSchedule(target)) {
      onFeedback(
        isGkCoach
          ? 'Pelatih GK hanya dapat menutup sesi pada jadwal khusus Penjaga Gawang (GK).'
          : 'Akun Asisten Pelatih tidak memiliki izin menutup sesi jadwal.',
        true
      );
      return;
    }
    setSessionActionLoading('close');
    setSelectedScheduleId(scheduleId);
    try {
      const targetPlayersForClose =
        target.targetGroup && target.targetGroup !== 'all'
          ? visiblePlayers.filter((p) => isPlayerTargetedBySchedule(p, target, teamSelections))
          : visiblePlayers;
      await closeScheduleSession(target, targetPlayersForClose, attendance, actorName);
      onFeedback('Sesi latihan ditutup & rekap absensi otomatis disimpan.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menutup sesi.', true);
    } finally {
      setSessionActionLoading(null);
    }
  };

  const handleSelectDraftAttendance = (playerId: string, status: AttendanceStatus) => {
    if (!activeSchedule) return;
    const savedRec = attendance.find((a) => a.scheduleId === activeSchedule.id && a.playerId === playerId);
    setDraftAttendance((prev) => {
      const next = { ...prev };
      if (savedRec && savedRec.status === status) {
        delete next[playerId];
      } else {
        next[playerId] = status;
      }
      return next;
    });
  };

  const handleSaveManualAttendance = async () => {
    if (!activeSchedule || savingAttendance) return;
    const draftEntries = Object.entries(draftAttendance).map(([playerId, status]) => ({
      playerId,
      status,
    }));

    const attendanceTargetPool =
      activeSchedule.targetGroup && activeSchedule.targetGroup !== 'all'
        ? visiblePlayers.filter((p) => isPlayerTargetedBySchedule(p, activeSchedule, teamSelections))
        : visiblePlayers;
    const visibleIdSet = new Set(attendanceTargetPool.map((p) => p.id));
    const savedVisibleRecords = attendance.filter(
      (a) => a.scheduleId === activeSchedule.id && visibleIdSet.has(a.playerId)
    );

    const entriesToSave =
      draftEntries.length > 0
        ? draftEntries
        : savedVisibleRecords.map((r) => ({ playerId: r.playerId, status: r.status }));

    if (entriesToSave.length === 0) {
      onFeedback('Pilih status kehadiran siswa terlebih dahulu sebelum menyimpan.', true);
      return;
    }

    setSavingAttendance(true);
    try {
      await saveManualAttendanceBatch({
        scheduleId: activeSchedule.id,
        entries: entriesToSave,
        attendanceDate: manualAttendanceDate,
        recordedBy: actorName,
      });
      setDraftAttendance({});
      onFeedback(
        `Absensi manual (${entriesToSave.length} siswa) tanggal ${manualAttendanceDate} berhasil disimpan.`
      );
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan absensi manual.', true);
    } finally {
      setSavingAttendance(false);
    }
  };

  const handleResetAttendance = async () => {
    if (!activeSchedule || resettingAttendance) return;
    const attendanceTargetPool =
      activeSchedule.targetGroup && activeSchedule.targetGroup !== 'all'
        ? visiblePlayers.filter((p) => isPlayerTargetedBySchedule(p, activeSchedule, teamSelections))
        : visiblePlayers;
    const visibleIdSet = new Set(attendanceTargetPool.map((p) => p.id));
    const savedIds = attendance
      .filter((a) => a.scheduleId === activeSchedule.id && visibleIdSet.has(a.playerId))
      .map((a) => a.id);

    setDraftAttendance({});
    if (savedIds.length === 0) {
      setConfirmResetAttendance(false);
      onFeedback('Pilihan absensi draft telah direset.');
      return;
    }

    setResettingAttendance(true);
    try {
      await resetScheduleAttendance(savedIds);
      setConfirmResetAttendance(false);
      onFeedback(`Data absensi (${savedIds.length} catatan) pada sesi ini berhasil direset.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mereset data absensi.', true);
    } finally {
      setResettingAttendance(false);
    }
  };

  const handleCoachScanStudent = async (decoded: string) => {
    if (!activeSchedule) {
      onFeedback('Pilih jadwal latihan terlebih dahulu.', true);
      return;
    }
    try {
      await markAttendance({
        scheduleId: activeSchedule.id,
        qrCode: decoded,
        players,
        status: 'hadir',
        method: 'barcode_pelatih',
        attendanceDate: manualAttendanceDate,
        recordedBy: actorName,
      });
      onFeedback('Absensi barcode siswa berhasil dicatat HADIR.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'QR/NISN siswa tidak dikenali.', true);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!allowTeamSchedule && !allowGkSchedule) {
      onFeedback('Akun Asisten Pelatih hanya dapat melihat jadwal dan merancang program latihan.', true);
      return;
    }
    const targetGroupToSave: ScheduleTargetGroup = isGkCoach ? 'gk' : schTargetGroup;
    const selectedAgenda =
      targetGroupToSave === 'seleksi' && schTargetSelectionId
        ? teamSelections.find((ts) => ts.id === schTargetSelectionId)
        : undefined;
    try {
      if (editingScheduleId) {
        await updateSchedule(editingScheduleId, {
          title: schTitle,
          activityType: schType,
          date: schDate,
          startTime: schStart,
          endTime: schEnd,
          location: schLocation,
          coachName: actorName,
          notes: schNotes,
          status: 'diubah',
          targetGroup: targetGroupToSave,
          targetSelectionId: selectedAgenda?.id || null,
          targetSelectionTitle: selectedAgenda?.title || null,
        });
        onFeedback('Jadwal diperbarui dan notifikasi perubahan terkirim.');
      } else {
        await createSchedule({
          title: schTitle,
          activityType: schType,
          date: schDate,
          startTime: schStart,
          endTime: schEnd,
          location: schLocation,
          coachName: actorName,
          notes: schNotes,
          semester: currentSemester,
          targetGroup: targetGroupToSave,
          targetSelectionId: selectedAgenda?.id || null,
          targetSelectionTitle: selectedAgenda?.title || null,
        });
        onFeedback('Jadwal latihan baru diterbitkan dan notifikasi dikirim ke tim.');
      }
      setShowScheduleForm(false);
      setEditingScheduleId(null);
      setSchTitle('');
      setSchNotes('');
      setSchTargetSelectionId('');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan jadwal.', true);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createAnnouncement({
        title: annTitle,
        content: annContent,
        category: annCategory,
        pinned: annPinned,
        authorName: actorName,
        authorRole: role === 'admin' ? 'admin' : 'coach',
      });
      setAnnTitle('');
      setAnnContent('');
      setAnnPinned(false);
      onFeedback('Pengumuman dipublikasikan ke seluruh anggota tim.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mempublikasikan pengumuman.', true);
    }
  };

  const openReportEditor = (p: Player) => {
    const existing = reports.find((r) => r.semester === reportSemester && r.playerId === p.id);
    const att = getPlayerAttendancePct(p.id, reportSemester);
    const suggestedPredicate: GradePredicate =
      att.pct > 90
        ? 'Sangat Baik (A)'
        : att.pct > 80
          ? 'Baik (B)'
          : att.pct >= 60
            ? 'Cukup (C)'
            : 'Kurang (D)';
    setEditingReportPlayerId(p.id);
    setRepPredicate(existing?.predicate || suggestedPredicate);
    setRepDescription(
      existing?.description ||
        buildReportDescriptionTemplate(existing?.predicate || suggestedPredicate, clubSettings.schoolName)
    );
  };

  const handleSaveReport = async (playerId: string, status: 'draft' | 'final') => {
    const targetPlayer = players.find((p) => p.id === playerId);
    if (!targetPlayer) return;
    try {
      await saveSemesterReport({
        semester: reportSemester,
        player: targetPlayer,
        schedules,
        attendance,
        predicate: repPredicate,
        description: repDescription,
        coachName: actorName,
        status,
      });
      setEditingReportPlayerId(null);
      onFeedback(
        status === 'final'
          ? 'Nilai raport difinalisasi & notifikasi otomatis dikirim ke siswa!'
          : 'Draft nilai raport disimpan.'
      );
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan raport.', true);
    }
  };

  const handlePublishAllDrafts = async () => {
    try {
      const res = await publishAllDraftReports(
        reportSemester,
        visiblePlayers,
        reports,
        schedules,
        attendance,
        actorName,
        clubSettings.schoolName
      );
      onFeedback(`${res.publishedCount} raport draft diterbitkan & notifikasi dikirim ke siswa.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menerbitkan raport.', true);
    }
  };

  const getDefaultPlayerAvatar = (pos: FutsalPosition) =>
    pos === 'GK'
      ? '/src/assets/images/player_avatar_keeper_1796372632249.jpg'
      : '/src/assets/images/player_avatar_striker_1796372632093.jpg';

  const handlePlayerPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onFeedback('Pilih file gambar foto pemain (JPG, PNG, atau WebP).', true);
      return;
    }
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxDimension: 420, maxBytes: 280000 });
      setPAvatar(dataUrl);
      onFeedback('Foto pemain siap disimpan.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'File gambar tidak dapat dibaca.', true);
    }
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingPlayer) {
        await updatePlayer(editingPlayer, {
          nisn: pNisn,
          name: pName,
          gender: pGender,
          className: pClass,
          position: pPos,
          jerseyNumber: pJersey,
          avatarUrl: pAvatar.trim(),
          stats: pStats,
          goals: pGoals,
          assists: pAssists,
          matchesPlayed: pMatchesPlayed,
          cleanSheets: pCleanSheets,
        });
        onFeedback('Data, foto, dan atribut skill FUT pemain diperbarui.');
      } else {
        await createPlayer({
          nisn: pNisn,
          name: pName,
          gender: pGender,
          className: pClass,
          position: pPos,
          jerseyNumber: pJersey,
          avatarUrl: pAvatar.trim(),
          stats: pStats,
          goals: pGoals,
          assists: pAssists,
          matchesPlayed: pMatchesPlayed,
          cleanSheets: pCleanSheets,
        });
        onFeedback('Pemain baru beserta atribut skill FUT berhasil ditambahkan.');
      }
      setShowAddPlayer(false);
      setEditingPlayer(null);
      setPNisn('');
      setPName('');
      setPGender('Putra');
      setPAvatar('');
      setPStats({ pac: 72, sho: 70, pas: 72, dri: 72, def: 68, phy: 72 });
      setPGoals(0);
      setPAssists(0);
      setPMatchesPlayed(0);
      setPCleanSheets(0);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan data pemain.', true);
    }
  };

  const handleConfirmDeletePlayer = async () => {
    if (!confirmDeletePlayer || deletingPlayer) return;
    setDeletingPlayer(true);
    const target = confirmDeletePlayer;
    try {
      await deletePlayer(target);
      setConfirmDeletePlayer(null);
      if (editingPlayer?.id === target.id) {
        setEditingPlayer(null);
        setShowAddPlayer(false);
      }
      onFeedback(`${target.name} dihapus dari daftar.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menghapus pemain.', true);
    } finally {
      setDeletingPlayer(false);
    }
  };

  const existingNisnSet = useMemo(() => new Set(players.map((p) => p.nisn)), [players]);

  const importSummary = useMemo(() => {
    if (!importPreview) return null;
    const seen = new Set<string>();
    let validUnique = 0;
    let newCount = 0;
    let existingCount = 0;
    let duplicateInFile = 0;
    for (const row of importPreview) {
      const nisn = row.nisn.trim();
      if (!nisn) continue;
      if (seen.has(nisn)) {
        duplicateInFile++;
        continue;
      }
      seen.add(nisn);
      validUnique++;
      if (existingNisnSet.has(nisn)) {
        existingCount++;
      } else {
        newCount++;
      }
    }
    return {
      totalRows: importPreview.length,
      validUnique,
      newCount,
      existingCount,
      duplicateInFile,
    };
  }, [importPreview, existingNisnSet]);

  const adminPlayerClassStats = useMemo(() => {
    const classCounts = new Map<string, { className: string; grade: ClassGradeTier; total: number }>();
    const gradeCounts: Record<ClassGradeTier, number> = { VII: 0, VIII: 0, IX: 0, Lainnya: 0 };

    for (const p of players) {
      const cls = (p.className || 'Belum Diisi').trim();
      const grade = extractClassGrade(cls);
      gradeCounts[grade]++;
      const prev = classCounts.get(cls) || { className: cls, grade, total: 0 };
      prev.total++;
      classCounts.set(cls, prev);
    }

    const gradeOrder: Record<ClassGradeTier, number> = { VII: 1, VIII: 2, IX: 3, Lainnya: 4 };
    const classes = Array.from(classCounts.values()).sort((a, b) => {
      const gDiff = gradeOrder[a.grade] - gradeOrder[b.grade];
      if (gDiff !== 0) return gDiff;
      return a.className.localeCompare(b.className, 'id', { numeric: true });
    });

    return {
      gradeCounts,
      classes,
      hasLainnya: gradeCounts.Lainnya > 0,
    };
  }, [players]);

  const filteredAdminPlayers = useMemo(() => {
    const q = adminPlayerSearch.trim().toLowerCase();
    return players.filter((p) => {
      if (adminPlayerGenderFilter !== 'all' && p.gender !== adminPlayerGenderFilter) {
        return false;
      }
      if (adminPlayerGradeFilter !== 'all' && extractClassGrade(p.className || '') !== adminPlayerGradeFilter) {
        return false;
      }
      if (adminPlayerClassFilter !== 'all' && (p.className || 'Belum Diisi').trim() !== adminPlayerClassFilter) {
        return false;
      }
      if (adminPlayerPosFilter !== 'all' && p.position !== adminPlayerPosFilter) {
        return false;
      }
      if (q) {
        const jerseyText = `#${p.jerseyNumber}`;
        const matches =
          p.name.toLowerCase().includes(q) ||
          p.nisn.toLowerCase().includes(q) ||
          (p.className || '').toLowerCase().includes(q) ||
          p.position.toLowerCase().includes(q) ||
          String(p.jerseyNumber).includes(q) ||
          jerseyText.includes(q);
        if (!matches) return false;
      }
      return true;
    });
  }, [
    players,
    adminPlayerSearch,
    adminPlayerGenderFilter,
    adminPlayerGradeFilter,
    adminPlayerClassFilter,
    adminPlayerPosFilter,
  ]);

  const isAdminPlayerFiltered =
    adminPlayerSearch.trim() !== '' ||
    adminPlayerGenderFilter !== 'all' ||
    adminPlayerGradeFilter !== 'all' ||
    adminPlayerClassFilter !== 'all' ||
    adminPlayerPosFilter !== 'all';

  const resetAdminPlayerFilters = () => {
    setAdminPlayerSearch('');
    setAdminPlayerGenderFilter('all');
    setAdminPlayerGradeFilter('all');
    setAdminPlayerClassFilter('all');
    setAdminPlayerPosFilter('all');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parsePlayersSpreadsheet(file, clubSettings);
      if (parsed.length === 0) {
        onFeedback('File tidak berisi baris data valid (pastikan ada kolom NISN dan Nama).', true);
      } else {
        setImportPreview(parsed);
        setImportMode('add_only');
        setConfirmReplaceAll(false);
      }
    } catch {
      onFeedback('Gagal membaca file CSV/Excel.', true);
    }
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    if (importMode === 'replace_all' && !confirmReplaceAll) {
      onFeedback('Centang konfirmasi penghapusan semua data lama terlebih dahulu.', true);
      return;
    }
    setImporting(true);
    try {
      const res = await importPlayersBatch(players, importPreview, importMode);
      setImportPreview(null);
      setConfirmReplaceAll(false);
      if (importMode === 'replace_all') {
        onFeedback(
          `Replace semua data selesai: ${res.deleted} data lama diganti dengan ${res.inserted} pemain baru.`
        );
      } else if (importMode === 'add_only') {
        onFeedback(
          `Impor selesai: ${res.inserted} pemain baru ditambahkan, ${res.skipped} data lama dilewati tanpa perubahan.`
        );
      } else {
        onFeedback(`Impor selesai: ${res.inserted} pemain baru, ${res.updated} pemain diperbarui.`);
      }
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengimpor data.', true);
    } finally {
      setImporting(false);
    }
  };

  const handleCreateCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const created = await createCoach(coaches, {
        name: coachName,
        title: coachTitle,
        specialty: coachSpecialtyForm,
        displayOrder: coachOrderForm.trim() ? Number(coachOrderForm) : undefined,
        accessCode: coachCode,
      });
      setLastCreatedCoachCode({ name: created.name, code: coachCode });
      setCoachName('');
      setCoachCode('');
      setCoachOrderForm('');
      setCoachSpecialtyForm('putra');
      onFeedback(`Akun pelatih ${created.name} berhasil dibuat.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal membuat akun pelatih.', true);
    }
  };

  const handleMoveCoach = async (index: number, direction: -1 | 1) => {
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= sortedCoaches.length || reorderingCoaches) return;
    const nextOrder = [...sortedCoaches];
    const [moved] = nextOrder.splice(index, 1);
    nextOrder.splice(targetIndex, 0, moved);
    setReorderingCoaches(true);
    try {
      await reorderCoaches(nextOrder.map((c) => c.id));
      onFeedback('Urutan tampil Biodata Pelatih berhasil diperbarui.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengubah urutan pelatih.', true);
    } finally {
      setReorderingCoaches(false);
    }
  };

  const resizeImageFile = async (
    file: File,
    maxDim: number,
    _quality: number,
    onReady: (dataUrl: string) => void
  ) => {
    if (!file.type.startsWith('image/')) {
      onFeedback('Pilih file gambar (JPG, PNG, atau WebP).', true);
      return;
    }
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxDimension: maxDim, maxBytes: 280000 });
      onReady(dataUrl);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'File gambar tidak dapat dibaca.', true);
    }
  };

  const openCoachProfileEditor = (c: Coach) => {
    const spec = normalizeCoachSpecialty(c.specialty);
    setEditingCoachId(c.id);
    setCoachBioForm({
      name: c.name,
      title: c.title,
      specialty: spec,
      displayOrder: c.displayOrder || inferCoachPriority(c.title, spec),
      avatarUrl: c.avatarUrl || '',
      license: c.license || '',
      bio: c.bio || '',
      playingHistoryText: (c.playingHistory || []).join('\n'),
      coachingHistoryText: (c.coachingHistory || []).join('\n'),
      activityPhotos: c.activityPhotos || [],
    });
    setNewActCaption('');
  };

  const handleSaveCoachProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCoachId) return;
    const targetCoach = coaches.find((c) => c.id === editingCoachId);
    if (!targetCoach) return;
    setSavingCoachProfile(true);
    try {
      await updateCoachProfile(targetCoach, {
        name: coachBioForm.name,
        title: coachBioForm.title,
        specialty: coachBioForm.specialty,
        displayOrder: coachBioForm.displayOrder,
        avatarUrl: coachBioForm.avatarUrl.trim(),
        license: coachBioForm.license.trim(),
        bio: coachBioForm.bio.trim(),
        playingHistory: coachBioForm.playingHistoryText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        coachingHistory: coachBioForm.coachingHistoryText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        activityPhotos: coachBioForm.activityPhotos,
      });
      setEditingCoachId(null);
      onFeedback('Biodata, urutan, history, lisensi, dan foto kegiatan pelatih berhasil disimpan.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan biodata pelatih.', true);
    } finally {
      setSavingCoachProfile(false);
    }
  };

  const handleDownloadBackup = async () => {
    setBackupBusy(true);
    try {
      const backup = await exportFirestoreBackup(storeState);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `nedacis-futsal-backup-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      onFeedback('File backup database (.json) berhasil diunduh.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengunduh backup database.', true);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBackupBusy(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      const res = await restoreFirestoreBackup(parsed);
      onFeedback(
        `Database berhasil dipulihkan (${res.counts.players} pemain, ${res.counts.coaches} pelatih, ${res.counts.gallery} foto galeri).`
      );
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal memulihkan file backup database.', true);
    } finally {
      setBackupBusy(false);
    }
  };

  const handleSaveGalleryItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!galImageUrl.trim()) {
      onFeedback('Unggah foto kegiatan atau masukkan URL gambar terlebih dahulu.', true);
      return;
    }
    setSavingGallery(true);
    try {
      if (editingGalleryId) {
        await updateGalleryItem(editingGalleryId, {
          title: galTitle,
          category: galCategory,
          eventDate: galEventDate,
          caption: galCaption,
          imageUrl: galImageUrl.trim(),
          uploadedBy: actorName,
        });
        onFeedback('Foto galeri berhasil diperbarui.');
      } else {
        await createGalleryItem({
          title: galTitle,
          category: galCategory,
          eventDate: galEventDate,
          caption: galCaption,
          imageUrl: galImageUrl.trim(),
          uploadedBy: actorName,
        });
        onFeedback('Foto kegiatan tim berhasil ditambahkan ke Galeri.');
      }
      setEditingGalleryId(null);
      setGalTitle('');
      setGalCaption('');
      setGalImageUrl('');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan foto galeri.', true);
    } finally {
      setSavingGallery(false);
    }
  };

  const handleLogoFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onFeedback('Pilih file gambar (PNG, JPG, WebP, atau SVG).', true);
      return;
    }
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxDimension: 420, maxBytes: 260000 });
      setSettingsForm((prev) => ({ ...prev, logoUrl: dataUrl }));
      onFeedback('Logo siap diterapkan. Klik Simpan Pengaturan untuk menyimpan permanen.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'File gambar tidak dapat dibaca.', true);
    }
  };

  const handleHeroFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onFeedback('Pilih file gambar (PNG, JPG, WebP, atau SVG).', true);
      return;
    }
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxDimension: 1280, maxBytes: 380000 });
      setSettingsForm((prev) => ({ ...prev, heroImageUrl: dataUrl }));
      onFeedback('Gambar beranda siap diterapkan. Klik Simpan Pengaturan untuk menyimpan permanen.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'File gambar tidak dapat dibaca.', true);
    }
  };

  const handleSaveClubSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await updateClubSettings(settingsForm);
      onFeedback('Pengaturan sekolah, logo, beranda & sosial media berhasil disimpan & disinkronkan.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.', true);
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSavePembinaProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPembina(true);
    try {
      const advisorHistory = advisorHistoryText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      await updateClubSettings({
        ...settingsForm,
        advisorHistory,
      });
      onFeedback('Biodata Pembina Ekstrakurikuler berhasil disimpan & disinkronkan ke PDF dan Halaman Biodata.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan biodata Pembina.', true);
    } finally {
      setSavingPembina(false);
    }
  };

  const handleSaveFutAttributes = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingFutAttrs(true);
    try {
      const normalizedOutfield = normalizeFutAttributeConfigs(
        futOutfieldDraft,
        DEFAULT_OUTFIELD_CONFIG
      );
      const normalizedGk = normalizeFutAttributeConfigs(futGkDraft, DEFAULT_GK_CONFIG);
      await updateClubSettings({
        ...clubSettings,
        futOutfieldAttributes: normalizedOutfield,
        futGkAttributes: normalizedGk,
      });
      setFutOutfieldDraft(normalizedOutfield);
      setFutGkDraft(normalizedGk);
      onFeedback('Label 6 atribut Kartu FUT berhasil disimpan & disinkronkan ke seluruh kartu pemain.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan label atribut FUT.', true);
    } finally {
      setSavingFutAttrs(false);
    }
  };

  const renderFutAttributeEditorCard = (collapsible: boolean) => {
    const activeDraft = futAttrGroupTab === 'gk' ? futGkDraft : futOutfieldDraft;
    const defaultList = futAttrGroupTab === 'gk' ? DEFAULT_GK_CONFIG : DEFAULT_OUTFIELD_CONFIG;

    const updateSlot = (
      index: number,
      field: 'code' | 'name' | 'shortDesc',
      value: string
    ) => {
      const updater = (prev: FutAttributeConfigItem[]) =>
        prev.map((item, idx) =>
          idx === index
            ? {
                ...item,
                [field]:
                  field === 'code'
                    ? value.toUpperCase().slice(0, 8)
                    : field === 'name'
                      ? value.slice(0, 40)
                      : value.slice(0, 100),
              }
            : item
        );
      if (futAttrGroupTab === 'gk') {
        setFutGkDraft(updater);
      } else {
        setFutOutfieldDraft(updater);
      }
    };

    const resetCurrentGroup = () => {
      if (futAttrGroupTab === 'gk') {
        setFutGkDraft(DEFAULT_GK_CONFIG.map((item) => ({ ...item })));
        onFeedback('Draft atribut GK dikembalikan ke default. Klik Simpan Atribut FUT untuk menerapkan.');
      } else {
        setFutOutfieldDraft(DEFAULT_OUTFIELD_CONFIG.map((item) => ({ ...item })));
        onFeedback('Draft atribut Outfield dikembalikan ke default. Klik Simpan Atribut FUT untuk menerapkan.');
      }
    };

    return (
      <form
        id="admin-fut-label-editor"
        onSubmit={handleSaveFutAttributes}
        className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-200 pb-4">
          <div>
            <h3 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
              <Sliders className="w-5 h-5 text-emerald-600" />
              <span>Kustomisasi 6 Atribut Kartu FUT (Outfield & Penjaga Gawang)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Ubah kode singkat (misal <span className="font-mono font-semibold">PAS</span> menjadi kode lain), nama atribut, dan deskripsinya. Otomatis sinkron ke semua Kartu FUT, Radar, Evaluasi, PDF &amp; Ekspor.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={resetCurrentGroup}
              className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset Default</span>
            </button>
            {collapsible && (
              <button
                type="button"
                onClick={() => setShowFutAttrEditor(false)}
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Tutup
              </button>
            )}
            <button
              type="submit"
              disabled={savingFutAttrs}
              className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingFutAttrs ? 'Menyimpan...' : 'Simpan Atribut FUT'}</span>
            </button>
          </div>
        </div>

        <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200">
          <button
            type="button"
            onClick={() => setFutAttrGroupTab('outfield')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              futAttrGroupTab === 'outfield'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Outfield ({futOutfieldDraft.map((a) => a.code || '-').join(' · ')})
          </button>
          <button
            type="button"
            onClick={() => setFutAttrGroupTab('gk')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              futAttrGroupTab === 'gk'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kiper / GK ({futGkDraft.map((a) => a.code || '-').join(' · ')})
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3.5">
          {activeDraft.map((item, idx) => {
            const def = defaultList[idx];
            return (
              <div
                key={item.key}
                className={`p-3.5 rounded-xl border space-y-2.5 ${
                  futAttrGroupTab === 'gk'
                    ? 'bg-amber-50/40 border-amber-200'
                    : 'bg-slate-50 border-slate-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                    Slot {idx + 1} · Default {def.code}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-900 text-amber-300 font-mono text-[11px] font-bold">
                    {item.code.trim() || def.code}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                      Kode Kartu
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={8}
                      value={item.code}
                      onChange={(e) => updateSlot(idx, 'code', e.target.value)}
                      placeholder={def.code}
                      className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white font-mono font-bold text-xs uppercase text-slate-900"
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                      Nama Atribut
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={40}
                      value={item.name}
                      onChange={(e) => updateSlot(idx, 'name', e.target.value)}
                      placeholder={def.name}
                      className="w-full min-h-[36px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-900"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1">
                    Deskripsi Singkat
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={item.shortDesc}
                    onChange={(e) => updateSlot(idx, 'shortDesc', e.target.value)}
                    placeholder={def.shortDesc}
                    className="w-full min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs text-slate-700"
                  />
                </div>
              </div>
            );
          })}
        </div>
      </form>
    );
  };

  const handleUpdateAdminPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!auth.currentUser) return;
    if (newAdminCode.trim().length < 6) {
      onFeedback('Kode akses Admin baru minimal 6 karakter.', true);
      return;
    }
    if (newAdminCode.trim() !== confirmAdminCode.trim()) {
      onFeedback('Konfirmasi kode akses baru tidak cocok.', true);
      return;
    }
    setSavingAdminCode(true);
    try {
      await updateAdminPasscode(auth.currentUser, curAdminCode, newAdminCode);
      setCurAdminCode('');
      setNewAdminCode('');
      setConfirmAdminCode('');
      setAdminCodeMode('firestore_configured');
      onFeedback('Kode akses Admin berhasil diperbarui.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal memperbarui kode akses Admin.', true);
    } finally {
      setSavingAdminCode(false);
    }
  };

  // ==================== TAB: TRAINING PROGRAMS (MANUAL + AI) ====================
  if (tab === 'programs') {
    return (
      <TrainingProgramStudio
        programs={programs}
        players={visiblePlayers}
        evaluations={evaluations}
        teamSelections={teamSelections}
        clubSettings={clubSettings}
        currentSemester={currentSemester}
        actorName={actorName}
        role={role}
        coachSpecialty={coachSpecialty}
        onFeedback={onFeedback}
        onScheduleCreated={() => onChangeTab('schedule')}
      />
    );
  }

  // ==================== TAB: SELEKSI TIM (MATCH & TOURNAMENT SQUAD) ====================
  if (tab === 'selection') {
    return (
      <TeamSelectionView
        role={role}
        coachSpecialty={coachSpecialty}
        players={visiblePlayers}
        allPlayers={players}
        coaches={coaches}
        schedules={schedules}
        attendance={attendance}
        teamSelections={teamSelections}
        currentSemester={currentSemester}
        clubSettings={clubSettings}
        actorName={actorName}
        onFeedback={onFeedback}
      />
    );
  }

  // ==================== TAB: ANALISIS VIDEO PERTANDINGAN (AI) ====================
  if (tab === 'analysis') {
    return (
      <MatchAnalysisView
        analyses={matchAnalyses}
        role={role}
        coachSpecialty={coachSpecialty}
        clubSettings={clubSettings}
        actorName={actorName}
        onFeedback={onFeedback}
      />
    );
  }

  // ==================== TAB: ID CARD GENERATOR ====================
  if (tab === 'idcard' && role === 'admin') {
    return (
      <IdCardGenerator
        players={visiblePlayers}
        clubSettings={clubSettings}
        onFeedback={onFeedback}
      />
    );
  }

  // ==================== TAB: GALLERY ====================
  if (tab === 'gallery' && role === 'admin') {
    return (
      <GalleryView
        items={gallery}
        clubSettings={clubSettings}
        canEdit={role === 'admin'}
        onOpenAdminGallery={() => {
          setAdminSubTab('gallery');
          onChangeTab('admin');
        }}
      />
    );
  }

  // ==================== TAB: COACH BIODATA ====================
  if (tab === 'coaches') {
    return (
      <CoachBiodataView
        coaches={sortedCoaches}
        clubSettings={clubSettings}
        canEdit={role === 'admin'}
        onOpenAdminCoaches={() => {
          setAdminSubTab('coaches');
          onChangeTab('admin');
        }}
        currentCoachId={role === 'coach' ? coachId : undefined}
        onFeedback={onFeedback}
      />
    );
  }

  // ==================== TAB: OVERVIEW ====================
  if (tab === 'overview' || (role === 'coach' && (tab === 'idcard' || tab === 'gallery'))) {
    const playerEvals = selectedPlayer
      ? evaluations.filter((e) => e.playerId === selectedPlayer.id)
      : [];

    return (
      <div className="space-y-6">
        {/* Editable Beranda Hero Banner */}
        <div className="relative min-h-[144px] sm:h-40 rounded-2xl overflow-hidden bg-slate-900 text-white border border-slate-800 shadow-sm">
          <img
            src={clubSettings.heroImageUrl || '/src/assets/images/hero_futsal_court_1796372631744.jpg'}
            alt={`Beranda ${clubSettings.teamName}`}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover opacity-50"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-900/70 to-transparent"
          />
          <div className="relative z-10 h-full p-5 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <img
                src={clubSettings.logoUrl || '/src/assets/images/futsal_club_crest_1796372630246.jpg'}
                alt={`Logo ${clubSettings.teamName}`}
                referrerPolicy="no-referrer"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl object-cover border border-amber-400/50 bg-slate-900 shrink-0 shadow-md"
              />
              <div className="min-w-0">
                <div className="text-[11px] font-semibold uppercase tracking-widest text-amber-300">
                  {clubSettings.tagline} · {currentSemester}
                </div>
                <h1 className="font-display font-extrabold text-xl sm:text-2xl tracking-tight truncate">
                  {clubSettings.teamName}
                </h1>
                <p className="text-xs sm:text-sm text-slate-200 truncate">{clubSettings.schoolName}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {role === 'admin' && (
                <button
                  type="button"
                  onClick={() => onChangeTab('gallery')}
                  className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Images className="w-3.5 h-3.5" />
                  <span>Galeri</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onChangeTab('coaches')}
                className="min-h-[38px] px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/20 text-xs font-semibold text-white flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <UserCheck className="w-3.5 h-3.5 text-amber-300" />
                <span>Biodata Pelatih</span>
              </button>
              {role === 'admin' && (
                <button
                  type="button"
                  onClick={() => {
                    setAdminSubTab('settings');
                    onChangeTab('admin');
                  }}
                  className="hidden sm:inline-flex min-h-[38px] px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/20 text-xs font-semibold text-white items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Settings className="w-3.5 h-3.5" />
                  <span>Edit Beranda</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {role === 'coach' && (isGkCoach || isPutraScope || isPutriScope) && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs sm:text-sm text-amber-950 font-medium">
            <Shield className="w-5 h-5 text-amber-700 shrink-0" />
            <span>
              {isGkCoach ? (
                <>
                  <strong>Mode Pelatih Penjaga Gawang (GK):</strong> Menampilkan pemain posisi <strong>GK</strong> pada dasbor, nilai FUT, absensi, serta jadwal &amp; program latihan khusus kiper. Input raport dilakukan oleh Pelatih Tim Putra/Putri.
                </>
              ) : isAssistant ? (
                <>
                  <strong>Mode {coachSpecialtyLabel(coachSpecialty)}:</strong> Menampilkan pemain kategori{' '}
                  <strong>{isPutriScope ? 'Putri' : 'Putra'}</strong> untuk nilai FUT, absensi, dan penyusunan program latihan. Jadwal latihan dan raport dikelola oleh Pelatih Tim.
                </>
              ) : isPutriScope ? (
                <>
                  <strong>Mode Pelatih Tim Putri:</strong> Menampilkan pemain kategori <strong>Putri</strong> di seluruh dasbor, nilai FUT, absensi, jadwal, dan raport.
                </>
              ) : (
                <>
                  <strong>Mode Pelatih Tim Putra:</strong> Menampilkan pemain kategori <strong>Putra</strong> di seluruh dasbor, nilai FUT, absensi, jadwal, dan raport.
                </>
              )}
            </span>
          </div>
        )}

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Pemain Terdaftar</div>
            <div className="font-mono font-bold text-2xl sm:text-3xl text-slate-900 tabular-nums mt-1">
              {visiblePlayers.length}
            </div>
            <div className="text-xs text-slate-400 mt-1">
              {role === 'admin'
                ? `${visiblePlayers.filter((p) => p.gender !== 'Putri').length} Putra · ${visiblePlayers.filter((p) => p.gender === 'Putri').length} Putri`
                : isGkCoach
                  ? 'Total kiper (GK) terdaftar'
                  : isPutriScope
                    ? 'Total kategori Putri'
                    : 'Total kategori Putra'}
            </div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Rata-rata OVR Skuad</div>
            <div className="font-mono font-bold text-2xl sm:text-3xl text-amber-600 tabular-nums mt-1">
              {avgSquadOvr}
            </div>
            <div className="text-xs text-slate-400 mt-1">Skor FUT terintegrasi</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Kehadiran Semester</div>
            <div className="font-mono font-bold text-2xl sm:text-3xl text-emerald-600 tabular-nums mt-1">
              {avgAttendancePct}%
            </div>
            <div className="text-xs text-slate-400 mt-1">{completedSchedules.length} sesi terlaksana</div>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Jadwal Terbuka</div>
            <div className="font-mono font-bold text-2xl sm:text-3xl text-slate-900 tabular-nums mt-1">
              {schedules.filter((s) => s.status === 'terjadwal' || s.status === 'berlangsung').length}
            </div>
            <div className="text-xs text-slate-400 mt-1">Latihan & pertandingan</div>
          </div>
        </div>

        {/* Grafik Jumlah Pemain Berdasarkan Kelas */}
        <ClassDistributionChart
          classes={classBreakdown.classes}
          gradeCounts={classBreakdown.gradeCounts}
          showGenderSplit={role === 'admin' || isGkCoach}
        />

        {/* Radar & Statistik Atribut Tim (Putra/Putri) */}
        <TeamAnalyticsSection
          players={visiblePlayers}
          clubSettings={clubSettings}
          isGkCoach={isGkCoach}
          lockedTeam={isPutraScope ? 'Putra' : isPutriScope ? 'Putri' : undefined}
        />

        {/* Single-Screen Squad & FUT Inspector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Roster Selector List */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-base text-slate-900">
                  {isGkCoach
                    ? 'Daftar Penjaga Gawang (GK)'
                    : isPutriScope
                      ? `Skuad Putri · ${clubSettings.teamName}`
                      : isPutraScope
                        ? `Skuad Putra · ${clubSettings.teamName}`
                        : `Skuad ${clubSettings.teamName}`}
                </h2>
                <p className="text-xs text-slate-500">
                  {visiblePlayers.length} pemain terdaftar · pilih untuk analisis
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (selectedPlayer) selectPlayerForEval(selectedPlayer);
                  onChangeTab('fut');
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 whitespace-nowrap shrink-0"
              >
                Nilai FUT
              </button>
            </div>
            <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto">
              {visiblePlayers.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  {isGkCoach
                    ? 'Belum ada pemain berposisi GK terdaftar.'
                    : isPutriScope
                      ? 'Belum ada pemain kategori Putri terdaftar.'
                      : 'Belum ada pemain kategori Putra terdaftar.'}
                </div>
              ) : (
                visiblePlayers.map((p) => {
                const att = getPlayerAttendancePct(p.id);
                const isSelected = selectedPlayer?.id === p.id;
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setSelectedPlayerId(p.id)}
                    className={`w-full px-5 py-3.5 text-left flex items-center justify-between gap-3 transition-colors ${
                      isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-sm truncate">{p.name}</div>
                      <div className={`text-xs mt-0.5 ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                        {p.gender} · {p.position} · #{p.jerseyNumber} · {p.className} · Hadir {att.pct}%
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`font-mono font-bold text-lg tabular-nums ${isSelected ? 'text-amber-300' : 'text-slate-900'}`}>
                        {p.ovr}
                      </div>
                      <div className={`text-[10px] ${isSelected ? 'text-slate-400' : 'text-slate-400'}`}>OVR</div>
                    </div>
                  </button>
                );
              }))}
            </div>
          </div>

          {/* Live Selected Player FUT + Radar */}
          {selectedPlayer && (
            <div className="lg:col-span-7 space-y-6">
              <div className="bg-slate-900 rounded-3xl p-6 text-white flex flex-col sm:flex-row items-center gap-6">
                <FutCard player={selectedPlayer} clubSettings={clubSettings} compact />
                <div className="flex-1 w-full bg-white rounded-2xl p-4 text-slate-900">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-display font-bold text-sm">Radar Atribut Futsal</span>
                    <button
                      type="button"
                      onClick={() => {
                        selectPlayerForEval(selectedPlayer);
                        onChangeTab('fut');
                      }}
                      className="text-xs font-semibold text-emerald-700 hover:underline"
                    >
                      Edit Nilai →
                    </button>
                  </div>
                  <FutRadarChart
                    stats={selectedPlayer.stats}
                    position={selectedPlayer.position}
                    clubSettings={clubSettings}
                  />
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <h3 className="font-display font-bold text-base text-slate-900 mb-2">
                  Perkembangan OVR — {selectedPlayer.name}
                </h3>
                <OvrTrendChart evaluations={playerEvals} currentOvr={selectedPlayer.ovr} />
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ==================== TAB: FUT EVALUATION ====================
  if (tab === 'fut') {
    const projectedOvr = selectedPlayer ? previewOvr(activePosition, activeStats) : 70;
    const ovrDiff = selectedPlayer ? projectedOvr - selectedPlayer.ovr : 0;
    const futAttributes = getFutAttributesForPosition(activePosition, clubSettings);
    const outfieldCodesText = getFutAttributesByGroup(false, clubSettings).map((a) => a.code).join(', ');
    const gkCodesText = getFutAttributesByGroup(true, clubSettings).map((a) => a.code).join(', ');
    const gkFullListText = getFutAttributesByGroup(true, clubSettings)
      .map((a) => `${a.name} (${a.code})`)
      .join(', ');

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div>
              <label htmlFor="eval-player-select" className="block text-xs font-semibold text-slate-600 mb-1.5">
                Pilih Pemain untuk Dinilai
              </label>
              <select
                id="eval-player-select"
                value={selectedPlayer?.id || ''}
                onChange={(e) => {
                  const p = visiblePlayers.find((item) => item.id === e.target.value);
                  if (p) selectPlayerForEval(p);
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
              >
                {visiblePlayers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.gender} · {p.position} · {p.className} · OVR {p.ovr})
                  </option>
                ))}
              </select>
            </div>

            {selectedPlayer && (
              <div className="pt-2 border-t border-slate-100">
                <label htmlFor="eval-position-select" className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Posisi Pemain (Sinkron ke Semua)
                </label>
                <div className="flex gap-2">
                  <select
                    id="eval-position-select"
                    value={activePosition}
                    onChange={(e) => setEvalPosition(e.target.value as FutsalPosition)}
                    className="flex-1 min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
                  >
                    <option value="GK">GK — Penjaga Gawang (Kiper)</option>
                    <option value="ANC">ANC — Anchor (Bertahan)</option>
                    <option value="FLK">FLK — Flank (Sayap)</option>
                    <option value="PIV">PIV — Pivot (Penyerang)</option>
                  </select>
                  {activePosition !== selectedPlayer.position && (
                    <button
                      type="button"
                      disabled={savingEvalPos}
                      onClick={() => handleQuickPositionSync(activePosition)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
                    >
                      {savingEvalPos ? 'Menyimpan...' : 'Sinkron Posisi'}
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  {activePosition === 'GK'
                    ? `Role GK aktif: 6 atribut FUT otomatis menggunakan ${gkCodesText}.`
                    : `Posisi outfield menggunakan 6 atribut ${outfieldCodesText}.`}
                </p>
              </div>
            )}
          </div>

          {selectedPlayer && (
            <div className="bg-slate-900 rounded-3xl p-6 flex flex-col items-center">
              <div className="text-xs font-semibold text-amber-300 tracking-wider mb-3">
                PRATINJAU KARTU FUT REAL-TIME
              </div>
              <FutCard
                player={{ ...selectedPlayer, position: activePosition, stats: activeStats, ovr: projectedOvr }}
                clubSettings={clubSettings}
                deltaOvr={ovrDiff}
              />
            </div>
          )}
        </div>

        <form onSubmit={handleSaveEvaluation} className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display font-bold text-xl text-slate-900 flex items-center gap-2">
                <Sliders className="w-5 h-5 text-emerald-600" />
                <span>Analisis & Penilaian Skill FUT</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Perubahan posisi & atribut langsung menyinkronkan kartu pemain di semua akun
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs text-slate-500">Proyeksi OVR ({activePosition})</div>
              <div className="font-mono font-extrabold text-2xl text-slate-900 tabular-nums">
                {projectedOvr}
              </div>
            </div>
          </div>

          {activePosition === 'GK' && (
            <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
              Mode Penjaga Gawang (GK): seluruh penilaian menyesuaikan atribut khusus kiper — {gkFullListText}.
            </div>
          )}

          {/* 6 Attribute Sliders (Dynamic for Outfield vs GK) */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {futAttributes.map((attr) => (
              <div key={attr.key} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between mb-0.5">
                  <label htmlFor={`slider-${attr.key}`} className="text-xs font-bold text-slate-700">
                    {attr.label}
                  </label>
                  <span className="font-mono font-bold text-base text-slate-900 tabular-nums">
                    {activeStats[attr.key]}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mb-1.5">{attr.shortDesc}</p>
                <input
                  id={`slider-${attr.key}`}
                  type="range"
                  min={40}
                  max={99}
                  value={activeStats[attr.key]}
                  onChange={(e) =>
                    setEvalStats({ ...activeStats, [attr.key]: Number(e.target.value) })
                  }
                  className="w-full accent-emerald-600 cursor-pointer"
                />
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Konteks Evaluasi</label>
              <select
                value={evalContext}
                onChange={(e) => setEvalContext(e.target.value as EvaluationContext)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="latihan">Latihan Rutin</option>
                <option value="pertandingan">Pertandingan / Sparring</option>
                <option value="tes_berkala">Tes Berkala</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Judul Sesi / Laga</label>
              <input
                type="text"
                value={evalMatchTitle}
                onChange={(e) => setEvalMatchTitle(e.target.value)}
                placeholder="Mis. Sparring vs SMPN 1 Ciamis"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tambah Gol</label>
              <input
                type="number"
                min={0}
                max={20}
                value={evalGoals}
                onChange={(e) => setEvalGoals(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tambah Assist</label>
              <input
                type="number"
                min={0}
                max={20}
                value={evalAssists}
                onChange={(e) => setEvalAssists(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Clean Sheet</label>
              <input
                type="number"
                min={0}
                max={5}
                value={evalCleanSheets}
                onChange={(e) => setEvalCleanSheets(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Analisis Pelatih</label>
            <textarea
              rows={2}
              value={evalNotes}
              onChange={(e) => setEvalNotes(e.target.value)}
              placeholder="Catatan perkembangan teknik, visi bermain, atau aspek yang perlu ditingkatkan..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <button
            type="submit"
            disabled={savingEval || !selectedPlayer}
            className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-sm transition-colors"
          >
            {savingEval ? 'Menyimpan...' : 'Simpan & Perbarui Kartu FUT'}
          </button>
        </form>
      </div>
    );
  }

  // ==================== TAB: ATTENDANCE ====================
  if (tab === 'attendance') {
    const attendanceRosterPlayers =
      activeSchedule && activeSchedule.targetGroup && activeSchedule.targetGroup !== 'all'
        ? visiblePlayers.filter((p) => isPlayerTargetedBySchedule(p, activeSchedule, teamSelections))
        : visiblePlayers;
    const sessionRecords = activeSchedule
      ? attendance.filter((a) => a.scheduleId === activeSchedule.id)
      : [];
    const recordMap = new Map(sessionRecords.map((r) => [r.playerId, r]));
    const pendingDraftCount = Object.keys(draftAttendance).length;
    const visibleSavedCount = attendanceRosterPlayers.filter((vp) => recordMap.has(vp.id)).length;
    const liveHadirCount = attendanceRosterPlayers.filter((vp) => {
      const effectiveStatus = draftAttendance[vp.id] ?? recordMap.get(vp.id)?.status;
      return effectiveStatus === 'hadir';
    }).length;
    const normalizedAttQuery = attendanceSearch.trim().toLowerCase();
    const filteredAttendancePlayers = attendanceRosterPlayers.filter((p) => {
      if (attendanceClassFilter !== 'all' && (p.className || '').trim() !== attendanceClassFilter) {
        return false;
      }
      if (normalizedAttQuery) {
        const matchName = p.name.toLowerCase().includes(normalizedAttQuery);
        const matchNisn = p.nisn.toLowerCase().includes(normalizedAttQuery);
        const matchClass = (p.className || '').toLowerCase().includes(normalizedAttQuery);
        if (!matchName && !matchNisn && !matchClass) return false;
      }
      return true;
    });

    return (
      <div className="space-y-6">
        {/* Session Selector + Barcode Control */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="font-display font-bold text-xl text-slate-900">Kontrol Sesi & Barcode Absensi</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Aktifkan sesi latihan untuk memunculkan barcode di akun seluruh siswa
              </p>
            </div>

            <div>
              <label htmlFor="att-schedule-select" className="block text-xs font-semibold text-slate-700 mb-1">
                Pilih Jadwal Latihan
              </label>
              <select
                id="att-schedule-select"
                value={activeSchedule?.id || ''}
                onChange={(e) => setSelectedScheduleId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium"
              >
                {schedules.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.date} · {s.title} ({s.status.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>

            {activeSchedule && (
              <div className="space-y-4 pt-2">
                {isAssistant ? (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium">
                    Mode Asisten Pelatih: Aktivasi/penutupan sesi barcode jadwal dikelola oleh Pelatih Tim. Anda dapat langsung melakukan scan barcode kartu siswa atau input Daftar Hadir Real-Time.
                  </div>
                ) : !canManageThisSchedule(activeSchedule) ? (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 font-medium">
                    Pelatih GK hanya dapat mengaktifkan/menutup sesi barcode pada jadwal khusus Penjaga Gawang (GK). Anda tetap dapat mencatat kehadiran kiper via scan kartu siswa atau daftar hadir manual.
                  </div>
                ) : activeSchedule.status === 'berlangsung' && activeSchedule.activeSessionToken ? (
                  <div className="p-4 rounded-2xl bg-slate-900 text-white flex flex-col items-center text-center">
                    <div className="text-xs font-semibold text-emerald-400 tracking-wider mb-3">
                      BARCODE SESI AKTIF (LIVE)
                    </div>
                    <div className="bg-white p-3 rounded-2xl">
                      <QrDisplay
                        value={JSON.stringify({
                          scheduleId: activeSchedule.id,
                          token: activeSchedule.activeSessionToken,
                        })}
                        size={190}
                      />
                    </div>
                    <div className="mt-3 font-mono font-bold text-lg text-amber-300 tracking-wider">
                      {activeSchedule.activeSessionToken}
                    </div>
                    <p className="text-xs text-slate-400 mt-1">
                      Siswa dapat scan QR ini atau memasukkan kode sesi di atas
                    </p>
                    <button
                      type="button"
                      disabled={sessionActionLoading !== null}
                      onClick={() => handleCloseSession(activeSchedule.id)}
                      className="mt-4 w-full min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                    >
                      <Square className="w-4 h-4" />
                      <span>
                        {sessionActionLoading === 'close'
                          ? 'Menutup Sesi & Merekap...'
                          : 'Tutup Sesi & Rekap Otomatis'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={sessionActionLoading !== null}
                    onClick={() => handleActivateSession(activeSchedule.id)}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <Play className="w-4 h-4" />
                    <span>
                      {sessionActionLoading === 'activate'
                        ? 'Mengaktifkan Sesi...'
                        : 'Aktifkan Sesi & Munculkan Barcode'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowCoachScanner(!showCoachScanner)}
                  className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2"
                >
                  <QrCode className="w-4 h-4" />
                  <span>{showCoachScanner ? 'Tutup Scanner Siswa' : 'Scan Barcode Kartu Siswa'}</span>
                </button>

                {showCoachScanner && (
                  <div className="pt-2 border-t border-slate-200">
                    <QrCameraScanner
                      tall
                      onScan={handleCoachScanStudent}
                      placeholder="Scan QR Siswa atau ketik NISN"
                      submitLabel="Absen Hadir"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Live Roster Attendance Checklist */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-base text-slate-900">
                    Daftar Hadir Real-Time
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeSchedule
                      ? `${activeSchedule.title} · ${activeSchedule.date}${
                          activeSchedule.targetGroup && activeSchedule.targetGroup !== 'all'
                            ? ` · Sasaran: ${scheduleTargetLabel(activeSchedule.targetGroup, activeSchedule.targetSelectionTitle)}`
                            : ''
                        }`
                      : 'Pilih jadwal'}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {pendingDraftCount > 0 && (
                    <span className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                      {pendingDraftCount} belum disimpan
                    </span>
                  )}
                  <div className="font-mono text-xs font-bold text-emerald-700 tabular-nums">
                    Hadir: {liveHadirCount}/{attendanceRosterPlayers.length}
                  </div>
                </div>
              </div>

              {/* Manual Attendance Date + Save & Reset Actions */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-end justify-between gap-3">
                <div className="min-w-[170px] flex-1 sm:flex-initial">
                  <label
                    htmlFor="manual-att-date"
                    className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 mb-1"
                  >
                    <Calendar className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Tanggal Absen Manual</span>
                  </label>
                  <input
                    id="manual-att-date"
                    type="date"
                    value={manualAttendanceDate}
                    onChange={(e) => setManualAttendanceDate(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {!confirmResetAttendance ? (
                    <button
                      type="button"
                      disabled={
                        savingAttendance ||
                        resettingAttendance ||
                        (pendingDraftCount === 0 && visibleSavedCount === 0)
                      }
                      onClick={() => {
                        if (visibleSavedCount === 0 && pendingDraftCount > 0) {
                          setDraftAttendance({});
                          onFeedback('Pilihan absensi draft telah direset.');
                        } else {
                          setConfirmResetAttendance(true);
                        }
                      }}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-rose-200 bg-white hover:bg-rose-50 disabled:opacity-50 text-rose-700 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Reset Absen</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg">
                      <span className="text-[11px] font-semibold text-rose-800">Reset semua?</span>
                      <button
                        type="button"
                        disabled={resettingAttendance}
                        onClick={handleResetAttendance}
                        className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        {resettingAttendance ? 'Mereset...' : 'Ya, Reset'}
                      </button>
                      <button
                        type="button"
                        disabled={resettingAttendance}
                        onClick={() => setConfirmResetAttendance(false)}
                        className="px-2 py-1 rounded-md bg-white border border-slate-300 text-slate-700 text-[11px] font-semibold cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    disabled={
                      savingAttendance ||
                      resettingAttendance ||
                      !activeSchedule ||
                      (pendingDraftCount === 0 && visibleSavedCount === 0)
                    }
                    onClick={handleSaveManualAttendance}
                    className="min-h-[38px] px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>
                      {savingAttendance
                        ? 'Menyimpan...'
                        : pendingDraftCount > 0
                          ? `Simpan Absen (${pendingDraftCount})`
                          : 'Simpan Absen'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Search & Per-Class Filter for Manual Attendance */}
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <div className="sm:col-span-7 relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={attendanceSearch}
                    onChange={(e) => setAttendanceSearch(e.target.value)}
                    placeholder="Cari nama atau NISN siswa..."
                    aria-label="Cari siswa pada daftar hadir"
                    className="w-full min-h-[40px] pl-9 pr-8 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400"
                  />
                  {attendanceSearch && (
                    <button
                      type="button"
                      onClick={() => setAttendanceSearch('')}
                      aria-label="Hapus pencarian"
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <div className="sm:col-span-5 flex items-center gap-2">
                  <select
                    value={attendanceClassFilter}
                    onChange={(e) => setAttendanceClassFilter(e.target.value)}
                    aria-label="Filter kelas pada daftar hadir"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs font-semibold text-slate-700"
                  >
                    <option value="all">Semua Kelas ({attendanceRosterPlayers.length})</option>
                    {classBreakdown.classes.map((cls) => (
                      <option key={cls.className} value={cls.className}>
                        Kelas {cls.className} ({cls.total})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {(attendanceSearch.trim() !== '' || attendanceClassFilter !== 'all') && (
                <div className="flex items-center justify-between text-[11px] text-slate-500">
                  <span>
                    Menampilkan <strong className="text-slate-800">{filteredAttendancePlayers.length}</strong> dari {attendanceRosterPlayers.length} pemain
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setAttendanceSearch('');
                      setAttendanceClassFilter('all');
                    }}
                    className="font-semibold text-emerald-700 hover:underline"
                  >
                    Reset Filter
                  </button>
                </div>
              )}
            </div>

            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto flex-1">
              {filteredAttendancePlayers.length === 0 ? (
                <div className="p-8 text-center space-y-2">
                  <div className="text-xs font-medium text-slate-500">
                    Tidak ada pemain yang cocok dengan pencarian atau filter kelas.
                  </div>
                  {(attendanceSearch.trim() !== '' || attendanceClassFilter !== 'all') && (
                    <button
                      type="button"
                      onClick={() => {
                        setAttendanceSearch('');
                        setAttendanceClassFilter('all');
                      }}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Tampilkan Semua Pemain
                    </button>
                  )}
                </div>
              ) : (
                filteredAttendancePlayers.map((p) => {
                  const rec = recordMap.get(p.id);
                  const draftStatus = draftAttendance[p.id];
                  const effectiveStatus = draftStatus ?? rec?.status;
                  const isDirty = Boolean(draftStatus && draftStatus !== rec?.status);
                  const recordedDateLabel = rec?.recordedAt ? rec.recordedAt.slice(0, 10) : '';
                  return (
                    <div
                      key={p.id}
                      className={`px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isDirty ? 'bg-amber-50/50' : ''
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-sm text-slate-900 flex items-center gap-2">
                          <span>{p.name}</span>
                          {isDirty && (
                            <span className="text-[10px] font-semibold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                              Draft
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {p.gender} · {p.nisn} · {p.className} ·{' '}
                          {isDirty
                            ? `Manual (${manualAttendanceDate})`
                            : rec
                              ? `${
                                  rec.method === 'barcode_siswa'
                                    ? 'Scan Mandiri'
                                    : rec.method === 'barcode_pelatih'
                                      ? 'Scan Pelatih'
                                      : 'Manual'
                                }${recordedDateLabel ? ` · ${recordedDateLabel}` : ''}`
                              : 'Belum Dicatat'}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {(['hadir', 'izin', 'sakit', 'alpa'] as AttendanceStatus[]).map((st) => {
                          const active = effectiveStatus === st;
                          const activeClass =
                            st === 'hadir'
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : st === 'izin'
                                ? 'bg-amber-500 text-white border-amber-500'
                                : st === 'sakit'
                                  ? 'bg-sky-600 text-white border-sky-600'
                                  : 'bg-rose-600 text-white border-rose-600';
                          return (
                            <button
                              key={st}
                              type="button"
                              onClick={() => handleSelectDraftAttendance(p.id, st)}
                              className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-semibold capitalize transition-colors cursor-pointer ${
                                active ? activeClass : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                              }`}
                            >
                              {st}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {pendingDraftCount > 0 && (
              <div className="px-5 py-3 bg-emerald-50/80 border-t border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-900">
                  {pendingDraftCount} perubahan absensi siap disimpan untuk tanggal {manualAttendanceDate}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingAttendance}
                    onClick={() => setDraftAttendance({})}
                    className="min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    Batal Draft
                  </button>
                  <button
                    type="button"
                    disabled={savingAttendance}
                    onClick={handleSaveManualAttendance}
                    className="min-h-[36px] px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingAttendance ? 'Menyimpan...' : `Simpan Absen (${pendingDraftCount})`}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Automated Attendance Report Table */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-bold text-base text-slate-900">
                Laporan Absensi Otomatis Semester ({currentSemester})
              </h3>
              <p className="text-xs text-slate-500">Rekap persentase kehadiran seluruh anggota secara otomatis</p>
            </div>
            <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => exportAttendanceToSpreadsheet(visiblePlayers, schedules, attendance, 'csv')}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Ekspor CSV</span>
                </button>
                <button
                  type="button"
                  onClick={() => exportAttendanceToSpreadsheet(visiblePlayers, schedules, attendance, 'xlsx')}
                  className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-xs font-semibold text-white flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>Ekspor Excel</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3 font-semibold">NISN</th>
                    <th className="px-5 py-3 font-semibold">Nama Pemain</th>
                    <th className="px-5 py-3 font-semibold">Jenis Kelamin</th>
                    <th className="px-5 py-3 font-semibold">Kelas</th>
                    <th className="px-5 py-3 font-semibold text-right">Hadir</th>
                    <th className="px-5 py-3 font-semibold text-right">Persentase</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visiblePlayers.map((p) => {
                  const att = getPlayerAttendancePct(p.id);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums">{p.nisn}</td>
                      <td className="px-5 py-3 font-medium text-slate-900">{p.name}</td>
                      <td className="px-5 py-3 text-xs font-semibold text-slate-700">{p.gender}</td>
                      <td className="px-5 py-3 text-xs text-slate-600">{p.className}</td>
                      <td className="px-5 py-3 text-right font-mono text-xs tabular-nums">
                        {att.present}/{att.total}
                      </td>
                      <td
                        className={`px-5 py-3 text-right font-mono font-bold text-xs tabular-nums ${
                          att.pct >= 80 ? 'text-emerald-700' : att.pct >= 60 ? 'text-amber-700' : 'text-rose-700'
                        }`}
                      >
                        {att.pct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    );
  }

  // ==================== TAB: SCHEDULE & ANNOUNCEMENTS ====================
  if (tab === 'schedule') {
    const canAddSchedule = allowTeamSchedule || allowGkSchedule;
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Schedules Column */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display font-bold text-xl text-slate-900">
              {canAddSchedule ? 'Kelola Jadwal Latihan' : 'Jadwal Latihan Tim'}
            </h2>
            {canAddSchedule && (
              <button
                type="button"
                onClick={() => {
                  setEditingScheduleId(null);
                  setSchTitle('');
                  setSchNotes('');
                  setSchTargetGroup(
                    isGkCoach ? 'gk' : isPutriScope ? 'putri' : isPutraScope ? 'putra' : 'all'
                  );
                  setSchTargetSelectionId('');
                  setShowScheduleForm(!showScheduleForm);
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>{isGkCoach ? 'Tambah Jadwal Khusus GK' : 'Tambah Jadwal'}</span>
              </button>
            )}
          </div>

          {isAssistant && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs text-amber-950 font-medium">
              <Shield className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Mode Asisten Pelatih: Jadwal latihan dibuat dan diatur oleh Pelatih Tim Putra/Putri. Anda dapat melihat jadwal aktif serta menerbitkan pengumuman tim.
              </span>
            </div>
          )}

          {isGkCoach && (
            <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs text-amber-950 font-medium">
              <Shield className="w-4 h-4 text-amber-700 shrink-0" />
              <span>
                Mode Pelatih Penjaga Gawang (GK): Anda hanya dapat menjadwalkan, mengubah, atau menghapus sesi latihan khusus Penjaga Gawang (GK).
              </span>
            </div>
          )}

          {showScheduleForm && canAddSchedule && (
            <form onSubmit={handleSaveSchedule} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <h3 className="font-display font-bold text-base text-slate-900">
                {editingScheduleId ? 'Edit & Kirim Perubahan Jadwal' : 'Buat Jadwal Latihan Baru'}
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <input
                  type="text"
                  required
                  value={schTitle}
                  onChange={(e) => setSchTitle(e.target.value)}
                  placeholder={isGkCoach ? 'Judul sesi khusus Penjaga Gawang' : 'Judul kegiatan'}
                  className="sm:col-span-2 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
                <select
                  value={schType}
                  onChange={(e) => setSchType(e.target.value as ActivityType)}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                >
                  <option value="latihan_rutin">Latihan Rutin</option>
                  <option value="latihan_fisik">Latihan Fisik</option>
                  <option value="sparring">Sparring / Pertandingan</option>
                  <option value="tes_berkala">Tes Berkala</option>
                </select>
                {isGkCoach ? (
                  <div className="min-h-[44px] px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-950 flex items-center">
                    Sasaran: Khusus Penjaga Gawang (GK)
                  </div>
                ) : (
                  <select
                    value={schTargetGroup}
                    onChange={(e) => {
                      const next = e.target.value as ScheduleTargetGroup;
                      setSchTargetGroup(next);
                      if (next !== 'seleksi') setSchTargetSelectionId('');
                    }}
                    aria-label="Sasaran kelompok latihan"
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                  >
                    <option value="all">Seluruh Tim (Putra & Putri)</option>
                    <option value="putra">Khusus Tim Putra</option>
                    <option value="putri">Khusus Tim Putri</option>
                    <option value="gk">Khusus Penjaga Gawang (GK)</option>
                    <option value="seleksi">Khusus Tim Seleksi (...)</option>
                  </select>
                )}
                {!isGkCoach && schTargetGroup === 'seleksi' && (
                  <div className="sm:col-span-2 space-y-1">
                    <label
                      htmlFor="sch-target-selection"
                      className="block text-xs font-semibold text-slate-700"
                    >
                      Pilih Agenda Tim Seleksi Target
                    </label>
                    <select
                      id="sch-target-selection"
                      value={schTargetSelectionId}
                      onChange={(e) => setSchTargetSelectionId(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50/40 text-sm"
                    >
                      <option value="">Semua Pemain Terpilih (Seluruh Agenda Seleksi)</option>
                      {teamSelections.map((sel) => (
                        <option key={sel.id} value={sel.id}>
                          {sel.title} · {sel.entries.length} pemain ({scheduleTargetLabel(sel.targetGroup)})
                        </option>
                      ))}
                    </select>
                    {teamSelections.length === 0 && (
                      <p className="text-[11px] text-amber-700">
                        Belum ada agenda Seleksi Tim. Buat daftar pemain seleksi di menu Seleksi Tim agar dapat dipilih spesifik di sini.
                      </p>
                    )}
                  </div>
                )}
                <input
                  type="date"
                  required
                  value={schDate}
                  onChange={(e) => setSchDate(e.target.value)}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="time"
                    value={schStart}
                    onChange={(e) => setSchStart(e.target.value)}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                  <input
                    type="time"
                    value={schEnd}
                    onChange={(e) => setSchEnd(e.target.value)}
                    className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                  />
                </div>
                <input
                  type="text"
                  value={schLocation}
                  onChange={(e) => setSchLocation(e.target.value)}
                  placeholder="Lokasi"
                  className="sm:col-span-2 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
                <textarea
                  rows={2}
                  value={schNotes}
                  onChange={(e) => setSchNotes(e.target.value)}
                  placeholder="Catatan tambahan (perlengkapan, titik kumpul, dll)"
                  className="sm:col-span-2 px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowScheduleForm(false)}
                  className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                >
                  Simpan & Kirim Notifikasi
                </button>
              </div>
            </form>
          )}

          {schedules.map((s) => {
            const canEditThis = canManageThisSchedule(s);
            return (
              <div key={s.id} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs text-slate-500 font-mono flex flex-wrap items-center gap-2">
                      <span>
                        {s.date} · {s.startTime}–{s.endTime} · {s.status.toUpperCase()}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-sans text-[10px] font-bold uppercase tracking-wider ${
                          s.targetGroup === 'gk'
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : s.targetGroup === 'putri'
                              ? 'bg-rose-100 text-rose-900 border border-rose-300'
                              : s.targetGroup === 'putra'
                                ? 'bg-sky-100 text-sky-900 border border-sky-300'
                                : s.targetGroup === 'seleksi'
                                  ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                  : 'bg-slate-100 text-slate-700 border border-slate-200'
                        }`}
                      >
                        {scheduleTargetLabel(s.targetGroup, s.targetSelectionTitle)}
                      </span>
                    </div>
                    <h3 className="font-display font-bold text-base text-slate-900 mt-1">{s.title}</h3>
                    <div className="text-xs text-slate-600 mt-1">
                      {s.location} · {s.coachName}
                    </div>
                  </div>
                  {canEditThis && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title="Kirim Pengingat Dini"
                        onClick={async () => {
                          await remindSchedule(s);
                          onFeedback(`Notifikasi pengingat dini dikirim untuk "${s.title}".`);
                        }}
                        className="p-2 rounded-lg border border-slate-200 hover:bg-amber-50 text-amber-700"
                      >
                        <BellRing className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Edit Jadwal"
                        onClick={() => {
                          setEditingScheduleId(s.id);
                          setSchTitle(s.title);
                          setSchType(s.activityType);
                          setSchTargetGroup(isGkCoach ? 'gk' : s.targetGroup || 'all');
                          setSchTargetSelectionId(
                            !isGkCoach && s.targetGroup === 'seleksi' ? s.targetSelectionId || '' : ''
                          );
                          setSchDate(s.date);
                          setSchStart(s.startTime);
                          setSchEnd(s.endTime);
                          setSchLocation(s.location);
                          setSchNotes(s.notes);
                          setShowScheduleForm(true);
                        }}
                        className="p-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        title="Hapus Jadwal"
                        onClick={async () => {
                          await deleteSchedule(s.id);
                          onFeedback('Jadwal dihapus.');
                        }}
                        className="p-2 rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-600"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
                {s.notes && <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg">{s.notes}</p>}
              </div>
            );
          })}
        </div>

        {/* Announcements Column */}
        <div className="lg:col-span-5 space-y-4">
          <h2 className="font-display font-bold text-xl text-slate-900 flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-amber-600" />
            <span>Buat Pengumuman Tim</span>
          </h2>

          <form onSubmit={handlePublishAnnouncement} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
            <input
              type="text"
              required
              value={annTitle}
              onChange={(e) => setAnnTitle(e.target.value)}
              placeholder="Judul pengumuman"
              className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <textarea
              required
              rows={3}
              value={annContent}
              onChange={(e) => setAnnContent(e.target.value)}
              placeholder="Isi informasi pengumuman untuk seluruh anggota..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                value={annCategory}
                onChange={(e) => setAnnCategory(e.target.value as AnnouncementCategory)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-medium"
              >
                <option value="umum">Umum</option>
                <option value="penting">Penting</option>
                <option value="pertandingan">Pertandingan</option>
                <option value="jadwal">Jadwal</option>
              </select>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input type="checkbox" checked={annPinned} onChange={(e) => setAnnPinned(e.target.checked)} />
                <span>Sematkan di atas</span>
              </label>
            </div>
            <button
              type="submit"
              className="w-full min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              <span>Terbitkan Pengumuman</span>
            </button>
          </form>

          {announcements.map((a) => (
            <div key={a.id} className="bg-white border border-slate-200 rounded-2xl p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-[11px] text-slate-500">
                    {a.pinned ? 'DISEMATKAN · ' : ''}
                    {a.category.toUpperCase()}
                  </div>
                  <h3 className="font-display font-bold text-sm text-slate-900 mt-0.5">{a.title}</h3>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await deleteAnnouncement(a.id);
                    onFeedback('Pengumuman dihapus.');
                  }}
                  className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 mt-2 whitespace-pre-line">{a.content}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // ==================== TAB: SEMESTER REPORTS & PDF ====================
  if (tab === 'report' && !allowReport) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3">
        <Shield className="w-10 h-10 text-amber-600 mx-auto" />
        <h2 className="font-display font-bold text-lg text-slate-900">
          Akses Raport Dibatasi
        </h2>
        <p className="text-xs sm:text-sm text-slate-600 max-w-lg mx-auto">
          Pengisian, finalisasi, dan pengelolaan nilai raport ekstrakurikuler hanya dapat dilakukan oleh Pelatih Tim Putra, Pelatih Tim Putri, atau Administrator.
        </p>
      </div>
    );
  }

  if (tab === 'report' && allowReport) {
    const semesterReportsMap = new Map(
      reports.filter((r) => r.semester === reportSemester).map((r) => [r.playerId, r])
    );

    const filteredReportPlayers = visiblePlayers.filter((p) => {
      if (reportGradeFilter !== 'all' && extractClassGrade(p.className) !== reportGradeFilter) {
        return false;
      }
      const rep = semesterReportsMap.get(p.id);
      if (reportPredicateFilter === 'ungraded') {
        return !rep;
      }
      if (reportPredicateFilter !== 'all') {
        return rep?.predicate === reportPredicateFilter;
      }
      return true;
    });

    const isReportFiltered = reportGradeFilter !== 'all' || reportPredicateFilter !== 'all';

    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h2 className="font-display font-bold text-xl text-slate-900">
                Rekap Nilai Raport Pendidikan Ekstrakurikuler
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Berikan predikat nilai & deskripsi per semester, lalu finalisasi agar siswa menerima notifikasi & dapat mengunduh PDF
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={reportSemester}
                onChange={(e) => setReportSemester(e.target.value)}
                aria-label="Pilih semester raport"
                className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              >
                {semesters.map((sem) => (
                  <option key={sem} value={sem}>
                    {sem}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={handlePublishAllDrafts}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
              >
                Finalisasi Semua Draft
              </button>
              <button
                type="button"
                onClick={() =>
                  void downloadCollectiveReportPdf(reportSemester, filteredReportPlayers, reports, clubSettings, {
                    coaches,
                    coachSpecialty: role === 'coach' ? coachSpecialty : undefined,
                    actorName,
                    attendanceResolver: (pid) => getPlayerAttendancePct(pid, reportSemester),
                  })
                }
                className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileDown className="w-4 h-4" />
                <span>Rekap Kolektif (PDF)</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCollectiveReportExcel(
                    reportSemester,
                    filteredReportPlayers,
                    reports,
                    clubSettings,
                    (pid) => getPlayerAttendancePct(pid, reportSemester)
                  )
                }
                className="min-h-[42px] px-4 py-2 rounded-xl border border-emerald-600 bg-white hover:bg-emerald-50 text-emerald-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Rekap Kolektif (Excel)</span>
              </button>
            </div>
          </div>

          {/* Filter Tingkat Kelas & Predikat Nilai / Belum Dinilai */}
          <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 mr-1">
                <Filter className="w-3.5 h-3.5" />
                <span>Filter:</span>
              </div>
              <select
                value={reportGradeFilter}
                onChange={(e) => setReportGradeFilter(e.target.value as 'all' | ClassGradeTier)}
                aria-label="Filter tingkat kelas raport"
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs font-semibold text-slate-700"
              >
                <option value="all">Semua Tingkat Kelas ({visiblePlayers.length})</option>
                <option value="VII">Kelas VII ({classBreakdown.gradeCounts.VII})</option>
                <option value="VIII">Kelas VIII ({classBreakdown.gradeCounts.VIII})</option>
                <option value="IX">Kelas IX ({classBreakdown.gradeCounts.IX})</option>
                {classBreakdown.hasLainnya && (
                  <option value="Lainnya">Lainnya ({classBreakdown.gradeCounts.Lainnya})</option>
                )}
              </select>
              <select
                value={reportPredicateFilter}
                onChange={(e) =>
                  setReportPredicateFilter(e.target.value as 'all' | GradePredicate | 'ungraded')
                }
                aria-label="Filter predikat nilai raport"
                className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-xs font-semibold text-slate-700"
              >
                <option value="all">Semua Predikat Nilai</option>
                <option value="Sangat Baik (A)">Sangat Baik (A)</option>
                <option value="Baik (B)">Baik (B)</option>
                <option value="Cukup (C)">Cukup (C)</option>
                <option value="Kurang (D)">Kurang (D)</option>
                <option value="ungraded">Belum Dinilai</option>
              </select>
              {isReportFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    setReportGradeFilter('all');
                    setReportPredicateFilter('all');
                  }}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600"
                >
                  Reset Filter
                </button>
              )}
            </div>
            <div className="text-xs text-slate-500 font-mono tabular-nums">
              Menampilkan <strong className="text-slate-900">{filteredReportPlayers.length}</strong> dari{' '}
              {visiblePlayers.length} siswa
            </div>
          </div>
        </div>

        <div className="space-y-3">
          {filteredReportPlayers.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-2">
              <div className="text-sm font-semibold text-slate-700">
                Tidak ada data siswa yang sesuai dengan filter yang dipilih.
              </div>
              {isReportFiltered && (
                <button
                  type="button"
                  onClick={() => {
                    setReportGradeFilter('all');
                    setReportPredicateFilter('all');
                  }}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                >
                  Tampilkan Semua Siswa
                </button>
              )}
            </div>
          ) : (
            filteredReportPlayers.map((p) => {
              const rep = semesterReportsMap.get(p.id);
              const att = getPlayerAttendancePct(p.id, reportSemester);
              const isEditing = editingReportPlayerId === p.id;

              return (
                <div key={p.id} className="bg-white border border-slate-200 rounded-2xl p-5">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="font-display font-bold text-base text-slate-900">{p.name}</h3>
                        <span className="font-mono text-xs text-slate-500">
                          {p.gender} · {p.nisn} · {p.className}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 mt-1 font-mono tabular-nums">
                        Kehadiran: <strong>{att.pct}%</strong> ({att.present}/{att.total}) · OVR FUT: <strong>{p.ovr}</strong> ·{' '}
                        Status: <strong className={rep?.status === 'final' ? 'text-emerald-700' : 'text-amber-700'}>{rep ? rep.status.toUpperCase() : 'BELUM DINILAI'}</strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {rep && (
                        <button
                          type="button"
                          onClick={() => downloadPlayerReportPdf(p, rep, clubSettings, coaches)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
                        >
                          <FileDown className="w-3.5 h-3.5" />
                          <span>PDF</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingReportPlayerId(null) : openReportEditor(p))}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
                      >
                        {isEditing ? 'Tutup' : rep ? 'Edit Nilai' : 'Input Nilai'}
                      </button>
                    </div>
                  </div>

                  {rep && !isEditing && (
                    <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-700">
                      <span className="font-bold text-slate-900">{rep.predicate}</span> — {rep.description}
                    </div>
                  )}

                  {isEditing && (
                    <div className="mt-4 pt-4 border-t border-slate-200 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-700 mb-1">Predikat Nilai</label>
                          <select
                            value={repPredicate}
                            onChange={(e) => {
                              const nextPredicate = e.target.value as GradePredicate;
                              setRepPredicate(nextPredicate);
                              if (isAutoReportDescription(repDescription, clubSettings.schoolName)) {
                                setRepDescription(
                                  buildReportDescriptionTemplate(nextPredicate, clubSettings.schoolName)
                                );
                              }
                            }}
                            className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                          >
                            <option value="Sangat Baik (A)">Sangat Baik (A)</option>
                            <option value="Baik (B)">Baik (B)</option>
                            <option value="Cukup (C)">Cukup (C)</option>
                            <option value="Kurang (D)">Kurang (D)</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2 flex items-end">
                          <button
                            type="button"
                            onClick={() =>
                              setRepDescription(
                                buildReportDescriptionTemplate(repPredicate, clubSettings.schoolName)
                              )
                            }
                            className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                          >
                            Isi Template Deskripsi Otomatis
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi Raport Pendidikan</label>
                        <textarea
                          rows={2}
                          value={repDescription}
                          onChange={(e) => setRepDescription(e.target.value)}
                          className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
                        />
                      </div>
                      <div className="flex flex-wrap justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveReport(p.id, 'draft')}
                          className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700"
                        >
                          Simpan Draft
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSaveReport(p.id, 'final')}
                          className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                        >
                          Unggah & Finalisasi Nilai
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </div>
    );
  }

  // ==================== TAB: ADMIN PANEL & SETTINGS ====================
  if (tab === 'admin' && role === 'admin') {
    return (
      <div className="space-y-6">
        {/* Admin Sub-Navigation Switcher */}
        <div className="bg-white border border-slate-200 rounded-2xl p-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={() => setAdminSubTab('players')}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
              adminSubTab === 'players' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Data Pemain & CSV/Excel
          </button>
          <button
            type="button"
            onClick={() => setAdminSubTab('coaches')}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap ${
              adminSubTab === 'coaches' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            Pelatih, Pembina &amp; Role
          </button>
          <button
            type="button"
            onClick={() => setAdminSubTab('gallery')}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              adminSubTab === 'gallery' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Images className="w-4 h-4" />
            <span>Galeri Kegiatan Tim</span>
          </button>
          <button
            type="button"
            onClick={() => setAdminSubTab('settings')}
            className={`min-h-[42px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap ${
              adminSubTab === 'settings' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            <Settings className="w-4 h-4" />
            <span>Setting Sekolah, Logo & Tim</span>
          </button>
        </div>

        {/* SUB-TAB: SETTINGS */}
        {adminSubTab === 'settings' && (
          <>
          <form onSubmit={handleSaveClubSettings} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-xl text-slate-900 flex items-center gap-2">
                  <Settings className="w-5 h-5 text-emerald-600" />
                  <span>Pengaturan Logo, Sekolah & Identitas Tim</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Perubahan otomatis diterapkan ke Header, Kartu FUT, Kartu ID Card, Halaman Login, dan Kop Laporan PDF
                </p>
              </div>
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
              >
                <Save className="w-4 h-4" />
                <span>{savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
              </button>
            </div>

            {/* Logo Uploader + Preview */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <div className="w-24 h-24 rounded-2xl overflow-hidden border-2 border-slate-300 bg-slate-900 shrink-0 shadow-sm">
                  <img
                    src={settingsForm.logoUrl || '/src/assets/images/futsal_club_crest_1796372630246.jpg'}
                    alt="Preview Logo Tim"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 w-full space-y-2.5">
                  <div className="text-sm font-bold text-slate-900">Logo Sekolah / Tim Futsal</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <ImageIcon className="w-4 h-4" />
                      <span>Unggah Logo</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleLogoFileUpload} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          logoUrl: '/src/assets/images/futsal_club_crest_1796372630246.jpg',
                        }))
                      }
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                    >
                      Reset
                    </button>
                  </div>
                  <div>
                    <input
                      type="text"
                      value={settingsForm.logoUrl.startsWith('data:') ? '' : settingsForm.logoUrl}
                      onChange={(e) => setSettingsForm({ ...settingsForm, logoUrl: e.target.value })}
                      placeholder={settingsForm.logoUrl.startsWith('data:') ? 'Menggunakan file logo unggahan (PNG)' : 'Atau URL logo (https://...)'}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Hero / Beranda Banner Image Uploader + Preview */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <div className="w-full sm:w-40 h-24 rounded-2xl overflow-hidden border-2 border-slate-300 bg-slate-900 shrink-0 shadow-sm">
                  <img
                    src={settingsForm.heroImageUrl || '/src/assets/images/hero_futsal_court_1796372631744.jpg'}
                    alt="Preview Gambar Beranda"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 w-full space-y-2.5">
                  <div className="text-sm font-bold text-slate-900">Gambar Banner Beranda & Halaman Login</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <ImageIcon className="w-4 h-4" />
                      <span>Unggah Gambar Beranda</span>
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" onChange={handleHeroFileUpload} className="hidden" />
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsForm((prev) => ({
                          ...prev,
                          heroImageUrl: '/src/assets/images/hero_futsal_court_1796372631744.jpg',
                        }))
                      }
                      className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                    >
                      Reset
                    </button>
                  </div>
                  <div>
                    <input
                      type="text"
                      value={settingsForm.heroImageUrl?.startsWith('data:') ? '' : (settingsForm.heroImageUrl || '')}
                      onChange={(e) => setSettingsForm({ ...settingsForm, heroImageUrl: e.target.value })}
                      placeholder={settingsForm.heroImageUrl?.startsWith('data:') ? 'Menggunakan gambar beranda unggahan' : 'Atau URL gambar beranda (https://...)'}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Sekolah</label>
                <input
                  type="text"
                  required
                  value={settingsForm.schoolName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, schoolName: e.target.value })}
                  placeholder="SMPN 2 Ciamis"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Tim Futsal</label>
                <input
                  type="text"
                  required
                  value={settingsForm.teamName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, teamName: e.target.value })}
                  placeholder="Nedacis Futsal"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tagline / Subjudul Tim</label>
                <input
                  type="text"
                  value={settingsForm.tagline}
                  onChange={(e) => setSettingsForm({ ...settingsForm, tagline: e.target.value })}
                  placeholder="Ekstrakurikuler Futsal"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Semester Aktif</label>
                <select
                  value={settingsForm.currentSemester}
                  onChange={(e) => setSettingsForm({ ...settingsForm, currentSemester: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium"
                >
                  {semesters.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Sekolah / Klub (Ditampilkan di Footer, ID Card & Kop PDF)</label>
                <input
                  type="text"
                  value={settingsForm.schoolAddress}
                  onChange={(e) => setSettingsForm({ ...settingsForm, schoolAddress: e.target.value })}
                  placeholder="Jl. Jend. Sudirman No. 23, Kab. Ciamis, Jawa Barat"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pembina Ekstrakurikuler</label>
                <input
                  type="text"
                  value={settingsForm.advisorName}
                  onChange={(e) => setSettingsForm({ ...settingsForm, advisorName: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIP Pembina Ekstrakurikuler</label>
                <input
                  type="text"
                  value={settingsForm.advisorNip || ''}
                  onChange={(e) => setSettingsForm({ ...settingsForm, advisorNip: e.target.value })}
                  placeholder="NIP. 19890526 202221 1 006"
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Titel Jabatan Penandatangan Raport</label>
                <input
                  type="text"
                  value={settingsForm.headCoachTitle}
                  onChange={(e) => setSettingsForm({ ...settingsForm, headCoachTitle: e.target.value })}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Aksen Warna Tema</label>
                <select
                  value={settingsForm.accentTheme}
                  onChange={(e) =>
                    setSettingsForm({
                      ...settingsForm,
                      accentTheme: e.target.value as ClubSettings['accentTheme'],
                    })
                  }
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                >
                  <option value="emerald">Emerald Pitch (Hijau Lapangan)</option>
                  <option value="gold">Championship Gold (Emas Navy)</option>
                  <option value="crimson">Crimson Varsity (Merah Sporty)</option>
                </select>
              </div>
            </div>

            {/* Social Media Footer Accounts */}
            <div className="pt-4 border-t border-slate-200 space-y-3">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">Akun Sosial Media Tim (Footer)</h3>
                <p className="text-xs text-slate-500">
                  Isi username (mis. <span className="font-mono">@nedacis.futsal</span>), nomor WhatsApp, atau tautan lengkap <span className="font-mono">https://...</span>. Kosongkan jika tidak ingin ditampilkan.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Instagram</label>
                  <input
                    type="text"
                    value={settingsForm.instagram || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, instagram: e.target.value })}
                    placeholder="@nedacis.futsal"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">TikTok</label>
                  <input
                    type="text"
                    value={settingsForm.tiktok || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, tiktok: e.target.value })}
                    placeholder="@nedacis.futsal"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">YouTube</label>
                  <input
                    type="text"
                    value={settingsForm.youtube || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, youtube: e.target.value })}
                    placeholder="Nedacis Futsal Official"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp / Kontak Tim</label>
                  <input
                    type="text"
                    value={settingsForm.whatsapp || ''}
                    onChange={(e) => setSettingsForm({ ...settingsForm, whatsapp: e.target.value })}
                    placeholder="0812-3456-7890"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                  />
                </div>
              </div>
            </div>
          </form>

          {/* Customize 6 FUT Attributes Card */}
          <div className="mt-6">
            {renderFutAttributeEditorCard(false)}
          </div>

          {/* Admin Security & Passcode Card */}
          <form onSubmit={handleUpdateAdminPasscode} className="mt-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
              <div>
                <h3 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
                  <KeyRound className="w-5 h-5 text-amber-600" />
                  <span>Keamanan Akun Admin (Google + Kode Akses)</span>
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Akun Google terhubung:{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {auth.currentUser?.email || 'Terhubung ke Google'}
                  </span>
                </p>
              </div>
              {adminCodeMode !== 'env' && (
                <button
                  type="submit"
                  disabled={savingAdminCode}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 shrink-0"
                >
                  <Save className="w-4 h-4" />
                  <span>{savingAdminCode ? 'Menyimpan...' : 'Perbarui Kode Akses Admin'}</span>
                </button>
              )}
            </div>

            {adminCodeMode === 'env' ? (
              <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                Kode akses Admin saat ini dikelola langsung melalui environment server.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Akses Saat Ini</label>
                  <input
                    type="password"
                    required={adminCodeMode === 'firestore_configured'}
                    value={curAdminCode}
                    onChange={(e) => setCurAdminCode(e.target.value)}
                    placeholder="Masukkan kode lama"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Kode Akses Baru (min. 6 karakter)</label>
                  <input
                    type="password"
                    required
                    value={newAdminCode}
                    onChange={(e) => setNewAdminCode(e.target.value)}
                    placeholder="Kode baru"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Konfirmasi Kode Baru</label>
                  <input
                    type="password"
                    required
                    value={confirmAdminCode}
                    onChange={(e) => setConfirmAdminCode(e.target.value)}
                    placeholder="Ulangi kode baru"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                  />
                </div>
              </div>
            )}
          </form>

          {/* Database Backup & Restore Card */}
          <div className="mt-6 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 pb-4">
              <div>
                <h3 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
                  <Database className="w-5 h-5 text-emerald-600" />
                  <span>Backup & Pulihkan Database (.json)</span>
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Seluruh data sudah tersimpan permanen di Cloud Firestore dan tersinkron otomatis antara Preview, Publish, serta semua perangkat. Gunakan fitur ini untuk mengunduh cadangan arsip tahunan atau memulihkan data dari file JSON cadangan.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={backupBusy}
                  onClick={handleDownloadBackup}
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap"
                >
                  <Download className="w-4 h-4" />
                  <span>{backupBusy ? 'Memproses...' : 'Unduh Backup Database (.json)'}</span>
                </button>
                <label className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer">
                  <Upload className="w-4 h-4" />
                  <span>Pulihkan dari Backup (.json)</span>
                  <input
                    type="file"
                    accept="application/json,.json"
                    disabled={backupBusy}
                    onChange={handleRestoreBackup}
                    className="hidden"
                  />
                </label>
              </div>
            </div>
          </div>
          </>
        )}

        {/* Player Management + CSV/Excel Import Export */}
        {adminSubTab === 'players' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display font-bold text-xl text-slate-900">
                Manajemen Data Pemain & Export/Import CSV/Excel
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Tambah anggota manual atau impor massal data siswa beserta NISN dari spreadsheet
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFutAttrEditor((prev) => !prev)}
                className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  showFutAttrEditor
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-950'
                }`}
              >
                <Sliders className="w-3.5 h-3.5" />
                <span>Edit 6 Atribut FUT</span>
              </button>
              <button
                type="button"
                onClick={() => downloadImportTemplate('xlsx', clubSettings)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Template Excel
              </button>
              <label className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-emerald-600 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span>Impor CSV / Excel</span>
                <input type="file" accept=".csv,.xlsx,.xls" onChange={handleImportFile} className="hidden" />
              </label>
              <button
                type="button"
                onClick={() => exportPlayersToSpreadsheet(filteredAdminPlayers, 'csv', clubSettings)}
                disabled={filteredAdminPlayers.length === 0}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-700"
              >
                {isAdminPlayerFiltered ? `Ekspor CSV (${filteredAdminPlayers.length})` : 'Ekspor CSV'}
              </button>
              <button
                type="button"
                onClick={() => exportPlayersToSpreadsheet(filteredAdminPlayers, 'xlsx', clubSettings)}
                disabled={filteredAdminPlayers.length === 0}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-700"
              >
                {isAdminPlayerFiltered ? `Ekspor Excel (${filteredAdminPlayers.length})` : 'Ekspor Excel'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingPlayer(null);
                  setPNisn('');
                  setPName('');
                  setPGender('Putra');
                  setPClass('VIII-A');
                  setPPos('FLK');
                  setPJersey(10);
                  setPAvatar('');
                  setPStats({ pac: 72, sho: 70, pas: 72, dri: 72, def: 68, phy: 72 });
                  setPGoals(0);
                  setPAssists(0);
                  setPMatchesPlayed(0);
                  setPCleanSheets(0);
                  setShowAddPlayer(!showAddPlayer);
                }}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" />
                <span>Tambah Pemain</span>
              </button>
            </div>
          </div>

          {showFutAttrEditor && renderFutAttributeEditorCard(true)}

          {/* Import Preview Box */}
          {importPreview && importSummary && (
            <div
              className={`p-4 sm:p-5 rounded-2xl border space-y-4 ${
                importMode === 'replace_all'
                  ? 'bg-rose-50/70 border-rose-200'
                  : 'bg-emerald-50/80 border-emerald-200'
              }`}
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-bold text-slate-900">
                    Pratinjau Impor ({importSummary.totalRows} baris pemain ditemukan)
                  </div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {importSummary.newCount} NISN baru · {importSummary.existingCount} NISN sudah terdaftar
                    {importSummary.duplicateInFile > 0
                      ? ` · ${importSummary.duplicateInFile} duplikat di file (dilewati)`
                      : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setImportPreview(null);
                      setConfirmReplaceAll(false);
                    }}
                    className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={
                      importing ||
                      (importMode === 'add_only' && importSummary.newCount === 0) ||
                      (importMode === 'replace_all' && !confirmReplaceAll)
                    }
                    onClick={handleConfirmImport}
                    className={`min-h-[38px] px-4 py-1.5 rounded-lg text-white text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                      importMode === 'replace_all'
                        ? 'bg-rose-600 hover:bg-rose-700'
                        : 'bg-emerald-600 hover:bg-emerald-700'
                    }`}
                  >
                    {importing
                      ? 'Memproses...'
                      : importMode === 'replace_all'
                        ? `Replace Semua Data (${importSummary.validUnique} Pemain)`
                        : importMode === 'add_only'
                          ? `Tambah ${importSummary.newCount} Pemain Baru`
                          : `Simpan & Perbarui (${importSummary.validUnique} Pemain)`}
                  </button>
                </div>
              </div>

              {/* Mode Selection */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setImportMode('add_only');
                    setConfirmReplaceAll(false);
                  }}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    importMode === 'add_only'
                      ? 'bg-white border-emerald-500 ring-2 ring-emerald-500/20'
                      : 'bg-white/70 border-slate-200 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">Tambah Data Baru Saja</span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      Aman
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                    Hanya menambah NISN baru ({importSummary.newCount} baris). {importSummary.existingCount} pemain yang sudah ada tidak diubah sama sekali.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setImportMode('upsert');
                    setConfirmReplaceAll(false);
                  }}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    importMode === 'upsert'
                      ? 'bg-white border-amber-500 ring-2 ring-amber-500/20'
                      : 'bg-white/70 border-slate-200 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">Tambah & Perbarui yang Sama</span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                      Gabung
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                    Menambah {importSummary.newCount} NISN baru dan memperbarui {importSummary.existingCount} data yang NISN-nya cocok.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setImportMode('replace_all');
                    setConfirmReplaceAll(false);
                  }}
                  className={`text-left p-3 rounded-xl border transition-all ${
                    importMode === 'replace_all'
                      ? 'bg-white border-rose-500 ring-2 ring-rose-500/20'
                      : 'bg-white/70 border-slate-200 hover:bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">Replace Semua Data</span>
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-rose-100 text-rose-800">
                      Timpa Total
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">
                    Menghapus semua {players.length} pemain saat ini lalu menggantinya penuh dengan {importSummary.validUnique} pemain dari file ini.
                  </p>
                </button>
              </div>

              {importMode === 'add_only' && importSummary.newCount === 0 && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                  Semua NISN pada file ini sudah terdaftar di database. Tidak ada data baru yang perlu ditambahkan.
                </div>
              )}

              {importMode === 'replace_all' && (
                <div className="p-3.5 rounded-xl bg-rose-100/80 border border-rose-300 space-y-2.5">
                  <div className="flex items-start gap-2 text-xs text-rose-950">
                    <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold">Peringatan Replace Semua Data:</span> Seluruh{' '}
                      <span className="font-bold">{players.length} pemain</span> yang ada saat ini akan dihapus dan digantikan oleh{' '}
                      <span className="font-bold">{importSummary.validUnique} pemain</span> dari file spreadsheet ini.
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-rose-950 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={confirmReplaceAll}
                      onChange={(e) => setConfirmReplaceAll(e.target.checked)}
                      className="w-4 h-4 rounded border-rose-400 text-rose-600 focus:ring-rose-500"
                    />
                    <span>Saya mengerti, hapus semua data pemain lama dan ganti dengan data baru dari file ini.</span>
                  </label>
                </div>
              )}

              <div className="max-h-52 overflow-y-auto bg-white rounded-xl border border-slate-200">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 sticky top-0">
                    <tr>
                      <th className="px-3 py-2">NISN</th>
                      <th className="px-3 py-2">Nama</th>
                      <th className="px-3 py-2">Jenis Kelamin</th>
                      <th className="px-3 py-2">Kelas</th>
                      <th className="px-3 py-2">Posisi</th>
                      <th className="px-3 py-2">No</th>
                      <th className="px-3 py-2">Aksi Impor</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importPreview.map((row, idx) => {
                      const alreadyExists = existingNisnSet.has(row.nisn.trim());
                      let actionLabel = 'Baru';
                      let actionClass = 'bg-emerald-50 text-emerald-700 border-emerald-200';
                      if (importMode === 'replace_all') {
                        actionLabel = 'Data Pengganti';
                        actionClass = 'bg-rose-50 text-rose-700 border-rose-200';
                      } else if (alreadyExists && importMode === 'add_only') {
                        actionLabel = 'Dilewati (Sudah Ada)';
                        actionClass = 'bg-slate-100 text-slate-600 border-slate-200';
                      } else if (alreadyExists && importMode === 'upsert') {
                        actionLabel = 'Perbarui Data';
                        actionClass = 'bg-amber-50 text-amber-800 border-amber-200';
                      }
                      return (
                        <tr
                          key={idx}
                          className={
                            alreadyExists && importMode === 'add_only' ? 'bg-slate-50/60 text-slate-400' : ''
                          }
                        >
                          <td className="px-3 py-1.5 font-mono">{row.nisn}</td>
                          <td className="px-3 py-1.5 font-medium">{row.name}</td>
                          <td className="px-3 py-1.5">{row.gender}</td>
                          <td className="px-3 py-1.5">{row.className}</td>
                          <td className="px-3 py-1.5">{row.position}</td>
                          <td className="px-3 py-1.5 font-mono">#{row.jerseyNumber}</td>
                          <td className="px-3 py-1.5">
                            <span
                              className={`inline-block px-2 py-0.5 rounded border text-[10px] font-semibold ${actionClass}`}
                            >
                              {actionLabel}
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Add / Edit Single Player Form */}
          {(showAddPlayer || editingPlayer) && (() => {
            const adminFutAttrs = getFutAttributesForPosition(pPos, clubSettings);
            const projectedAdminOvr = calculateFutOvr(pPos, pStats);
            const adminOvrDiff = editingPlayer ? projectedAdminOvr - editingPlayer.ovr : 0;
            const previewAdminPlayer: Player = {
              id: editingPlayer?.id || 'preview',
              nisn: pNisn || '0000000000',
              name: pName || 'Nama Pemain',
              gender: pGender,
              className: pClass || 'VIII-A',
              position: pPos,
              jerseyNumber: Math.max(1, Math.min(99, Number(pJersey) || 10)),
              avatarUrl: pAvatar || getDefaultPlayerAvatar(pPos),
              status: editingPlayer?.status || 'aktif',
              ovr: projectedAdminOvr,
              stats: pStats,
              goals: pGoals,
              assists: pAssists,
              matchesPlayed: pMatchesPlayed,
              cleanSheets: pCleanSheets,
              createdAt: editingPlayer?.createdAt || '',
              updatedAt: editingPlayer?.updatedAt || '',
            };

            return (
              <form
                id="admin-player-editor"
                onSubmit={handleSavePlayer}
                className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-display font-bold text-sm sm:text-base text-slate-900">
                    {editingPlayer ? `Edit Pemain & Kartu FUT: ${editingPlayer.name}` : 'Tambah Pemain Baru & Atur Kartu FUT'}
                  </div>
                  <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-slate-900 text-white text-xs font-mono">
                    <span className="text-slate-300">OVR ({pPos}):</span>
                    <strong className="text-amber-300 text-sm">{projectedAdminOvr}</strong>
                    {editingPlayer && adminOvrDiff !== 0 && (
                      <span className={adminOvrDiff > 0 ? 'text-emerald-400' : 'text-rose-400'}>
                        ({adminOvrDiff > 0 ? `+${adminOvrDiff}` : adminOvrDiff})
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-6 gap-3">
                  <input
                    type="text"
                    required
                    value={pNisn}
                    onChange={(e) => setPNisn(e.target.value)}
                    placeholder="NISN (10 digit)"
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono"
                  />
                  <input
                    type="text"
                    required
                    value={pName}
                    onChange={(e) => setPName(e.target.value)}
                    placeholder="Nama Lengkap"
                    className="sm:col-span-2 min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                  <select
                    value={pGender}
                    onChange={(e) => setPGender(e.target.value as PlayerGender)}
                    aria-label="Jenis Kelamin"
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium"
                  >
                    <option value="Putra">Putra</option>
                    <option value="Putri">Putri</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={pClass}
                    onChange={(e) => setPClass(e.target.value)}
                    placeholder="Kelas (mis. VIII-A)"
                    className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                  <div className="flex gap-2">
                    <select
                      value={pPos}
                      onChange={(e) => {
                        const nextPos = e.target.value as FutsalPosition;
                        setPPos(nextPos);
                        if (!editingPlayer) {
                          const isDefaultOutfield =
                            pStats.pac === 72 &&
                            pStats.sho === 70 &&
                            pStats.pas === 72 &&
                            pStats.dri === 72 &&
                            pStats.def === 68 &&
                            pStats.phy === 72;
                          const isDefaultGk =
                            pStats.pac === 75 &&
                            pStats.sho === 76 &&
                            pStats.pas === 72 &&
                            pStats.dri === 78 &&
                            pStats.def === 66 &&
                            pStats.phy === 76;
                          if (nextPos === 'GK' && isDefaultOutfield) {
                            setPStats({ pac: 75, sho: 76, pas: 72, dri: 78, def: 66, phy: 76 });
                          } else if (nextPos !== 'GK' && isDefaultGk) {
                            setPStats({ pac: 72, sho: 70, pas: 72, dri: 72, def: 68, phy: 72 });
                          }
                        }
                      }}
                      aria-label="Posisi Pemain"
                      className="flex-1 min-h-[42px] px-2 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                    >
                      <option value="GK">GK</option>
                      <option value="ANC">ANC</option>
                      <option value="FLK">FLK</option>
                      <option value="PIV">PIV</option>
                    </select>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={pJersey}
                      onChange={(e) => setPJersey(Number(e.target.value))}
                      className="w-16 min-h-[42px] px-2 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono"
                    />
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-4">
                  <img
                    src={pAvatar || getDefaultPlayerAvatar(pPos)}
                    alt="Pratinjau Foto Pemain"
                    referrerPolicy="no-referrer"
                    className="w-16 h-16 rounded-xl object-cover object-top border border-slate-200 bg-slate-100 shrink-0"
                  />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                        <Camera className="w-3.5 h-3.5" />
                        <span>Unggah Foto Pemain</span>
                        <input type="file" accept="image/*" onChange={handlePlayerPhotoUpload} className="hidden" />
                      </label>
                      {pAvatar && (
                        <button
                          type="button"
                          onClick={() => setPAvatar('')}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>Reset Default</span>
                        </button>
                      )}
                      <span className="text-[11px] text-slate-500">
                        Otomatis muncul di Kartu FUT & Kartu ID Pemain
                      </span>
                    </div>
                    <input
                      type="text"
                      value={pAvatar.startsWith('data:') ? '' : pAvatar}
                      onChange={(e) => setPAvatar(e.target.value)}
                      placeholder={
                        pAvatar.startsWith('data:')
                          ? 'Foto terunggah dari perangkat (atau tempel URL foto lain di sini)'
                          : 'Opsional: tempel URL foto https://... (kosongkan untuk avatar default)'
                      }
                      className="w-full min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs"
                    />
                  </div>
                </div>

                {/* FUT Card Attributes & Match Stats Editor */}
                <div id="admin-fut-skill-section" className="p-4 rounded-xl bg-white border border-slate-200 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h4 className="font-display font-bold text-sm text-slate-900 flex items-center gap-1.5">
                        <Sliders className="w-4 h-4 text-emerald-600" />
                        <span>
                          Atribut &amp; Skill Kartu FUT (
                          {pPos === 'GK' ? 'Kiper' : 'Outfield'}: {adminFutAttrs.map((a) => a.code).join(', ')})
                        </span>
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Ubah nilai skill (30–99) melalui slider atau angka langsung. OVR &amp; tampilan Kartu FUT terhitung otomatis sesuai posisi.
                      </p>
                    </div>
                    {editingPlayer && (
                      <button
                        type="button"
                        onClick={() => {
                          setPStats({ ...editingPlayer.stats });
                          setPGoals(editingPlayer.goals);
                          setPAssists(editingPlayer.assists);
                          setPMatchesPlayed(editingPlayer.matchesPlayed);
                          setPCleanSheets(editingPlayer.cleanSheets);
                        }}
                        className="min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-semibold text-slate-600 inline-flex items-center gap-1"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset Skill Awal</span>
                      </button>
                    )}
                  </div>

                  <div
                    className={`p-3 rounded-xl border text-xs font-medium flex flex-wrap items-center justify-between gap-2 ${
                      pPos === 'GK'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                    }`}
                  >
                    <div>
                      {pPos === 'GK' ? 'Mode Penjaga Gawang (GK) aktif:' : `Mode Outfield (${pPos}) aktif:`}{' '}
                      6 atribut Kartu FUT menggunakan{' '}
                      {adminFutAttrs.map((attr, idx) => (
                        <React.Fragment key={attr.key}>
                          {idx > 0 ? ', ' : ''}
                          <strong>{attr.code}</strong> ({attr.name})
                        </React.Fragment>
                      ))}
                      .
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFutAttrGroupTab(pPos === 'GK' ? 'gk' : 'outfield');
                        setShowFutAttrEditor(true);
                        window.setTimeout(() => {
                          document.getElementById('admin-fut-label-editor')?.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start',
                          });
                        }, 40);
                      }}
                      className="px-2.5 py-1 rounded-lg border border-current/25 bg-white/70 hover:bg-white text-[11px] font-semibold shrink-0"
                    >
                      Ubah Nama Atribut
                    </button>
                  </div>

                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                    <div className="lg:col-span-8 space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {adminFutAttrs.map((attr) => (
                          <div
                            key={attr.key}
                            className={`p-3 rounded-xl border ${
                              pPos === 'GK'
                                ? 'bg-amber-50/40 border-amber-200/80'
                                : 'bg-slate-50 border-slate-200'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-1">
                              <div>
                                <label
                                  htmlFor={`admin-fut-${attr.key}`}
                                  className="text-xs font-bold text-slate-800 flex items-center gap-1.5"
                                >
                                  <span
                                    className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-extrabold ${
                                      pPos === 'GK'
                                        ? 'bg-amber-200/80 text-amber-950'
                                        : 'bg-slate-200 text-slate-800'
                                    }`}
                                  >
                                    {attr.code}
                                  </span>
                                  <span>{attr.label.replace(`${attr.code} · `, '')}</span>
                                </label>
                                <span className="text-[10px] text-slate-500 block mt-0.5">{attr.shortDesc}</span>
                              </div>
                              <input
                                type="number"
                                min={30}
                                max={99}
                                value={pStats[attr.key]}
                                onChange={(e) => {
                                  const raw = Number(e.target.value);
                                  const nextVal = Number.isFinite(raw) ? Math.max(30, Math.min(99, Math.round(raw))) : 30;
                                  setPStats((prev) => ({ ...prev, [attr.key]: nextVal }));
                                }}
                                aria-label={`Nilai angka ${attr.label}`}
                                className="w-14 min-h-[32px] px-1.5 py-1 rounded-lg border border-slate-300 bg-white text-center font-mono font-bold text-sm text-slate-900"
                              />
                            </div>
                            <input
                              id={`admin-fut-${attr.key}`}
                              type="range"
                              min={30}
                              max={99}
                              value={pStats[attr.key]}
                              onChange={(e) =>
                                setPStats((prev) => ({ ...prev, [attr.key]: Number(e.target.value) }))
                              }
                              className={`w-full cursor-pointer ${
                                pPos === 'GK' ? 'accent-amber-600' : 'accent-emerald-600'
                              }`}
                            />
                          </div>
                        ))}
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-slate-100">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Total Gol</label>
                          <input
                            type="number"
                            min={0}
                            max={5000}
                            value={pGoals}
                            onChange={(e) => setPGoals(Math.max(0, Number(e.target.value) || 0))}
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Total Assist</label>
                          <input
                            type="number"
                            min={0}
                            max={5000}
                            value={pAssists}
                            onChange={(e) => setPAssists(Math.max(0, Number(e.target.value) || 0))}
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Main (Laga)</label>
                          <input
                            type="number"
                            min={0}
                            max={5000}
                            value={pMatchesPlayed}
                            onChange={(e) => setPMatchesPlayed(Math.max(0, Number(e.target.value) || 0))}
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Clean Sheet</label>
                          <input
                            type="number"
                            min={0}
                            max={5000}
                            value={pCleanSheets}
                            onChange={(e) => setPCleanSheets(Math.max(0, Number(e.target.value) || 0))}
                            className="w-full min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-slate-50 focus:bg-white text-sm font-mono"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="lg:col-span-4 bg-slate-900 rounded-2xl p-4 flex flex-col items-center justify-center">
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300 mb-2">
                        Pratinjau Kartu FUT
                      </div>
                      <FutCard
                        player={previewAdminPlayer}
                        clubSettings={clubSettings}
                        deltaOvr={editingPlayer ? adminOvrDiff : undefined}
                        compact
                      />
                    </div>
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddPlayer(false);
                      setEditingPlayer(null);
                      setPAvatar('');
                      setPStats({ pac: 72, sho: 70, pas: 72, dri: 72, def: 68, phy: 72 });
                      setPGoals(0);
                      setPAssists(0);
                      setPMatchesPlayed(0);
                      setPCleanSheets(0);
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
                  >
                    Simpan Pemain
                  </button>
                </div>
              </form>
            );
          })()}

          {/* Search & Multi-Filter Controls for Admin Player Table */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-slate-50/90 border border-slate-200 space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5">
              <div className="lg:col-span-5 relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={adminPlayerSearch}
                  onChange={(e) => setAdminPlayerSearch(e.target.value)}
                  placeholder="Cari nama, NISN, kelas, atau no. punggung..."
                  aria-label="Cari data pemain"
                  className="w-full min-h-[40px] pl-9 pr-8 py-1.5 rounded-xl border border-slate-300 bg-white text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
                {adminPlayerSearch && (
                  <button
                    type="button"
                    onClick={() => setAdminPlayerSearch('')}
                    aria-label="Hapus pencarian pemain"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-slate-400 hover:text-slate-700"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2">
                <select
                  value={adminPlayerGenderFilter}
                  onChange={(e) => setAdminPlayerGenderFilter(e.target.value as 'all' | PlayerGender)}
                  aria-label="Filter tim putra atau putri"
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="all">Semua Tim</option>
                  <option value="Putra">Tim Putra</option>
                  <option value="Putri">Tim Putri</option>
                </select>

                <select
                  value={adminPlayerGradeFilter}
                  onChange={(e) => {
                    const nextGrade = e.target.value as 'all' | ClassGradeTier;
                    setAdminPlayerGradeFilter(nextGrade);
                    if (
                      nextGrade !== 'all' &&
                      adminPlayerClassFilter !== 'all' &&
                      extractClassGrade(adminPlayerClassFilter) !== nextGrade
                    ) {
                      setAdminPlayerClassFilter('all');
                    }
                  }}
                  aria-label="Filter tingkat kelas pemain"
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="all">Semua Tingkat</option>
                  <option value="VII">Kelas VII ({adminPlayerClassStats.gradeCounts.VII})</option>
                  <option value="VIII">Kelas VIII ({adminPlayerClassStats.gradeCounts.VIII})</option>
                  <option value="IX">Kelas IX ({adminPlayerClassStats.gradeCounts.IX})</option>
                  {adminPlayerClassStats.hasLainnya && (
                    <option value="Lainnya">Lainnya ({adminPlayerClassStats.gradeCounts.Lainnya})</option>
                  )}
                </select>

                <select
                  value={adminPlayerClassFilter}
                  onChange={(e) => setAdminPlayerClassFilter(e.target.value)}
                  aria-label="Filter kelas spesifik pemain"
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="all">Semua Kelas</option>
                  {adminPlayerClassStats.classes
                    .filter((c) => adminPlayerGradeFilter === 'all' || c.grade === adminPlayerGradeFilter)
                    .map((cls) => (
                      <option key={cls.className} value={cls.className}>
                        Kelas {cls.className} ({cls.total})
                      </option>
                    ))}
                </select>

                <select
                  value={adminPlayerPosFilter}
                  onChange={(e) => setAdminPlayerPosFilter(e.target.value as 'all' | FutsalPosition)}
                  aria-label="Filter posisi pemain"
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  <option value="all">Semua Posisi</option>
                  <option value="GK">GK (Kiper)</option>
                  <option value="ANC">ANC (Anchor)</option>
                  <option value="FLK">FLK (Flank)</option>
                  <option value="PIV">PIV (Pivot)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
              <div className="flex items-center gap-1.5 font-mono tabular-nums">
                <Filter className="w-3.5 h-3.5 text-slate-400" />
                <span>
                  Menampilkan <strong className="text-slate-900">{filteredAdminPlayers.length}</strong> dari{' '}
                  {players.length} pemain
                </span>
              </div>
              {isAdminPlayerFiltered && (
                <button
                  type="button"
                  onClick={resetAdminPlayerFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Filter</span>
                </button>
              )}
            </div>
          </div>

          {/* Players Data Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-y border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">NISN</th>
                  <th className="px-4 py-3 font-semibold">Pemain</th>
                  <th className="px-4 py-3 font-semibold">Jenis Kelamin</th>
                  <th className="px-4 py-3 font-semibold">Kelas</th>
                  <th className="px-4 py-3 font-semibold">Posisi</th>
                  <th className="px-4 py-3 font-semibold">Atribut Kartu FUT</th>
                  <th className="px-4 py-3 font-semibold text-right">OVR</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAdminPlayers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center">
                      <div className="text-sm font-semibold text-slate-700">
                        {players.length === 0
                          ? 'Belum ada data pemain terdaftar.'
                          : 'Tidak ada pemain yang cocok dengan pencarian atau filter.'}
                      </div>
                      {isAdminPlayerFiltered && (
                        <button
                          type="button"
                          onClick={resetAdminPlayerFilters}
                          className="mt-3 min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                        >
                          Tampilkan Semua Pemain
                        </button>
                      )}
                    </td>
                  </tr>
                ) : (
                  filteredAdminPlayers.map((p) => {
                    const rowAttrs = getFutAttributesForPosition(p.position, clubSettings);
                    const openEditorForPlayer = (scrollTargetId: string) => {
                      setEditingPlayer(p);
                      setPNisn(p.nisn);
                      setPName(p.name);
                      setPGender(p.gender === 'Putri' ? 'Putri' : 'Putra');
                      setPClass(p.className);
                      setPPos(p.position);
                      setPJersey(p.jerseyNumber);
                      setPAvatar(p.avatarUrl);
                      setPStats({ ...p.stats });
                      setPGoals(p.goals);
                      setPAssists(p.assists);
                      setPMatchesPlayed(p.matchesPlayed);
                      setPCleanSheets(p.cleanSheets);
                      window.setTimeout(() => {
                        document.getElementById(scrollTargetId)?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'start',
                        });
                      }, 40);
                    };

                    return (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">{p.nisn}</td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          <div className="flex items-center gap-2.5">
                            {p.avatarUrl ? (
                              <img
                                src={p.avatarUrl}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                className="w-9 h-9 rounded-lg object-cover object-top border border-slate-200 bg-slate-100 shrink-0"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-lg border border-slate-200 bg-slate-900 text-amber-300 font-display font-bold text-xs flex items-center justify-center shrink-0">
                                {p.name
                                  .split(' ')
                                  .slice(0, 2)
                                  .map((n) => n[0])
                                  .join('')
                                  .toUpperCase()}
                              </div>
                            )}
                            <div>
                              {p.name} <span className="text-xs font-mono text-slate-400">#{p.jerseyNumber}</span>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md font-semibold ${
                              p.gender === 'Putri'
                                ? 'bg-rose-50 text-rose-700 border border-rose-200'
                                : 'bg-sky-50 text-sky-700 border border-sky-200'
                            }`}
                          >
                            {p.gender}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{p.className}</td>
                        <td className="px-4 py-3 font-mono text-xs font-bold">
                          <span
                            className={`inline-block px-2 py-0.5 rounded ${
                              p.position === 'GK'
                                ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {p.position}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1 max-w-[230px]">
                            {rowAttrs.map((attr) => (
                              <span
                                key={attr.key}
                                className={`px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold tabular-nums ${
                                  p.position === 'GK'
                                    ? 'bg-amber-50 text-amber-900 border border-amber-200'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                {attr.code} {p.stats[attr.key]}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">{p.ovr}</td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              title={`Ubah Atribut & Skill FUT ${p.name}`}
                              onClick={() => openEditorForPlayer('admin-fut-skill-section')}
                              className="px-2 py-1 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              <span className="hidden xl:inline">FUT</span>
                            </button>
                            <button
                              type="button"
                              title={`Edit Biodata & Skill ${p.name}`}
                              onClick={() => openEditorForPlayer('admin-player-editor')}
                              className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              title={`Hapus ${p.name}`}
                              onClick={() => setConfirmDeletePlayer(p)}
                              className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Delete Player Confirmation Modal */}
          {confirmDeletePlayer && (
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="confirm-delete-player-title"
              className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            >
              <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-2xl p-6 space-y-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h3 id="confirm-delete-player-title" className="font-display font-bold text-base text-slate-900">
                      Konfirmasi Hapus Pemain
                    </h3>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Apakah Anda yakin ingin menghapus data pemain berikut secara permanen?
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                  <div className="font-bold text-sm text-slate-900">{confirmDeletePlayer.name}</div>
                  <div className="text-slate-600 font-mono">
                    NISN: {confirmDeletePlayer.nisn} · #{confirmDeletePlayer.jerseyNumber} ({confirmDeletePlayer.position})
                  </div>
                  <div className="text-slate-600">
                    Kelas {confirmDeletePlayer.className} · {confirmDeletePlayer.gender}
                  </div>
                </div>

                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                  Data profil pemain dan akses login menggunakan NISN tersebut akan langsung dihapus.
                </p>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={deletingPlayer}
                    onClick={() => setConfirmDeletePlayer(null)}
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={deletingPlayer}
                    onClick={handleConfirmDeletePlayer}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-60"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>{deletingPlayer ? 'Menghapus...' : 'Ya, Hapus Pemain'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Coach & Pembina Account, Role & Biodata Management */}
        {adminSubTab === 'coaches' && (
        <div className="space-y-6">
        {/* Biodata Pembina Ekstrakurikuler Editor */}
        <form onSubmit={handleSavePembinaProfile} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h2 className="font-display font-bold text-xl text-slate-900 flex items-center gap-2">
                <Award className="w-5 h-5 text-emerald-600" />
                <span>Biodata Pembina Ekstrakurikuler</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Profil Pembina tampil di halaman publik &amp; internal Biodata Pembina dan otomatis digunakan pada tanda tangan PDF Raport.
              </p>
            </div>
            <button
              type="submit"
              disabled={savingPembina}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 shrink-0"
            >
              <Save className="w-4 h-4" />
              <span>{savingPembina ? 'Menyimpan...' : 'Simpan Biodata Pembina'}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap &amp; Gelar Pembina</label>
              <input
                type="text"
                required
                value={settingsForm.advisorName}
                onChange={(e) => setSettingsForm((prev) => ({ ...prev, advisorName: e.target.value }))}
                placeholder="Galih Cipta Setia, S.Pd."
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">NIP / ID Pegawai Pembina</label>
              <input
                type="text"
                value={settingsForm.advisorNip || ''}
                onChange={(e) => setSettingsForm((prev) => ({ ...prev, advisorNip: e.target.value }))}
                placeholder="NIP. 19890526 202221 1 006"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan Pembina</label>
              <input
                type="text"
                value={settingsForm.advisorTitle || ''}
                onChange={(e) => setSettingsForm((prev) => ({ ...prev, advisorTitle: e.target.value }))}
                placeholder="Pembina Ekstrakurikuler Futsal"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-4">
            <img
              src={
                settingsForm.advisorPhotoUrl ||
                '/src/assets/images/coach_avatar_default_1796372632400.jpg'
              }
              alt="Foto Pembina"
              referrerPolicy="no-referrer"
              className="w-20 h-20 rounded-2xl object-cover object-top border border-slate-200 bg-slate-900 shrink-0"
            />
            <div className="flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Unggah Foto Pembina</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      resizeImageFile(file, 480, 0.86, (dataUrl) => {
                        setSettingsForm((prev) => ({ ...prev, advisorPhotoUrl: dataUrl }));
                        onFeedback('Foto Pembina siap disimpan. Klik Simpan Biodata Pembina.');
                      });
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                {settingsForm.advisorPhotoUrl && (
                  <button
                    type="button"
                    onClick={() => setSettingsForm((prev) => ({ ...prev, advisorPhotoUrl: '' }))}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                  >
                    Reset Foto
                  </button>
                )}
              </div>
              <input
                type="text"
                value={settingsForm.advisorPhotoUrl?.startsWith('data:') ? '' : (settingsForm.advisorPhotoUrl || '')}
                onChange={(e) => setSettingsForm((prev) => ({ ...prev, advisorPhotoUrl: e.target.value }))}
                placeholder={
                  settingsForm.advisorPhotoUrl?.startsWith('data:')
                    ? 'Menggunakan foto Pembina unggahan'
                    : 'Atau masukkan URL foto Pembina (https://...)'
                }
                className="w-full min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Biodata Singkat Pembina</label>
              <textarea
                rows={3}
                value={settingsForm.advisorBio || ''}
                onChange={(e) => setSettingsForm((prev) => ({ ...prev, advisorBio: e.target.value }))}
                placeholder="Profil singkat, tugas pembinaan karakter, dan pengabdian di sekolah..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Riwayat Pembinaan &amp; Tugas (satu poin per baris)
              </label>
              <textarea
                rows={3}
                value={advisorHistoryText}
                onChange={(e) => setAdvisorHistoryText(e.target.value)}
                placeholder={'2022–Sekarang · Pembina Ekstrakurikuler Futsal SMPN 2 Ciamis\n2023–2025 · Koordinator Lomba Olahraga Pelajar'}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>
        </form>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display font-bold text-xl text-slate-900 flex items-center gap-2">
                <KeyRound className="w-5 h-5 text-amber-600" />
                <span>Manajemen Akun, Role, Urutan &amp; Biodata Pelatih</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Nama Pelatih Tim Putra &amp; Pelatih Tim Putri di bawah ini otomatis dipakai pada tanda tangan PDF Raport. Asisten Pelatih hanya dapat merancang program latihan (tanpa input raport &amp; jadwal), sedangkan Pelatih GK khusus melatih dan menjadwalkan sesi kiper.
              </p>
            </div>
          </div>

          <form onSubmit={handleCreateCoach} className="grid grid-cols-1 sm:grid-cols-6 gap-3">
            <input
              type="text"
              required
              value={coachName}
              onChange={(e) => setCoachName(e.target.value)}
              placeholder="Nama Pelatih (mis. Coach Deden)"
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <input
              type="text"
              value={coachTitle}
              onChange={(e) => setCoachTitle(e.target.value)}
              placeholder="Jabatan (Pelatih Kepala / Asisten)"
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <select
              value={coachSpecialtyForm}
              onChange={(e) => setCoachSpecialtyForm(e.target.value as CoachSpecialty)}
              aria-label="Role Akun Pelatih"
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium bg-white"
            >
              <option value="putra">Pelatih Tim Putra</option>
              <option value="putri">Pelatih Tim Putri</option>
              <option value="asisten_putra">Asisten Pelatih Putra</option>
              <option value="asisten_putri">Asisten Pelatih Putri</option>
              <option value="gk">Pelatih Penjaga Gawang (GK)</option>
            </select>
            <input
              type="number"
              min={1}
              max={999}
              value={coachOrderForm}
              onChange={(e) => setCoachOrderForm(e.target.value)}
              placeholder="Urutan (Otomatis)"
              title="Kosongkan untuk urutan otomatis sesuai jabatan"
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                required
                value={coachCode}
                onChange={(e) => setCoachCode(e.target.value)}
                placeholder="Buat Kode Pelatih"
                className="flex-1 min-w-0 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
              />
              <button
                type="button"
                title="Buat Kode Acak"
                onClick={() => {
                  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
                  setCoachCode(`PLT-${rnd}`);
                }}
                className="px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
            <button
              type="submit"
              className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold"
            >
              Buat Akun Pelatih
            </button>
          </form>

          {lastCreatedCoachCode && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs text-amber-900">
                Kode akses baru untuk <strong>{lastCreatedCoachCode.name}</strong>:{' '}
                <span className="font-mono font-bold text-sm ml-1">{lastCreatedCoachCode.code}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(lastCreatedCoachCode.code);
                  onFeedback('Kode pelatih disalin ke clipboard.');
                }}
                className="px-3 py-1.5 rounded-lg bg-amber-900 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Salin Kode</span>
              </button>
            </div>
          )}

          {/* Coach Biodata Profile Editor */}
          {editingCoachId && (
            <form onSubmit={handleSaveCoachProfile} className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                <div>
                  <h3 className="font-display font-bold text-base text-slate-900">
                    Edit Biodata, Lisensi & History Pelatih: {coachBioForm.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Data ini akan tampil pada halaman publik & internal Biodata Pelatih
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCoachId(null)}
                    className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={savingCoachProfile}
                    className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingCoachProfile ? 'Menyimpan...' : 'Simpan Biodata'}</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pelatih</label>
                  <input
                    type="text"
                    required
                    value={coachBioForm.name}
                    onChange={(e) => setCoachBioForm((prev) => ({ ...prev, name: e.target.value }))}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan</label>
                  <input
                    type="text"
                    required
                    value={coachBioForm.title}
                    onChange={(e) => setCoachBioForm((prev) => ({ ...prev, title: e.target.value }))}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Role Akun Pelatih</label>
                    <select
                      value={coachBioForm.specialty}
                      onChange={(e) =>
                        setCoachBioForm((prev) => ({ ...prev, specialty: e.target.value as CoachSpecialty }))
                      }
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-medium"
                    >
                      <option value="putra">Pelatih Tim Putra</option>
                      <option value="putri">Pelatih Tim Putri</option>
                      <option value="asisten_putra">Asisten Pelatih Putra</option>
                      <option value="asisten_putri">Asisten Pelatih Putri</option>
                      <option value="gk">Pelatih Penjaga Gawang (GK)</option>
                    </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Urutan Tampil (1 = Teratas)</label>
                  <input
                    type="number"
                    min={1}
                    max={999}
                    required
                    value={coachBioForm.displayOrder}
                    onChange={(e) =>
                      setCoachBioForm((prev) => ({ ...prev, displayOrder: Math.max(1, Number(e.target.value) || 1) }))
                    }
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white font-mono text-sm"
                  />
                </div>
              </div>

              {/* Coach Portrait Photo */}
              <div className="p-4 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-4">
                <img
                  src={coachBioForm.avatarUrl || '/src/assets/images/coach_avatar_default_1796372632400.jpg'}
                  alt="Foto Profil Pelatih"
                  referrerPolicy="no-referrer"
                  className="w-20 h-20 rounded-2xl object-cover object-top border border-slate-200 bg-slate-100 shrink-0"
                />
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Unggah Foto Pelatih</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          resizeImageFile(file, 480, 0.86, (dataUrl) => {
                            setCoachBioForm((prev) => ({ ...prev, avatarUrl: dataUrl }));
                            onFeedback('Foto profil pelatih siap disimpan.');
                          });
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <span className="text-[11px] text-slate-500">Atau masukkan URL foto di bawah</span>
                  </div>
                  <input
                    type="text"
                    value={coachBioForm.avatarUrl.startsWith('data:') ? '' : coachBioForm.avatarUrl}
                    onChange={(e) => setCoachBioForm((prev) => ({ ...prev, avatarUrl: e.target.value }))}
                    placeholder={
                      coachBioForm.avatarUrl.startsWith('data:')
                        ? 'Menggunakan foto profil unggahan'
                        : 'https://...'
                    }
                    className="w-full min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Lisensi Pelatih</label>
                  <input
                    type="text"
                    value={coachBioForm.license}
                    onChange={(e) => setCoachBioForm((prev) => ({ ...prev, license: e.target.value }))}
                    placeholder="Contoh: AFC Futsal Level 1 / Lisensi D Nasional"
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Biodata Singkat</label>
                  <input
                    type="text"
                    value={coachBioForm.bio}
                    onChange={(e) => setCoachBioForm((prev) => ({ ...prev, bio: e.target.value }))}
                    placeholder="Profil singkat, filosofi melatih, atau domisili..."
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    History Bermain (satu riwayat per baris)
                  </label>
                  <textarea
                    rows={4}
                    value={coachBioForm.playingHistoryText}
                    onChange={(e) => setCoachBioForm((prev) => ({ ...prev, playingHistoryText: e.target.value }))}
                    placeholder={'2016-2019 · Klub Futsal Kabupaten Ciamis\n2020-2022 · Liga Futsal Nusantara Regional Jabar'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    History Melatih (satu riwayat per baris)
                  </label>
                  <textarea
                    rows={4}
                    value={coachBioForm.coachingHistoryText}
                    onChange={(e) => setCoachBioForm((prev) => ({ ...prev, coachingHistoryText: e.target.value }))}
                    placeholder={'2023-2025 · Pelatih Akademi Futsal Priangan\n2025-Sekarang · Pelatih SMPN 2 Ciamis'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                  />
                </div>
              </div>

              {/* Coach Activity Photos */}
              <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-slate-900">Foto-Foto Kegiatan Pelatih</div>
                    <div className="text-xs text-slate-500">Tambahkan dokumentasi sesi latihan, turnamen, atau workshop kepelatihan</div>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Keterangan Foto</label>
                    <input
                      type="text"
                      value={newActCaption}
                      onChange={(e) => setNewActCaption(e.target.value)}
                      placeholder="Mis. Coaching Clinic Penjaga Gawang"
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal</label>
                    <input
                      type="date"
                      value={newActDate}
                      onChange={(e) => setNewActDate(e.target.value)}
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-mono"
                    />
                  </div>
                  <label className="min-h-[38px] px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                    <Plus className="w-4 h-4" />
                    <span>Pilih & Tambah Foto Kegiatan</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        resizeImageFile(file, 960, 0.84, (dataUrl) => {
                          const newItem: CoachActivityPhoto = {
                            id: `cph-${Date.now()}`,
                            imageUrl: dataUrl,
                            caption: newActCaption.trim() || 'Dokumentasi Kegiatan Pelatih',
                            date: newActDate,
                          };
                          setCoachBioForm((prev) => ({
                            ...prev,
                            activityPhotos: [newItem, ...prev.activityPhotos],
                          }));
                          setNewActCaption('');
                          onFeedback('Foto kegiatan ditambahkan. Klik Simpan Biodata untuk menyimpan permanen.');
                        });
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </label>
                </div>

                {coachBioForm.activityPhotos.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                    {coachBioForm.activityPhotos.map((ph) => (
                      <div key={ph.id} className="relative rounded-xl overflow-hidden border border-slate-200 bg-slate-50">
                        {ph.imageUrl ? (
                          <img
                            src={ph.imageUrl}
                            alt={ph.caption}
                            referrerPolicy="no-referrer"
                            className="w-full h-24 object-cover"
                          />
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            setCoachBioForm((prev) => ({
                              ...prev,
                              activityPhotos: prev.activityPhotos.filter((item) => item.id !== ph.id),
                            }))
                          }
                          className="absolute top-1.5 right-1.5 p-1 rounded-lg bg-rose-600 text-white hover:bg-rose-700"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                        <div className="p-2">
                          <div className="text-[11px] font-semibold text-slate-800 line-clamp-1">{ph.caption}</div>
                          <div className="text-[10px] font-mono text-slate-500">{ph.date}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </form>
          )}

          <div className="divide-y divide-slate-100 border-t border-slate-200">
            {sortedCoaches.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Belum ada akun pelatih. Buat kode akses pelatih di atas agar pelatih bisa login.
              </p>
            ) : (
              sortedCoaches.map((c, idx) => (
                <div key={c.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="w-7 h-7 rounded-lg bg-slate-900 text-amber-300 font-mono text-xs font-bold flex items-center justify-center">
                        #{idx + 1}
                      </span>
                      <div className="flex flex-col">
                        <button
                          type="button"
                          title="Naikkan urutan"
                          disabled={idx === 0 || reorderingCoaches}
                          onClick={() => handleMoveCoach(idx, -1)}
                          className="p-0.5 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          title="Turunkan urutan"
                          disabled={idx === sortedCoaches.length - 1 || reorderingCoaches}
                          onClick={() => handleMoveCoach(idx, 1)}
                          className="p-0.5 rounded hover:bg-slate-100 text-slate-600 disabled:opacity-30"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <img
                      src={c.avatarUrl || '/src/assets/images/coach_avatar_default_1796372632400.jpg'}
                      alt={c.name}
                      referrerPolicy="no-referrer"
                      className="w-11 h-11 rounded-xl object-cover object-top border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900">{c.name}</span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                            c.specialty === 'gk'
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : c.specialty === 'putri'
                                ? 'bg-rose-100 text-rose-900 border border-rose-300'
                                : c.specialty === 'asisten_putri'
                                  ? 'bg-pink-50 text-pink-900 border border-pink-300'
                                  : c.specialty === 'asisten_putra'
                                    ? 'bg-cyan-50 text-cyan-900 border border-cyan-300'
                                    : 'bg-sky-100 text-sky-900 border border-sky-300'
                          }`}
                        >
                          {coachSpecialtyLabel(c.specialty)}
                        </span>
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {c.title} · Lisensi: {c.license || '-'} · Kode: <span className="font-mono">{c.codeHint}</span> ·{' '}
                        <span className={c.active ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                          {c.active ? 'Aktif' : 'Nonaktif'}
                        </span>
                      </div>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openCoachProfileEditor(c)}
                      className="min-h-[36px] px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit Biodata</span>
                    </button>
                    <select
                      aria-label={`Role ${c.name}`}
                      value={normalizeCoachSpecialty(c.specialty)}
                      onChange={async (e) => {
                        const nextSpec = e.target.value as CoachSpecialty;
                        await patchCoach(c, { specialty: nextSpec });
                        onFeedback(`${c.name} diubah ke Role ${coachSpecialtyLabel(nextSpec)}.`);
                      }}
                      className="min-h-[36px] px-2.5 py-1 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-xs font-semibold text-amber-950"
                    >
                      <option value="putra">Pelatih Tim Putra</option>
                      <option value="putri">Pelatih Tim Putri</option>
                      <option value="asisten_putra">Asisten Pelatih Putra</option>
                      <option value="asisten_putri">Asisten Pelatih Putri</option>
                      <option value="gk">Pelatih Penjaga Gawang (GK)</option>
                    </select>
                    <button
                      type="button"
                      onClick={async () => {
                        await patchCoach(c, { active: !c.active });
                        onFeedback(`Status pelatih ${c.name} diperbarui.`);
                      }}
                      className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {c.active ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await deleteCoach(c);
                        onFeedback('Akun pelatih dihapus.');
                      }}
                      className="p-2 rounded-lg hover:bg-rose-50 text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
        </div>
        )}

        {/* Admin Gallery Management */}
        {adminSubTab === 'gallery' && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="border-b border-slate-200 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display font-bold text-xl text-slate-900 flex items-center gap-2">
                  <Images className="w-5 h-5 text-emerald-600" />
                  <span>Manajemen Galeri Foto Kegiatan Tim</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Foto kegiatan tim futsal yang ditambahkan di sini akan tampil pada tombol Galeri di Halaman Login dan Akun Siswa
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChangeTab('gallery')}
                className="min-h-[38px] px-4 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 whitespace-nowrap"
              >
                Lihat Halaman Galeri →
              </button>
            </div>

            <form onSubmit={handleSaveGalleryItem} className="p-4 sm:p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-4">
              <div className="font-display font-bold text-sm text-slate-900">
                {editingGalleryId ? 'Edit Foto Kegiatan' : 'Tambah Foto Kegiatan Baru'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  type="text"
                  required
                  value={galTitle}
                  onChange={(e) => setGalTitle(e.target.value)}
                  placeholder="Judul Foto / Kegiatan"
                  className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                />
                <select
                  value={galCategory}
                  onChange={(e) => setGalCategory(e.target.value as GalleryCategory)}
                  className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                >
                  <option value="latihan">Latihan Tim</option>
                  <option value="pertandingan">Pertandingan / Sparring</option>
                  <option value="prestasi">Prestasi / Trofi</option>
                  <option value="kebersamaan">Kebersamaan Tim</option>
                </select>
                <input
                  type="date"
                  value={galEventDate}
                  onChange={(e) => setGalEventDate(e.target.value)}
                  className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-mono"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="w-full sm:w-40 h-24 rounded-xl overflow-hidden border border-slate-200 bg-slate-900 flex items-center justify-center shrink-0">
                  {galImageUrl ? (
                    <img
                      src={galImageUrl}
                      alt="Pratinjau Galeri"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="w-7 h-7 text-slate-500" />
                  )}
                </div>
                <div className="flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                      <Camera className="w-3.5 h-3.5" />
                      <span>Unggah Foto Kegiatan</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          resizeImageFile(file, 1280, 0.85, (dataUrl) => {
                            setGalImageUrl(dataUrl);
                            onFeedback('Foto kegiatan siap disimpan ke galeri.');
                          });
                          e.target.value = '';
                        }}
                        className="hidden"
                      />
                    </label>
                    <span className="text-[11px] text-slate-500">Atau masukkan URL foto https://...</span>
                  </div>
                  <input
                    type="text"
                    value={galImageUrl.startsWith('data:') ? '' : galImageUrl}
                    onChange={(e) => setGalImageUrl(e.target.value)}
                    placeholder={galImageUrl.startsWith('data:') ? 'Menggunakan foto terunggah dari perangkat' : 'https://...'}
                    className="w-full min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-slate-50 text-xs"
                  />
                </div>
              </div>

              <textarea
                rows={2}
                value={galCaption}
                onChange={(e) => setGalCaption(e.target.value)}
                placeholder="Keterangan / deskripsi singkat kegiatan..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
              />

              <div className="flex justify-end gap-2">
                {editingGalleryId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingGalleryId(null);
                      setGalTitle('');
                      setGalCaption('');
                      setGalImageUrl('');
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                  >
                    Batal Edit
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingGallery}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingGallery ? 'Menyimpan...' : editingGalleryId ? 'Perbarui Foto' : 'Simpan ke Galeri'}</span>
                </button>
              </div>
            </form>

            {gallery.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">Belum ada foto dalam galeri tim.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {gallery.map((item) => (
                  <div key={item.id} className="rounded-2xl border border-slate-200 overflow-hidden bg-white flex flex-col">
                    <div className="aspect-[16/10] bg-slate-900 relative flex items-center justify-center">
                      {item.imageUrl ? (
                        <img
                          src={item.imageUrl}
                          alt={item.title}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <ImageIcon className="w-7 h-7 text-slate-600" />
                      )}
                      <span className="absolute top-2.5 left-2.5 px-2 py-0.5 rounded-md bg-slate-950/75 text-[10px] font-bold uppercase text-amber-300">
                        {item.category}
                      </span>
                    </div>
                    <div className="p-3.5 flex-1 flex flex-col justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-slate-900 line-clamp-1">{item.title}</div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">{item.eventDate}</div>
                        {item.caption && <p className="text-xs text-slate-600 mt-1 line-clamp-2">{item.caption}</p>}
                      </div>
                      <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingGalleryId(item.id);
                            setGalTitle(item.title);
                            setGalCategory(item.category);
                            setGalEventDate(item.eventDate);
                            setGalCaption(item.caption);
                            setGalImageUrl(item.imageUrl);
                          }}
                          className="min-h-[34px] px-3 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteGalleryItem(item.id);
                            onFeedback('Foto kegiatan dihapus dari galeri.');
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-rose-200 text-xs font-semibold text-rose-600 hover:bg-rose-50"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return null;
};
