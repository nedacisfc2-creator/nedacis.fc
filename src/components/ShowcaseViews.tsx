import React, { useMemo, useState } from 'react';
import {
  Award,
  Briefcase,
  Calendar,
  Camera,
  History,
  Image as ImageIcon,
  Pencil,
  Plus,
  Save,
  Shield,
  Trash2,
  Trophy,
  UserCheck,
  X,
} from 'lucide-react';
import { updateOwnCoachProfile } from '../lib/firestoreStore';
import { compressImageFileToDataUrl } from '../lib/imageUtils';
import { coachSpecialtyLabel, sortCoaches } from '../lib/coachOrder';
import type { ClubSettings, Coach, CoachActivityPhoto, GalleryCategory, GalleryItem } from '../types';

const CATEGORY_LABEL: Record<GalleryCategory, string> = {
  latihan: 'Latihan Tim',
  pertandingan: 'Pertandingan',
  prestasi: 'Prestasi',
  kebersamaan: 'Kebersamaan',
};

interface GalleryViewProps {
  items: GalleryItem[];
  clubSettings: ClubSettings;
  canEdit?: boolean;
  onOpenAdminGallery?: () => void;
}

export const GalleryView: React.FC<GalleryViewProps> = ({
  items,
  clubSettings,
  canEdit = false,
  onOpenAdminGallery,
}) => {
  const [filter, setFilter] = useState<'all' | GalleryCategory>('all');
  const [lightbox, setLightbox] = useState<GalleryItem | null>(null);

  const filtered = filter === 'all' ? items : items.filter((item) => item.category === filter);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-slate-800">
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-amber-300">
            Dokumentasi Kegiatan · {clubSettings.teamName}
          </div>
          <h2 className="font-display font-extrabold text-2xl sm:text-3xl mt-1">
            Galeri Kegiatan Tim Futsal
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 mt-1">
            Arsip foto latihan rutin, sparring, turnamen, dan momen kebersamaan skuad {clubSettings.schoolName}.
          </p>
        </div>
        {canEdit && onOpenAdminGallery && (
          <button
            type="button"
            onClick={onOpenAdminGallery}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Pencil className="w-4 h-4" />
            <span>Kelola Galeri di Admin</span>
          </button>
        )}
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ['all', 'Semua Foto'],
            ['latihan', 'Latihan Tim'],
            ['pertandingan', 'Pertandingan'],
            ['prestasi', 'Prestasi'],
            ['kebersamaan', 'Kebersamaan'],
          ] as Array<['all' | GalleryCategory, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={`min-h-[38px] px-4 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
              filter === id
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Photo Grid */}
      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center">
          <ImageIcon className="w-10 h-10 text-slate-400 mx-auto mb-2" />
          <p className="font-semibold text-slate-800 text-sm">Belum Ada Foto pada Kategori Ini</p>
          <p className="text-xs text-slate-500 mt-1">
            Admin dapat menambahkan foto dokumentasi kegiatan tim melalui Panel Admin → Galeri Tim.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setLightbox(item)}
              className="group bg-white border border-slate-200 rounded-2xl overflow-hidden text-left shadow-xs hover:shadow-md transition-all flex flex-col"
            >
              <div className="relative aspect-[16/10] w-full bg-slate-900 overflow-hidden flex items-center justify-center">
                {item.imageUrl ? (
                  <img
                    src={item.imageUrl}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <ImageIcon className="w-8 h-8 text-slate-600" />
                )}
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-950/75 backdrop-blur-xs text-[11px] font-semibold text-amber-300">
                  {CATEGORY_LABEL[item.category]}
                </span>
              </div>
              <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                <div>
                  <h3 className="font-display font-bold text-base text-slate-900 line-clamp-1">{item.title}</h3>
                  {item.caption && (
                    <p className="text-xs text-slate-600 mt-1 line-clamp-2 leading-relaxed">{item.caption}</p>
                  )}
                </div>
                <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    {item.eventDate}
                  </span>
                  <span className="text-emerald-700 font-semibold">Lihat Foto →</span>
                </div>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {lightbox && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-3xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative bg-slate-950 max-h-[65vh] flex items-center justify-center overflow-hidden">
              {lightbox.imageUrl ? (
                <img
                  src={lightbox.imageUrl}
                  alt={lightbox.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[65vh] w-auto object-contain"
                />
              ) : null}
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Tutup pratinjau"
                className="absolute top-3 right-3 p-2 rounded-xl bg-black/60 hover:bg-black/80 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 sm:p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-1.5">
                <span className="font-semibold text-emerald-700 uppercase tracking-wider">
                  {CATEGORY_LABEL[lightbox.category]}
                </span>
                <span className="font-mono">{lightbox.eventDate}</span>
              </div>
              <h3 className="font-display font-bold text-xl text-slate-900">{lightbox.title}</h3>
              {lightbox.caption && (
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">{lightbox.caption}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface CoachBiodataViewProps {
  coaches: Coach[];
  clubSettings: ClubSettings;
  canEdit?: boolean;
  onOpenAdminCoaches?: () => void;
  currentCoachId?: string;
  onFeedback?: (msg: string, isError?: boolean) => void;
}

export const CoachBiodataView: React.FC<CoachBiodataViewProps> = ({
  coaches,
  clubSettings,
  canEdit = false,
  onOpenAdminCoaches,
  currentCoachId,
  onFeedback,
}) => {
  const sortedCoaches = useMemo(() => sortCoaches(coaches), [coaches]);
  const [selectedCoachId, setSelectedCoachId] = useState<string>(currentCoachId || sortedCoaches[0]?.id || '');
  const [photoPreview, setPhotoPreview] = useState<{ imageUrl: string; caption: string; date: string } | null>(null);
  const [editingSelf, setEditingSelf] = useState(false);
  const [savingSelf, setSavingSelf] = useState(false);
  const [selfForm, setSelfForm] = useState<{
    name: string;
    title: string;
    avatarUrl: string;
    license: string;
    bio: string;
    playingHistoryText: string;
    coachingHistoryText: string;
    activityPhotos: CoachActivityPhoto[];
  }>({
    name: '',
    title: '',
    avatarUrl: '',
    license: '',
    bio: '',
    playingHistoryText: '',
    coachingHistoryText: '',
    activityPhotos: [],
  });
  const [actCaption, setActCaption] = useState('');
  const [actDate, setActDate] = useState('2026-12-01');

  const myCoach = currentCoachId ? sortedCoaches.find((c) => c.id === currentCoachId) : undefined;
  const selectedCoach = sortedCoaches.find((c) => c.id === selectedCoachId) || myCoach || sortedCoaches[0];

  const resizeSelfImage = async (file: File, maxDim: number, onReady: (dataUrl: string) => void) => {
    try {
      const dataUrl = await compressImageFileToDataUrl(file, { maxDimension: maxDim, maxBytes: 280000 });
      onReady(dataUrl);
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'File gambar tidak dapat dibaca.', true);
    }
  };

  const openSelfEditor = () => {
    if (!myCoach) return;
    setSelectedCoachId(myCoach.id);
    setSelfForm({
      name: myCoach.name,
      title: myCoach.title,
      avatarUrl: myCoach.avatarUrl || '',
      license: myCoach.license || '',
      bio: myCoach.bio || '',
      playingHistoryText: (myCoach.playingHistory || []).join('\n'),
      coachingHistoryText: (myCoach.coachingHistory || []).join('\n'),
      activityPhotos: myCoach.activityPhotos || [],
    });
    setActCaption('');
    setEditingSelf(true);
  };

  const handleSaveSelfProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!myCoach) return;
    setSavingSelf(true);
    try {
      await updateOwnCoachProfile(myCoach, {
        name: selfForm.name,
        title: selfForm.title,
        avatarUrl: selfForm.avatarUrl.trim(),
        license: selfForm.license.trim(),
        bio: selfForm.bio.trim(),
        playingHistory: selfForm.playingHistoryText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        coachingHistory: selfForm.coachingHistoryText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        activityPhotos: selfForm.activityPhotos,
      });
      setEditingSelf(false);
      onFeedback?.('Biodata, lisensi, history, dan foto kegiatan Anda berhasil disimpan.');
    } catch (err) {
      onFeedback?.(err instanceof Error ? err.message : 'Gagal menyimpan biodata pelatih.', true);
    } finally {
      setSavingSelf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border border-slate-800">
        <div>
          <div className="text-xs font-semibold uppercase tracking-widest text-amber-300">
            Tim Kepelatihan · {clubSettings.teamName}
          </div>
          <h2 className="font-display font-extrabold text-2xl sm:text-3xl mt-1">
            Biodata Pembina &amp; Tim Pelatih
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 mt-1">
            Profil Pembina ekstrakurikuler, rekam jejak bermain, pengalaman melatih, lisensi kepelatihan, serta dokumentasi kegiatan pelatih {clubSettings.schoolName}.
          </p>
        </div>
        {canEdit && onOpenAdminCoaches ? (
          <button
            type="button"
            onClick={onOpenAdminCoaches}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Pencil className="w-4 h-4" />
            <span>Edit Pelatih &amp; Pembina di Admin</span>
          </button>
        ) : myCoach ? (
          <button
            type="button"
            onClick={() => (editingSelf ? setEditingSelf(false) : openSelfEditor())}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors"
          >
            <Pencil className="w-4 h-4" />
            <span>{editingSelf ? 'Tutup Form Edit' : 'Edit Biodata Saya'}</span>
          </button>
        ) : null}
      </div>

      {/* Biodata Pembina Ekstrakurikuler Card */}
      <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-xs">
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-emerald-950 px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-widest text-amber-300">
            <Award className="w-4 h-4" />
            <span>Biodata Pembina Ekstrakurikuler</span>
          </div>
          {canEdit && onOpenAdminCoaches && (
            <button
              type="button"
              onClick={onOpenAdminCoaches}
              className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold flex items-center gap-1.5 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5" />
              <span>Edit Pembina</span>
            </button>
          )}
        </div>
        <div className="p-5 sm:p-6 flex flex-col md:flex-row gap-5 items-start">
          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden border-2 border-slate-200 bg-slate-900 shrink-0 shadow-xs">
            <img
              src={
                clubSettings.advisorPhotoUrl ||
                '/src/assets/images/coach_avatar_default_1796372632400.jpg'
              }
              alt={clubSettings.advisorName || 'Pembina Ekstrakurikuler'}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover object-top"
            />
          </div>
          <div className="flex-1 min-w-0 space-y-2.5">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-display font-extrabold text-xl text-slate-900">
                  {clubSettings.advisorName || 'Pembina Ekstrakurikuler'}
                </h3>
                <span className="px-2.5 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                  {clubSettings.advisorTitle || 'Pembina Ekstrakurikuler Futsal'}
                </span>
              </div>
              {clubSettings.advisorNip && (
                <div className="text-xs font-mono text-slate-500 mt-1">
                  {clubSettings.advisorNip} · {clubSettings.schoolName}
                </div>
              )}
            </div>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {clubSettings.advisorBio ||
                `Pembina resmi ekstrakurikuler futsal ${clubSettings.teamName} di ${clubSettings.schoolName} yang mengoordinasikan pembinaan karakter, administrasi kesiswaan, dan supervisi kegiatan tim putra maupun putri.`}
            </p>
            {clubSettings.advisorHistory && clubSettings.advisorHistory.length > 0 && (
              <div className="pt-2 border-t border-slate-100">
                <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                  Riwayat Pembinaan &amp; Tugas
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {clubSettings.advisorHistory.map((item, idx) => (
                    <li key={idx} className="flex items-start gap-2 text-xs text-slate-700">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 mt-1.5 shrink-0" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Self-Service Coach Profile Editor (for logged-in Coach) */}
      {editingSelf && myCoach && (
        <form onSubmit={handleSaveSelfProfile} className="bg-white border border-emerald-200 rounded-2xl p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div>
              <h3 className="font-display font-bold text-lg text-slate-900">
                Edit Biodata Pelatih: {myCoach.name}
              </h3>
              <p className="text-xs text-slate-500">
                Perubahan biodata, foto profil, lisensi, history, dan dokumentasi kegiatan langsung tersinkron ke seluruh tampilan
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditingSelf(false)}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={savingSelf}
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingSelf ? 'Menyimpan...' : 'Simpan Biodata Saya'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pelatih</label>
              <input
                type="text"
                required
                value={selfForm.name}
                onChange={(e) => setSelfForm((prev) => ({ ...prev, name: e.target.value }))}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jabatan</label>
              <input
                type="text"
                required
                value={selfForm.title}
                onChange={(e) => setSelfForm((prev) => ({ ...prev, title: e.target.value }))}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Role Akun (Diatur Admin)</label>
              <div className="min-h-[42px] px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 flex items-center">
                {coachSpecialtyLabel(myCoach.specialty)}
              </div>
            </div>
          </div>

          {/* Portrait Photo */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center gap-4">
            <img
              src={selfForm.avatarUrl || '/src/assets/images/coach_avatar_head_1796372631848.jpg'}
              alt="Foto Profil Pelatih"
              referrerPolicy="no-referrer"
              className="w-20 h-20 rounded-2xl object-cover object-top border border-slate-200 bg-white shrink-0"
            />
            <div className="flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Unggah Foto Profil</span>
                  <input
                    type="file"
                    accept="image/*"
                      onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      void resizeSelfImage(file, 480, (dataUrl) => {
                        setSelfForm((prev) => ({ ...prev, avatarUrl: dataUrl }));
                        onFeedback?.('Foto profil siap disimpan.');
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
                value={selfForm.avatarUrl.startsWith('data:') ? '' : selfForm.avatarUrl}
                onChange={(e) => setSelfForm((prev) => ({ ...prev, avatarUrl: e.target.value }))}
                placeholder={selfForm.avatarUrl.startsWith('data:') ? 'Menggunakan foto profil unggahan' : 'https://...'}
                className="w-full min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Lisensi Kepelatihan</label>
              <input
                type="text"
                value={selfForm.license}
                onChange={(e) => setSelfForm((prev) => ({ ...prev, license: e.target.value }))}
                placeholder="Contoh: AFC Futsal Level 1 / Lisensi D Nasional"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Biodata Singkat</label>
              <input
                type="text"
                value={selfForm.bio}
                onChange={(e) => setSelfForm((prev) => ({ ...prev, bio: e.target.value }))}
                placeholder="Profil singkat, filosofi melatih, atau pengalaman..."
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
                value={selfForm.playingHistoryText}
                onChange={(e) => setSelfForm((prev) => ({ ...prev, playingHistoryText: e.target.value }))}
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
                value={selfForm.coachingHistoryText}
                onChange={(e) => setSelfForm((prev) => ({ ...prev, coachingHistoryText: e.target.value }))}
                placeholder={'2023-2025 · Pelatih Akademi Futsal Priangan\n2025-Sekarang · Pelatih SMPN 2 Ciamis'}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
              />
            </div>
          </div>

          {/* Activity Photos */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <div>
              <div className="text-sm font-bold text-slate-900">Foto-Foto Kegiatan Pelatih</div>
              <div className="text-xs text-slate-500">
                Tambahkan atau kelola foto dokumentasi sesi latihan maupun turnamen Anda
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-end">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Keterangan Foto</label>
                <input
                  type="text"
                  value={actCaption}
                  onChange={(e) => setActCaption(e.target.value)}
                  placeholder="Mis. Sesi Latihan Taktik"
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">Tanggal</label>
                <input
                  type="date"
                  value={actDate}
                  onChange={(e) => setActDate(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-300 bg-white text-xs font-mono"
                />
              </div>
              <label className="min-h-[38px] px-4 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer">
                <Plus className="w-4 h-4" />
                <span>Pilih & Tambah Foto</span>
                <input
                  type="file"
                  accept="image/*"
                    onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    void resizeSelfImage(file, 960, (dataUrl) => {
                      const newItem: CoachActivityPhoto = {
                        id: `cph_${Date.now()}`,
                        imageUrl: dataUrl,
                        caption: actCaption.trim() || 'Dokumentasi Kegiatan Pelatih',
                        date: actDate,
                      };
                      setSelfForm((prev) => ({
                        ...prev,
                        activityPhotos: [newItem, ...prev.activityPhotos],
                      }));
                      setActCaption('');
                      onFeedback?.('Foto kegiatan ditambahkan. Klik Simpan Biodata Saya untuk menyimpan.');
                    });
                    e.target.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>

            {selfForm.activityPhotos.length > 0 && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                {selfForm.activityPhotos.map((ph) => (
                  <div key={ph.id} className="relative rounded-xl overflow-hidden border border-slate-200 bg-white">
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
                        setSelfForm((prev) => ({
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

      {sortedCoaches.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-3">
          <UserCheck className="w-10 h-10 text-slate-400 mx-auto" />
          <div className="font-display font-bold text-lg text-slate-900">
            Belum Ada Profil Pelatih Terdaftar
          </div>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            Admin dapat menambahkan akun pelatih beserta biodata, lisensi, history bermain/melatih, dan foto kegiatan pelatih melalui Panel Admin.
          </p>
        </div>
      ) : (
        <>
          {/* Coach Switcher Strip */}
          {sortedCoaches.length > 1 && (
            <div className="flex flex-wrap gap-2.5">
              {sortedCoaches.map((c, idx) => {
                const isSelected = selectedCoach?.id === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCoachId(c.id)}
                    className={`min-h-[52px] px-3.5 py-2 rounded-2xl border flex items-center gap-3 transition-all text-left ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                        : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <span
                      className={`w-6 h-6 rounded-lg font-mono text-xs font-bold flex items-center justify-center shrink-0 ${
                        isSelected ? 'bg-amber-400 text-slate-950' : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {idx + 1}
                    </span>
                    <img
                      src={c.avatarUrl || '/src/assets/images/coach_avatar_default_1796372632400.jpg'}
                      alt={c.name}
                      referrerPolicy="no-referrer"
                      className="w-9 h-9 rounded-xl object-cover object-top border border-white/20 shrink-0"
                    />
                    <div>
                      <div className="font-semibold text-sm leading-tight">{c.name}</div>
                      <div className={`text-[11px] mt-0.5 ${isSelected ? 'text-amber-300' : 'text-slate-500'}`}>
                        {c.title || coachSpecialtyLabel(c.specialty)}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {/* Selected Coach Full Profile */}
          {selectedCoach && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left Profile Card */}
              <div className="lg:col-span-4 bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-xs">
                <div className="relative h-64 bg-slate-900">
                  <img
                    src={selectedCoach.avatarUrl || '/src/assets/images/coach_avatar_default_1796372632400.jpg'}
                    alt={selectedCoach.name}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top"
                  />
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 bg-gradient-to-t from-slate-950 via-transparent to-transparent"
                  />
                  <div className="absolute bottom-4 left-5 right-5 text-white">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-[11px] font-bold uppercase tracking-wider mb-1.5">
                      <Shield className="w-3 h-3" />
                      {coachSpecialtyLabel(selectedCoach.specialty)}
                    </span>
                    <h3 className="font-display font-extrabold text-xl leading-tight">{selectedCoach.name}</h3>
                    <p className="text-xs text-slate-300 mt-0.5">{selectedCoach.title}</p>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  {/* Lisensi Pelatih */}
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-900 uppercase tracking-wider">
                      <Award className="w-4 h-4 text-emerald-700" />
                      <span>Lisensi Kepelatihan</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 mt-1">
                      {selectedCoach.license || 'Sertifikat / Lisensi Kepelatihan Futsal'}
                    </p>
                  </div>

                  {/* Bio Singkat */}
                  <div>
                    <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1.5">
                      Biodata Singkat
                    </div>
                    <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
                      {selectedCoach.bio ||
                        `Pembina & pelatih aktif ${clubSettings.teamName} (${clubSettings.schoolName}) yang berfokus pada pembinaan karakter, teknik dasar, dan strategi bermain tim.`}
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Details: History Bermain, History Melatih, Foto Kegiatan */}
              <div className="lg:col-span-8 space-y-6">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* History Bermain */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5">
                    <h4 className="font-display font-bold text-base text-slate-900 flex items-center gap-2 mb-3">
                      <Trophy className="w-4 h-4 text-amber-600" />
                      <span>History Bermain</span>
                    </h4>
                    {selectedCoach.playingHistory.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Belum ada catatan history bermain. Admin dapat mengisinya melalui Edit Biodata Pelatih.
                      </p>
                    ) : (
                      <ul className="space-y-2.5">
                        {selectedCoach.playingHistory.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700">
                            <span className="w-2 h-2 rounded-full bg-amber-500 mt-1.5 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* History Melatih */}
                  <div className="bg-white border border-slate-200 rounded-2xl p-5">
                    <h4 className="font-display font-bold text-base text-slate-900 flex items-center gap-2 mb-3">
                      <Briefcase className="w-4 h-4 text-emerald-600" />
                      <span>History Melatih</span>
                    </h4>
                    {selectedCoach.coachingHistory.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        Belum ada catatan history melatih. Admin dapat mengisinya melalui Edit Biodata Pelatih.
                      </p>
                    ) : (
                      <ul className="space-y-2.5">
                        {selectedCoach.coachingHistory.map((item, idx) => (
                          <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700">
                            <span className="w-2 h-2 rounded-full bg-emerald-600 mt-1.5 shrink-0" />
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </div>

                {/* Foto-foto Kegiatan Pelatih */}
                <div className="bg-white border border-slate-200 rounded-2xl p-5">
                  <div className="flex items-center justify-between mb-4">
                    <h4 className="font-display font-bold text-base text-slate-900 flex items-center gap-2">
                      <Camera className="w-4 h-4 text-slate-700" />
                      <span>Foto Kegiatan Pelatih</span>
                    </h4>
                    <span className="text-xs font-mono text-slate-500">
                      {selectedCoach.activityPhotos.length} Foto
                    </span>
                  </div>

                  {selectedCoach.activityPhotos.length === 0 ? (
                    <div className="p-6 rounded-xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-500">
                      <History className="w-7 h-7 text-slate-400 mx-auto mb-1.5" />
                      Belum ada dokumentasi foto kegiatan untuk pelatih ini.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                      {selectedCoach.activityPhotos.map((ph) => (
                        <button
                          key={ph.id}
                          type="button"
                          onClick={() => setPhotoPreview(ph)}
                          className="group rounded-xl overflow-hidden border border-slate-200 bg-slate-50 text-left hover:shadow-sm transition-all"
                        >
                          <div className="aspect-[16/10] bg-slate-900 overflow-hidden flex items-center justify-center">
                            {ph.imageUrl ? (
                              <img
                                src={ph.imageUrl}
                                alt={ph.caption || selectedCoach.name}
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <Camera className="w-6 h-6 text-slate-600" />
                            )}
                          </div>
                          <div className="p-2.5">
                            <div className="text-xs font-semibold text-slate-800 line-clamp-1">
                              {ph.caption || 'Kegiatan Melatih'}
                            </div>
                            {ph.date && (
                              <div className="text-[11px] font-mono text-slate-500 mt-0.5">{ph.date}</div>
                            )}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* Lightbox for Coach Activity Photo */}
      {photoPreview && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setPhotoPreview(null)}
        >
          <div
            className="bg-white rounded-3xl max-w-2xl w-full overflow-hidden shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative bg-slate-950 max-h-[65vh] flex items-center justify-center">
              {photoPreview.imageUrl ? (
                <img
                  src={photoPreview.imageUrl}
                  alt={photoPreview.caption}
                  referrerPolicy="no-referrer"
                  className="max-h-[65vh] w-auto object-contain"
                />
              ) : null}
              <button
                type="button"
                onClick={() => setPhotoPreview(null)}
                className="absolute top-3 right-3 p-2 rounded-xl bg-black/60 text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5">
              {photoPreview.date && (
                <div className="text-xs font-mono text-slate-500 mb-1">{photoPreview.date}</div>
              )}
              <div className="font-semibold text-base text-slate-900">
                {photoPreview.caption || 'Dokumentasi Kegiatan Pelatih'}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
