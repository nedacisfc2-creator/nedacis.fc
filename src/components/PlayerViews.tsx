import React, { useMemo, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  FileDown,
  Film,
  Images,
  MapPin,
  Megaphone,
  Pencil,
  Play,
  QrCode,
  RefreshCw,
  Save,
  TrendingUp,
  Trophy,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  Announcement,
  AttendanceRecord,
  ClubSettings,
  Coach,
  FutsalPosition,
  GalleryItem,
  MatchAnalysis,
  Player,
  SelectedPlayerEntry,
  SelectionSquadGroup,
  SemesterReport,
  SkillEvaluation,
  TeamSelection,
  TrainingSchedule,
} from '../types';
import { FutCard } from './FutCard';
import { AttendanceAnalyticsCard, FutRadarChart, OvrTrendChart } from './PerformanceCharts';
import { QrCameraScanner, QrDisplay } from './QrComponents';
import { CoachBiodataView, GalleryView } from './ShowcaseViews';
import { MatchAnalysisPlayerDetail } from './MatchAnalysisView';
import { downloadPlayerReportPdf, positionLabel } from '../lib/exportUtils';
import { getFutAttributesForPosition } from '../lib/futAttributes';
import {
  scanSessionAttendance,
  updateOwnPlayerAvatar,
  updateOwnPlayerBiodata,
  updateOwnPlayerPosition,
} from '../lib/firestoreStore';
import { calculateFutOvr } from '../lib/futAttributes';
import { compressImageFileToDataUrl } from '../lib/imageUtils';
import { isPlayerTargetedBySchedule, scheduleTargetLabel } from '../lib/coachOrder';

export type PlayerTab = 'home' | 'attendance' | 'schedule' | 'tactics' | 'report' | 'gallery' | 'coaches';

interface PlayerViewsProps {
  tab: PlayerTab;
  onChangeTab: (t: PlayerTab) => void;
  player: Player;
  allPlayers: Player[];
  coaches: Coach[];
  gallery: GalleryItem[];
  schedules: TrainingSchedule[];
  teamSelections: TeamSelection[];
  matchAnalyses: MatchAnalysis[];
  attendance: AttendanceRecord[];
  evaluations: SkillEvaluation[];
  announcements: Announcement[];
  reports: SemesterReport[];
  currentSemester: string;
  clubSettings: ClubSettings;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const SELECTION_GROUP_LABELS: Record<SelectionSquadGroup, string> = {
  inti: 'Skuad Inti (Lineup Utama)',
  cadangan: 'Pemain Cadangan (Rotasi)',
  standby: 'Daftar Tunggu / Standby',
};

export const PlayerViews: React.FC<PlayerViewsProps> = ({
  tab,
  onChangeTab,
  player,
  allPlayers,
  coaches,
  gallery,
  schedules,
  teamSelections,
  matchAnalyses,
  attendance,
  evaluations,
  announcements,
  reports,
  currentSemester,
  clubSettings,
  onFeedback,
}) => {
  const [scanSubmitting, setScanSubmitting] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingPosition, setSavingPosition] = useState(false);
  const [editingBio, setEditingBio] = useState(false);
  const [bioName, setBioName] = useState(player.name);
  const [bioClass, setBioClass] = useState(player.className);
  const [bioJersey, setBioJersey] = useState(String(player.jerseyNumber));
  const [savingBio, setSavingBio] = useState(false);
  const [selectedAnalysisId, setSelectedAnalysisId] = useState<string | null>(null);

