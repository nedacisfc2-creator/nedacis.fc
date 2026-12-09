import React, { useState } from 'react';
import {
  CalendarPlus,
  ChevronDown,
  ChevronUp,
  Clock,
  Dumbbell,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { Shield } from 'lucide-react';
import type {
  ActivityType,
  ClubSettings,
  CoachSpecialty,
  DrillPhase,
  Player,
  ScheduleTargetGroup,
  SkillEvaluation,
  TeamSelection,
  TrainingDrill,
  TrainingProgram,
  UserRole,
} from '../types';
import {
  canManageGkSchedules,
  canManageTeamSchedules,
  coachTeamScope,
  isAssistantSpecialty,
  scheduleTargetLabel,
} from '../lib/coachOrder';
import {
  convertProgramToSchedule,
  createTrainingProgram,
  deleteTrainingProgram,
  generateAiProgramDraft,
} from '../lib/firestoreStore';
import { getFutAttributesByGroup } from '../lib/futAttributes';

interface TrainingProgramStudioProps {
  programs: TrainingProgram[];
  players: Player[];
  evaluations: SkillEvaluation[];
  teamSelections?: TeamSelection[];
  currentSemester: string;
  actorName: string;
  clubSettings: ClubSettings;
  role?: UserRole;
  coachSpecialty?: CoachSpecialty;
  onFeedback: (msg: string, isError?: boolean) => void;
  onScheduleCreated?: () => void;
}

const PHASES: DrillPhase[] = [
  'Pemanasan',
  'Inti Teknik',
  'Taktik & Sistem',
  'Game Situasional',
  'Pendinginan',
];

const GK_DEFAULT_DRILLS: TrainingDrill[] = [
  {
    phase: 'Pemanasan',
    title: 'Mobilitas Kiper, Footwork & Handling Bola',
    durationMinutes: 20,
    description: 'Peregangan bahu-pinggul, kelincahan ladder/cone, serta tangkapan bola datar dan setinggi dada.',
    coachingPoints: 'Posisi siap rendah, tangan membentuk W saat menangkap bola.',
  },
  {
    phase: 'Inti Teknik',
    title: 'Block & Split Save 1v1 Penjaga Gawang',
    durationMinutes: 35,
    description: 'Simulasi penutupan sudut tembakan pivot/flank dari jarak dekat menggunakan teknik split save dan block badan.',
    coachingPoints: 'Jaga keseimbangan dan jangan menjatuhkan badan terlalu cepat.',
  },
  {
    phase: 'Taktik & Sistem',
    title: 'Reaksi Refleks & Distribusi Serangan Balik',
    durationMinutes: 25,
    description: 'Tangkapan bola pantul beruntun diikuti lemparan cepat (throw) atau tendangan terarah (KIC) ke flank.',
    coachingPoints: 'Pandangan langsung mengarah ke target transisi usai bola diamankan.',
  },
  {
    phase: 'Pendinginan',
    title: 'Pendinginan Bahu/Tungkai & Evaluasi Kiper',
    durationMinutes: 15,
    description: 'Peregangan statis otot lengan, punggung, dan paha serta review teknik penyelamatan.',
    coachingPoints: 'Catat sudut lemah dan akurasi distribusi.',
  },
];

const OUTFIELD_DEFAULT_DRILLS: TrainingDrill[] = [
  {
    phase: 'Pemanasan',
    title: 'Mobilitas Dinamis & Rondo 4v1',
    durationMinutes: 20,
    description: 'Jogging ringan, peregangan dinamis, dan rondo 2 sentuhan dengan kontrol sol.',
    coachingPoints: 'Posisi tubuh terbuka dan komunikasi cepat.',
  },
  {
    phase: 'Inti Teknik',
    title: 'Passing Segitiga & Pergerakan Support',
    durationMinutes: 35,
    description: 'Latihan umpan datar dan wall-pass berkelanjutan.',
    coachingPoints: 'Akurasi umpan ke kaki terjauh rekan.',
  },
  {
    phase: 'Game Situasional',
    title: 'Small-Sided Game 4v4 + Kiper',
    durationMinutes: 45,
    description: 'Permainan tempo tinggi dengan fokus transisi bertahan.',
    coachingPoints: 'Pressing 5 detik setelah kehilangan bola.',
  },
  {
    phase: 'Pendinginan',
    title: 'Static Stretching & Evaluasi',
    durationMinutes: 20,
    description: 'Pendinginan menyeluruh dan review poin latihan.',
    coachingPoints: 'Hidrasi dan pemulihan otot.',
  },
];

export const TrainingProgramStudio: React.FC<TrainingProgramStudioProps> = ({
  programs,
  players,
  evaluations,
  teamSelections = [],
  currentSemester,
  actorName,
  clubSettings,
  role = 'admin',
  coachSpecialty,
  onFeedback,
  onScheduleCreated,
}) => {
  const isGkCoach = role === 'coach' && coachSpecialty === 'gk';
  const isAssistant = role === 'coach' && isAssistantSpecialty(coachSpecialty);
  const canScheduleFromProgram =
    canManageTeamSchedules(role, coachSpecialty) || canManageGkSchedules(role, coachSpecialty);
  const defaultTargetGroup: ScheduleTargetGroup = isGkCoach ? 'gk' : coachTeamScope(coachSpecialty);

  const outAttrMeta = getFutAttributesByGroup(false, clubSettings);
  const gkAttrMeta = getFutAttributesByGroup(true, clubSettings);
  const activeAttrCodesText = (isGkCoach ? gkAttrMeta : outAttrMeta).map((a) => a.code).join(', ');
  const defaultTargetAttrs = isGkCoach
    ? [gkAttrMeta[3]?.code || 'REF', gkAttrMeta[5]?.code || 'POS']
    : [outAttrMeta[2]?.code || 'PAS', outAttrMeta[3]?.code || 'DRI'];

  const [mode, setMode] = useState<'list' | 'ai' | 'manual'>('list');
  const [programFilter, setProgramFilter] = useState<'all' | 'gk'>(isGkCoach ? 'gk' : 'all');
  const [expandedId, setExpandedId] = useState<string | null>(programs[0]?.id || null);

  // AI Form state
  const [aiGoal, setAiGoal] = useState(
    isGkCoach
      ? `Tingkatkan atribut terendah penjaga gawang (${gkAttrMeta.map((a) => a.code).join(', ')}) secara berkelanjutan`
      : 'Tingkatkan atribut terendah skuad secara berkelanjutan'
  );
  const [aiLevel, setAiLevel] = useState<'Dasar' | 'Menengah' | 'Kompetitif'>('Menengah');
  const [aiDuration, setAiDuration] = useState(isGkCoach ? 95 : 120);
  const [aiNotes, setAiNotes] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);

  // Program Draft / Manual Editor state
  const [title, setTitle] = useState('');
  const [focusArea, setFocusArea] = useState('');
  const [targetAttributes, setTargetAttributes] = useState<string[]>(defaultTargetAttrs);
  const [targetGroup, setTargetGroup] = useState<ScheduleTargetGroup>(defaultTargetGroup);
  const [level, setLevel] = useState<'Dasar' | 'Menengah' | 'Kompetitif'>('Menengah');
  const [durationMinutes, setDurationMinutes] = useState(isGkCoach ? 95 : 120);
  const [equipment, setEquipment] = useState(
    isGkCoach
      ? 'Sarung tangan kiper, bola futsal ukuran 4, cone, hurdle/tangga ketangkasan, peluit'
      : 'Cone, bola futsal ukuran 4, rompi latihan, peluit'
  );
  const [objective, setObjective] = useState('');
  const [progressionNote, setProgressionNote] = useState('');
  const [source, setSource] = useState<'manual' | 'ai'>('manual');
  const [drills, setDrills] = useState<TrainingDrill[]>(
    isGkCoach ? GK_DEFAULT_DRILLS : OUTFIELD_DEFAULT_DRILLS
  );
  const [saving, setSaving] = useState(false);

  // Convert-to-schedule modal state
  const [scheduleProgram, setScheduleProgram] = useState<TrainingProgram | null>(null);
  const [schDate, setSchDate] = useState('2026-12-07');
  const [schStart, setSchStart] = useState('15:30');
  const [schEnd, setSchEnd] = useState('17:30');
  const [schLocation, setSchLocation] = useState(`Lapangan Futsal ${clubSettings.schoolName}`);
  const [schType, setSchType] = useState<ActivityType>('latihan_rutin');
  const [schTargetGroup, setSchTargetGroup] = useState<ScheduleTargetGroup>(defaultTargetGroup);
  const [schTargetSelectionId, setSchTargetSelectionId] = useState<string>('');
  const [repeatWeeks, setRepeatWeeks] = useState(1);
  const [converting, setConverting] = useState(false);

  const effectiveTargetGroup: ScheduleTargetGroup = isGkCoach ? 'gk' : targetGroup;

  // Compute squad weakest attribute for coach hint
  const squadAvgHint = (() => {
    const activeBase = players.filter((p) => p.status === 'aktif');
    const active = isGkCoach
      ? activeBase.filter((p) => p.position === 'GK')
      : activeBase;
    const pool = active.length > 0 ? active : players;
    if (pool.length === 0) return null;
    const activeList = isGkCoach ? gkAttrMeta : outAttrMeta;
    const avgs = activeList.map((a) => ({
      key: a.code,
      val: Math.round(pool.reduce((s, p) => s + p.stats[a.key], 0) / pool.length),
    }));
    avgs.sort((a, b) => a.val - b.val);
    return avgs;
  })();

  const displayedPrograms =
    isGkCoach && programFilter === 'gk'
      ? programs.filter((p) => p.targetGroup === 'gk')
      : programs;

  const handleGenerateAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneratingAi(true);
    try {
      const d = await generateAiProgramDraft({
        teamName: clubSettings.teamName,
        schoolName: clubSettings.schoolName,
        focusGoal: aiGoal,
        level: aiLevel,
        durationMinutes: aiDuration,
        specialNotes: aiNotes,
        targetFocus: isGkCoach
          ? 'gk'
          : effectiveTargetGroup === 'seleksi'
            ? 'all'
            : effectiveTargetGroup,
        players,
        recentPrograms: programs,
        recentEvaluations: evaluations,
      });
      setTitle(d.title);
      setFocusArea(d.focusArea);
      setTargetAttributes(d.targetAttributes);
      setLevel(d.level);
      setDurationMinutes(d.durationMinutes);
      setEquipment(d.equipment);
      setObjective(d.objective);
      setProgressionNote(d.progressionNote);
      setDrills(d.drills);
      if (isGkCoach) setTargetGroup('gk');
      setSource('ai');
      setMode('manual');
      onFeedback('Program latihan profesional berhasil disusun AI! Silakan tinjau dan simpan.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyusun program dengan AI.', true);
    } finally {
      setGeneratingAi(false);
    }
  };

  const handleSaveProgram = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const saved = await createTrainingProgram({
        title,
        focusArea,
        targetAttributes,
        level,
        durationMinutes,
        equipment,
        objective,
        progressionNote,
        drills,
        createdBy: actorName,
        source,
        targetGroup: effectiveTargetGroup,
      });
      setMode('list');
      setExpandedId(saved.id);
      onFeedback(`Program "${saved.title}" berhasil disimpan.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan program.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleConvertToSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleProgram || !canScheduleFromProgram) return;
    setConverting(true);
    const chosenGroup: ScheduleTargetGroup = isGkCoach ? 'gk' : schTargetGroup;
    const chosenSelection =
      chosenGroup === 'seleksi' && schTargetSelectionId
        ? teamSelections.find((ts) => ts.id === schTargetSelectionId)
        : undefined;
    try {
      await convertProgramToSchedule(scheduleProgram, {
        date: schDate,
        startTime: schStart,
        endTime: schEnd,
        location: schLocation,
        activityType: schType,
        coachName: actorName,
        semester: currentSemester,
        repeatWeeks,
        targetGroup: chosenGroup,
        targetSelectionId: chosenSelection?.id || null,
        targetSelectionTitle: chosenSelection?.title || null,
      });
      setScheduleProgram(null);
      onFeedback(
        repeatWeeks > 1
          ? `${repeatWeeks} jadwal latihan rutin mingguan berhasil dibuat & notifikasi dikirim!`
          : 'Jadwal latihan berhasil dibuat dari program & notifikasi dikirim!'
      );
      onScheduleCreated?.();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal membuat jadwal dari program.', true);
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Action Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-xl text-slate-900">
            {isGkCoach
              ? 'Program & Materi Latihan Penjaga Gawang (GK)'
              : 'Program & Materi Latihan Berkelanjutan'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isGkCoach
              ? 'Materi latihan manual & AI disesuaikan khusus teknik kiper (Diving, Handling, Kicking, Reflexes, Speed, Positioning) dan jadwal khusus GK.'
              : isAssistant
                ? 'Susun materi latihan secara manual atau dengan asisten AI berdasarkan profil FUT skuad (penjadwalan dilakukan oleh Pelatih Tim).'
                : 'Susun materi latihan secara manual atau dengan asisten AI berdasarkan profil FUT skuad, lalu jadikan jadwal rutin & berkala'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMode('list')}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold border transition-colors ${
              mode === 'list' ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            Daftar Program ({displayedPrograms.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSource('manual');
              setTitle('');
              setFocusArea('');
              setObjective('');
              setProgressionNote('');
              setTargetAttributes(defaultTargetAttrs);
              setTargetGroup(defaultTargetGroup);
              setEquipment(
                isGkCoach
                  ? 'Sarung tangan kiper, bola futsal ukuran 4, cone, hurdle/tangga ketangkasan, peluit'
                  : 'Cone, bola futsal ukuran 4, rompi latihan, peluit'
              );
              setDrills(isGkCoach ? GK_DEFAULT_DRILLS : OUTFIELD_DEFAULT_DRILLS);
              setDurationMinutes(isGkCoach ? 95 : 120);
              setMode('manual');
            }}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold border flex items-center gap-1.5 transition-colors ${
              mode === 'manual' && source === 'manual'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300'
            }`}
          >
            <Plus className="w-4 h-4" />
            <span>Buat Manual</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('ai')}
            className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
              mode === 'ai'
                ? 'bg-emerald-700 text-white'
                : 'bg-emerald-600 hover:bg-emerald-700 text-white'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>{isGkCoach ? 'Susun Program Kiper AI' : 'Susun dengan AI'}</span>
          </button>
        </div>
      </div>

      {(isGkCoach || isAssistant) && (
        <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 flex items-center gap-3 text-xs text-amber-950 font-medium">
          <Shield className="w-4 h-4 text-amber-700 shrink-0" />
          <span>
            {isGkCoach
              ? 'Mode Pelatih Penjaga Gawang (GK): Program latihan dan generator AI otomatis berfokus pada teknik kiper dan hanya dapat dijadwalkan untuk sesi khusus Penjaga Gawang.'
              : 'Mode Asisten Pelatih: Anda dapat merancang, menyimpan, dan menyusun program latihan manual maupun dengan AI. Pembuatan jadwal ke kalender tim dikelola oleh Pelatih Tim Putra/Putri.'}
          </span>
        </div>
      )}

      {/* Squad Readiness Snapshot for Coach */}
      {squadAvgHint && (
        <div className="bg-slate-900 text-white rounded-2xl p-4 sm:px-6 flex flex-wrap items-center justify-between gap-4">
          <div className="text-xs">
            <span className="text-amber-300 font-semibold">Analisis Kebutuhan Skuad:</span>{' '}
            Atribut terendah saat ini adalah{' '}
            <strong className="font-mono text-white">
              {squadAvgHint[0].key} ({squadAvgHint[0].val})
            </strong>{' '}
            dan{' '}
            <strong className="font-mono text-white">
              {squadAvgHint[1].key} ({squadAvgHint[1].val})
            </strong>
            .
          </div>
          <div className="flex flex-wrap items-center gap-3 font-mono text-xs tabular-nums text-slate-300">
            {squadAvgHint.map((s) => (
              <span key={s.key}>
                {s.key}: <strong className="text-white">{s.val}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* AI Generator Mode */}
      {mode === 'ai' && (
        <form onSubmit={handleGenerateAi} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div>
            <h3 className="font-display font-bold text-lg text-slate-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-600" />
              <span>{isGkCoach ? 'Asisten AI Pelatih Spesialis Penjaga Gawang' : 'Asisten AI Direktur Teknik Futsal'}</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {isGkCoach
                ? `AI membaca profil statistik kiper (${activeAttrCodesText}), evaluasi terakhir, serta ${programs.length} program sebelumnya untuk menyusun drill khusus Penjaga Gawang.`
                : `AI membaca statistik FUT seluruh pemain (${activeAttrCodesText}), evaluasi pertandingan terakhir, serta ${programs.length} program latihan sebelumnya agar materi berkesinambungan dengan standar kepelatihan profesional.`}
            </p>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-semibold text-slate-700">Pilih Cepat atau Tulis Fokus Latihan</label>
            <div className="flex flex-wrap gap-2">
              {(isGkCoach
                ? [
                    `Tingkatkan atribut terendah penjaga gawang (${activeAttrCodesText}) secara berkelanjutan`,
                    'Teknik dasar diving, split save 1v1, dan penutupan sudut sempit',
                    'Reaksi refleks jarak dekat, handling bola atas, dan tangkapan rendah',
                    `Distribusi bola cepat lemparan jauh & akurasi tendangan kiper (${gkAttrMeta[2]?.code || 'KIC'})`,
                  ]
                : [
                    'Tingkatkan atribut terendah skuad secara berkelanjutan',
                    'Pola rotasi Diamond 1-2-1 dan akurasi passing pendek',
                    'Transisi cepat bertahan ke menyerang & finishing tiang kedua',
                    'Daya tahan fisik, pressing tinggi, dan set-piece kick-in',
                  ]
              ).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAiGoal(preset)}
                  className={`px-3 py-1.5 rounded-lg border text-xs transition-colors ${
                    aiGoal === preset
                      ? 'bg-emerald-50 border-emerald-500 text-emerald-900 font-semibold'
                      : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
            <input
              type="text"
              required
              value={aiGoal}
              onChange={(e) => setAiGoal(e.target.value)}
              placeholder="Fokus latihan yang diinginkan..."
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Level Intensitas</label>
              <select
                value={aiLevel}
                onChange={(e) => setAiLevel(e.target.value as 'Dasar' | 'Menengah' | 'Kompetitif')}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              >
                <option value="Dasar">Dasar (Pembinaan Teknik Awal)</option>
                <option value="Menengah">Menengah (Latihan Rutin Reguler)</option>
                <option value="Kompetitif">Kompetitif (Persiapan Turnamen / Gala Siswa)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Durasi Total Sesi (Menit)</label>
              <input
                type="number"
                min={45}
                max={180}
                step={15}
                value={aiDuration}
                onChange={(e) => setAiDuration(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Khusus Pelatih (Opsional)</label>
            <textarea
              rows={2}
              value={aiNotes}
              onChange={(e) => setAiNotes(e.target.value)}
              placeholder="Mis. Persiapan sparring 10 hari lagi, 2 pemain mengalami kelelahan otot ringan, lapangan indoor penuh..."
              className="w-full px-3.5 py-2 rounded-xl border border-slate-300 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMode('list')}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={generatingAi}
              className="min-h-[44px] px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center gap-2"
            >
              <Sparkles className="w-4 h-4" />
              <span>{generatingAi ? 'Menyusun Program Berkelanjutan...' : 'Generate Program Latihan AI'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Manual / Review Editor Mode */}
      {mode === 'manual' && (
        <form onSubmit={handleSaveProgram} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h3 className="font-display font-bold text-lg text-slate-900">
                {source === 'ai' ? 'Tinjau & Sesuaikan Program AI' : 'Buat Program Latihan Manual'}
              </h3>
              <p className="text-xs text-slate-500">Pastikan seluruh fase drill sesuai kondisi lapangan & siswa</p>
            </div>
            <span className="text-xs font-mono font-semibold text-emerald-700">
              {source === 'ai' ? 'SUMBER: AI ASISTEN' : 'SUMBER: MANUAL'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Judul Program Latihan</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Mis. Minggu 3: Pressing Zona & Finishing Tiang Kedua"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Fokus Materi</label>
              <input
                type="text"
                required
                value={focusArea}
                onChange={(e) => setFocusArea(e.target.value)}
                placeholder="Mis. Passing & Transisi Bertahan"
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Level</label>
                <select
                  value={level}
                  onChange={(e) => setLevel(e.target.value as 'Dasar' | 'Menengah' | 'Kompetitif')}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                >
                  <option value="Dasar">Dasar</option>
                  <option value="Menengah">Menengah</option>
                  <option value="Kompetitif">Kompetitif</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Durasi (Menit)</label>
                <input
                  type="number"
                  min={30}
                  max={240}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sasaran Kelompok Latihan</label>
              {isGkCoach ? (
                <div className="min-h-[44px] px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-950 flex items-center">
                  Khusus Penjaga Gawang (GK)
                </div>
              ) : (
                <select
                  value={targetGroup}
                  onChange={(e) => setTargetGroup(e.target.value as ScheduleTargetGroup)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="all">Seluruh Tim (Putra & Putri)</option>
                  <option value="putra">Khusus Tim Putra</option>
                  <option value="putri">Khusus Tim Putri</option>
                  <option value="gk">Khusus Penjaga Gawang (GK)</option>
                  <option value="seleksi">Khusus Tim Seleksi (...)</option>
                </select>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isGkCoach || targetGroup === 'gk' ? 'Target Atribut Kiper (FUT GK)' : 'Target Atribut FUT'}
              </label>
              <div className="flex flex-wrap gap-2">
                {(isGkCoach || targetGroup === 'gk' ? gkAttrMeta : outAttrMeta).map((attr) => {
                  const selected = targetAttributes.includes(attr.code);
                  return (
                    <button
                      key={attr.key}
                      type="button"
                      title={attr.label}
                      onClick={() =>
                        setTargetAttributes((prev) =>
                          prev.includes(attr.code)
                            ? prev.filter((x) => x !== attr.code)
                            : [...prev, attr.code]
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold ${
                        selected
                          ? 'bg-slate-900 text-amber-300 border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300'
                      }`}
                    >
                      {attr.code}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tujuan Terukur</label>
              <textarea
                rows={2}
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kesinambungan / Progresi</label>
              <textarea
                rows={2}
                value={progressionNote}
                onChange={(e) => setProgressionNote(e.target.value)}
                placeholder="Bagaimana materi ini melanjutkan latihan sebelumnya..."
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Perlengkapan Latihan</label>
              <input
                type="text"
                value={equipment}
                onChange={(e) => setEquipment(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>
          </div>

          {/* Drills List */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <div className="flex items-center justify-between">
              <h4 className="font-display font-bold text-sm text-slate-900">Rangkaian Fase & Drill Latihan</h4>
              <button
                type="button"
                onClick={() =>
                  setDrills((prev) => [
                    ...prev,
                    {
                      phase: 'Inti Teknik',
                      title: 'Drill Tambahan',
                      durationMinutes: 20,
                      description: '',
                      coachingPoints: '',
                    },
                  ])
                }
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tambah Fase</span>
              </button>
            </div>

            {drills.map((d, idx) => (
              <div key={idx} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={d.phase}
                    onChange={(e) =>
                      setDrills((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, phase: e.target.value as DrillPhase } : item))
                      )
                    }
                    className="min-h-[38px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  >
                    {PHASES.map((ph) => (
                      <option key={ph} value={ph}>
                        {ph}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    value={d.title}
                    onChange={(e) =>
                      setDrills((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, title: e.target.value } : item))
                      )
                    }
                    placeholder="Judul drill"
                    className="flex-1 min-w-[180px] min-h-[38px] px-3 py-1 rounded-lg border border-slate-300 bg-white text-xs font-semibold"
                  />
                  <input
                    type="number"
                    min={5}
                    max={90}
                    value={d.durationMinutes}
                    onChange={(e) =>
                      setDrills((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, durationMinutes: Number(e.target.value) } : item
                        )
                      )
                    }
                    className="w-20 min-h-[38px] px-2 py-1 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                  />
                  {drills.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setDrills((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-2 rounded-lg hover:bg-rose-50 text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  value={d.description}
                  onChange={(e) =>
                    setDrills((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, description: e.target.value } : item))
                    )
                  }
                  placeholder="Deskripsi pelaksanaan drill..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                />
                <input
                  type="text"
                  value={d.coachingPoints}
                  onChange={(e) =>
                    setDrills((prev) =>
                      prev.map((item, i) => (i === idx ? { ...item, coachingPoints: e.target.value } : item))
                    )
                  }
                  placeholder="Poin koreksi pelatih (Coaching Points)"
                  className="w-full min-h-[36px] px-3 py-1 rounded-lg border border-slate-300 bg-white text-xs"
                />
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setMode('list')}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-6 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold"
            >
              {saving ? 'Menyimpan...' : 'Simpan Program Latihan'}
            </button>
          </div>
        </form>
      )}

      {/* Program List */}
      {mode === 'list' && (
        <div className="space-y-4">
          {isGkCoach && (
            <div className="flex flex-wrap items-center justify-between gap-2 bg-white border border-slate-200 rounded-2xl px-4 py-3">
              <div className="text-xs font-semibold text-slate-700">
                Tampilan Program Latihan Kiper:
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setProgramFilter('gk')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    programFilter === 'gk'
                      ? 'bg-amber-500 text-slate-950 border-amber-500'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Khusus Kiper (GK)
                </button>
                <button
                  type="button"
                  onClick={() => setProgramFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    programFilter === 'all'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-300'
                  }`}
                >
                  Semua Program ({programs.length})
                </button>
              </div>
            </div>
          )}

          {displayedPrograms.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
              {isGkCoach
                ? 'Belum ada program khusus Penjaga Gawang (GK). Klik "Buat Manual" atau "Susun Program Kiper AI" di atas.'
                : 'Belum ada program latihan tersimpan.'}
            </div>
          ) : (
            displayedPrograms.map((prg) => {
              const expanded = expandedId === prg.id;
              const canScheduleThisProgram =
                canScheduleFromProgram && (!isGkCoach || prg.targetGroup === 'gk');
              const canDeleteThisProgram = !isGkCoach || prg.targetGroup === 'gk';
              return (
                <div key={prg.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                        <span className={prg.source === 'ai' ? 'text-emerald-700 font-bold' : 'font-semibold text-slate-700'}>
                          {prg.source === 'ai' ? 'DISUSUN AI' : 'MANUAL PELATIH'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider ${
                            prg.targetGroup === 'gk'
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : prg.targetGroup === 'putri'
                                ? 'bg-rose-100 text-rose-900 border border-rose-300'
                                : prg.targetGroup === 'putra'
                                  ? 'bg-sky-100 text-sky-900 border border-sky-300'
                                  : prg.targetGroup === 'seleksi'
                                    ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                                    : 'bg-slate-100 text-slate-700 border border-slate-200'
                          }`}
                        >
                          {scheduleTargetLabel(prg.targetGroup)}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>Level {prg.level}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{prg.durationMinutes} Menit</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono font-bold text-slate-700">
                          Target: {prg.targetAttributes.join(', ')}
                        </span>
                      </div>
                      <h3 className="font-display font-bold text-lg text-slate-900 mt-1">{prg.title}</h3>
                      <p className="text-xs text-slate-600 mt-0.5">{prg.focusArea}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {canScheduleThisProgram && (
                        <button
                          type="button"
                          onClick={() => {
                            setScheduleProgram(prg);
                            setSchTargetGroup(isGkCoach ? 'gk' : prg.targetGroup || defaultTargetGroup);
                            setSchTargetSelectionId('');
                            setSchLocation(`Lapangan Futsal ${clubSettings.schoolName}`);
                          }}
                          className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                        >
                          <CalendarPlus className="w-4 h-4" />
                          <span>{isGkCoach ? 'Jadwalkan Khusus GK' : 'Jadikan Jadwal'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : prg.id)}
                        className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1"
                      >
                        <span>{expanded ? 'Tutup Detail' : 'Lihat Drill'}</span>
                        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      </button>
                      {canDeleteThisProgram && (
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteTrainingProgram(prg.id);
                            onFeedback('Program latihan dihapus.');
                          }}
                          className="p-2.5 rounded-xl border border-slate-200 hover:bg-rose-50 text-rose-600"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                {expanded && (
                  <div className="px-5 pb-5 pt-3 border-t border-slate-100 space-y-4 bg-slate-50/60">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      <div className="p-3.5 rounded-xl bg-white border border-slate-200">
                        <div className="font-bold text-slate-900 mb-1">Tujuan Sesi</div>
                        <p className="text-slate-600 leading-relaxed">{prg.objective || '-'}</p>
                      </div>
                      <div className="p-3.5 rounded-xl bg-white border border-slate-200">
                        <div className="font-bold text-slate-900 mb-1">Kesinambungan Berkelanjutan</div>
                        <p className="text-slate-600 leading-relaxed">{prg.progressionNote || '-'}</p>
                      </div>
                    </div>

                    <div className="text-xs text-slate-600 flex items-center gap-2">
                      <Dumbbell className="w-4 h-4 text-slate-400 shrink-0" />
                      <span>
                        <strong>Perlengkapan:</strong> {prg.equipment || '-'}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {prg.drills.map((d, idx) => (
                        <div key={idx} className="p-4 rounded-xl bg-white border border-slate-200">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-bold text-emerald-700 uppercase tracking-wider">
                              {idx + 1}. {d.phase}
                            </div>
                            <div className="text-xs font-mono text-slate-500 flex items-center gap-1 tabular-nums">
                              <Clock className="w-3.5 h-3.5" />
                              <span>{d.durationMinutes} menit</span>
                            </div>
                          </div>
                          <div className="font-display font-bold text-sm text-slate-900 mt-1">{d.title}</div>
                          <p className="text-xs text-slate-600 mt-1 leading-relaxed">{d.description}</p>
                          {d.coachingPoints && (
                            <p className="text-xs text-slate-800 mt-2 pt-2 border-t border-slate-100">
                              <strong>Poin Pelatih:</strong> {d.coachingPoints}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          }))}
        </div>
      )}

      {/* Modal: Convert Program to Single or Recurring Schedule */}
      {scheduleProgram && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleConvertToSchedule}
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl border border-slate-200"
          >
            <div>
              <h3 className="font-display font-bold text-lg text-slate-900">
                Terapkan Program ke Jadwal Latihan
              </h3>
              <p className="text-xs text-slate-500 mt-1">
                Program: <strong>{scheduleProgram.title}</strong>
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Mulai</label>
                <input
                  type="date"
                  required
                  value={schDate}
                  onChange={(e) => setSchDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Mulai</label>
                <input
                  type="time"
                  value={schStart}
                  onChange={(e) => setSchStart(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Selesai</label>
                <input
                  type="time"
                  value={schEnd}
                  onChange={(e) => setSchEnd(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 font-mono text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lokasi</label>
                <input
                  type="text"
                  required
                  value={schLocation}
                  onChange={(e) => setSchLocation(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
                />
              </div>
              <div className="col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Sasaran Jadwal Latihan</label>
                {isGkCoach ? (
                  <div className="min-h-[42px] px-3 py-2 rounded-xl border border-amber-300 bg-amber-50 text-xs font-semibold text-amber-950 flex items-center">
                    Khusus Penjaga Gawang (GK)
                  </div>
                ) : (
                  <select
                    value={schTargetGroup}
                    onChange={(e) => {
                      const next = e.target.value as ScheduleTargetGroup;
                      setSchTargetGroup(next);
                      if (next !== 'seleksi') setSchTargetSelectionId('');
                    }}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium bg-white"
                  >
                    <option value="all">Seluruh Tim (Putra & Putri)</option>
                    <option value="putra">Khusus Tim Putra</option>
                    <option value="putri">Khusus Tim Putri</option>
                    <option value="gk">Khusus Penjaga Gawang (GK)</option>
                    <option value="seleksi">Khusus Tim Seleksi (...)</option>
                  </select>
                )}
              </div>
              {!isGkCoach && schTargetGroup === 'seleksi' && (
                <div className="col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Pilih Agenda Tim Seleksi
                  </label>
                  <select
                    value={schTargetSelectionId}
                    onChange={(e) => setSchTargetSelectionId(e.target.value)}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-emerald-300 bg-emerald-50/40 text-xs font-medium bg-white"
                  >
                    <option value="">Semua Pemain Terpilih (Seluruh Agenda Seleksi)</option>
                    {teamSelections.map((sel) => (
                      <option key={sel.id} value={sel.id}>
                        {sel.title} · {sel.entries.length} pemain ({scheduleTargetLabel(sel.targetGroup)})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Kegiatan</label>
                <select
                  value={schType}
                  onChange={(e) => setSchType(e.target.value as ActivityType)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium"
                >
                  <option value="latihan_rutin">Latihan Rutin</option>
                  <option value="latihan_fisik">Latihan Fisik</option>
                  <option value="tes_berkala">Tes Berkala</option>
                  <option value="sparring">Sparring</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Pengulangan Rutin</label>
                <select
                  value={repeatWeeks}
                  onChange={(e) => setRepeatWeeks(Number(e.target.value))}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-medium"
                >
                  <option value={1}>1 Sesi Tunggal</option>
                  <option value={2}>Rutin 2 Minggu (2x)</option>
                  <option value={4}>Rutin 1 Bulan (4x)</option>
                  <option value={6}>Rutin 6 Minggu (6x)</option>
                  <option value={8}>Rutin 2 Bulan (8x)</option>
                </select>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setScheduleProgram(null)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={converting}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold"
              >
                {converting ? 'Membuat Jadwal...' : 'Buat Jadwal & Kirim Notifikasi'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
