import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Images,
  KeyRound,
  LogOut,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { signInWithPopup, signOut, type User } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import {
  claimInitialAdminPasscode,
  DEFAULT_CLUB_SETTINGS,
  getAdminPasscodeSetupState,
  isAdminUser,
  isGoogleVerifiedUser,
  loginWithCoachCodeDirect,
  loginWithNisnDirect,
  subscribePublicShowcase,
  verifyAdminPasscode,
  type AdminPasscodeMode,
  type PublicShowcaseData,
} from '../lib/firestoreStore';
import { sortCoaches } from '../lib/coachOrder';
import { ClubFooter } from './ClubFooter';
import { CoachBiodataView, GalleryView } from './ShowcaseViews';
import type { SessionUser } from '../types';

interface LoginViewProps {
  firebaseUser: User | null;
  pendingAdmin: SessionUser | null;
  authChecking: boolean;
  onAuthenticated: (user: SessionUser) => void;
  onAdminUnlocked: (adminUser: SessionUser) => void;
}

const HERO_IMAGE = '/src/assets/images/hero_futsal_court_1796372631744.jpg';
const CREST_IMAGE = '/src/assets/images/futsal_club_crest_1796372630246.jpg';

export const LoginView: React.FC<LoginViewProps> = ({
  firebaseUser,
  pendingAdmin,
  authChecking,
  onAuthenticated,
  onAdminUnlocked,
}) => {
  const [loginRole, setLoginRole] = useState<'player' | 'coach' | 'admin'>(
    pendingAdmin ? 'admin' : 'player'
  );
  const [publicView, setPublicView] = useState<'login' | 'gallery' | 'coaches'>('login');
  const [showcase, setShowcase] = useState<PublicShowcaseData>({
    clubSettings: DEFAULT_CLUB_SETTINGS,
    gallery: [],
    coaches: [],
  });

  // Student & Coach inputs
  const [nisn, setNisn] = useState('');
  const [coachCode, setCoachCode] = useState('');
  const [showCoachCode, setShowCoachCode] = useState(false);

  // Admin Google + Passcode state
  const [googleAdminAuthorized, setGoogleAdminAuthorized] = useState<boolean>(Boolean(pendingAdmin));
  const [adminMode, setAdminMode] = useState<AdminPasscodeMode | null>(null);
  const [adminCode, setAdminCode] = useState('');
  const [adminConfirmCode, setAdminConfirmCode] = useState('');
  const [showAdminCode, setShowAdminCode] = useState(false);
  const [showAdminConfirmCode, setShowAdminConfirmCode] = useState(false);
  const [checkingAdminState, setCheckingAdminState] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsub = subscribePublicShowcase((patch) => {
      setShowcase((prev) => ({ ...prev, ...patch }));
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (pendingAdmin) {
      setLoginRole('admin');
    }
  }, [pendingAdmin]);

  const googleConnected = isGoogleVerifiedUser(firebaseUser);

  useEffect(() => {
    let active = true;
    if (!firebaseUser || !googleConnected) {
      setGoogleAdminAuthorized(false);
      setAdminMode(null);
      return;
    }

    setCheckingAdminState(true);
    isAdminUser(firebaseUser)
      .then(async (allowed) => {
        if (!active) return;
        setGoogleAdminAuthorized(allowed);
        if (allowed) {
          const st = await getAdminPasscodeSetupState(firebaseUser);
          if (active) setAdminMode(st.mode);
        } else {
          setAdminMode(null);
        }
      })
      .catch((err) => {
        if (active) {
          setAdminMode(null);
          setError(err instanceof Error ? err.message : 'Gagal memeriksa otorisasi Admin di Cloud.');
        }
      })
      .finally(() => {
        if (active) setCheckingAdminState(false);
      });

    return () => {
      active = false;
    };
  }, [firebaseUser, googleConnected]);

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await loginWithNisnDirect(nisn);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk dengan NISN.');
    } finally {
      setLoading(false);
    }
  };

  const handleCoachSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const session = await loginWithCoachCodeDirect(coachCode);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal masuk dengan kode akses pelatih.');
    } finally {
      setLoading(false);
    }
  };

  const handleConnectAdminGoogle = async () => {
    setError(null);
    setLoading(true);
    try {
      if (auth.currentUser?.isAnonymous) {
        await signOut(auth).catch(() => {});
      }
      await signInWithPopup(auth, googleProvider);
      setLoginRole('admin');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('popup-closed-by-user')) {
        setError('Hubungkan akun Google dibatalkan sebelum selesai.');
      } else {
        setError('Gagal menghubungkan akun Google. Pastikan popup browser tidak diblokir.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleAdminPasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!firebaseUser || !googleConnected) {
      setError('Hubungkan akun Google Admin terlebih dahulu.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      if (adminMode === 'needs_setup') {
        if (adminCode.trim().length < 6) {
          throw new Error('Kode akses Admin minimal 6 karakter.');
        }
        if (adminCode.trim() !== adminConfirmCode.trim()) {
          throw new Error('Konfirmasi kode akses Admin tidak cocok.');
        }
        await claimInitialAdminPasscode(firebaseUser, adminCode);
      } else {
        await verifyAdminPasscode(firebaseUser, adminCode);
      }

      const resolvedAdmin: SessionUser = pendingAdmin || {
        userKey: 'admin',
        role: 'admin',
        name: firebaseUser.displayName || 'Administrator',
        avatarUrl: firebaseUser.photoURL || undefined,
      };
      onAdminUnlocked(resolvedAdmin);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verifikasi kode akses Admin gagal.');
    } finally {
      setLoading(false);
    }
  };

  const activeSettings = showcase.clubSettings || DEFAULT_CLUB_SETTINGS;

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
            <GalleryView items={showcase.gallery} clubSettings={activeSettings} />
          ) : (
            <CoachBiodataView coaches={sortCoaches(showcase.coaches)} clubSettings={activeSettings} />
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
            Platform Pembinaan & Performa Tim · Cloud Sync
          </p>
          <h1 className="font-display font-extrabold text-3xl sm:text-4xl lg:text-5xl leading-[1.1] tracking-tight text-white [text-wrap:balance]">
            Pantau Kartu FUT, Absensi Barcode & Raport Futsal Digital
          </h1>
          <p className="mt-4 text-sm sm:text-base text-slate-200 leading-relaxed hidden sm:block">
            Platform pembinaan siswa, pelatih, dan admin {activeSettings.teamName} {activeSettings.schoolName}—tersimpan permanen di Cloud dan tersinkron otomatis di seluruh perangkat.
          </p>

          <div className="mt-6 pt-5 border-t border-white/15 flex flex-wrap items-center justify-between gap-4 text-sm">
            <div className="flex items-center gap-6">
              <div>
                <div className="font-mono font-bold text-2xl text-white tabular-nums">
                  {typeof activeSettings.playerCount === 'number' ? activeSettings.playerCount : '—'}
                </div>
                <div className="text-xs text-slate-300">Pemain Terdaftar</div>
              </div>
              <div>
                <div className="font-mono font-bold text-2xl text-emerald-300 tabular-nums">{showcase.gallery.length}</div>
                <div className="text-xs text-slate-300">Foto Galeri</div>
              </div>
              <div>
                <div className="font-mono font-bold text-2xl text-amber-300 tabular-nums">{showcase.coaches.length}</div>
                <div className="text-xs text-slate-300">Pelatih Aktif</div>
              </div>
            </div>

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
          {authChecking ? (
            <div className="py-12 text-center text-sm text-slate-500">
              Memeriksa sesi login Anda...
            </div>
          ) : (
            <>
              <div>
                <h2 className="font-display font-bold text-2xl sm:text-3xl text-slate-900">
                  Masuk ke Portal Tim
                </h2>
                <p className="text-sm text-slate-500 mt-1">
                  Pilih peran Anda: Siswa masuk dengan NISN, Pelatih dengan Kode Akses, dan Admin dengan Google + Kode Akses.
                </p>
              </div>

              {/* Role Tabs */}
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 rounded-xl">
                <button
                  type="button"
                  onClick={() => {
                    setLoginRole('player');
                    setError(null);
                    setShowCoachCode(false);
                    setShowAdminCode(false);
                    setShowAdminConfirmCode(false);
                  }}
                  className={`min-h-[42px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    loginRole === 'player'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Users className="w-4 h-4" />
                  <span>Siswa</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginRole('coach');
                    setError(null);
                    setShowAdminCode(false);
                    setShowAdminConfirmCode(false);
                  }}
                  className={`min-h-[42px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    loginRole === 'coach'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <UserCheck className="w-4 h-4" />
                  <span>Pelatih</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLoginRole('admin');
                    setError(null);
                    setShowCoachCode(false);
                  }}
                  className={`min-h-[42px] px-2 py-2 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                    loginRole === 'admin'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>Admin</span>
                </button>
              </div>

              {error && (
                <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm leading-relaxed">
                  {error}
                </div>
              )}

              {/* TAB: SISWA (NISN ONLY) */}
              {loginRole === 'player' && (
                <form onSubmit={handleStudentSubmit} className="space-y-4">
                  <div>
                    <label htmlFor="nisn-login-input" className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Nomor Induk Siswa Nasional (NISN)
                    </label>
                    <input
                      id="nisn-login-input"
                      type="text"
                      inputMode="numeric"
                      required
                      value={nisn}
                      onChange={(e) => setNisn(e.target.value)}
                      placeholder="Masukkan NISN terdaftar (mis. 0091234001)"
                      className="w-full min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{loading ? 'Memeriksa NISN...' : 'Masuk Portal Siswa'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Siswa cukup memasukkan NISN tanpa perlu login Google untuk melihat Kartu FUT, scan barcode absensi, jadwal latihan, & raport semester.
                  </p>
                </form>
              )}

              {/* TAB: PELATIH (ACCESS CODE ONLY) */}
              {loginRole === 'coach' && (
                <form onSubmit={handleCoachSubmit} className="space-y-4">
                  <div>
                    <label htmlFor="coach-code-input" className="block text-sm font-semibold text-slate-800 mb-1.5">
                      Kode Akses Pelatih
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="coach-code-input"
                        type={showCoachCode ? 'text' : 'password'}
                        required
                        value={coachCode}
                        onChange={(e) => setCoachCode(e.target.value)}
                        placeholder="Masukkan kode akses pelatih dari Admin"
                        className="w-full min-h-[48px] pl-10 pr-12 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                      <button
                        type="button"
                        onClick={() => setShowCoachCode((v) => !v)}
                        aria-label={showCoachCode ? 'Sembunyikan kode akses pelatih' : 'Lihat kode akses pelatih'}
                        title={showCoachCode ? 'Sembunyikan kode' : 'Lihat kode'}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                      >
                        {showCoachCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    <span>{loading ? 'Memverifikasi Kode...' : 'Masuk Portal Pelatih'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Gunakan kode akses pelatih (Tim Putra, Tim Putri, atau Pelatih Penjaga Gawang) yang diberikan oleh Admin.
                  </p>
                </form>
              )}

              {/* TAB: ADMIN (GOOGLE + ADMIN ACCESS CODE) */}
              {loginRole === 'admin' && (
                <div className="space-y-4">
                  {!googleConnected ? (
                    <div className="space-y-4">
                      <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                        Login Admin membutuhkan dua lapis keamanan: hubungkan <strong>Akun Google Administrator</strong> terlebih dahulu, lalu masukkan <strong>Kode Akses Admin</strong>.
                      </div>
                      <button
                        type="button"
                        disabled={loading}
                        onClick={handleConnectAdminGoogle}
                        className="w-full min-h-[50px] px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-3 shadow-sm transition-colors cursor-pointer"
                      >
                        <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                          <path
                            fill="#EA4335"
                            d="M12 10.2v3.9h5.5c-.2 1.2-.9 2.3-2 3l3.2 2.5c1.9-1.7 3-4.3 3-7.3 0-.7-.1-1.4-.2-2.1H12z"
                          />
                          <path
                            fill="#34A853"
                            d="M12 21.8c2.7 0 5-.9 6.7-2.4l-3.2-2.5c-.9.6-2.1 1-3.5 1-2.7 0-5-1.8-5.8-4.3H2.9v2.6c1.7 3.3 5.1 5.6 9.1 5.6z"
                          />
                          <path
                            fill="#4A90E2"
                            d="M6.2 13.6c-.2-.6-.3-1.1-.3-1.8s.1-1.2.3-1.8V7.4H2.9C2.3 8.7 2 10.2 2 11.8s.3 3.1.9 4.4l3.3-2.6z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M12 5.9c1.5 0 2.8.5 3.9 1.5l2.9-2.9C17 2.8 14.7 1.8 12 1.8c-4 0-7.4 2.3-9.1 5.6l3.3 2.6c.8-2.5 3.1-4.1 5.8-4.1z"
                          />
                        </svg>
                        <span>{loading ? 'Menghubungkan Google...' : 'Hubungkan Akun Google Admin'}</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0" />
                          <div className="min-w-0">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
                              Terhubung ke Google
                            </div>
                            <div className="text-xs font-semibold text-slate-900 truncate">
                              {firebaseUser?.email}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            try {
                              window.localStorage.removeItem('nedacis_admin_verified_uid');
                            } catch {
                              // ignore
                            }
                            void signOut(auth);
                          }}
                          className="min-h-[34px] px-2.5 py-1 rounded-lg border border-emerald-300 bg-white hover:bg-emerald-100 text-[11px] font-semibold text-slate-700 flex items-center gap-1 shrink-0"
                        >
                          <LogOut className="w-3.5 h-3.5" />
                          <span>Ganti</span>
                        </button>
                      </div>

                      {checkingAdminState ? (
                        <div className="py-6 text-center text-xs text-slate-500">
                          Memverifikasi otorisasi Admin...
                        </div>
                      ) : !googleAdminAuthorized ? (
                        <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-2">
                          <div>
                            Akun Google <strong>{firebaseUser?.email}</strong> tidak terdaftar sebagai Administrator resmi.
                          </div>
                          <div>
                            Klik <strong>Ganti</strong> di atas untuk memilih akun Google Administrator resmi, atau gunakan tab <strong>Siswa</strong> / <strong>Pelatih</strong>.
                          </div>
                        </div>
                      ) : (
                        <form onSubmit={handleAdminPasscodeSubmit} className="space-y-4">
                          {adminMode === 'needs_setup' ? (
                            <>
                              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
                                <strong>Pengaturan Awal:</strong> Buat Kode Akses Admin untuk pertama kali. Kode ini akan selalu diminta setiap kali Anda masuk ke Panel Admin.
                              </div>
                              <div>
                                <label htmlFor="admin-new-code" className="block text-sm font-semibold text-slate-800 mb-1.5">
                                  Buat Kode Akses Admin (min. 6 karakter)
                                </label>
                                <div className="relative">
                                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                  <input
                                    id="admin-new-code"
                                    type={showAdminCode ? 'text' : 'password'}
                                    required
                                    value={adminCode}
                                    onChange={(e) => setAdminCode(e.target.value)}
                                    placeholder="Buat kode akses rahasia Admin"
                                    className="w-full min-h-[48px] pl-10 pr-12 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowAdminCode((v) => !v)}
                                    aria-label={showAdminCode ? 'Sembunyikan kode akses Admin' : 'Lihat kode akses Admin'}
                                    title={showAdminCode ? 'Sembunyikan kode' : 'Lihat kode'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                                  >
                                    {showAdminCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                  </button>
                                </div>
                              </div>
                              <div>
                                <label htmlFor="admin-confirm-code" className="block text-sm font-semibold text-slate-800 mb-1.5">
                                  Konfirmasi Kode Akses Admin
                                </label>
                                <div className="relative">
                                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                  <input
                                    id="admin-confirm-code"
                                    type={showAdminConfirmCode ? 'text' : 'password'}
                                    required
                                    value={adminConfirmCode}
                                    onChange={(e) => setAdminConfirmCode(e.target.value)}
                                    placeholder="Ulangi kode akses Admin"
                                    className="w-full min-h-[48px] pl-10 pr-12 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => setShowAdminConfirmCode((v) => !v)}
                                    aria-label={
                                      showAdminConfirmCode
                                        ? 'Sembunyikan konfirmasi kode akses Admin'
                                        : 'Lihat konfirmasi kode akses Admin'
                                    }
                                    title={showAdminConfirmCode ? 'Sembunyikan kode' : 'Lihat kode'}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                                  >
                                    {showAdminConfirmCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                  </button>
                                </div>
                              </div>
                            </>
                          ) : (
                            <div>
                              <label htmlFor="admin-code-input" className="block text-sm font-semibold text-slate-800 mb-1.5">
                                Kode Akses Admin
                              </label>
                              <div className="relative">
                                <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                <input
                                  id="admin-code-input"
                                  type={showAdminCode ? 'text' : 'password'}
                                  required
                                  value={adminCode}
                                  onChange={(e) => setAdminCode(e.target.value)}
                                  placeholder="Masukkan kode akses Admin"
                                  className="w-full min-h-[48px] pl-10 pr-12 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-mono text-base focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                />
                                <button
                                  type="button"
                                  onClick={() => setShowAdminCode((v) => !v)}
                                  aria-label={showAdminCode ? 'Sembunyikan kode akses Admin' : 'Lihat kode akses Admin'}
                                  title={showAdminCode ? 'Sembunyikan kode' : 'Lihat kode'}
                                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-100 transition-colors"
                                >
                                  {showAdminCode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                </button>
                              </div>
                            </div>
                          )}

                          <button
                            type="submit"
                            disabled={loading}
                            className="w-full min-h-[48px] px-6 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                          >
                            <span>
                              {loading
                                ? 'Memverifikasi...'
                                : adminMode === 'needs_setup'
                                  ? 'Simpan Kode & Masuk Panel Admin'
                                  : 'Verifikasi & Masuk Panel Admin'}
                            </span>
                            <ArrowRight className="w-4 h-4" />
                          </button>
                        </form>
                      )}
                    </>
                  )}
                </div>
              )}
            </>
          )}

          <ClubFooter clubSettings={activeSettings} compact />
        </div>
      </div>
    </div>
  );
};
