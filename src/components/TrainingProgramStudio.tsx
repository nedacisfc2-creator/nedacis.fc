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
import type {
  ActivityType,
  ClubSettings,
  DrillPhase,
  Player,
  TrainingDrill,
  TrainingProgram,
} from '../types';
import { apiRequest } from '../lib/api';

interface TrainingProgramStudioProps {
  programs: TrainingProgram[];
  players: Player[];
  clubSettings: ClubSettings;
  token: string;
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

export const TrainingProgramStudio: React.FC<TrainingProgramStudioProps> = ({
  programs,
  players,
  clubSettings,
  token,
  onFeedback,
  onScheduleCreated,
}) => {
  const [mode, setMode] = useState<'list' | 'ai' | 'manual'>('list');
  const [expandedId, setExpandedId] = useState<string | null>(programs[0]?.id || null);

  // AI Form state
  const [aiGoal, setAiGoal] = useState('Tingkatkan atribut terendah skuad secara berkelanjutan');
  const [aiLevel, setAiLevel] = useState<'Dasar' | 'Menengah' | 'Kompetitif'>('Menengah');
  const [aiDuration, setAiDuration] = useState(120);
  const [aiNotes, setAiNotes] = useState('');
  const [generatingAi, setGeneratingAi] = useState(false);

  // Program Draft / Manual Editor state
  const [title, setTitle] = useState('');
  const [focusArea, setFocusArea] = useState('');
  const [targetAttributes, setTargetAttributes] = useState<string[]>(['PAS', 'DRI']);
  const [level, setLevel] = useState<'Dasar' | 'Menengah' | 'Kompetitif'>('Menengah');
  const [durationMinutes, setDurationMinutes] = useState(120);
  const [equipment, setEquipment] = useState('Cone, bola futsal ukuran 4, rompi latihan, peluit');
  const [objective, setObjective] = useState('');
  const [progressionNote, setProgressionNote] = useState('');
  const [source, setSource] = useState<'manual' | 'ai'>('manual');
  const [drills, setDrills] = useState<TrainingDrill[]>([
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
  ]);
  const [saving, setSaving] = useState(false);

  // Convert-to-schedule modal state
  const [scheduleProgram, setScheduleProgram] = useState<TrainingProgram | null>(null);
  const [schDate, setSchDate] = useState('2026-12-07');
  const [schStart, setSchStart] = useState('15:30');
  const [schEnd, setSchEnd] = useState('17:30');
  const [schLocation, setSchLocation] = useState(`Lapangan Futsal ${clubSettings.schoolName}`);
  const [schType, setSchType] = useState<ActivityType>('latihan_rutin');
  const [repeatWeeks, setRepeatWeeks] = useState(1);
  const [converting, setConverting] = useState(false);

  // Compute squad weakest attribute for coach hint
  const squadAvgHint = (() => {
    const active = players.filter((p) => p.status === 'aktif');
    if (active.length === 0) return null;
    const keys = ['pac', 'sho', 'pas', 'dri', 'def', 'phy'] as const;
    const avgs = keys.map((k) => ({
      key: k.toUpperCase(),
      val: Math.round(active.reduce((s, p) => s + p.stats[k], 0) / active.length),
    }));
    avgs.sort((a, b) => a.val - b.val);
    return avgs;
  })();

  const handleGenerateAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setGeneratingAi(true);
    try {
      const res = await apiRequest<{
        draft: {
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
      }>('/api/programs/generate-ai', {
        method: 'POST',
        token,
        body: {
          focusGoal: aiGoal,
          level: aiLevel,
          durationMinutes: aiDuration,
          specialNotes: aiNotes,
        },
      });
      const d = res.draft;
      setTitle(d.title);
      setFocusArea(d.focusArea);
      setTargetAttributes(d.targetAttributes);
      setLevel(d.level);
      setDurationMinutes(d.durationMinutes);
      setEquipment(d.equipment);
      setObjective(d.objective);
      setProgressionNote(d.progressionNote);
      setDrills(d.drills);
      setSource('ai');
      setMode('manual'); // open structured editor so coach can review & save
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
      const res = await apiRequest<{ program: TrainingProgram }>('/api/programs', {
        method: 'POST',
        token,
        body: {
          title,
          focusArea,
          targetAttributes,
          level,
          durationMinutes,
          equipment,
          objective,
          progressionNote,
          drills,
          source,
        },
      });
      setMode('list');
      setExpandedId(res.program.id);
      onFeedback(`Program "${res.program.title}" berhasil disimpan.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan program.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleConvertToSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleProgram) return;
    setConverting(true);
    try {
      await apiRequest(`/api/programs/${scheduleProgram.id}/to-schedule`, {
        method: 'POST',
        token,
        body: {
          date: schDate,
          startTime: schStart,
          endTime: schEnd,
          location: schLocation,
          activityType: schType,
          repeatWeeks,
        },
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
            Program & Materi Latihan Berkelanjutan
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Susun materi latihan secara manual atau dengan asisten AI berdasarkan profil FUT skuad, lalu jadikan jadwal rutin & berkala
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
            Daftar Program ({programs.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setSource('manual');
              setTitle('');
              setFocusArea('');
              setObjective('');
              setProgressionNote('');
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
            <span>Susun dengan AI</span>
          </button>
        </div>
      </div>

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
              <span>Asisten AI Direktur Teknik Futsal</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              AI membaca statistik FUT seluruh pemain, evaluasi pertandingan terakhir, serta {programs.length} program latihan sebelumnya agar materi berkesinambungan dengan standar kepelatihan profesional.
            </p>
          </div>

          <div className="space-y-3">
            <label className="block text-xs font-semibold text-slate-700">Pilih Cepat atau Tulis Fokus Latihan</label>
            <div className="flex flex-wrap gap-2">
              {[
                'Tingkatkan atribut terendah skuad secara berkelanjutan',
                'Pola rotasi Diamond 1-2-1 dan akurasi passing pendek',
                'Transisi cepat bertahan ke menyerang & finishing tiang kedua',
                'Daya tahan fisik, pressing tinggi, dan set-piece kick-in',
              ].map((preset) => (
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

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Target Atribut FUT</label>
              <div className="flex flex-wrap gap-2">
                {['PAC', 'SHO', 'PAS', 'DRI', 'DEF', 'PHY'].map((attr) => {
                  const selected = targetAttributes.includes(attr);
                  return (
                    <button
                      key={attr}
                      type="button"
                      onClick={() =>
                        setTargetAttributes((prev) =>
                          prev.includes(attr) ? prev.filter((x) => x !== attr) : [...prev, attr]
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg border text-xs font-mono font-bold ${
                        selected
                          ? 'bg-slate-900 text-amber-300 border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300'
                      }`}
                    >
                      {attr}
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
          {programs.map((prg) => {
            const expanded = expandedId === prg.id;
            return (
              <div key={prg.id} className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2">
                      <span className={prg.source === 'ai' ? 'text-emerald-700 font-bold' : 'font-semibold text-slate-700'}>
                        {prg.source === 'ai' ? 'DISUSUN AI' : 'MANUAL PELATIH'}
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
                    <button
                      type="button"
                      onClick={() => {
                        setScheduleProgram(prg);
                        setSchLocation(`Lapangan Futsal ${clubSettings.schoolName}`);
                      }}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                    >
                      <CalendarPlus className="w-4 h-4" />
                      <span>Jadikan Jadwal</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : prg.id)}
                      className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1"
                    >
                      <span>{expanded ? 'Tutup Detail' : 'Lihat Drill'}</span>
                      {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/programs/${prg.id}`, { method: 'DELETE', token });
                        onFeedback('Program latihan dihapus.');
                      }}
                      className="p-2.5 rounded-xl border border-slate-200 hover:bg-rose-50 text-rose-600"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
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
          })}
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
