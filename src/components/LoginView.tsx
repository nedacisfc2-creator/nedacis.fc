import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Eye,
  EyeOff,
  Images,
  KeyRound,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { sortCoaches } from '../lib/coachOrder';
import { ClubFooter } from './ClubFooter';
import { CoachBiodataView, GalleryView } from './ShowcaseViews';
import type { ClubSettings, Coach, GalleryItem, SessionUser, UserRole } from '../types';

interface AuthStatusResponse {
  adminNeedsClaim: boolean;
  playerCount: number;
  coachCount: number;
  samplePlayers: Array<{
    name: string;
    nisn: string;
    class_name: string;
    position: string;
  }>;
  clubSettings?: ClubSettings;
  gallery?: GalleryItem[];
  coachProfiles?: Coach[];
}

interface LoginViewProps {
  onLoginSuccess: (token: string, user: SessionUser) => void;
}

const HERO_IMAGE = '/src/assets/images/hero_futsal_court_1796372631744.jpg';
const CREST_IMAGE = '/src/assets/images/futsal_club_crest_1796372630246.jpg';

const FALLBACK_SETTINGS: ClubSettings = {
  schoolName: 'SMP Negeri 2 Ciamis',
  teamName: 'Nedacis Futsal',
  tagline: 'Ekstrakurikuler Futsal',
  schoolAddress: 'Jl. Jend. Sudirman No. 23, Kab. Ciamis, Jawa Barat',
  advisorName: 'Pembina Ekstrakurikuler Futsal',
  headCoachTitle: 'Pelatih Ekstrakurikuler Futsal',
  logoUrl: CREST_IMAGE,
  heroImageUrl: HERO_IMAGE,
  instagram: '@nedacis.futsal',
  tiktok: '@nedacis.futsal',
  youtube: 'Nedacis Futsal Official',
  whatsapp: '0265-771234',
  currentSemester: 'Ganjil 2026/2027',
  accentTheme: 'emerald',
};

