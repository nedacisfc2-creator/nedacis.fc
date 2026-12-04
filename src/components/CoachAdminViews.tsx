import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Camera,
  Check,
  Copy,
  FileDown,
  FileSpreadsheet,
  Image as ImageIcon,
  KeyRound,
  Megaphone,
  Pencil,
  Play,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Settings,
  Sliders,
  Square,
  Trash2,
  Upload,
  UserPlus,
} from 'lucide-react';
import type {
  ActivityType,
  Announcement,
  AnnouncementCategory,
  AttendanceRecord,
  AttendanceStatus,
  ClubSettings,
  Coach,
  EvaluationContext,
  FutStats,
  FutsalPosition,
  GradePredicate,
  Player,
  SemesterReport,
  SkillEvaluation,
  TrainingProgram,
  TrainingSchedule,
  UserRole,
} from '../types';
import { FutCard } from './FutCard';
import { FutRadarChart, OvrTrendChart } from './PerformanceCharts';
import { QrCameraScanner, QrDisplay } from './QrComponents';
import { IdCardGenerator } from './IdCardGenerator';
import { TrainingProgramStudio } from './TrainingProgramStudio';
import { apiRequest } from '../lib/api';
import { calculateFutOvr, getFutAttributesForPosition } from '../lib/futAttributes';
import {
  downloadCollectiveReportPdf,
  downloadImportTemplate,
  downloadPlayerReportPdf,
  exportAttendanceToSpreadsheet,
  exportPlayersToSpreadsheet,
  parsePlayersSpreadsheet,
  type ParsedImportRow,
} from '../lib/exportUtils';

export type StaffTab = 'overview' | 'programs' | 'fut' | 'attendance' | 'schedule' | 'report' | 'idcard' | 'admin';

interface CoachAdminViewsProps {
  tab: StaffTab;
  onChangeTab: (t: StaffTab) => void;
  role: UserRole;
  players: Player[];
  coaches: Coach[];
  schedules: TrainingSchedule[];
  programs: TrainingProgram[];
  attendance: AttendanceRecord[];
  evaluations: SkillEvaluation[];
  announcements: Announcement[];
  reports: SemesterReport[];
  semesters: string[];
  currentSemester: string;
  clubSettings: ClubSettings;
  token: string;
  onFeedback: (msg: string, isError?: boolean) => void;
}

function previewOvr(position: FutsalPosition, stats: FutStats): number {
  return calculateFutOvr(position, stats);
}