  const playerEvals = useMemo(
    () => evaluations.filter((e) => e.playerId === player.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [evaluations, player.id]
  );

  const latestEval = playerEvals[0];
  const latestDelta = latestEval ? latestEval.newOvr - latestEval.previousOvr : 0;

  const squadCompare = useMemo(() => {
    const pool =
      player.position === 'GK'
        ? allPlayers.filter((p) => p.position === 'GK')
        : allPlayers.filter((p) => p.position !== 'GK');
    if (pool.length <= 1) return { stats: undefined, label: '' };
    const sum = pool.reduce(
      (acc, p) => ({
        pac: acc.pac + p.stats.pac,
        sho: acc.sho + p.stats.sho,
        pas: acc.pas + p.stats.pas,
        dri: acc.dri + p.stats.dri,
        def: acc.def + p.stats.def,
        phy: acc.phy + p.stats.phy,
      }),
      { pac: 0, sho: 0, pas: 0, dri: 0, def: 0, phy: 0 }
    );
    const n = pool.length;
    return {
      label: player.position === 'GK' ? 'Rata-rata Kiper' : 'Rata-rata Tim',
      stats: {
        pac: Math.round(sum.pac / n),
        sho: Math.round(sum.sho / n),
        pas: Math.round(sum.pas / n),
        dri: Math.round(sum.dri / n),
        def: Math.round(sum.def / n),
        phy: Math.round(sum.phy / n),
      },
    };
  }, [allPlayers, player.position]);

  const playerTargetedSchedules = useMemo(
    () => schedules.filter((s) => isPlayerTargetedBySchedule(player, s, teamSelections)),
    [schedules, player, teamSelections]
  );

  const playerVisibleBoardSchedules = useMemo(
    () =>
      schedules.filter(
        (s) => s.targetGroup !== 'seleksi' || isPlayerTargetedBySchedule(player, s, teamSelections)
      ),
    [schedules, player, teamSelections]
  );

  const activeSession = playerTargetedSchedules.find(
    (s) => s.status === 'berlangsung' && Boolean(s.activeSessionToken)
  );
  const myActiveAttendance = activeSession
    ? attendance.find((a) => a.scheduleId === activeSession.id && a.playerId === player.id)
    : undefined;

  const myReport = reports.find((r) => r.playerId === player.id && r.semester === currentSemester && r.status === 'final');

  const mySelections = useMemo(() => {
    return teamSelections
      .map((sel) => {
        const entry = sel.entries.find((e) => e.playerId === player.id);
        return entry ? { selection: sel, entry } : null;
      })
      .filter((item): item is { selection: TeamSelection; entry: SelectedPlayerEntry } => Boolean(item));
  }, [teamSelections, player.id]);

  const renderSelectionNoticeCard = () => {
    if (mySelections.length === 0) return null;
    return (
      <section className="bg-white border border-emerald-300 rounded-2xl overflow-hidden">
        <div className="bg-emerald-900 text-white px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <Trophy className="w-5 h-5 text-amber-300 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display font-bold text-sm sm:text-base truncate">
                Keterangan Terpilih Tim Seleksi
              </h2>
              <p className="text-[11px] text-emerald-100">
                Anda masuk dalam daftar pemain pilihan pelatih/admin untuk agenda berikut
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
            {mySelections.length} Agenda
          </span>
        </div>

        <div className="divide-y divide-slate-200">
          {mySelections.map(({ selection, entry }) => {
            const eventKindLabel =
              selection.eventType === 'turnamen'
                ? 'Turnamen'
                : selection.eventType === 'pertandingan'
                  ? 'Pertandingan Resmi'
                  : 'Uji Coba';
            const groupText = SELECTION_GROUP_LABELS[entry.group] || 'Pemain Cadangan';
            return (
              <div key={selection.id} className="p-4 sm:px-5 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold uppercase tracking-wider">
                      <span className={selection.status === 'final' ? 'text-emerald-700' : 'text-amber-700'}>
                        {selection.status === 'final' ? 'SKUAD RESMI (FINAL)' : 'KANDIDAT SELEKSI (DRAFT)'}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">{eventKindLabel}</span>
                      <span className="text-slate-300">·</span>
                      <span className="text-slate-600">{scheduleTargetLabel(selection.targetGroup)}</span>
                    </div>
                    <h3 className="font-display font-bold text-base text-slate-900 mt-0.5">
                      {selection.title}
                    </h3>
                  </div>

                  <div className="shrink-0 text-left sm:text-right">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Kelompok Skuad Anda
                    </div>
                    <div
                      className={`font-display font-bold text-sm ${
                        entry.group === 'inti'
                          ? 'text-emerald-700'
                          : entry.group === 'cadangan'
                            ? 'text-slate-900'
                            : 'text-slate-600'
                      }`}
                    >
                      {groupText}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                  <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    {selection.eventDate || '-'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" />
                    {selection.location || '-'}
                  </span>
                  <span>Ditetapkan oleh: {selection.createdBy}</span>
                </div>

                {(entry.roleNote || selection.notes) && (
                  <div className="pt-2 border-t border-slate-100 text-xs text-slate-700 space-y-1">
                    {entry.roleNote && (
                      <div>
                        <span className="font-semibold text-slate-900">Peran / Tugas:</span> {entry.roleNote}
                      </div>
                    )}
                    {selection.notes && (
                      <div>
                        <span className="font-semibold text-slate-900">Catatan Pelatih:</span> {selection.notes}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const handleScanSession = async (rawCode: string) => {
    if (scanSubmitting) return;
    setScanSubmitting(true);
    try {
      const res = await scanSessionAttendance(rawCode, player);
      onFeedback(`Absensi tercatat HADIR untuk "${res.schedule.title}".`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal memproses barcode absensi.', true);
    } finally {
      setScanSubmitting(false);
    }
  };

  const isCustomPhoto =
    Boolean(player.avatarUrl) &&
    !player.avatarUrl.startsWith('/src/assets/images/player_avatar_');

  const handleOwnPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setUploadingPhoto(true);
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxDimension: 420, maxBytes: 280000 });
      await updateOwnPlayerAvatar(player.id, dataUrl);
      onFeedback('Foto profil berhasil diperbarui di Kartu FUT.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengunggah foto profil.', true);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleResetOwnPhoto = async () => {
    if (uploadingPhoto) return;
    setUploadingPhoto(true);
    try {
      const defaultAvatar =
        player.position === 'GK'
          ? '/src/assets/images/player_avatar_keeper_1796372632249.jpg'
          : '/src/assets/images/player_avatar_striker_1796372632093.jpg';
      await updateOwnPlayerAvatar(player.id, defaultAvatar);
      onFeedback('Foto profil dikembalikan ke avatar default.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mereset foto profil.', true);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleOwnPositionChange = async (nextPos: FutsalPosition) => {
    if (savingPosition || nextPos === player.position) return;
    setSavingPosition(true);
    try {
      await updateOwnPlayerPosition(player, nextPos);
      const nextOvr = calculateFutOvr(nextPos, player.stats);
      onFeedback(
        nextPos === 'GK'
          ? `Posisi diubah ke GK (Kiper) · Atribut otomatis menyesuaikan Penjaga Gawang (OVR ${nextOvr}).`
          : `Posisi bermain diubah ke ${nextPos} dan disinkronkan ke semua tampilan.`
      );
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengubah posisi pemain.', true);
    } finally {
      setSavingPosition(false);
    }
  };

  const openBioEditor = () => {
    setBioName(player.name);
    setBioClass(player.className);
    setBioJersey(String(player.jerseyNumber));
    setEditingBio(true);
  };

  const handleSaveBiodata = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingBio) return;
    const jersey = Number(bioJersey);
    if (!bioName.trim()) {
      onFeedback('Nama lengkap tidak boleh kosong.', true);
      return;
    }
    if (!bioClass.trim()) {
      onFeedback('Kelas tidak boleh kosong.', true);
      return;
    }
    if (!Number.isFinite(jersey) || jersey < 1 || jersey > 99) {
      onFeedback('Nomor punggung harus antara 1 sampai 99.', true);
      return;
    }
    setSavingBio(true);
    try {
      await updateOwnPlayerBiodata(player.id, {
        name: bioName,
        className: bioClass,
        jerseyNumber: jersey,
      });
      setEditingBio(false);
      onFeedback('Biodata pemain berhasil diperbarui dan disinkronkan.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan biodata pemain.', true);
    } finally {
      setSavingBio(false);
    }
  };

  if (tab === 'home') {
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
                <p className="text-xs sm:text-sm text-slate-200 truncate">
                  {clubSettings.schoolName} · {allPlayers.length} Pemain Terdaftar
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {matchAnalyses.length > 0 && (
                <button
                  type="button"
                  onClick={() => onChangeTab('tactics')}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors"
                >
                  <Film className="w-3.5 h-3.5" />
                  <span>Video Taktik ({matchAnalyses.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onChangeTab('gallery')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-colors"
              >
                <Images className="w-3.5 h-3.5" />
                <span>Galeri</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeTab('coaches')}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/25 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <UserCheck className="w-3.5 h-3.5 text-amber-300" />
                <span>Biodata Pelatih</span>
              </button>
            </div>
          </div>
        </div>

        {/* Live Active Session Banner */}
        {activeSession && (
          <div className="rounded-2xl bg-slate-900 text-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-emerald-500/40">
            <div>
              <div className="text-xs font-semibold tracking-wider text-emerald-400">
                SESI LATIHAN SEDANG BERLANGSUNG
              </div>
              <h2 className="font-display font-bold text-lg sm:text-xl mt-0.5">{activeSession.title}</h2>
              <p className="text-xs text-slate-300 mt-1">
                {activeSession.location} · {activeSession.startTime}–{activeSession.endTime} WIB
              </p>
            </div>
            {myActiveAttendance?.status === 'hadir' ? (
              <div className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300 text-sm font-semibold whitespace-nowrap shrink-0">
                <CheckCircle2 className="w-4 h-4" />
                <span>Sudah Absen Hadir</span>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => onChangeTab('attendance')}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <QrCode className="w-4 h-4" />
                <span>Scan Barcode Absensi</span>
              </button>
            )}
          </div>
        )}

        {/* Team Selection Notice Card */}
        {renderSelectionNoticeCard()}

        {/* Unified Single-Screen Performance & FUT Card Dashboard */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* FUT Card Column */}
          <div className="lg:col-span-4 flex flex-col items-center bg-slate-900 rounded-3xl p-6 text-white border border-slate-800">
            <div className="w-full flex items-center justify-between mb-4">
              <div>
                <h2 className="font-display font-bold text-base">Kartu FUT Pemain</h2>
                <p className="text-xs text-slate-400">Ketuk ikon QR untuk absensi cepat</p>
              </div>
              <span className="font-mono text-xs text-amber-300 tabular-nums">NISN {player.nisn}</span>
            </div>

            <FutCard player={player} clubSettings={clubSettings} deltaOvr={latestDelta} showQrFlip />

            <div className="w-full flex items-center justify-center gap-2 mt-4">
              <label
                className={`min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  uploadingPhoto ? 'opacity-60 pointer-events-none' : ''
                }`}
              >
                <Camera className="w-3.5 h-3.5" />
                <span>{uploadingPhoto ? 'Menyimpan Foto...' : 'Edit Foto Pemain'}</span>
                <input
                  type="file"
                  accept="image/*"
                  disabled={uploadingPhoto}
                  onChange={handleOwnPhotoUpload}
                  className="hidden"
                />
              </label>
              {isCustomPhoto && (
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={handleResetOwnPhoto}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>

            <div className="w-full mt-3 pt-3 border-t border-slate-800/80">
              <label htmlFor="player-own-pos" className="block text-[11px] font-semibold text-slate-400 mb-1.5">
                Posisi Bermain (Sinkron ke Semua)
              </label>
              <select
                id="player-own-pos"
                disabled={savingPosition}
                value={player.position}
                onChange={(e) => handleOwnPositionChange(e.target.value as FutsalPosition)}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-xs font-semibold text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="GK">GK — Penjaga Gawang (Kiper)</option>
                <option value="ANC">ANC — Anchor (Bertahan)</option>
                <option value="FLK">FLK — Flank (Sayap)</option>
                <option value="PIV">PIV — Pivot (Penyerang)</option>
              </select>
              {player.position === 'GK' && (
                <p className="text-[10px] text-amber-300 mt-1.5">
                  Mode Kiper aktif: atribut FUT menampilkan{' '}
                  {getFutAttributesForPosition('GK', clubSettings)
                    .map((a) => a.code)
                    .join(', ')}
                  .
                </p>
              )}
            </div>

            {/* Edit Biodata Pemain (Kelas, Nomor Punggung, Nama) */}
            <div className="w-full mt-3 pt-3 border-t border-slate-800/80 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-semibold text-slate-400">Biodata Pemain</div>
                  <div className="text-xs font-medium text-slate-200 mt-0.5">
                    {player.gender} · Kelas <strong className="text-white">{player.className}</strong> · No.{' '}
                    <strong className="font-mono text-amber-300">#{player.jerseyNumber}</strong>
                  </div>
                </div>
                {!editingBio && (
                  <button
                    type="button"
                    onClick={openBioEditor}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-xs font-semibold text-white inline-flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Pencil className="w-3 h-3 text-amber-300" />
                    <span>Edit Biodata</span>
                  </button>
                )}
              </div>

              {editingBio && (
                <form
                  onSubmit={handleSaveBiodata}
                  className="p-3 rounded-xl bg-slate-800/90 border border-slate-700 space-y-2.5"
                >
                  <div>
                    <label htmlFor="player-bio-name" className="block text-[11px] font-medium text-slate-300 mb-1">
                      Nama Lengkap
                    </label>
                    <input
                      id="player-bio-name"
                      type="text"
                      required
                      maxLength={100}
                      value={bioName}
                      onChange={(e) => setBioName(e.target.value)}
                      placeholder="Nama lengkap siswa"
                      className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label htmlFor="player-bio-class" className="block text-[11px] font-medium text-slate-300 mb-1">
                        Kelas
                      </label>
                      <input
                        id="player-bio-class"
                        type="text"
                        required
                        maxLength={40}
                        value={bioClass}
                        onChange={(e) => setBioClass(e.target.value)}
                        placeholder="Mis. VIII-A"
                        className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="player-bio-jersey" className="block text-[11px] font-medium text-slate-300 mb-1">
                        No. Punggung
                      </label>
                      <input
                        id="player-bio-jersey"
                        type="number"
                        required
                        min={1}
                        max={99}
                        value={bioJersey}
                        onChange={(e) => setBioJersey(e.target.value)}
                        className="w-full min-h-[36px] px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-xs font-mono text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={savingBio}
                      onClick={() => setEditingBio(false)}
                      className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-600 text-xs font-semibold text-slate-300 hover:bg-slate-700 inline-flex items-center gap-1"
                    >
                      <X className="w-3 h-3" />
                      <span>Batal</span>
                    </button>
                    <button
                      type="submit"
                      disabled={savingBio}
                      className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-xs font-semibold text-white inline-flex items-center gap-1"
                    >
                      <Save className="w-3 h-3" />
                      <span>{savingBio ? 'Menyimpan...' : 'Simpan'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>

            <div className="w-full grid grid-cols-3 gap-2 mt-4 pt-4 border-t border-slate-800 text-center">
              <div>
                <div className="font-mono font-bold text-xl text-white tabular-nums">{player.goals}</div>
                <div className="text-[11px] text-slate-400">Gol</div>
              </div>
              <div>
                <div className="font-mono font-bold text-xl text-white tabular-nums">{player.assists}</div>
                <div className="text-[11px] text-slate-400">Assist</div>
              </div>
              <div>
                <div className="font-mono font-bold text-xl text-amber-300 tabular-nums">{player.matchesPlayed}</div>
                <div className="text-[11px] text-slate-400">Main</div>
              </div>
            </div>
          </div>

          {/* Analytics & Radar Column */}
          <div className="lg:col-span-8 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Radar Skill Profile */}
              <div className="bg-white border border-slate-200 rounded-2xl p-5">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <h3 className="font-display font-bold text-slate-900 text-base">
                      {player.position === 'GK' ? 'Profil Skill Penjaga Gawang' : 'Profil Skill Futsal'}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {squadCompare.stats ? `Perbandingan dengan ${squadCompare.label.toLowerCase()}` : `Atribut ${player.position} aktif`}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-bold text-emerald-700 tabular-nums">
                    OVR {player.ovr}
                  </span>
                </div>
                <FutRadarChart
                  stats={player.stats}
                  position={player.position}
                  clubSettings={clubSettings}
                  compareStats={squadCompare.stats}
                  compareLabel={squadCompare.label}
                />
              </div>

              {/* Semester Attendance Ring */}
              <AttendanceAnalyticsCard
                playerId={player.id}
                schedules={playerTargetedSchedules}
                attendance={attendance}
                semester={currentSemester}
              />
            </div>

            {/* OVR Progression Chart */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-display font-bold text-slate-900 text-base flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-600" />
                    <span>Grafik Perkembangan Rating FUT</span>
                  </h3>
                  <p className="text-xs text-slate-500">Pembaruan real-time setelah latihan, sparring, dan tes berkala</p>
                </div>
              </div>
              <OvrTrendChart evaluations={playerEvals} currentOvr={player.ovr} />
            </div>

            {/* Recent Coach Evaluations */}
            <div className="bg-white border border-slate-200 rounded-2xl p-5">
              <h3 className="font-display font-bold text-slate-900 text-base mb-3">
                Catatan Evaluasi Pelatih Terbaru
              </h3>
              {playerEvals.length === 0 ? (
                <p className="text-sm text-slate-500">Belum ada riwayat evaluasi khusus pada semester ini.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {playerEvals.slice(0, 3).map((ev) => {
                    const diff = ev.newOvr - ev.previousOvr;
                    return (
                      <div key={ev.id} className="py-3 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">{ev.matchTitle}</div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {ev.evaluatorName} · {new Date(ev.createdAt).toLocaleDateString('id-ID')}
                          </div>
                          {ev.notes && <p className="text-xs text-slate-700 mt-1">{ev.notes}</p>}
                        </div>
                        <div className="font-mono text-sm font-bold tabular-nums shrink-0 text-slate-900">
                          {ev.previousOvr} → {ev.newOvr}{' '}
                          <span className={diff >= 0 ? 'text-emerald-600' : 'text-rose-600'}>
                            ({diff >= 0 ? `+${diff}` : diff})
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (tab === 'attendance') {
    const relevantSchedules = playerTargetedSchedules.filter((s) => s.status !== 'dibatalkan');
    const myAttMap = new Map(attendance.filter((a) => a.playerId === player.id).map((a) => [a.scheduleId, a]));

    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Scan Session Barcode Box */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-2xl p-5 sm:p-6">
            <h2 className="font-display font-bold text-xl text-slate-900">Absensi Barcode Latihan</h2>
            <p className="text-sm text-slate-500 mt-1">
              Scan barcode yang ditampilkan pelatih saat sesi latihan aktif dimulai.
            </p>

            {activeSession ? (
              <div className="mt-4 space-y-4">
                <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
                  <div className="text-xs font-semibold text-emerald-800">SESI AKTIF SAAT INI</div>
                  <div className="font-display font-bold text-base text-slate-900 mt-0.5">{activeSession.title}</div>
                  <div className="text-xs text-slate-600 mt-0.5">
                    {activeSession.location} · {activeSession.startTime}–{activeSession.endTime} WIB
                  </div>
                </div>

                {myActiveAttendance?.status === 'hadir' ? (
                  <div className="p-5 rounded-2xl bg-emerald-600 text-white flex items-center gap-3">
                    <CheckCircle2 className="w-6 h-6 shrink-0" />
                    <div>
                      <div className="font-semibold">Kehadiran Anda Sudah Tercatat</div>
                      <div className="text-xs text-emerald-100 mt-0.5">
                        Metode: {myActiveAttendance.method === 'barcode_siswa' ? 'Scan Barcode Mandiri' : 'Dicatat Pelatih'} ·{' '}
                        {new Date(myActiveAttendance.recordedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} WIB
                      </div>
                    </div>
                  </div>
                ) : (
                  <QrCameraScanner
                    onScan={handleScanSession}
                    placeholder="Atau ketik kode sesi dari pelatih (mis. NDC-A1B2C3)"
                    submitLabel="Catat Hadir"
                  />
                )}
              </div>
            ) : (
              <div className="mt-5 p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center">
                <QrCode className="w-10 h-10 text-slate-400 mx-auto mb-2" />
                <p className="font-semibold text-slate-800 text-sm">Belum Ada Sesi Latihan yang Diaktifkan</p>
                <p className="text-xs text-slate-500 mt-1">
                  Barcode absensi akan tersedia otomatis ketika pelatih mengaktifkan sesi latihan.
                </p>
              </div>
            )}
          </div>

          {/* Personal QR ID Card for Coach Scan */}
          <div className="lg:col-span-5 bg-slate-900 text-white rounded-2xl p-6 flex flex-col items-center justify-center text-center">
            <h3 className="font-display font-bold text-base">QR Identitas Pemain</h3>
            <p className="text-xs text-slate-400 mt-1 mb-4">
              Alternatif: tunjukkan kode QR ini agar pelatih dapat memindai kehadiran Anda
            </p>
            <div className="bg-white p-3 rounded-2xl">
              <QrDisplay value={JSON.stringify({ nisn: player.nisn, id: player.id })} size={170} />
            </div>
            <div className="mt-4 font-mono text-sm font-bold text-amber-300 tabular-nums">
              {player.name} · {player.nisn}
            </div>
          </div>
        </div>

        {/* Semester Attendance Analytics + Table */}
        <AttendanceAnalyticsCard
          playerId={player.id}
          schedules={playerTargetedSchedules}
          attendance={attendance}
          semester={currentSemester}
        />

        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200">
            <h3 className="font-display font-bold text-slate-900 text-base">Riwayat Kehadiran Per Sesi</h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="px-5 py-3 font-semibold">Tanggal</th>
                  <th className="px-5 py-3 font-semibold">Kegiatan</th>
                  <th className="px-5 py-3 font-semibold">Lokasi</th>
                  <th className="px-5 py-3 font-semibold">Status</th>
                  <th className="px-5 py-3 font-semibold">Metode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {relevantSchedules.map((s) => {
                  const rec = myAttMap.get(s.id);
                  const statusLabel = rec ? rec.status.toUpperCase() : s.status === 'terjadwal' ? 'TERJADWAL' : 'BELUM TERCATAT';
                  const statusColor =
                    rec?.status === 'hadir'
                      ? 'text-emerald-700'
                      : rec?.status === 'izin'
                        ? 'text-amber-700'
                        : rec?.status === 'sakit'
                          ? 'text-sky-700'
                          : rec?.status === 'alpa'
                            ? 'text-rose-700'
                            : 'text-slate-500';
                  return (
                    <tr key={s.id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">{s.date}</td>
                      <td className="px-5 py-3 font-medium text-slate-900">{s.title}</td>
                      <td className="px-5 py-3 text-xs text-slate-500">{s.location}</td>
                      <td className={`px-5 py-3 font-mono font-bold text-xs ${statusColor}`}>{statusLabel}</td>
                      <td className="px-5 py-3 text-xs text-slate-500">
                        {rec ? (rec.method === 'barcode_siswa' ? 'Scan Siswa' : rec.method === 'barcode_pelatih' ? 'Scan Pelatih' : 'Manual') : '-'}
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

  if (tab === 'schedule') {
    return (
      <div className="space-y-6">
        {renderSelectionNoticeCard()}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-4">
          <h2 className="font-display font-bold text-xl text-slate-900">Jadwal Latihan & Pertandingan</h2>
          {playerVisibleBoardSchedules.map((s) => (
            <div key={s.id} className="bg-white border border-slate-200 rounded-2xl p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-slate-500 flex flex-wrap items-center gap-1.5">
                    <span>
                      {s.date} · {s.startTime}–{s.endTime} WIB ·{' '}
                    </span>
                    <span
                      className={`font-semibold ${
                        s.status === 'berlangsung'
                          ? 'text-emerald-600'
                          : s.status === 'diubah'
                            ? 'text-amber-600'
                            : s.status === 'dibatalkan'
                              ? 'text-rose-600'
                              : 'text-slate-700'
                      }`}
                    >
                      {s.status.toUpperCase()}
                    </span>
                    {s.targetGroup && s.targetGroup !== 'all' && (
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                          s.targetGroup === 'seleksi'
                            ? 'bg-emerald-100 border border-emerald-300 text-emerald-900'
                            : 'bg-amber-50 border border-amber-200 text-amber-900'
                        }`}
                      >
                        {scheduleTargetLabel(s.targetGroup, s.targetSelectionTitle)}
                      </span>
                    )}
                  </div>
                  <h3 className="font-display font-bold text-base text-slate-900 mt-1">{s.title}</h3>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  {s.location}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  {s.coachName}
                </span>
              </div>
              {s.notes && <p className="mt-2.5 text-xs text-slate-600 bg-slate-50 rounded-xl p-3">{s.notes}</p>}
            </div>
          ))}
        </div>

        <div className="lg:col-span-5 space-y-4">
          <h2 className="font-display font-bold text-xl text-slate-900 flex items-center gap-2">
            <Megaphone className="w-5 h-5 text-amber-600" />
            <span>Papan Pengumuman Tim</span>
          </h2>
          {announcements.map((a) => (
            <div key={a.id} className="bg-white border border-slate-200 rounded-2xl p-5">
              <div className="text-xs text-slate-500">
                {a.pinned ? 'Disematkan · ' : ''}
                {a.category.toUpperCase()} · {new Date(a.createdAt).toLocaleDateString('id-ID')}
              </div>
              <h3 className="font-display font-bold text-base text-slate-900 mt-1">{a.title}</h3>
              <p className="text-sm text-slate-600 mt-2 leading-relaxed whitespace-pre-line">{a.content}</p>
              <div className="text-xs text-slate-400 mt-3">Oleh {a.authorName}</div>
            </div>
          ))}
        </div>
        </div>
      </div>
    );
  }

  if (tab === 'tactics') {
    const selectedAnalysis =
      (selectedAnalysisId && matchAnalyses.find((a) => a.id === selectedAnalysisId)) ||
      matchAnalyses[0] ||
      null;

    return (
      <div className="space-y-5">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display font-bold text-xl text-slate-900">
              Video &amp; Evaluasi Taktik Pertandingan
            </h2>
            <p className="text-sm text-slate-500 mt-0.5">
              Putar ulang rekaman pertandingan yang dibagikan pelatih beserta poin strategi dan koreksi momen kunci.
            </p>
          </div>
          <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums shrink-0">
            {matchAnalyses.length} Video Tersedia
          </span>
        </div>

        {matchAnalyses.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
            <Film className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="font-display font-bold text-base text-slate-900">
              Belum Ada Video Analisis yang Dibagikan
            </h3>
            <p className="text-sm text-slate-500 mt-1.5 max-w-md mx-auto">
              Pelatih dapat merekam pertandingan dan membagikan video analisis beserta catatan taktik agar kamu bisa mempelajarinya di sini.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-4 space-y-2.5">
              {matchAnalyses.map((item) => {
                const isSelected = selectedAnalysis?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedAnalysisId(item.id)}
                    className={`w-full text-left p-4 rounded-2xl border transition-colors ${
                      isSelected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-900 hover:border-slate-300'
                    }`}
                  >
                    <div className={`text-[11px] font-mono tabular-nums ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                      {item.matchDate || '-'} · {scheduleTargetLabel(item.targetGroup)}
                    </div>
                    <div className="font-display font-bold text-sm mt-1 line-clamp-2">{item.matchTitle}</div>
                    <div className={`text-xs mt-1 inline-flex items-center gap-1.5 ${isSelected ? 'text-emerald-300' : 'text-emerald-700'}`}>
                      <Play className="w-3.5 h-3.5" />
                      <span>
                        {item.opponentName ? `vs ${item.opponentName} · ` : ''}
                        {item.keyMoments.length} momen
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-8">
              {selectedAnalysis && (
                <MatchAnalysisPlayerDetail
                  analysis={selectedAnalysis}
                  canManage={false}
                  onFeedback={onFeedback}
                />
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (tab === 'gallery') {
    return <GalleryView items={gallery} clubSettings={clubSettings} />;
  }

  if (tab === 'coaches') {
    return <CoachBiodataView coaches={coaches} clubSettings={clubSettings} />;
  }

  // tab === 'report'
  return (
    <div className="space-y-6">
      <div className="bg-white border border-slate-200 rounded-2xl p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-5 border-b border-slate-200">
          <div>
            <h2 className="font-display font-bold text-xl text-slate-900">Raport Ekstrakurikuler Futsal</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {clubSettings.schoolName} · Semester {currentSemester}
            </p>
          </div>
          {myReport && (
            <button
              type="button"
              onClick={() => downloadPlayerReportPdf(player, myReport, clubSettings, coaches)}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
            >
              <FileDown className="w-4 h-4" />
              <span>Unduh Laporan Nilai (PDF)</span>
            </button>
          )}
        </div>

        {myReport ? (
          <div className="pt-6 space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Predikat Raport</div>
                <div className="font-display font-extrabold text-xl text-emerald-700 mt-1">{myReport.predicate}</div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Kehadiran Semester</div>
                <div className="font-mono font-bold text-xl text-slate-900 tabular-nums mt-1">
                  {myReport.attendancePct}% ({myReport.presentCount}/{myReport.totalSessions})
                </div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Skor FUT Akhir</div>
                <div className="font-mono font-bold text-xl text-slate-900 tabular-nums mt-1">{myReport.ovrScore} OVR</div>
              </div>
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
                <div className="text-xs text-slate-500">Kategori, Posisi & Kelas</div>
                <div className="font-semibold text-sm text-slate-900 mt-1.5">
                  {player.gender} · {positionLabel(player.position)} · {player.className}
                </div>
              </div>
            </div>

            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200">
              <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                Deskripsi Penilaian Raport Pendidikan
              </div>
              <p className="text-sm text-slate-800 leading-relaxed">{myReport.description}</p>
              <div className="mt-4 pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>Dinilai oleh: {myReport.coachName}</span>
                <span>
                  Diterbitkan:{' '}
                  {myReport.publishedAt
                    ? new Date(myReport.publishedAt).toLocaleDateString('id-ID', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                      })
                    : '-'}
                </span>
              </div>
            </div>
          </div>
        ) : (
          <div className="py-12 text-center max-w-md mx-auto">
            <Trophy className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <h3 className="font-display font-bold text-base text-slate-900">Nilai Raport Semester Belum Diterbitkan</h3>
            <p className="text-sm text-slate-500 mt-1.5">
              Pelatih sedang merekap kehadiran dan evaluasi performa semester {currentSemester}. Anda akan menerima notifikasi otomatis begitu laporan PDF tersedia.
            </p>
            <button
              type="button"
              onClick={() => onChangeTab('home')}
              className="mt-5 min-h-[44px] px-5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-medium text-slate-700"
            >
              Kembali ke Kartu FUT Saya
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