export const LoginView: React.FC<LoginViewProps> = ({ onLoginSuccess }) => {
  const [activeRole, setActiveRole] = useState<UserRole>('player');
  const [publicView, setPublicView] = useState<'login' | 'gallery' | 'coaches'>('login');
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [nisn, setNisn] = useState('');
  const [coachCode, setCoachCode] = useState('');
  const [adminCode, setAdminCode] = useState('');
  const [showAdminCode, setShowAdminCode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<AuthStatusResponse>('/api/auth/status')
      .then(setStatus)
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (activeRole === 'player') {
        const res = await apiRequest<{ token: string; user: SessionUser }>('/api/auth/login-player', {
          method: 'POST',
          body: { nisn },
        });
        onLoginSuccess(res.token, res.user);
      } else if (activeRole === 'coach') {
        const res = await apiRequest<{ token: string; user: SessionUser }>('/api/auth/login-coach', {
          method: 'POST',
          body: { code: coachCode },
        });
        onLoginSuccess(res.token, res.user);
      } else {
        const trimmedCode = adminCode.trim();
        if (status?.adminNeedsClaim) {
          if (trimmedCode.length < 6) {
            throw new Error('Kode admin minimal 6 karakter.');
          }
          const res = await apiRequest<{ token: string; user: SessionUser }>('/api/auth/admin-claim', {
            method: 'POST',
            body: { code: trimmedCode },
          });
          setStatus((prev) => (prev ? { ...prev, adminNeedsClaim: false } : prev));
          onLoginSuccess(res.token, res.user);
        } else {
          const res = await apiRequest<{ token: string; user: SessionUser }>('/api/auth/login-admin', {
            method: 'POST',
            body: { code: trimmedCode },
          });
          onLoginSuccess(res.token, res.user);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk.');
    } finally {
      setLoading(false);
    }
  };

  const activeSettings = status?.clubSettings || FALLBACK_SETTINGS;

  if (publicView !== 'login') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={activeSettings.logoUrl || CREST_IMAGE}
              alt={`Logo ${activeSettings.teamName}`}
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-xl object-cover border border-slate-200 shrink-0"
            />
            <div className="min-w-0">
              <div className="font-display font-bold text-sm sm:text-base text-slate-900 truncate">
                {activeSettings.teamName}
              </div>
              <div className="text-[11px] text-slate-500 truncate">{activeSettings.schoolName}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPublicView('gallery')}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                publicView === 'gallery'
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <Images className="w-4 h-4" />
              <span className="hidden sm:inline">Galeri Tim</span>
            </button>
            <button
              type="button"
              onClick={() => setPublicView('coaches')}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                publicView === 'coaches'
                  ? 'bg-emerald-600 text-white'
                  : 'border border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
              }`}
            >
              <UserCheck className="w-4 h-4" />
              <span className="hidden sm:inline">Biodata Pelatih</span>
            </button>
            <button
              type="button"
              onClick={() => setPublicView('login')}
              className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Kembali ke Login</span>
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6">
          {publicView === 'gallery' ? (
            <GalleryView items={status?.gallery || []} clubSettings={activeSettings} />
          ) : (
            <CoachBiodataView coaches={sortCoaches(status?.coachProfiles || [])} clubSettings={activeSettings} />
          )}
        </main>

        <ClubFooter clubSettings={activeSettings} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Left Hero Showcase */}
      <div className="relative lg:w-[54%] bg-slate-900 text-white flex flex-col justify-between overflow-hidden min-h-[260px] lg:min-h-screen">
        <img
          src={activeSettings.heroImageUrl || HERO_IMAGE}
          alt={`Lapangan Futsal ${activeSettings.schoolName}`}
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-900/75 to-slate-950/60"
        />

        {/* Brand Top Lockup */}
        <div className="relative z-10 p-6 sm:p-10 flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl overflow-hidden border border-amber-400/50 bg-slate-900 shadow-lg shrink-0">
            <img
              src={activeSettings.logoUrl || CREST_IMAGE}
              alt={`Logo ${activeSettings.teamName}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div>
            <div className="font-display font-extrabold text-xl tracking-tight text-white">
              {activeSettings.teamName}
            </div>
            <p className="text-xs text-slate-300">
              {activeSettings.tagline} · {activeSettings.schoolName}
            </p>
          </div>
        </div>

        {/* Center Editorial Headline */}
        <div className="relative z-10 px-6 pb-8 pt-2 sm:p-10 lg:pb-12 max-w-xl">
          <p className="text-xs font-semibold tracking-widest uppercase text-amber-300 mb-3">
            Platform Pembinaan & Performa Tim
          </p>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl lg:text-5xl leading-[1.1] tracking-tight text-white [text-wrap:balance]">
            Pantau Kartu FUT, Absensi Barcode & Raport Futsal Digital
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-200 leading-relaxed hidden sm:block">
            Platform pembinaan siswa, pelatih, dan admin {activeSettings.teamName} {activeSettings.schoolName}—mulai dari evaluasi performa hingga program latihan dan ID Card pemain.
          </p>

          <div className="mt-6 pt-5 border-t border-white/15 flex flex-wrap items-center justify-between gap-4 text-sm">
            {status && (
              <div className="flex items-center gap-6">
                <div>
                  <div className="font-mono font-bold text-2xl text-white tabular-nums">{status.playerCount}</div>
                  <div className="text-xs text-slate-300">Pemain Terdaftar</div>
                </div>
                <div>
                  <div className="font-mono font-bold text-2xl text-amber-300 tabular-nums">{status.coachCount}</div>
                  <div className="text-xs text-slate-300">Pelatih Aktif</div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => setPublicView('gallery')}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-sm transition-colors"
              >
                <Images className="w-4 h-4" />
                <span>Galeri</span>
              </button>
              <button
                type="button"
                onClick={() => setPublicView('coaches')}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-xs border border-white/25 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 transition-colors"
              >
                <UserCheck className="w-4 h-4 text-amber-300" />
                <span>Biodata Pelatih</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Login Panel */}
      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 lg:p-14 bg-white">
        <div className="w-full max-w-md space-y-6">
          <div>
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-slate-900">
              Masuk ke Akun Anda
            </h2>
            <p className="text-sm text-slate-500 mt-1">
              Pilih peran sesuai status keanggotaan Anda di {status?.clubSettings?.schoolName || 'SMPN 2 Ciamis'}.
            </p>
          </div>

          {/* Role Switcher Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setActiveRole('player');
                setError(null);
              }}
              className={`min-h-[44px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                activeRole === 'player'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Siswa</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRole('coach');
                setError(null);
              }}
              className={`min-h-[44px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                activeRole === 'coach'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="w-4 h-4 shrink-0" />
              <span>Pelatih</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveRole('admin');
                setError(null);
              }}
              className={`min-h-[44px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                activeRole === 'admin'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Admin</span>
            </button>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {activeRole === 'player' && (
              <>
                <div>
                  <label htmlFor="nisn-input" className="block text-sm font-semibold text-slate-800 mb-1.5">
                    Nomor Induk Siswa Nasional (NISN)
                  </label>
                  <input
                    id="nisn-input"
                    type="text"
                    inputMode="numeric"
                    value={nisn}
                    onChange={(e) => setNisn(e.target.value)}
                    placeholder="Contoh: 0091234001"
                    required
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>

                {status && status.samplePlayers.length > 0 && (
                  <div className="pt-1">
                    <p className="text-xs text-slate-500 mb-2">Contoh NISN pemain terdaftar (klik untuk isi cepat):</p>
                    <div className="flex flex-wrap gap-2">
                      {status.samplePlayers.map((sp) => (
                        <button
                          key={sp.nisn}
                          type="button"
                          onClick={() => setNisn(sp.nisn)}
                          className="px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-left text-xs transition-colors"
                        >
                          <span className="font-semibold text-slate-800">{sp.name.split(' ')[0]}</span>
                          <span className="text-slate-400 mx-1">·</span>
                          <span className="font-mono text-emerald-700">{sp.nisn}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}

            {activeRole === 'coach' && (
              <div>
                <label htmlFor="coach-code-input" className="block text-sm font-semibold text-slate-800 mb-1.5">
                  Kode Akses Pelatih
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="coach-code-input"
                    type="password"
                    value={coachCode}
                    onChange={(e) => setCoachCode(e.target.value)}
                    placeholder="Masukkan kode dari Admin"
                    required
                    className="w-full min-h-[48px] pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <p className="text-xs text-slate-500 mt-2">
                  Kode pelatih dibuat dan dikelola oleh Admin pada menu Kelola Pelatih.
                </p>
              </div>
            )}

            {activeRole === 'admin' && (
              <div>
                <label htmlFor="admin-code-input" className="block text-sm font-semibold text-slate-800 mb-1.5">
                  Kode Akses Admin
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    id="admin-code-input"
                    type={showAdminCode ? 'text' : 'password'}
                    value={adminCode}
                    onChange={(e) => setAdminCode(e.target.value)}
                    placeholder="Masukkan kode akses admin"
                    required
                    className="w-full min-h-[48px] pl-10 pr-11 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminCode((v) => !v)}
                    aria-label={showAdminCode ? 'Sembunyikan kode' : 'Tampilkan kode'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-700"
                  >
                    {showAdminCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
                {status?.adminNeedsClaim && (
                  <p className="text-xs text-slate-500 mt-2">
                    Akses perdana: cukup masukkan kode akses admin Anda 1 kali untuk mengaktifkan & masuk (atau atur <span className="font-mono">ADMIN_ACCESS_CODE</span> di Secrets).
                  </p>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors"
            >
              <span>{loading ? 'Memproses...' : 'Masuk ke Portal'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>

          <ClubFooter clubSettings={status?.clubSettings || FALLBACK_SETTINGS} compact />
        </div>
      </div>
    </div>
  );
};
