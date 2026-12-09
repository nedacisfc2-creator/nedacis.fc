import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Film,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RefreshCw,
  Save,
  Search,
  Sparkles,
  Square,
  SwitchCamera,
  Target,
  Trash2,
  Upload,
  Video,
  VideoOff,
} from 'lucide-react';
import type {
  ClubSettings,
  CoachSpecialty,
  MatchAnalysis,
  MatchAnalysisMomentCategory,
  MatchAnalysisMomentMode,
  ScheduleTargetGroup,
  UserRole,
} from '../types';
import {
  analyzeMatchVideoAi,
  createMatchAnalysis,
  deleteMatchAnalysis,
  getSignedMatchVideoUrl,
  updateMatchAnalysis,
  uploadMatchVideoFile,
} from '../lib/firestoreStore';
import { coachTeamScope, scheduleTargetLabel } from '../lib/coachOrder';

interface MatchAnalysisViewProps {
  analyses: MatchAnalysis[];
  role: UserRole;
  coachSpecialty?: CoachSpecialty;
  clubSettings: ClubSettings;
  actorName: string;
  onFeedback: (msg: string, isError?: boolean) => void;
}

const MAX_VIDEO_BYTES = 120 * 1024 * 1024;

const GUIDING_PRESETS = [
  'Analisis pola build-up lawan dan celah transisi bertahan tim kita.',
  'Evaluasi kesalahan passing, kontrol bola, dan marking pemain sendiri.',
  'Fokus skema bola mati (kick-in, corner, free-kick) lawan & cara mengantisipasinya.',
  'Identifikasi pemain paling berbahaya lawan serta cara menutup ruang geraknya.',
];

const MOMENT_CATEGORY_META: Record<
  MatchAnalysisMomentCategory,
  { label: string; badgeClass: string }
