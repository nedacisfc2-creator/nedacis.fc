import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  FileDown,
  Lock,
  MapPin,
  Plus,
  Save,
  Search,
  Trash2,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import type {
  AttendanceRecord,
  ClubSettings,
  Coach,
  CoachSpecialty,
  FutsalPosition,
  Player,
  ScheduleTargetGroup,
  SelectedPlayerEntry,
  SelectionEventType,
  SelectionSquadGroup,
  SelectionStatus,
  TeamSelection,
  TrainingSchedule,
  UserRole,
} from '../types';
import {
  createTeamSelection,
  deleteTeamSelection,
  updateTeamSelection,
} from '../lib/firestoreStore';
import { scheduleTargetLabel } from '../lib/coachOrder';
import { getFutAttributesForPosition } from '../lib/futAttributes';
import { downloadTeamSelectionPdf } from '../lib/exportUtils';

interface TeamSelectionViewProps {
  role: UserRole;
  coachSpecialty?: CoachSpecialty;
  players: Player[];
  allPlayers: Player[];
  coaches: Coach[];
  schedules: TrainingSchedule[];
  attendance: AttendanceRecord[];
  teamSelections: TeamSelection[];
  currentSemester: string;
  clubSettings: ClubSettings;
  actorName: string;
  onFeedback: (msg: string, isError?: boolean) => void;
}

type SortCriterion = 'ovr' | 'attendance' | 'contribution' | 'name';

const EVENT_TYPE_LABELS: Record<SelectionEventType, string> = {
  turnamen: 'Turnamen / Kejuaraan',
  pertandingan: 'Pertandingan Resmi',
  ujicoba: 'Uji Coba / Sparring',
};

const GROUP_META: Array<{
  key: SelectionSquadGroup;
  title: string;
  shortLabel: string;
  hint: string;
  headerClass: string;
}> = [
  {
    key: 'inti',
    title: 'Skuad Inti / Lineup Utama',
    shortLabel: 'Inti',
    hint: 'Pemain utama yang diproyeksikan turun sejak menit awal.',
    headerClass: 'bg-emerald-900 text-white',
  },
  {
    key: 'cadangan',
    title: 'Pemain Cadangan (Rotasi)',
    shortLabel: 'Cadangan',
    hint: 'Pemain rotasi paket kedua & pelapis resmi di bangku cadangan.',
    headerClass: 'bg-slate-900 text-white',
  },
  {
    key: 'standby',
    title: 'Daftar Tunggu / Standby',
    shortLabel: 'Standby',
    hint: 'Pemain cadangan tambahan apabila ada pemain inti/cadangan berhalangan.',
    headerClass: 'bg-slate-700 text-white',
  },
];

function getTodayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const TeamSelectionView: React.FC<TeamSelectionViewProps> = ({
  role,
  coachSpecialty,
  players,
  allPlayers,
  coaches,
  schedules,
  attendance,
  teamSelections,
  currentSemester,
  clubSettings,
  actorName,
  onFeedback,
}) => {
  const defaultScope: ScheduleTargetGroup = useMemo(() => {
    if (role === 'coach') {
      if (coachSpecialty === 'putra' || coachSpecialty === 'asisten_putra') return 'putra';
      if (coachSpecialty === 'putri' || coachSpecialty === 'asisten_putri') return 'putri';
      if (coachSpecialty === 'gk') return 'gk';
    }
    return 'putra';
  }, [role, coachSpecialty]);

  const isScopeLocked =
    role === 'coach' &&
    coachSpecialty !== undefined &&
    coachSpecialty !== 'all';

  const canEditSelection = (sel: TeamSelection): boolean => {
    if (role === 'admin' || coachSpecialty === 'all') return true;
    if (coachSpecialty === 'putra' || coachSpecialty === 'asisten_putra') return sel.targetGroup === 'putra';
    if (coachSpecialty === 'putri' || coachSpecialty === 'asisten_putri') return sel.targetGroup === 'putri';
    if (coachSpecialty === 'gk') return sel.targetGroup === 'gk';
    return false;
  };

  // Prioritize selections matching user's scope first, then others
  const orderedSelections = useMemo(() => {
    return [...teamSelections].sort((a, b) => {
      const aOwn = canEditSelection(a) ? 0 : 1;
      const bOwn = canEditSelection(b) ? 0 : 1;
      if (aOwn !== bOwn) return aOwn - bOwn;
      return b.eventDate.localeCompare(a.eventDate) || b.updatedAt.localeCompare(a.updatedAt);
    });
  }, [teamSelections, role, coachSpecialty]);

  const [selectedId, setSelectedId] = useState<string>('');
  const [showCreatePanel, setShowCreatePanel] = useState(false);

  // Create form state
  const [newTitle, setNewTitle] = useState('');
  const [newEventType, setNewEventType] = useState<SelectionEventType>('turnamen');
  const [newEventDate, setNewEventDate] = useState(getTodayIso);
  const [newLocation, setNewLocation] = useState('GOR Ciamis Arena');
  const [newTargetGroup, setNewTargetGroup] = useState<ScheduleTargetGroup>(defaultScope);
  const [newNotes, setNewNotes] = useState('');
  const [creating, setCreating] = useState(false);

  // Active editor draft state
  const [draftTitle, setDraftTitle] = useState('');
  const [draftEventType, setDraftEventType] = useState<SelectionEventType>('turnamen');
  const [draftEventDate, setDraftEventDate] = useState('');
  const [draftLocation, setDraftLocation] = useState('');
  const [draftTargetGroup, setDraftTargetGroup] = useState<ScheduleTargetGroup>('putra');
  const [draftStatus, setDraftStatus] = useState<SelectionStatus>('draft');
  const [draftNotes, setDraftNotes] = useState('');
  const [draftEntries, setDraftEntries] = useState<SelectedPlayerEntry[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Player pool filters
  const [searchQuery, setSearchQuery] = useState('');
  const [posFilter, setPosFilter] = useState<'ALL' | FutsalPosition>('ALL');
  const [statusFilter, setStatusFilter] = useState<'aktif_only' | 'all'>('aktif_only');
  const [sortBy, setSortBy] = useState<SortCriterion>('ovr');

  useEffect(() => {
    setNewTargetGroup(defaultScope);
  }, [defaultScope]);

  // Select first available selection automatically
  useEffect(() => {
    if (orderedSelections.length === 0) {
      setSelectedId('');
      return;
    }
    if (!selectedId || !orderedSelections.some((s) => s.id === selectedId)) {
      setSelectedId(orderedSelections[0].id);
    }
  }, [orderedSelections, selectedId]);

  const activeSelection = useMemo(
    () => orderedSelections.find((s) => s.id === selectedId) || null,
    [orderedSelections, selectedId]
  );

  // Sync draft editor when switching selected agenda (unless currently dirty on same id)
  useEffect(() => {
    if (!activeSelection) return;
    setDraftTitle(activeSelection.title);
    setDraftEventType(activeSelection.eventType);
    setDraftEventDate(activeSelection.eventDate);
    setDraftLocation(activeSelection.location);
    setDraftTargetGroup(activeSelection.targetGroup);
    setDraftStatus(activeSelection.status);
    setDraftNotes(activeSelection.notes);
    setDraftEntries(activeSelection.entries.map((e) => ({ ...e })));
    setDirty(false);
    setConfirmDeleteId(null);
  }, [activeSelection?.id, activeSelection?.updatedAt]);

  // Attendance calculation per player for current semester
  const attendancePctMap = useMemo(() => {
    const semSchedules = schedules.filter(
      (s) => s.semester === currentSemester && (s.status === 'selesai' || s.status === 'berlangsung')
    );
    const map = new Map<string, number>();
    if (semSchedules.length === 0) {
      allPlayers.forEach((p) => map.set(p.id, 100));
      return map;
    }
    const schIds = new Set(semSchedules.map((s) => s.id));
    const counts = new Map<string, number>();
    attendance.forEach((a) => {
      if (schIds.has(a.scheduleId) && a.status === 'hadir') {
        counts.set(a.playerId, (counts.get(a.playerId) || 0) + 1);
      }
    });
    allPlayers.forEach((p) => {
      const present = counts.get(p.id) || 0;
      map.set(p.id, Math.round((present / semSchedules.length) * 100));
    });
    return map;
  }, [allPlayers, attendance, schedules, currentSemester]);

  const playerMap = useMemo(() => new Map(allPlayers.map((p) => [p.id, p])), [allPlayers]);

  // Pool filtered by agenda targetGroup + user's visiblePlayers scope
  const poolPlayers = useMemo(() => {
    const target = activeSelection ? draftTargetGroup : defaultScope;
    const base = players.filter((p) => {
      if (target === 'putra') return p.gender !== 'Putri';
      if (target === 'putri') return p.gender === 'Putri';
      if (target === 'gk') return p.position === 'GK';
      return true;
    });

    const q = searchQuery.trim().toLowerCase();
    const filtered = base.filter((p) => {
      if (statusFilter === 'aktif_only' && p.status !== 'aktif') return false;
      if (posFilter !== 'ALL' && p.position !== posFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.nisn.toLowerCase().includes(q) ||
        p.className.toLowerCase().includes(q) ||
        String(p.jerseyNumber).includes(q)
      );
    });

    return filtered.sort((a, b) => {
      if (sortBy === 'attendance') {
        const diff = (attendancePctMap.get(b.id) ?? 100) - (attendancePctMap.get(a.id) ?? 100);
        if (diff !== 0) return diff;
      } else if (sortBy === 'contribution') {
        const diff = b.goals + b.assists - (a.goals + a.assists);
        if (diff !== 0) return diff;
      } else if (sortBy === 'name') {
        return a.name.localeCompare(b.name);
      }
      return b.ovr - a.ovr || a.name.localeCompare(b.name);
    });
  }, [
    players,
    activeSelection,
    draftTargetGroup,
    defaultScope,
    searchQuery,
    statusFilter,
    posFilter,
    sortBy,
    attendancePctMap,
  ]);

  const entryByPlayerId = useMemo(
    () => new Map(draftEntries.map((e) => [e.playerId, e])),
    [draftEntries]
  );

  // Positional composition & average OVR metrics
  const squadMetrics = useMemo(() => {
    const posCounts: Record<FutsalPosition, number> = { GK: 0, ANC: 0, FLK: 0, PIV: 0 };
    let totalOvr = 0;
    let ovrCount = 0;
    draftEntries.forEach((e) => {
      const p = playerMap.get(e.playerId);
      if (p) {
        posCounts[p.position] = (posCounts[p.position] || 0) + 1;
        totalOvr += p.ovr;
        ovrCount++;
      }
    });
    return {
      total: draftEntries.length,
      avgOvr: ovrCount > 0 ? Math.round(totalOvr / ovrCount) : 0,
      posCounts,
      intiCount: draftEntries.filter((e) => e.group === 'inti').length,
      cadanganCount: draftEntries.filter((e) => e.group === 'cadangan').length,
      standbyCount: draftEntries.filter((e) => e.group === 'standby').length,
    };
  }, [draftEntries, playerMap]);

  const editable = activeSelection ? canEditSelection(activeSelection) : false;

  const handleAssignPlayer = (playerId: string, group: SelectionSquadGroup) => {
    if (!editable) return;
    setDraftEntries((prev) => {
      const idx = prev.findIndex((e) => e.playerId === playerId);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], group };
        return next;
      }
      if (prev.length >= 60) {
        onFeedback('Maksimal 60 pemain per daftar seleksi tim.', true);
        return prev;
      }
      return [...prev, { playerId, group }];
    });
    setDirty(true);
  };

  const handleRemoveEntry = (playerId: string) => {
    if (!editable) return;
    setDraftEntries((prev) => prev.filter((e) => e.playerId !== playerId));
    setDirty(true);
  };

  const handleRoleNoteChange = (playerId: string, roleNote: string) => {
    if (!editable) return;
    const trimmed = roleNote.slice(0, 80);
    setDraftEntries((prev) =>
      prev.map((e) => (e.playerId === playerId ? { ...e, roleNote: trimmed } : e))
    );
    setDirty(true);
  };

  const handleCreateSelection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || creating) return;
    setCreating(true);
    try {
      const created = await createTeamSelection({
        title: newTitle.trim(),
        eventType: newEventType,
        eventDate: newEventDate || getTodayIso(),
        location: newLocation.trim() || 'Lapangan Futsal',
        targetGroup: isScopeLocked ? defaultScope : newTargetGroup,
        status: 'draft',
        notes: newNotes.trim(),
        entries: [],
        createdBy: actorName,
      });
      setShowCreatePanel(false);
      setNewTitle('');
      setNewNotes('');
      setSelectedId(created.id);
      onFeedback(`Agenda seleksi "${created.title}" berhasil dibuat. Silakan pilih pemain ke skuad.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal membuat agenda seleksi.', true);
    } finally {
      setCreating(false);
    }
  };

  const handleSaveChanges = async () => {
    if (!activeSelection || !editable || saving) return;
    if (!draftTitle.trim()) {
      onFeedback('Judul pertandingan/turnamen wajib diisi.', true);
      return;
    }
    setSaving(true);
    try {
      await updateTeamSelection(
        activeSelection.id,
        {
          title: draftTitle.trim(),
          eventType: draftEventType,
          eventDate: draftEventDate || getTodayIso(),
          location: draftLocation.trim(),
          targetGroup: isScopeLocked ? activeSelection.targetGroup : draftTargetGroup,
          status: draftStatus,
          notes: draftNotes.trim(),
          entries: draftEntries,
        },
        activeSelection
      );
      setDirty(false);
      onFeedback(`Susunan skuad "${draftTitle.trim()}" berhasil disimpan ke Cloud.`);
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menyimpan susunan tim.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSelection = async (id: string) => {
    if (deleting) return;
    setDeleting(true);
    try {
      await deleteTeamSelection(id);
      setConfirmDeleteId(null);
      if (selectedId === id) setSelectedId('');
      onFeedback('Agenda seleksi tim berhasil dihapus.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal menghapus agenda seleksi.', true);
    } finally {
      setDeleting(false);
    }
  };

  const handleExportPdf = async () => {
    if (!activeSelection || exportingPdf) return;
    setExportingPdf(true);
    try {
      const snapshotForPdf: TeamSelection = {
        ...activeSelection,
        title: draftTitle || activeSelection.title,
        eventType: draftEventType,
        eventDate: draftEventDate,
        location: draftLocation,
        targetGroup: draftTargetGroup,
        status: draftStatus,
        notes: draftNotes,
        entries: draftEntries,
      };
      await downloadTeamSelectionPdf(snapshotForPdf, allPlayers, coaches, clubSettings);
      onFeedback('Daftar skuad seleksi berhasil diekspor ke PDF.');
    } catch (err) {
      onFeedback(err instanceof Error ? err.message : 'Gagal mengekspor PDF skuad.', true);
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Bar Contract */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-emerald-700">
            <Trophy className="w-4 h-4 shrink-0" />
            <span>Seleksi Tim & Pengelompokan Skuad</span>
          </div>
          <h1 className="font-display font-bold text-lg sm:text-xl text-slate-900 mt-1">
            Pemilihan Pemain Pertandingan & Turnamen
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 mt-0.5">
            Pilih pemain berdasarkan performa FUT & kehadiran, lalu kelompokkan ke Skuad Inti, Cadangan, atau Daftar Tunggu.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {activeSelection && (
            <button
              type="button"
              onClick={handleExportPdf}
              disabled={exportingPdf || draftEntries.length === 0}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-50 text-xs font-semibold text-slate-800 flex items-center gap-2 whitespace-nowrap"
            >
              <FileDown className="w-4 h-4 text-emerald-700" />
              <span>{exportingPdf ? 'Menyiapkan...' : 'Ekspor PDF Skuad'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setShowCreatePanel((v) => !v)}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap transition-colors"
          >
            {showCreatePanel ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            <span>{showCreatePanel ? 'Tutup Form' : 'Buat Seleksi Baru'}</span>
          </button>
        </div>
      </div>

      {/* Create New Selection Form */}
      {showCreatePanel && (
        <form
          onSubmit={handleCreateSelection}
          className="bg-white rounded-2xl border border-emerald-200 p-4 sm:p-5 space-y-4"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <div>
              <h2 className="font-display font-bold text-base text-slate-900">
                Agenda Seleksi Pertandingan / Turnamen Baru
              </h2>
              <p className="text-xs text-slate-500">
                Buat wadah seleksi lalu susun komposisi pemain inti dan cadangan.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Turnamen / Pertandingan *
              </label>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Mis. Piala Bupati Ciamis U-15 2026"
                maxLength={160}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jenis Agenda</label>
              <select
                value={newEventType}
                onChange={(e) => setNewEventType(e.target.value as SelectionEventType)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="turnamen">Turnamen / Kejuaraan</option>
                <option value="pertandingan">Pertandingan Resmi</option>
                <option value="ujicoba">Uji Coba / Sparring</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori Tim</label>
              <select
                value={isScopeLocked ? defaultScope : newTargetGroup}
                disabled={isScopeLocked}
                onChange={(e) => setNewTargetGroup(e.target.value as ScheduleTargetGroup)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm bg-white disabled:bg-slate-100 disabled:text-slate-600 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="putra">Tim Putra</option>
                <option value="putri">Tim Putri</option>
                <option value="gk">Penjaga Gawang (GK)</option>
                <option value="all">Semua Tim (Putra & Putri)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Pelaksanaan</label>
              <input
                type="date"
                value={newEventDate}
                onChange={(e) => setNewEventDate(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Lokasi / GOR</label>
              <input
                type="text"
                value={newLocation}
                onChange={(e) => setNewLocation(e.target.value)}
                placeholder="GOR Ciamis Arena"
                maxLength={160}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Kriteria (Opsional)</label>
              <input
                type="text"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Mis. Prioritas kehadiran >= 80%, bawa 2 GK dan 10 outfield"
                maxLength={600}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowCreatePanel(false)}
              className="min-h-[40px] px-4 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={creating || !newTitle.trim()}
              className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>{creating ? 'Menyimpan...' : 'Buat Agenda Seleksi'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Saved Selections Selector */}
      {orderedSelections.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-3">
          <div className="w-12 h-12 rounded-xl bg-slate-100 text-slate-600 mx-auto flex items-center justify-center">
            <ClipboardList className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-display font-bold text-base text-slate-900">
              Belum Ada Daftar Seleksi Tim
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto mt-1">
              Buat agenda pertandingan atau turnamen pertama untuk mulai mengelompokkan pemain inti, cadangan, dan standby.
            </p>
          </div>
          {!showCreatePanel && (
            <button
              type="button"
              onClick={() => setShowCreatePanel(true)}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>Buat Seleksi Pertama</span>
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 mb-2.5 flex items-center justify-between">
              <span>Daftar Agenda Pertandingan & Turnamen ({orderedSelections.length})</span>
              {dirty && (
                <span className="text-amber-700 font-semibold">Ada perubahan susunan tim belum disimpan</span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {orderedSelections.map((sel) => {
                const isSelected = sel.id === selectedId;
                const inti = sel.entries.filter((e) => e.group === 'inti').length;
                const cad = sel.entries.filter((e) => e.group === 'cadangan').length;
                const stb = sel.entries.filter((e) => e.group === 'standby').length;
                const ownEditable = canEditSelection(sel);
                return (
                  <button
                    key={sel.id}
                    type="button"
                    onClick={() => setSelectedId(sel.id)}
                    className={`text-left p-3 rounded-xl border transition-colors ${
                      isSelected
                        ? 'border-emerald-600 bg-emerald-50/50'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-sm text-slate-900 line-clamp-1">
                        {sel.title}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider shrink-0 ${
                          sel.status === 'final' ? 'text-emerald-700' : 'text-amber-700'
                        }`}
                      >
                        {sel.status === 'final' ? 'FINAL' : 'DRAFT'}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                      <span className="font-mono tabular-nums">{sel.eventDate || '-'}</span>
                      <span>·</span>
                      <span>{scheduleTargetLabel(sel.targetGroup)}</span>
                      {!ownEditable && (
                        <>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 text-slate-400">
                            <Lock className="w-3 h-3" /> Lihat Saja
                          </span>
                        </>
                      )}
                    </div>
                    <div className="mt-2 pt-2 border-t border-slate-100 flex items-center gap-3 text-[11px] font-mono tabular-nums text-slate-700">
                      <span>Inti: {inti}</span>
                      <span>Cad: {cad}</span>
                      <span>Stb: {stb}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {activeSelection && (
            <>
              {/* Active Selection Metadata & Save Bar */}
              <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`text-xs font-bold uppercase tracking-wider ${
                        draftStatus === 'final' ? 'text-emerald-700' : 'text-amber-700'
                      }`}
                    >
                      {draftStatus === 'final' ? 'SKUAD FINAL' : 'DRAFT SELEKSI'}
                    </span>
                    <span className="text-slate-300">|</span>
                    <span className="text-xs text-slate-500 truncate">
                      Dibuat oleh {activeSelection.createdBy}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {editable && (
                      <>
                        <button
                          type="button"
                          onClick={handleSaveChanges}
                          disabled={saving}
                          className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition-colors ${
                            dirty
                              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                              : 'bg-slate-900 hover:bg-slate-800 text-white'
                          } disabled:opacity-50`}
                        >
                          <Save className="w-4 h-4" />
                          <span>{saving ? 'Menyimpan...' : dirty ? 'Simpan Susunan Tim *' : 'Simpan Susunan Tim'}</span>
                        </button>

                        {confirmDeleteId === activeSelection.id ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteSelection(activeSelection.id)}
                              disabled={deleting}
                              className="min-h-[40px] px-3 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold"
                            >
                              {deleting ? 'Menghapus...' : 'Konfirmasi Hapus'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[40px] px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                            >
                              Batal
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(activeSelection.id)}
                            className="min-h-[40px] px-3 py-2 rounded-xl border border-rose-200 text-rose-700 hover:bg-rose-50 text-xs font-semibold flex items-center gap-1.5"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>Hapus</span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {!editable && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                    <span>
                      Agenda ini berada pada kategori {scheduleTargetLabel(activeSelection.targetGroup)} sehingga hanya dapat dilihat (mode baca).
                    </span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Nama Pertandingan / Turnamen
                    </label>
                    <input
                      type="text"
                      disabled={!editable}
                      value={draftTitle}
                      onChange={(e) => {
                        setDraftTitle(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Jenis</label>
                    <select
                      disabled={!editable}
                      value={draftEventType}
                      onChange={(e) => {
                        setDraftEventType(e.target.value as SelectionEventType);
                        setDirty(true);
                      }}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm bg-white disabled:bg-slate-50"
                    >
                      {Object.entries(EVENT_TYPE_LABELS).map(([k, lbl]) => (
                        <option key={k} value={k}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal</label>
                    <input
                      type="date"
                      disabled={!editable}
                      value={draftEventDate}
                      onChange={(e) => {
                        setDraftEventDate(e.target.value);
                        setDirty(true);
                      }}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm font-mono disabled:bg-slate-50"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Kategori Tim</label>
                    <select
                      disabled={!editable || isScopeLocked}
                      value={draftTargetGroup}
                      onChange={(e) => {
                        setDraftTargetGroup(e.target.value as ScheduleTargetGroup);
                        setDirty(true);
                      }}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm bg-white disabled:bg-slate-50"
                    >
                      <option value="putra">Tim Putra</option>
                      <option value="putri">Tim Putri</option>
                      <option value="gk">Penjaga Gawang (GK)</option>
                      <option value="all">Semua Tim</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Status Seleksi</label>
                    <select
                      disabled={!editable}
                      value={draftStatus}
                      onChange={(e) => {
                        setDraftStatus(e.target.value as SelectionStatus);
                        setDirty(true);
                      }}
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm bg-white disabled:bg-slate-50"
                    >
                      <option value="draft">Draft (Masih Disusun)</option>
                      <option value="final">Final (Siap Bertanding)</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Lokasi Pertandingan
                    </label>
                    <div className="relative">
                      <MapPin className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        disabled={!editable}
                        value={draftLocation}
                        onChange={(e) => {
                          setDraftLocation(e.target.value);
                          setDirty(true);
                        }}
                        className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2 lg:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                      Catatan Taktik / Informasi Pertandingan
                    </label>
                    <input
                      type="text"
                      disabled={!editable}
                      value={draftNotes}
                      onChange={(e) => {
                        setDraftNotes(e.target.value);
                        setDirty(true);
                      }}
                      placeholder="Mis. Kumpul pukul 07:30 WIB, gunakan jersey utama hijau-hitam"
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-xl border border-slate-300 text-sm disabled:bg-slate-50"
                    />
                  </div>
                </div>
              </div>

              {/* 2-Column Split Workspace: Left Player Bank, Right Squad Grouping */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* LEFT: Available Players & Filtering */}
                <section className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 overflow-hidden">
                  <div className="p-4 border-b border-slate-200 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <h2 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
                          <Users className="w-4 h-4 text-emerald-700" />
                          <span>Bank Pemain ({poolPlayers.length})</span>
                        </h2>
                        <p className="text-xs text-slate-500">
                          Filter posisi, performa OVR, atau kehadiran lalu masukkan ke kelompok skuad.
                        </p>
                      </div>
                    </div>

                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Cari nama pemain, NISN, kelas, atau nomor punggung..."
                        className="w-full min-h-[40px] pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <select
                        value={posFilter}
                        onChange={(e) => setPosFilter(e.target.value as 'ALL' | FutsalPosition)}
                        aria-label="Filter Posisi"
                        className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-medium bg-white"
                      >
                        <option value="ALL">Semua Posisi</option>
                        <option value="GK">GK (Kiper)</option>
                        <option value="ANC">ANC (Anchor)</option>
                        <option value="FLK">FLK (Flank)</option>
                        <option value="PIV">PIV (Pivot)</option>
                      </select>

                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as 'aktif_only' | 'all')}
                        aria-label="Filter Status"
                        className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-medium bg-white"
                      >
                        <option value="aktif_only">Pemain Aktif</option>
                        <option value="all">Semua Status</option>
                      </select>

                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value as SortCriterion)}
                        aria-label="Urutkan Pemain"
                        className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-300 text-xs font-medium bg-white"
                      >
                        <option value="ovr">OVR Tertinggi</option>
                        <option value="attendance">Kehadiran %</option>
                        <option value="contribution">Gol + Assist</option>
                        <option value="name">Nama A-Z</option>
                      </select>
                    </div>
                  </div>

                  <div className="max-h-[680px] overflow-y-auto divide-y divide-slate-100">
                    {poolPlayers.length === 0 ? (
                      <div className="p-8 text-center text-sm text-slate-500">
                        Tidak ada pemain yang sesuai filter pencarian.
                      </div>
                    ) : (
                      poolPlayers.map((p) => {
                        const assigned = entryByPlayerId.get(p.id);
                        const attPct = attendancePctMap.get(p.id) ?? 100;
                        const topAttrs = getFutAttributesForPosition(p.position, clubSettings).slice(0, 3);
                        return (
                          <div
                            key={p.id}
                            className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                              assigned ? 'bg-emerald-50/40' : 'hover:bg-slate-50'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span className="font-mono text-xs font-bold text-slate-500 tabular-nums w-7 shrink-0">
                                  #{p.jerseyNumber}
                                </span>
                                <span className="font-semibold text-sm text-slate-900 truncate">
                                  {p.name}
                                </span>
                                <span className="font-mono text-xs font-bold text-emerald-700 tabular-nums shrink-0">
                                  OVR {p.ovr}
                                </span>
                              </div>
                              <div className="mt-0.5 pl-9 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11px] text-slate-500">
                                <span className="font-semibold text-slate-700">{p.position}</span>
                                <span>·</span>
                                <span>{p.className}</span>
                                <span>·</span>
                                <span className="font-mono tabular-nums">Hadir {attPct}%</span>
                                <span>·</span>
                                <span className="font-mono tabular-nums">
                                  {topAttrs.map((a) => `${a.code} ${p.stats[a.key]}`).join(' · ')}
                                </span>
                                {p.status !== 'aktif' && (
                                  <span className="text-rose-600 font-semibold uppercase">
                                    · {p.status}
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="pl-9 sm:pl-0 flex items-center gap-1.5 shrink-0">
                              {assigned ? (
                                <div className="flex items-center gap-1.5">
                                  <span className="text-xs font-bold text-emerald-700 inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>
                                      {GROUP_META.find((g) => g.key === assigned.group)?.shortLabel}
                                    </span>
                                  </span>
                                  {editable && (
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveEntry(p.id)}
                                      title="Keluarkan dari daftar seleksi"
                                      className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-600 text-xs font-semibold text-slate-600"
                                    >
                                      Hapus
                                    </button>
                                  )}
                                </div>
                              ) : editable ? (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => handleAssignPlayer(p.id, 'inti')}
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold whitespace-nowrap"
                                  >
                                    + Inti
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleAssignPlayer(p.id, 'cadangan')}
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold whitespace-nowrap"
                                  >
                                    + Cadangan
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleAssignPlayer(p.id, 'standby')}
                                    className="min-h-[34px] px-2.5 py-1 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold whitespace-nowrap"
                                  >
                                    + Standby
                                  </button>
                                </>
                              ) : (
                                <span className="text-[11px] text-slate-400">Belum dipilih</span>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </section>

                {/* RIGHT: Grouped Squad Rosters */}
                <section className="lg:col-span-6 space-y-4">
                  {/* Positional & OVR Summary Bar */}
                  <div className="bg-white rounded-2xl border border-slate-200 grid grid-cols-3 divide-x divide-slate-200">
                    <div className="p-3.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Total Terpilih
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold text-slate-900 tabular-nums">
                        {squadMetrics.total}
                        <span className="text-xs font-normal text-slate-400"> / 60</span>
                      </div>
                    </div>
                    <div className="p-3.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Rata-rata OVR
                      </div>
                      <div className="mt-1 font-mono text-lg font-bold text-emerald-700 tabular-nums">
                        {squadMetrics.avgOvr > 0 ? squadMetrics.avgOvr : '-'}
                      </div>
                    </div>
                    <div className="p-3.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                        Komposisi Posisi
                      </div>
                      <div className="mt-1 font-mono text-xs font-semibold text-slate-800 tabular-nums leading-5">
                        GK:{squadMetrics.posCounts.GK} · ANC:{squadMetrics.posCounts.ANC} · FLK:{squadMetrics.posCounts.FLK} · PIV:{squadMetrics.posCounts.PIV}
                      </div>
                    </div>
                  </div>

                  {/* Squad Groups */}
                  {GROUP_META.map((grp) => {
                    const groupEntries = draftEntries.filter((e) => e.group === grp.key);
                    return (
                      <div
                        key={grp.key}
                        className="bg-white rounded-2xl border border-slate-200 overflow-hidden"
                      >
                        <div className={`px-4 py-3 flex items-center justify-between gap-2 ${grp.headerClass}`}>
                          <div>
                            <div className="font-display font-bold text-sm">{grp.title}</div>
                            <div className="text-[11px] opacity-80">{grp.hint}</div>
                          </div>
                          <span className="font-mono text-sm font-bold tabular-nums shrink-0">
                            {groupEntries.length} Pemain
                          </span>
                        </div>

                        {groupEntries.length === 0 ? (
                          <div className="p-5 text-center text-xs text-slate-500">
                            Belum ada pemain di kelompok {grp.shortLabel}. Pilih dari Bank Pemain di samping.
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-100">
                            {groupEntries.map((entry, idx) => {
                              const p = playerMap.get(entry.playerId);
                              return (
                                <div key={entry.playerId} className="p-3 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="font-mono text-xs text-slate-400 tabular-nums w-5 shrink-0">
                                        {idx + 1}.
                                      </span>
                                      <span className="font-mono text-xs font-bold text-slate-600 tabular-nums shrink-0">
                                        #{p?.jerseyNumber ?? '-'}
                                      </span>
                                      <span className="font-semibold text-sm text-slate-900 truncate">
                                        {p?.name || entry.playerId}
                                      </span>
                                      <span className="text-xs font-semibold text-slate-500 shrink-0">
                                        {p?.position || '-'}
                                      </span>
                                      <span className="font-mono text-xs font-bold text-emerald-700 tabular-nums shrink-0">
                                        {p?.ovr ?? '-'}
                                      </span>
                                    </div>

                                    {editable && (
                                      <div className="flex items-center gap-1 shrink-0">
                                        <select
                                          value={entry.group}
                                          aria-label={`Kelompok ${p?.name || entry.playerId}`}
                                          onChange={(e) =>
                                            handleAssignPlayer(
                                              entry.playerId,
                                              e.target.value as SelectionSquadGroup
                                            )
                                          }
                                          className="min-h-[32px] px-2 py-1 rounded-lg border border-slate-300 text-xs font-semibold bg-white"
                                        >
                                          <option value="inti">Inti</option>
                                          <option value="cadangan">Cadangan</option>
                                          <option value="standby">Standby</option>
                                        </select>
                                        <button
                                          type="button"
                                          onClick={() => handleRemoveEntry(entry.playerId)}
                                          aria-label="Hapus pemain dari seleksi"
                                          className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 hover:bg-rose-50 hover:text-rose-600 text-slate-500 flex items-center justify-center"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </div>
                                    )}
                                  </div>

                                  <div className="pl-7 flex items-center gap-2">
                                    <input
                                      type="text"
                                      disabled={!editable}
                                      value={entry.roleNote || ''}
                                      maxLength={80}
                                      onChange={(e) =>
                                        handleRoleNoteChange(entry.playerId, e.target.value)
                                      }
                                      placeholder="Catatan peran (mis. Kapten, Paket 1, Spesialis Powerplay)"
                                      className="w-full min-h-[32px] px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500 disabled:text-slate-600"
                                    />
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </section>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};