export const CoachAdminViews: React.FC<CoachAdminViewsProps> = ({
  tab,
  onChangeTab,
  role,
  players,
  coaches,
  schedules,
  programs,
  attendance,
  evaluations,
  announcements,
  reports,
  semesters,
  currentSemester,
  clubSettings,
  token,
  onFeedback,
}) => {
  // Overview & FUT Evaluation states
  const [selectedPlayerId, setSelectedPlayerId] = useState<string>(players[0]?.id || '');
  const selectedPlayer = players.find((p) => p.id === selectedPlayerId) || players[0];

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

  // Schedule form states
  const [showScheduleForm, setShowScheduleForm] = useState(false);
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null);
  const [schTitle, setSchTitle] = useState('');
  const [schType, setSchType] = useState<ActivityType>('latihan_rutin');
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
  const [editingReportPlayerId, setEditingReportPlayerId] = useState<string | null>(null);
  const [repPredicate, setRepPredicate] = useState<GradePredicate>('Sangat Baik (A)');
  const [repDescription, setRepDescription] = useState('');

  // Admin Player & Coach management states
  const [showAddPlayer, setShowAddPlayer] = useState(false);
  const [editingPlayer, setEditingPlayer] = useState<Player | null>(null);
  const [pNisn, setPNisn] = useState('');
  const [pName, setPName] = useState('');
  const [pClass, setPClass] = useState('VIII-A');
  const [pPos, setPPos] = useState<FutsalPosition>('FLK');
  const [pJersey, setPJersey] = useState(10);
  const [pAvatar, setPAvatar] = useState('');
  const [importPreview, setImportPreview] = useState<ParsedImportRow[] | null>(null);
  const [importing, setImporting] = useState(false);

  const [coachName, setCoachName] = useState('');
  const [coachTitle, setCoachTitle] = useState('Pelatih Futsal');
  const [coachCode, setCoachCode] = useState('');
  const [lastCreatedCoachCode, setLastCreatedCoachCode] = useState<{ name: string; code: string } | null>(null);

  // Admin Club & School Settings state
  const [adminSubTab, setAdminSubTab] = useState<'players' | 'coaches' | 'settings'>('players');
  const [settingsForm, setSettingsForm] = useState<ClubSettings>(clubSettings);
  const [savingSettings, setSavingSettings] = useState(false);

  React.useEffect(() => {
    setSettingsForm(clubSettings);
  }, [clubSettings]);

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
    if (players.length === 0) return 0;
    return Math.round(players.reduce((acc, p) => acc + p.ovr, 0) / players.length);
  }, [players]);

  const avgAttendancePct = useMemo(() => {
    if (players.length === 0 || completedSchedules.length === 0) return 100;
    const ids = new Set(completedSchedules.map((s) => s.id));
    const totalExpected = players.length * completedSchedules.length;
    const presentTotal = attendance.filter((a) => ids.has(a.scheduleId) && a.status === 'hadir').length;
    return Math.round((presentTotal / totalExpected) * 100);
  }, [players, completedSchedules, attendance]);

  const getPlayerAttendancePct = (playerId: string, sem = currentSemester) => {
    const semSchedules = schedules.filter((s) => s.semester === sem && (s.status === 'selesai' || s.status === 'berlangsung'));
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
      const res = await apiRequest<{ player: Player }>(`/api/players/${selectedPlayer.id}/position`, {
        method: 'PATCH',
        token,
        body: { position: nextPos },
      });
      setEvalPosition(res.player.position);
      onFeedback(`Posisi ${res.player.name} diubah ke ${res.player.position} & disinkronkan ke semua akun.`);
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
      const res = await apiRequest<{ player: Player }>(`/api/players/${selectedPlayer.id}/evaluate`, {
        method: 'POST',
        token,
        body: {
          position: activePosition,
          stats: activeStats,
          context: evalContext,
          matchTitle: evalMatchTitle || undefined,
          goalsAdded: evalGoals,
          assistsAdded: evalAssists,
          cleanSheetsAdded: evalCleanSheets,
          notes: evalNotes,
        },
      });
      setEvalStats({ ...res.player.stats });
      setEvalPosition(res.player.position);
      setEvalGoals(0);
      setEvalAssists(0);
      setEvalCleanSheets(0);
      setEvalNotes('');
      setEvalMatchTitle('');
      onFeedback(`Kartu FUT ${res.player.name} (${res.player.position}) berhasil diperbarui ke OVR ${res.player.ovr}.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan evaluasi FUT.', true);
    } finally {
      setSavingEval(false);
    }
  };

  const handleActivateSession = async (scheduleId: string) => {
    try {
      await apiRequest(`/api/schedules/${scheduleId}/activate-session`, { method: 'POST', token });
      onFeedback('Sesi latihan diaktifkan! Barcode absensi kini muncul untuk seluruh siswa.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengaktifkan sesi.', true);
    }
  };

  const handleCloseSession = async (scheduleId: string) => {
    try {
      await apiRequest(`/api/schedules/${scheduleId}/close-session`, {
        method: 'POST',
        token,
        body: { markAbsentAlpa: true },
      });
      onFeedback('Sesi latihan ditutup & rekap absensi otomatis disimpan.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menutup sesi.', true);
    }
  };

  const handleMarkAttendance = async (playerId: string, status: AttendanceStatus) => {
    if (!activeSchedule) return;
    try {
      await apiRequest('/api/attendance/mark', {
        method: 'POST',
        token,
        body: { scheduleId: activeSchedule.id, playerId, status, method: 'manual' },
      });
      onFeedback('Status kehadiran diperbarui.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal memperbarui absensi.', true);
    }
  };

  const handleCoachScanStudent = async (decoded: string) => {
    if (!activeSchedule) {
      onFeedback('Pilih jadwal latihan terlebih dahulu.', true);
      return;
    }
    try {
      await apiRequest('/api/attendance/mark', {
        method: 'POST',
        token,
        body: { scheduleId: activeSchedule.id, nisn: decoded, status: 'hadir', method: 'barcode_pelatih' },
      });
      onFeedback('Absensi barcode siswa berhasil dicatat HADIR.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'QR/NISN siswa tidak dikenali.', true);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingScheduleId) {
        await apiRequest(`/api/schedules/${editingScheduleId}`, {
          method: 'PUT',
          token,
          body: {
            title: schTitle,
            activityType: schType,
            date: schDate,
            startTime: schStart,
            endTime: schEnd,
            location: schLocation,
            notes: schNotes,
            status: 'diubah',
          },
        });
        onFeedback('Jadwal diperbarui dan notifikasi perubahan terkirim.');
      } else {
        await apiRequest('/api/schedules', {
          method: 'POST',
          token,
          body: {
            title: schTitle,
            activityType: schType,
            date: schDate,
            startTime: schStart,
            endTime: schEnd,
            location: schLocation,
            notes: schNotes,
            semester: currentSemester,
          },
        });
        onFeedback('Jadwal latihan baru diterbitkan dan notifikasi dikirim ke tim.');
      }
      setShowScheduleForm(false);
      setEditingScheduleId(null);
      setSchTitle('');
      setSchNotes('');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan jadwal.', true);
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/announcements', {
        method: 'POST',
        token,
        body: { title: annTitle, content: annContent, category: annCategory, pinned: annPinned },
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
      att.pct >= 85 && p.ovr >= 78
        ? 'Sangat Baik (A)'
        : att.pct >= 70
          ? 'Baik (B)'
          : att.pct >= 50
            ? 'Cukup (C)'
            : 'Kurang (D)';
    setEditingReportPlayerId(p.id);
    setRepPredicate(existing?.predicate || suggestedPredicate);
    setRepDescription(
      existing?.description ||
        `Menunjukkan komitmen dan perkembangan teknik futsal yang ${
          att.pct >= 85 ? 'sangat baik' : 'baik'
        } pada posisi ${p.position} dengan tingkat kehadiran ${att.pct}% dan rating performa FUT ${p.ovr}.`
    );
  };

  const handleSaveReport = async (playerId: string, status: 'draft' | 'final') => {
    try {
      await apiRequest('/api/reports/save', {
        method: 'POST',
        token,
        body: {
          semester: reportSemester,
          playerId,
          predicate: repPredicate,
          description: repDescription,
          status,
        },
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
      const res = await apiRequest<{ publishedCount: number }>('/api/reports/publish-all', {
        method: 'POST',
        token,
        body: { semester: reportSemester },
      });
      onFeedback(`${res.publishedCount} raport draft diterbitkan & notifikasi dikirim ke siswa.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menerbitkan raport.', true);
    }
  };

  const getDefaultPlayerAvatar = (pos: FutsalPosition) =>
    pos === 'GK'
      ? '/src/assets/images/player_avatar_keeper_1796372632249.jpg'
      : '/src/assets/images/player_avatar_striker_1796372632093.jpg';

  const handlePlayerPhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onFeedback('Pilih file gambar foto pemain (JPG, PNG, atau WebP).', true);
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 420;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
          setPAvatar(dataUrl);
          onFeedback('Foto pemain siap disimpan.');
        }
      };
      img.onerror = () => {
        onFeedback('File gambar tidak dapat dibaca.', true);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSavePlayer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingPlayer) {
        await apiRequest(`/api/players/${editingPlayer.id}`, {
          method: 'PUT',
          token,
          body: {
            nisn: pNisn,
            name: pName,
            className: pClass,
            position: pPos,
            jerseyNumber: pJersey,
            avatarUrl: pAvatar.trim(),
          },
        });
        onFeedback('Data dan foto pemain diperbarui.');
      } else {
        await apiRequest('/api/players', {
          method: 'POST',
          token,
          body: {
            nisn: pNisn,
            name: pName,
            className: pClass,
            position: pPos,
            jerseyNumber: pJersey,
            avatarUrl: pAvatar.trim(),
          },
        });
        onFeedback('Pemain baru berhasil ditambahkan.');
      }
      setShowAddPlayer(false);
      setEditingPlayer(null);
      setPNisn('');
      setPName('');
      setPAvatar('');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan data pemain.', true);
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const parsed = await parsePlayersSpreadsheet(file);
      if (parsed.length === 0) {
        onFeedback('File tidak berisi baris data valid (pastikan ada kolom NISN dan Nama).', true);
      } else {
        setImportPreview(parsed);
      }
    } catch {
      onFeedback('Gagal membaca file CSV/Excel.', true);
    }
    e.target.value = '';
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    setImporting(true);
    try {
      const res = await apiRequest<{ inserted: number; updated: number; errors: string[] }>('/api/players/import', {
        method: 'POST',
        token,
        body: { rows: importPreview },
      });
      setImportPreview(null);
      onFeedback(`Impor selesai: ${res.inserted} pemain baru, ${res.updated} diperbarui.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengimpor data.', true);
    } finally {
      setImporting(false);
    }
  };

  const handleCreateCoach = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ coach: Coach }>('/api/coaches', {
        method: 'POST',
        token,
        body: { name: coachName, title: coachTitle, accessCode: coachCode },
      });
      setLastCreatedCoachCode({ name: res.coach.name, code: coachCode });
      setCoachName('');
      setCoachCode('');
      onFeedback(`Akun pelatih ${res.coach.name} berhasil dibuat.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal membuat akun pelatih.', true);
    }
  };

  const handleLogoFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onFeedback('Pilih file gambar (PNG, JPG, WebP, atau SVG).', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 420;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/png');
          setSettingsForm((prev) => ({ ...prev, logoUrl: dataUrl }));
          onFeedback('Logo siap diterapkan. Klik Simpan Pengaturan untuk menyimpan permanen.');
        }
      };
      img.onerror = () => {
        onFeedback('File gambar tidak dapat dibaca.', true);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleHeroFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      onFeedback('Pilih file gambar (PNG, JPG, WebP, atau SVG).', true);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxW = 1440;
        const scale = Math.min(1, maxW / img.width);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, w, h);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
          setSettingsForm((prev) => ({ ...prev, heroImageUrl: dataUrl }));
          onFeedback('Gambar beranda siap diterapkan. Klik Simpan Pengaturan untuk menyimpan permanen.');
        }
      };
      img.onerror = () => {
        onFeedback('File gambar tidak dapat dibaca.', true);
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveClubSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiRequest<{ clubSettings: ClubSettings }>('/api/settings/club', {
        method: 'PUT',
        token,
        body: settingsForm,
      });
      onFeedback('Pengaturan sekolah, logo, beranda & sosial media berhasil disimpan & disinkronkan.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.', true);
    } finally {
      setSavingSettings(false);
    }
  };

  // ==================== TAB: TRAINING PROGRAMS (MANUAL + AI) ====================
  if (tab === 'programs') {
    return (
      <TrainingProgramStudio
        programs={programs}
        players={players}
        clubSettings={clubSettings}
        token={token}
        onFeedback={onFeedback}
        onScheduleCreated={() => onChangeTab('schedule')}
      />
    );
  }

  // ==================== TAB: ID CARD GENERATOR ====================
  if (tab === 'idcard') {
    return (
      <IdCardGenerator
        players={players}
        clubSettings={clubSettings}
        onFeedback={onFeedback}
      />
    );
  }

  // ==================== TAB: OVERVIEW ====================
  if (tab === 'overview') {
    const playerEvals = selectedPlayer
      ? evaluations.filter((e) => e.playerId === selectedPlayer.id)
      : [];

    return (
      <div className="space-y-6">
        {/* Editable Beranda Hero Banner */}
        <div className="relative h-32 sm:h-40 rounded-2xl overflow-hidden bg-slate-900 text-white border border-slate-800 shadow-sm">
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
          <div className="relative z-10 h-full px-5 sm:px-6 flex items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <img
                src={clubSettings.logoUrl}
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
            {role === 'admin' && (
              <button
                type="button"
                onClick={() => {
                  setAdminSubTab('settings');
                  onChangeTab('admin');
                }}
                className="hidden sm:inline-flex min-h-[38px] px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/20 text-xs font-semibold text-white items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>Edit Beranda</span>
              </button>
            )}
          </div>
        </div>

        {/* 4-Column KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5">
            <div className="text-xs font-medium text-slate-500">Pemain Aktif</div>
            <div className="font-mono font-bold text-2xl sm:text-3xl text-slate-900 tabular-nums mt-1">
              {players.filter((p) => p.status === 'aktif').length}
            </div>
            <div className="text-xs text-slate-400 mt-1">Total {players.length} terdaftar</div>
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

        {/* Single-Screen Squad & FUT Inspector */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Roster Selector List */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h2 className="font-display font-bold text-base text-slate-900">Skuad Nedacis Futsal</h2>
                <p className="text-xs text-slate-500">Pilih pemain untuk analisis performa</p>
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
              {players.map((p) => {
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
                        {p.position} · #{p.jerseyNumber} · {p.className} · Hadir {att.pct}%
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
              })}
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
                  <FutRadarChart stats={selectedPlayer.stats} position={selectedPlayer.position} />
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
    const futAttributes = getFutAttributesForPosition(activePosition);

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
                  const p = players.find((item) => item.id === e.target.value);
                  if (p) selectPlayerForEval(p);
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900"
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.position} · {p.className} · OVR {p.ovr})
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
                    ? 'Role GK aktif: 6 atribut FUT otomatis menggunakan DIV, HAN, KIC, REF, SPD, POS.'
                    : 'Posisi outfield menggunakan 6 atribut PAC, SHO, PAS, DRI, DEF, PHY.'}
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
              Mode Penjaga Gawang (GK): seluruh penilaian menyesuaikan atribut khusus kiper — Diving (DIV), Handling (HAN), Kicking (KIC), Reflexes (REF), Speed (SPD), dan Positioning (POS).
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
    const sessionRecords = activeSchedule
      ? attendance.filter((a) => a.scheduleId === activeSchedule.id)
      : [];
    const recordMap = new Map(sessionRecords.map((r) => [r.playerId, r]));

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
                {activeSchedule.status === 'berlangsung' && activeSchedule.activeSessionToken ? (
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
                      onClick={() => handleCloseSession(activeSchedule.id)}
                      className="mt-4 w-full min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold flex items-center justify-center gap-2"
                    >
                      <Square className="w-4 h-4" />
                      <span>Tutup Sesi & Rekap Otomatis</span>
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleActivateSession(activeSchedule.id)}
                    className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                  >
                    <Play className="w-4 h-4" />
                    <span>Aktifkan Sesi & Munculkan Barcode</span>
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
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">
                  Daftar Hadir Real-Time
                </h3>
                <p className="text-xs text-slate-500">
                  {activeSchedule ? `${activeSchedule.title} · ${activeSchedule.date}` : 'Pilih jadwal'}
                </p>
              </div>
              <div className="font-mono text-xs font-bold text-emerald-700 tabular-nums">
                Hadir: {sessionRecords.filter((r) => r.status === 'hadir').length}/{players.length}
              </div>
            </div>

            <div className="divide-y divide-slate-100 max-h-[520px] overflow-y-auto">
              {players.map((p) => {
                const rec = recordMap.get(p.id);
                return (
                  <div key={p.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <div className="font-semibold text-sm text-slate-900">{p.name}</div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums">
                        {p.nisn} · {p.className} ·{' '}
                        {rec
                          ? rec.method === 'barcode_siswa'
                            ? 'Scan Mandiri'
                            : rec.method === 'barcode_pelatih'
                              ? 'Scan Pelatih'
                              : 'Manual'
                          : 'Belum Dicatat'}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {(['hadir', 'izin', 'sakit', 'alpa'] as AttendanceStatus[]).map((st) => {
                        const active = rec?.status === st;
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
                            onClick={() => handleMarkAttendance(p.id, st)}
                            className={`min-h-[36px] px-2.5 py-1 rounded-lg border text-xs font-semibold capitalize transition-colors ${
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
              })}
            </div>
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
                onClick={() => exportAttendanceToSpreadsheet(players, schedules, attendance, 'csv')}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <FileSpreadsheet className="w-4 h-4" />
                <span>Ekspor CSV</span>
              </button>
              <button
                type="button"
                onClick={() => exportAttendanceToSpreadsheet(players, schedules, attendance, 'xlsx')}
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
                  <th className="px-5 py-3 font-semibold">Kelas</th>
                  <th className="px-5 py-3 font-semibold text-right">Hadir</th>
                  <th className="px-5 py-3 font-semibold text-right">Persentase</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {players.map((p) => {
                  const att = getPlayerAttendancePct(p.id);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs text-slate-600 tabular-nums">{p.nisn}</td>
                      <td className="px-5 py-3 font-medium text-slate-900">{p.name}</td>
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
    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Schedules Column */}
        <div className="lg:col-span-7 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display font-bold text-xl text-slate-900">Kelola Jadwal Latihan</h2>
            <button
              type="button"
              onClick={() => {
                setEditingScheduleId(null);
                setSchTitle('');
                setSchNotes('');
                setShowScheduleForm(!showScheduleForm);
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>Tambah Jadwal</span>
            </button>
          </div>

          {showScheduleForm && (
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
                  placeholder="Judul kegiatan"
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
                <input
                  type="date"
                  required
                  value={schDate}
                  onChange={(e) => setSchDate(e.target.value)}
                  className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono"
                />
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

          {schedules.map((s) => (
            <div key={s.id} className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 font-mono">
                    {s.date} · {s.startTime}–{s.endTime} · {s.status.toUpperCase()}
                  </div>
                  <h3 className="font-display font-bold text-base text-slate-900 mt-0.5">{s.title}</h3>
                  <div className="text-xs text-slate-600 mt-1">{s.location}</div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    title="Kirim Pengingat Dini"
                    onClick={async () => {
                      await apiRequest(`/api/schedules/${s.id}/remind`, { method: 'POST', token });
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
                      await apiRequest(`/api/schedules/${s.id}`, { method: 'DELETE', token });
                      onFeedback('Jadwal dihapus.');
                    }}
                    className="p-2 rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-600"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
              {s.notes && <p className="text-xs text-slate-600 bg-slate-50 p-2.5 rounded-lg">{s.notes}</p>}
            </div>
          ))}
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
                    await apiRequest(`/api/announcements/${a.id}`, { method: 'DELETE', token });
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
  if (tab === 'report') {
    return (
      <div className="space-y-6">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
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
              onClick={() => downloadCollectiveReportPdf(reportSemester, players, reports, clubSettings)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              <span>Rekap Kolektif (PDF)</span>
            </button>
          </div>
        </div>

        <div className="space-y-3">
          {players.map((p) => {
            const rep = reports.find((r) => r.semester === reportSemester && r.playerId === p.id);
            const att = getPlayerAttendancePct(p.id, reportSemester);
            const isEditing = editingReportPlayerId === p.id;

            return (
              <div key={p.id} className="bg-white border border-slate-200 rounded-2xl p-5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="font-display font-bold text-base text-slate-900">{p.name}</h3>
                      <span className="font-mono text-xs text-slate-500">
                        {p.nisn} · {p.className}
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
                        onClick={() => downloadPlayerReportPdf(p, rep, clubSettings)}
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
                          onChange={(e) => setRepPredicate(e.target.value as GradePredicate)}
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
                              `Peserta didik aktif mengikuti ekstrakurikuler Futsal ${clubSettings.schoolName} dengan kehadiran ${att.pct}% (${att.present} dari ${att.total} sesi). Menguasai teknik dasar ${p.position} dengan baik serta meraih skor evaluasi performa FUT ${p.ovr}.`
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
          })}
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
            Akun & Kode Pelatih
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
                    src={settingsForm.logoUrl}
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
                onClick={() => downloadImportTemplate('xlsx')}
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
                onClick={() => exportPlayersToSpreadsheet(players, 'csv')}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Ekspor CSV
              </button>
              <button
                type="button"
                onClick={() => exportPlayersToSpreadsheet(players, 'xlsx')}
                className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
              >
                Ekspor Excel
              </button>
              <button
                type="button"
                onClick={() => {
                  setEditingPlayer(null);
                  setPNisn('');
                  setPName('');
                  setPClass('VIII-A');
                  setPPos('FLK');
                  setPJersey(10);
                  setPAvatar('');
                  setShowAddPlayer(!showAddPlayer);
                }}
                className="min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <UserPlus className="w-4 h-4" />
                <span>Tambah Pemain</span>
              </button>
            </div>
          </div>

          {/* Import Preview Box */}
          {importPreview && (
            <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-3">
              <div className="flex items-center justify-between">
                <div className="text-sm font-bold text-emerald-950">
                  Pratinjau Impor ({importPreview.length} baris pemain ditemukan)
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setImportPreview(null)}
                    className="px-3 py-1.5 rounded-lg border border-emerald-300 bg-white text-xs font-semibold"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={importing}
                    onClick={handleConfirmImport}
                    className="px-4 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold"
                  >
                    {importing ? 'Mengimpor...' : 'Simpan Semua ke Database'}
                  </button>
                </div>
              </div>
              <div className="max-h-44 overflow-y-auto bg-white rounded-xl border border-emerald-200">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2">NISN</th>
                      <th className="px-3 py-2">Nama</th>
                      <th className="px-3 py-2">Kelas</th>
                      <th className="px-3 py-2">Posisi</th>
                      <th className="px-3 py-2">No</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {importPreview.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-3 py-1.5 font-mono">{row.nisn}</td>
                        <td className="px-3 py-1.5 font-medium">{row.name}</td>
                        <td className="px-3 py-1.5">{row.className}</td>
                        <td className="px-3 py-1.5">{row.position}</td>
                        <td className="px-3 py-1.5 font-mono">#{row.jerseyNumber}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Add / Edit Single Player Form */}
          {(showAddPlayer || editingPlayer) && (
            <form onSubmit={handleSavePlayer} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="font-display font-bold text-sm text-slate-900">
                {editingPlayer ? `Edit Pemain: ${editingPlayer.name}` : 'Tambah Pemain Baru'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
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
                    onChange={(e) => setPPos(e.target.value as FutsalPosition)}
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
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowAddPlayer(false);
                    setEditingPlayer(null);
                    setPAvatar('');
                  }}
                  className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-semibold"
                >
                  Simpan Pemain
                </button>
              </div>
            </form>
          )}

          {/* Players Data Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-y border-slate-200">
                <tr>
                  <th className="px-4 py-3 font-semibold">NISN</th>
                  <th className="px-4 py-3 font-semibold">Pemain</th>
                  <th className="px-4 py-3 font-semibold">Kelas</th>
                  <th className="px-4 py-3 font-semibold">Posisi</th>
                  <th className="px-4 py-3 font-semibold text-right">OVR</th>
                  <th className="px-4 py-3 font-semibold text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {players.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">{p.nisn}</td>
                    <td className="px-4 py-3 font-semibold text-slate-900">
                      <div className="flex items-center gap-2.5">
                        <img
                          src={p.avatarUrl}
                          alt={p.name}
                          referrerPolicy="no-referrer"
                          className="w-9 h-9 rounded-lg object-cover object-top border border-slate-200 bg-slate-100 shrink-0"
                        />
                        <div>
                          {p.name} <span className="text-xs font-mono text-slate-400">#{p.jerseyNumber}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{p.className}</td>
                    <td className="px-4 py-3 font-mono text-xs font-bold text-slate-700">{p.position}</td>
                    <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 tabular-nums">{p.ovr}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPlayer(p);
                            setPNisn(p.nisn);
                            setPName(p.name);
                            setPClass(p.className);
                            setPPos(p.position);
                            setPJersey(p.jerseyNumber);
                            setPAvatar(p.avatarUrl);
                          }}
                          className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-600"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/players/${p.id}`, { method: 'DELETE', token });
                            onFeedback(`${p.name} dihapus dari daftar.`);
                          }}
                          className="p-1.5 rounded-lg hover:bg-rose-50 text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        )}

        {/* Coach Account & Access Code Management */}
        {adminSubTab === 'coaches' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="font-display font-bold text-xl text-slate-900 flex items-center gap-2">
              <KeyRound className="w-5 h-5 text-amber-600" />
              <span>Manajemen Akun & Kode Akses Pelatih</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Buat kode login unik untuk setiap pelatih agar dapat mengakses fitur absensi, evaluasi FUT, dan raport
            </p>
          </div>

          <form onSubmit={handleCreateCoach} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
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
              placeholder="Jabatan (Pelatih Kepala)"
              className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
            />
            <div className="flex gap-1.5">
              <input
                type="text"
                required
                value={coachCode}
                onChange={(e) => setCoachCode(e.target.value)}
                placeholder="Buat Kode Pelatih"
                className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
              />
              <button
                type="button"
                title="Buat Kode Acak"
                onClick={() => {
                  const rnd = Math.random().toString(36).slice(2, 6).toUpperCase();
                  setCoachCode(`PLT-${rnd}`);
                }}
                className="px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700"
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

          <div className="divide-y divide-slate-100 border-t border-slate-200">
            {coaches.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                Belum ada akun pelatih. Buat kode akses pelatih di atas agar pelatih bisa login.
              </p>
            ) : (
              coaches.map((c) => (
                <div key={c.id} className="py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold text-sm text-slate-900">{c.name}</div>
                    <div className="text-xs text-slate-500">
                      {c.title} · Petunjuk Kode: <span className="font-mono">{c.codeHint}</span> ·{' '}
                      <span className={c.active ? 'text-emerald-700 font-semibold' : 'text-rose-600 font-semibold'}>
                        {c.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/coaches/${c.id}`, {
                          method: 'PATCH',
                          token,
                          body: { active: !c.active },
                        });
                        onFeedback(`Status pelatih ${c.name} diperbarui.`);
                      }}
                      className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {c.active ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/coaches/${c.id}`, { method: 'DELETE', token });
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
        )}
      </div>
    );
  }

  return null;
};