> = {
  kelemahan_lawan: {
    label: 'Kelemahan Lawan',
    badgeClass: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  kesalahan_tim: {
    label: 'Kesalahan Tim',
    badgeClass: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  peluang: {
    label: 'Peluang Taktis',
    badgeClass: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  transisi: {
    label: 'Transisi Laga',
    badgeClass: 'bg-sky-50 text-sky-900 border-sky-200',
  },
};

function formatSecondsMmSs(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

function formatFileSize(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'video/webm';
  const candidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
    'video/mp4',
  ];
  for (const mime of candidates) {
    if (MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return 'video/webm';
}

export interface MatchAnalysisPlayerDetailProps {
  analysis: MatchAnalysis;
  canManage?: boolean;
  onFeedback: (msg: string, isError?: boolean) => void;
  onDeleted?: () => void;
}

export const MatchAnalysisPlayerDetail: React.FC<MatchAnalysisPlayerDetailProps> = ({
  analysis,
  canManage = false,
  onFeedback,
  onDeleted,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [streamUrl, setStreamUrl] = useState<string | null>(null);
  const [loadingVideo, setLoadingVideo] = useState(true);
  const [videoMissing, setVideoMissing] = useState(false);
  const [theaterMode, setTheaterMode] = useState(false);
  const [activeMomentIdx, setActiveMomentIdx] = useState<number | null>(null);

  const [editingNotes, setEditingNotes] = useState(false);
  const [coachNotesDraft, setCoachNotesDraft] = useState(analysis.coachNotes);
  const [savingNotes, setSavingNotes] = useState(false);
  const [togglingShare, setTogglingShare] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setCoachNotesDraft(analysis.coachNotes);
    setEditingNotes(false);
    setActiveMomentIdx(null);
  }, [analysis.id, analysis.coachNotes]);

  useEffect(() => {
    let cancelled = false;
    setLoadingVideo(true);
    setVideoMissing(false);
    setStreamUrl(null);

    if (!analysis.videoId) {
      setLoadingVideo(false);
      setVideoMissing(true);
      return;
    }

    getSignedMatchVideoUrl(analysis.videoId)
      .then((res) => {
        if (cancelled) return;
        if (res.exists && res.streamUrl) {
          setStreamUrl(res.streamUrl);
          setVideoMissing(false);
        } else {
          setStreamUrl(null);
          setVideoMissing(true);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStreamUrl(null);
          setVideoMissing(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingVideo(false);
      });

    return () => {
      cancelled = true;
    };
  }, [analysis.id, analysis.videoId]);

  const seekToSecond = (seconds: number, idx: number) => {
    setActiveMomentIdx(idx);
    const el = videoRef.current;
    if (!el) return;
    const target = Math.max(0, seconds);
    el.currentTime = target;
    void el.play().catch(() => {});
  };

  const handleSaveCoachNotes = async () => {
    setSavingNotes(true);
    try {
      await updateMatchAnalysis(analysis, { coachNotes: coachNotesDraft });
      setEditingNotes(false);
      onFeedback('Catatan strategi pelatih diperbarui.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan catatan.', true);
    } finally {
      setSavingNotes(false);
    }
  };

  const handleToggleShare = async () => {
    setTogglingShare(true);
    try {
      await updateMatchAnalysis(analysis, { sharedWithPlayers: !analysis.sharedWithPlayers });
      onFeedback(
        !analysis.sharedWithPlayers
          ? 'Video & analisis dibagikan ke akun pemain.'
          : 'Akses pemain untuk video ini dinonaktifkan.'
      );
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengubah status bagikan.', true);
    } finally {
      setTogglingShare(false);
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteMatchAnalysis(analysis);
      onFeedback('Video dan hasil analisis pertandingan telah dihapus.');
      onDeleted?.();
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menghapus analisis.', true);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header Summary Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono tabular-nums">{analysis.matchDate || '-'}</span>
              <span>·</span>
              <span className="font-medium text-slate-700">
                {analysis.momentMode === 'live_jeda' ? 'Analisis Saat Laga / Jeda' : 'Evaluasi Pasca Pertandingan'}
              </span>
              <span>·</span>
              <span>{scheduleTargetLabel(analysis.targetGroup)}</span>
              {analysis.durationSeconds > 0 && (
                <>
                  <span>·</span>
                  <span className="font-mono tabular-nums">{formatSecondsMmSs(analysis.durationSeconds)}</span>
                </>
              )}
            </div>
            <h3 className="font-display font-bold text-lg sm:text-xl text-slate-900 mt-1">
              {analysis.matchTitle}
            </h3>
            {analysis.opponentName && (
              <p className="text-sm text-slate-600 mt-0.5">
                Lawan: <span className="font-semibold text-slate-900">{analysis.opponentName}</span> · Disusun oleh{' '}
                {analysis.createdBy}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTheaterMode((v) => !v)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {theaterMode ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
              <span>{theaterMode ? 'Mode Normal' : 'Mode Briefing Layar Luas'}</span>
            </button>

            {canManage && (
              <>
                <button
                  type="button"
                  disabled={togglingShare}
                  onClick={handleToggleShare}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                    analysis.sharedWithPlayers
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                      : 'bg-slate-100 border-slate-200 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {analysis.sharedWithPlayers ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
                  <span>{analysis.sharedWithPlayers ? 'Dibagikan ke Pemain' : 'Privat Pelatih'}</span>
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>{deleting ? 'Menghapus...' : 'Hapus'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Video Player & Key Moments Split */}
      <div className={`grid grid-cols-1 ${theaterMode ? '' : 'xl:grid-cols-12'} gap-5`}>
        <div className={theaterMode ? '' : 'xl:col-span-7'}>
          <div className="bg-slate-950 border border-slate-800 rounded-2xl overflow-hidden">
            {loadingVideo ? (
              <div className="aspect-video flex flex-col items-center justify-center text-slate-300 text-sm gap-2 p-6">
                <RefreshCw className="w-6 h-6 animate-spin text-emerald-400" />
                <span>Memuat pemutar video pertandingan...</span>
              </div>
            ) : streamUrl ? (
              <video
                ref={videoRef}
                src={streamUrl}
                controls
                playsInline
                preload="metadata"
                className="w-full aspect-video bg-black object-contain"
              />
            ) : (
              <div className="aspect-video flex flex-col items-center justify-center text-center p-6 text-slate-300">
                <VideoOff className="w-9 h-9 text-slate-500 mb-2" />
                <div className="font-semibold text-sm text-white">
                  {videoMissing ? 'File Video Tidak Tersedia di Server' : 'Video Belum Dapat Diputar'}
                </div>
                <p className="text-xs text-slate-400 mt-1 max-w-md">
                  File rekaman tidak ditemukan di penyimpanan server sementara, namun seluruh laporan taktis dan momen penting AI tetap tersimpan di bawah.
                </p>
              </div>
            )}
            <div className="px-4 py-2.5 bg-slate-900 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
              <span>
                Sumber: {analysis.sourceType === 'live_camera' ? 'Rekaman Live Kamera' : 'Video Unggahan'} ·{' '}
                <span className="font-mono tabular-nums">{formatFileSize(analysis.videoSizeBytes)}</span>
              </span>
              <span className="text-slate-400">Klik timestamp momen kunci untuk langsung memutar cuplikan</span>
            </div>
          </div>
        </div>

        {/* Clickable Key Moments Timeline */}
        <div className={theaterMode ? '' : 'xl:col-span-5'}>
          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 h-full flex flex-col">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-600" />
                <h4 className="font-display font-bold text-sm text-slate-900">
                  Momen Kunci Video ({analysis.keyMoments.length})
                </h4>
              </div>
              <span className="text-[11px] text-slate-500">Klik untuk putar</span>
            </div>

            {analysis.keyMoments.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                Tidak ada penanda waktu spesifik untuk rekaman ini.
              </div>
            ) : (
              <div className="mt-3 space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                {analysis.keyMoments.map((m, idx) => {
                  const meta = MOMENT_CATEGORY_META[m.category] || MOMENT_CATEGORY_META.peluang;
                  const isActive = activeMomentIdx === idx;
                  return (
                    <button
                      key={`${m.timestamp}-${idx}`}
                      type="button"
                      onClick={() => seekToSecond(m.seconds, idx)}
                      className={`w-full text-left p-3 rounded-xl border transition-colors ${
                        isActive
                          ? 'bg-emerald-50 border-emerald-400'
                          : 'bg-slate-50 border-slate-200 hover:bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-xs font-bold text-slate-900 tabular-nums">
                          <Play className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                          {m.timestamp}
                        </span>
                        <span className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </div>
                      <div className="font-semibold text-xs text-slate-900 mt-1.5">{m.title}</div>
                      {m.detail && <p className="text-xs text-slate-600 mt-1 leading-relaxed">{m.detail}</p>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tactical Report Breakdown */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-500">Ringkasan Taktis AI</div>
          <p className="text-sm text-slate-800 leading-relaxed mt-1.5 whitespace-pre-line">{analysis.summary}</p>
        </div>

        {(analysis.customGuidance || analysis.customInsights) && (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              <span>Analisis Khusus Sesuai Keterangan / Guiding Pelatih</span>
            </div>
            {analysis.customGuidance && (
              <div className="text-xs text-slate-500 mt-1">
                Arahan Pelatih: <span className="italic text-slate-700">&ldquo;{analysis.customGuidance}&rdquo;</span>
              </div>
            )}
            {analysis.customInsights && (
              <p className="text-sm text-slate-800 mt-2 leading-relaxed whitespace-pre-line">
                {analysis.customInsights}
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
          <div className="p-4 rounded-xl border border-slate-200 bg-white">
            <h4 className="font-display font-bold text-sm text-slate-900 flex items-center gap-2">
              <Target className="w-4 h-4 text-sky-600" />
              <span>Pola Permainan Lawan</span>
            </h4>
            <ul className="mt-2.5 space-y-1.5 text-xs text-slate-700 list-disc pl-4">
              {analysis.opponentPatterns.map((item, i) => (
                <li key={i} className="leading-relaxed">
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50/40">
            <h4 className="font-display font-bold text-sm text-emerald-950 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              <span>Kelemahan Lawan untuk Dieksploitasi</span>
            </h4>
            <ul className="mt-2.5 space-y-1.5 text-xs text-slate-800 list-disc pl-4">
              {analysis.opponentWeaknesses.map((item, i) => (
                <li key={i} className="leading-relaxed">
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl border border-rose-200 bg-rose-50/40">
            <h4 className="font-display font-bold text-sm text-rose-950 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-600" />
              <span>Kesalahan yang Banyak Dilakukan Tim Sendiri</span>
            </h4>
            <ul className="mt-2.5 space-y-1.5 text-xs text-slate-800 list-disc pl-4">
              {analysis.teamMistakes.map((item, i) => (
                <li key={i} className="leading-relaxed">
                  {item}
                </li>
              ))}
            </ul>
          </div>

          <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40">
            <h4 className="font-display font-bold text-sm text-amber-950 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-600" />
              <span>
                {analysis.momentMode === 'live_jeda'
                  ? 'Strategi Cepat Babak Berikutnya'
                  : 'Strategi & Persiapan Pertandingan Mendatang'}
              </span>
            </h4>
            <ul className="mt-2.5 space-y-1.5 text-xs text-slate-800 list-disc pl-4">
              {analysis.tacticalStrategy.map((item, i) => (
                <li key={i} className="leading-relaxed">
                  {item}
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Editable Coach Notes */}
        <div className="pt-3 border-t border-slate-200">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Catatan Tambahan Pelatih
            </span>
            {canManage && !editingNotes && (
              <button
                type="button"
                onClick={() => setEditingNotes(true)}
                className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
              >
                Edit Catatan
              </button>
            )}
          </div>

          {editingNotes && canManage ? (
            <div className="mt-2 space-y-2">
              <textarea
                rows={3}
                value={coachNotesDraft}
                onChange={(e) => setCoachNotesDraft(e.target.value)}
                placeholder="Tambahkan arahan spesifik ke pemain untuk sesi latihan atau briefing berikutnya..."
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingNotes}
                  onClick={handleSaveCoachNotes}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{savingNotes ? 'Menyimpan...' : 'Simpan Catatan'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCoachNotesDraft(analysis.coachNotes);
                    setEditingNotes(false);
                  }}
                  className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                >
                  Batal
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-slate-700 mt-1.5 whitespace-pre-line">
              {analysis.coachNotes || 'Belum ada catatan tambahan dari pelatih.'}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export const MatchAnalysisView: React.FC<MatchAnalysisViewProps> = ({
  analyses,
  role,
  coachSpecialty,
  clubSettings,
  actorName,
  onFeedback,
}) => {
  const defaultScope = useMemo((): ScheduleTargetGroup => {
    const scope = coachTeamScope(coachSpecialty);
    if (scope === 'putra' || scope === 'putri' || scope === 'gk') return scope;
    return 'all';
  }, [coachSpecialty]);

  // Capture source state
  const [sourceMode, setSourceMode] = useState<'live_camera' | 'upload'>('live_camera');
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recordingState, setRecordingState] = useState<'idle' | 'recording' | 'paused'>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);

  const [stagedBlob, setStagedBlob] = useState<Blob | null>(null);
  const [stagedMime, setStagedMime] = useState<string>('video/webm');
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);
  const [stagedDurationSec, setStagedDurationSec] = useState(0);

  // Match Context & AI Guiding Form
  const [matchTitle, setMatchTitle] = useState('');
  const [opponentName, setOpponentName] = useState('');
  const [matchDate, setMatchDate] = useState(getTodayIso);
  const [momentMode, setMomentMode] = useState<MatchAnalysisMomentMode>('pasca_pertandingan');
  const [targetGroup, setTargetGroup] = useState<ScheduleTargetGroup>(defaultScope);
  const [customGuidance, setCustomGuidance] = useState('');
  const [coachNotes, setCoachNotes] = useState('');
  const [sharedWithPlayers, setSharedWithPlayers] = useState(true);

  const [submittingStep, setSubmittingStep] = useState<'idle' | 'uploading' | 'analyzing' | 'saving'>('idle');

  // Saved Library & Filter State
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | MatchAnalysisMomentMode>('all');

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const elapsedRef = useRef(0);

  const stopCameraStream = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setRecordingState('idle');
  }, []);

  useEffect(() => {
    return () => {
      stopCameraStream();
    };
  }, [stopCameraStream]);

  useEffect(() => {
    return () => {
      if (stagedPreviewUrl) {
        URL.revokeObjectURL(stagedPreviewUrl);
      }
    };
  }, [stagedPreviewUrl]);

  const filteredAnalyses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return analyses.filter((item) => {
      if (modeFilter !== 'all' && item.momentMode !== modeFilter) return false;
      if (!q) return true;
      return (
        item.matchTitle.toLowerCase().includes(q) ||
        item.opponentName.toLowerCase().includes(q) ||
        item.customGuidance.toLowerCase().includes(q)
      );
    });
  }, [analyses, modeFilter, searchTerm]);

  const selectedAnalysis = useMemo(() => {
    if (filteredAnalyses.length === 0) return null;
    if (selectedId) {
      const found = filteredAnalyses.find((a) => a.id === selectedId);
      if (found) return found;
    }
    return filteredAnalyses[0];
  }, [filteredAnalyses, selectedId]);

  const startCameraPreview = async (preferredFacing = facingMode) => {
    setCameraError(null);
    stopCameraStream();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Browser atau perangkat ini tidak mendukung perekaman kamera langsung.');
      return;
    }

    try {
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: preferredFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: preferredFacing },
          audio: false,
        });
      }
      mediaStreamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          void liveVideoRef.current.play().catch(() => {});
        }
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Izin kamera ditolak.';
      setCameraError(`Tidak dapat mengakses kamera: ${msg}. Anda tetap dapat mengunggah video rekaman.`);
    }
  };

  const handleToggleFacing = async () => {
    const next = facingMode === 'environment' ? 'user' : 'environment';
    setFacingMode(next);
    if (cameraActive && recordingState === 'idle') {
      await startCameraPreview(next);
    }
  };

  const startRecording = () => {
    const stream = mediaStreamRef.current;
    if (!stream) return;
    if (typeof MediaRecorder === 'undefined') {
      setCameraError('Perangkat tidak mendukung perekaman MediaRecorder. Gunakan fitur Unggah Video.');
      return;
    }

    if (stagedPreviewUrl) {
      URL.revokeObjectURL(stagedPreviewUrl);
      setStagedPreviewUrl(null);
    }
    setStagedBlob(null);
    setStagedDurationSec(0);
    chunksRef.current = [];
    elapsedRef.current = 0;
    setElapsedSec(0);

    const mimeType = pickSupportedRecorderMime();
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType,
        videoBitsPerSecond: 1_500_000,
      });
    } catch {
      recorder = new MediaRecorder(stream);
    }

    recorder.ondataavailable = (evt) => {
      if (evt.data && evt.data.size > 0) {
        chunksRef.current.push(evt.data);
      }
    };

    recorder.onstop = () => {
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const finalMime = (recorder.mimeType || mimeType || 'video/webm').split(';')[0].trim().toLowerCase();
      const blob = new Blob(chunksRef.current, { type: finalMime });
      chunksRef.current = [];
      if (blob.size > 0) {
        const previewUrl = URL.createObjectURL(blob);
        setStagedBlob(blob);
        setStagedMime(finalMime);
        setStagedPreviewUrl(previewUrl);
        setStagedDurationSec(elapsedRef.current);
      }
      setRecordingState('idle');
    };

    recorderRef.current = recorder;
    recorder.start(1000);
    setRecordingState('recording');

    timerRef.current = window.setInterval(() => {
      elapsedRef.current += 1;
      setElapsedSec(elapsedRef.current);
    }, 1000);
  };

  const pauseOrResumeRecording = () => {
    const rec = recorderRef.current;
    if (!rec) return;
    if (rec.state === 'recording') {
      rec.pause();
      if (timerRef.current) {
        window.clearInterval(timerRef.current);
        timerRef.current = null;
      }
      setRecordingState('paused');
    } else if (rec.state === 'paused') {
      rec.resume();
      setRecordingState('recording');
      timerRef.current = window.setInterval(() => {
        elapsedRef.current += 1;
        setElapsedSec(elapsedRef.current);
      }, 1000);
    }
  };

  const stopRecording = () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
  };

  const handleVideoFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > MAX_VIDEO_BYTES) {
      onFeedback('Ukuran video maksimal 120 MB agar pemrosesan AI berjalan optimal.', true);
      return;
    }

    if (stagedPreviewUrl) {
      URL.revokeObjectURL(stagedPreviewUrl);
    }
    const mime = (file.type || 'video/mp4').split(';')[0].trim().toLowerCase();
    const previewUrl = URL.createObjectURL(file);
    setStagedBlob(file);
    setStagedMime(mime);
    setStagedPreviewUrl(previewUrl);
    setStagedDurationSec(0);
    if (!matchTitle.trim()) {
      const cleanName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80);
      setMatchTitle(cleanName);
    }
  };

  const clearStagedVideo = () => {
    if (stagedPreviewUrl) {
      URL.revokeObjectURL(stagedPreviewUrl);
    }
    setStagedBlob(null);
    setStagedPreviewUrl(null);
    setStagedDurationSec(0);
  };

  const handleSubmitAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stagedBlob) {
      onFeedback('Rekam video live atau unggah file rekaman pertandingan terlebih dahulu.', true);
      return;
    }
    if (stagedBlob.size > MAX_VIDEO_BYTES) {
      onFeedback('Ukuran video melebihi batas 120 MB.', true);
      return;
    }
    const cleanTitle = matchTitle.trim() || `Analisis Laga ${matchDate}`;

    setSubmittingStep('uploading');
    let uploadedVideoId = '';
    try {
      const uploaded = await uploadMatchVideoFile(stagedBlob, stagedMime);
      uploadedVideoId = uploaded.videoId;

      setSubmittingStep('analyzing');
      const aiResult = await analyzeMatchVideoAi({
        videoId: uploaded.videoId,
        matchTitle: cleanTitle,
        opponentName: opponentName.trim(),
        matchDate,
        momentMode,
        targetGroup,
        customGuidance: customGuidance.trim(),
        teamName: clubSettings.teamName,
      });

      setSubmittingStep('saving');
      const newId = await createMatchAnalysis({
        matchTitle: cleanTitle,
        opponentName: opponentName.trim(),
        matchDate,
        momentMode,
        targetGroup,
        customGuidance: customGuidance.trim(),
        videoId: uploaded.videoId,
        videoMimeType: uploaded.mimeType,
        videoSizeBytes: uploaded.sizeBytes,
        durationSeconds: stagedDurationSec,
        sourceType: sourceMode,
        summary: aiResult.summary,
        opponentPatterns: aiResult.opponentPatterns,
        opponentWeaknesses: aiResult.opponentWeaknesses,
        teamMistakes: aiResult.teamMistakes,
        tacticalStrategy: aiResult.tacticalStrategy,
        customInsights: aiResult.customInsights,
        keyMoments: aiResult.keyMoments,
        coachNotes: coachNotes.trim(),
        sharedWithPlayers,
        createdBy: actorName,
        createdByRole: role === 'admin' ? 'admin' : 'coach',
      });

      setSelectedId(newId);
      clearStagedVideo();
      stopCameraStream();
      setMatchTitle('');
      setOpponentName('');
      setCustomGuidance('');
      setCoachNotes('');
      onFeedback('Video disimpan dan analisis taktis AI siap ditinjau bersama pemain!');
    } catch (err) {
      if (uploadedVideoId) {
        // Best-effort cleanup if AI step failed before saving analysis doc
        import('../lib/firebase').then(async ({ auth }) => {
          const tok = await auth.currentUser?.getIdToken().catch(() => '');
          if (tok) {
            await fetch(`/api/match-videos/${encodeURIComponent(uploadedVideoId)}`, {
              method: 'DELETE',
              headers: { Authorization: `Bearer ${tok}` },
            }).catch(() => {});
          }
        }).catch(() => {});
      }
      onFeedback(err instanceof Error ? err.message : 'Gagal menganalisis video pertandingan.', true);
    } finally {
      setSubmittingStep('idle');
    }
  };

  const isBusy = submittingStep !== 'idle';

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-xl text-slate-900">
            Analisis Video Pertandingan AI
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            Rekam langsung dari pinggir lapangan atau unggah video rekaman untuk menganalisis pola lawan, celah kelemahan, kesalahan tim sendiri, dan menyusun strategi tanding.
          </p>
        </div>
        <div className="flex items-center gap-4 text-xs text-slate-600 shrink-0">
          <div className="px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200">
            <span className="text-slate-500">Total Arsip Analisis</span>
            <div className="font-mono font-bold text-base text-slate-900 tabular-nums">{analyses.length}</div>
          </div>
        </div>
      </div>

      {/* Capture & Guiding Studio */}
      <form onSubmit={handleSubmitAnalysis} className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h3 className="font-display font-bold text-base text-slate-900">
              1. Sumber Video Pertandingan
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Pilih rekam langsung saat laga/jeda babak atau unggah klip rekaman (maks. 120 MB).
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-slate-200 p-1 bg-slate-50 self-start">
            <button
              type="button"
              onClick={() => {
                setSourceMode('live_camera');
                clearStagedVideo();
              }}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                sourceMode === 'live_camera' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Rekam Video Live</span>
            </button>
            <button
              type="button"
              onClick={() => {
                stopCameraStream();
                setSourceMode('upload');
                clearStagedVideo();
              }}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                sourceMode === 'upload' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Unggah Rekaman</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Video Capture / Preview */}
          <div className="lg:col-span-6 space-y-3">
            {stagedPreviewUrl ? (
              <div className="space-y-2.5">
                <div className="bg-slate-950 rounded-2xl overflow-hidden border border-slate-800">
                  <video
                    src={stagedPreviewUrl}
                    controls
                    playsInline
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      if (Number.isFinite(d) && d > 0) {
                        setStagedDurationSec(Math.round(d));
                      }
                    }}
                    className="w-full aspect-video bg-black object-contain"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-slate-600 font-mono tabular-nums">
                    Siap Dianalisis · {formatSecondsMmSs(stagedDurationSec)} ·{' '}
                    {formatFileSize(stagedBlob?.size || 0)}
                  </span>
                  <button
                    type="button"
                    onClick={clearStagedVideo}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 font-semibold text-slate-700"
                  >
                    {sourceMode === 'live_camera' ? 'Rekam Ulang' : 'Ganti File Video'}
                  </button>
                </div>
              </div>
            ) : sourceMode === 'live_camera' ? (
              <div className="space-y-3">
                <div className="relative bg-slate-950 rounded-2xl overflow-hidden border border-slate-800 aspect-video flex items-center justify-center">
                  {cameraActive ? (
                    <video
                      ref={liveVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="text-center p-6 max-w-sm">
                      <Video className="w-10 h-10 text-slate-500 mx-auto mb-2.5" />
                      <div className="text-sm font-semibold text-white">Kamera Live Belum Aktif</div>
                      <p className="text-xs text-slate-400 mt-1">
                        Aktifkan kamera untuk merekam jalannya pertandingan secara langsung, lalu hentikan rekaman untuk langsung dianalisis AI.
                      </p>
                      <button
                        type="button"
                        onClick={() => startCameraPreview(facingMode)}
                        className="mt-4 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2"
                      >
                        <Camera className="w-4 h-4" />
                        <span>Buka Kamera Live</span>
                      </button>
                    </div>
                  )}

                  {cameraActive && (
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
                      <div className="px-2.5 py-1 rounded-lg bg-slate-950/80 border border-white/15 text-white text-xs font-mono tabular-nums inline-flex items-center gap-2">
                        {recordingState === 'recording' && (
                          <span className="w-2 h-2 rounded-full bg-rose-500" />
                        )}
                        <span>
                          {recordingState === 'recording'
                            ? `REC ${formatSecondsMmSs(elapsedSec)}`
                            : recordingState === 'paused'
                              ? `JEDA ${formatSecondsMmSs(elapsedSec)}`
                              : 'SIAP REKAM'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {cameraError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                    {cameraError}
                  </div>
                )}

                {cameraActive && (
                  <div className="flex flex-wrap items-center gap-2">
                    {recordingState === 'idle' ? (
                      <>
                        <button
                          type="button"
                          onClick={startRecording}
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-2"
                        >
                          <Video className="w-4 h-4" />
                          <span>Mulai Rekam Pertandingan</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleToggleFacing}
                          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <SwitchCamera className="w-4 h-4" />
                          <span>{facingMode === 'environment' ? 'Kamera Belakang' : 'Kamera Depan'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopCameraStream}
                          className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-medium"
                        >
                          Tutup Kamera
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={pauseOrResumeRecording}
                          className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          {recordingState === 'paused' ? <Play className="w-4 h-4" /> : <Pause className="w-4 h-4" />}
                          <span>{recordingState === 'paused' ? 'Lanjut Rekam' : 'Jeda'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={stopRecording}
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                          <Square className="w-3.5 h-3.5 fill-current" />
                          <span>Stop &amp; Tinjau Video</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <label className="block aspect-video rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100/70 transition-colors cursor-pointer flex flex-col items-center justify-center p-6 text-center">
                <Film className="w-10 h-10 text-slate-400 mb-2.5" />
                <span className="font-display font-bold text-sm text-slate-900">
                  Pilih Video Rekaman Pertandingan
                </span>
                <span className="text-xs text-slate-500 mt-1">
                  Format MP4, WebM, MOV, atau OGG · Maksimal 120 MB
                </span>
                <span className="mt-4 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold">
                  Pilih File Video
                </span>
                <input
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/ogg,.mp4,.webm,.mov,.m4v,.ogv"
                  onChange={handleVideoFileSelected}
                  className="hidden"
                />
              </label>
            )}
          </div>

          {/* Right: Context & Custom AI Guidance Form */}
          <div className="lg:col-span-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Judul Pertandingan / Sesi
                </label>
                <input
                  type="text"
                  required
                  value={matchTitle}
                  onChange={(e) => setMatchTitle(e.target.value)}
                  placeholder="Misal: Babak 1 vs SMPN 1 Ciamis"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Tim Lawan
                </label>
                <input
                  type="text"
                  value={opponentName}
                  onChange={(e) => setOpponentName(e.target.value)}
                  placeholder="Misal: Futsal SMPN 1 Ciamis"
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal</label>
                <input
                  type="date"
                  value={matchDate}
                  onChange={(e) => setMatchDate(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Momen Analisis</label>
                <select
                  value={momentMode}
                  onChange={(e) => setMomentMode(e.target.value as MatchAnalysisMomentMode)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="live_jeda">Saat Laga / Jeda Babak</option>
                  <option value="pasca_pertandingan">Pasca Pertandingan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kelompok Tim</label>
                <select
                  value={targetGroup}
                  onChange={(e) => setTargetGroup(e.target.value as ScheduleTargetGroup)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white"
                >
                  <option value="all">Semua Tim</option>
                  <option value="putra">Tim Putra</option>
                  <option value="putri">Tim Putri</option>
                  <option value="gk">Khusus Kiper (GK)</option>
                  <option value="seleksi">Tim Seleksi Turnamen</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Keterangan Khusus / Guiding AI (Opsional)
              </label>
              <textarea
                rows={3}
                value={customGuidance}
                onChange={(e) => setCustomGuidance(e.target.value)}
                placeholder="Tulis fokus analisis yang diinginkan untuk memandu AI, misal: 'Perhatikan kenapa sisi flank kiri sering ditembus dan cek pola pressing lawan di 5 menit terakhir'..."
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {GUIDING_PRESETS.map((preset, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() =>
                      setCustomGuidance((prev) => (prev.trim() ? `${prev.trim()} ${preset}` : preset))
                    }
                    className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-700 text-left"
                  >
                    + {preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Catatan Tambahan Pelatih (Opsional)
              </label>
              <input
                type="text"
                value={coachNotes}
                onChange={(e) => setCoachNotes(e.target.value)}
                placeholder="Catatan singkat briefing tim atau poin penekanan ke pemain..."
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sharedWithPlayers}
                  onChange={(e) => setSharedWithPlayers(e.target.checked)}
                  className="w-4 h-4 rounded accent-emerald-600"
                />
                <span>Simpan &amp; bagikan video agar bisa diputar pemain</span>
              </label>

              <button
                type="submit"
                disabled={isBusy || !stagedBlob}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:bg-slate-300 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 transition-colors"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {submittingStep === 'uploading'
                    ? 'Mengunggah Video...'
                    : submittingStep === 'analyzing'
                      ? 'AI Sedang Menganalisis Video...'
                      : submittingStep === 'saving'
                        ? 'Menyimpan Analisis...'
                        : 'Analisis Video dengan AI & Simpan'}
                </span>
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Saved Video & Analysis Library */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display font-bold text-lg text-slate-900">
            Arsip Video &amp; Laporan Taktis ({filteredAnalyses.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Cari laga atau lawan..."
                className="min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value as 'all' | MatchAnalysisMomentMode)}
              className="min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs"
            >
              <option value="all">Semua Momen</option>
              <option value="live_jeda">Saat Laga / Jeda</option>
              <option value="pasca_pertandingan">Pasca Pertandingan</option>
            </select>
          </div>
        </div>

        {filteredAnalyses.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center">
            <Film className="w-10 h-10 text-slate-300 mx-auto mb-3" />
            <div className="font-display font-bold text-base text-slate-900">
              Belum Ada Video Analisis Pertandingan
            </div>
            <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
              Rekam langsung jalannya laga atau unggah video rekaman di atas. Hasil analisis AI beserta videonya akan tersimpan di sini dan dapat diputar kepada pemain.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            {/* List of saved analyses */}
            <div className="lg:col-span-4 space-y-2.5">
              {filteredAnalyses.map((item) => {
                const isSelected = selectedAnalysis?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`w-full text-left p-4 rounded-2xl border transition-colors ${
                      isSelected
                        ? 'bg-slate-900 border-slate-900 text-white'
                        : 'bg-white border-slate-200 text-slate-900 hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className={`font-mono tabular-nums ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                        {item.matchDate || '-'}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-md font-semibold ${
                          isSelected
                            ? item.sharedWithPlayers
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : 'bg-slate-700 text-slate-300'
                            : item.sharedWithPlayers
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-slate-100 text-slate-600'
                        }`}
                      >
                        {item.sharedWithPlayers ? 'Untuk Pemain' : 'Privat Staff'}
                      </span>
                    </div>
                    <div className="font-display font-bold text-sm mt-1.5 line-clamp-2">{item.matchTitle}</div>
                    <div className={`text-xs mt-1 ${isSelected ? 'text-slate-300' : 'text-slate-500'}`}>
                      {item.opponentName ? `vs ${item.opponentName} · ` : ''}
                      {item.keyMoments.length} momen kunci
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Selected video + tactical breakdown */}
            <div className="lg:col-span-8">
              {selectedAnalysis && (
                <MatchAnalysisPlayerDetail
                  analysis={selectedAnalysis}
                  canManage
                  onFeedback={onFeedback}
                  onDeleted={() => setSelectedId(null)}
                />
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
