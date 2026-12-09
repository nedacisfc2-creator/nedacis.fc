import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Bell,
  CalendarDays,
  CheckCheck,
  ClipboardList,
  Dumbbell,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Shield,
  Sliders,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginView } from './components/LoginView';
import { PlayerViews, type PlayerTab } from './components/PlayerViews';
import { CoachAdminViews, type StaffTab } from './components/CoachAdminViews';
import { ClubFooter } from './components/ClubFooter';
import { auth } from './lib/firebase';
import {
  createEmptyStoreState,
  markAllNotificationsRead,
  resolveSessionAccount,
  seedFirestoreIfNeeded,
  SEMESTERS,
  subscribeAllData,
  unlinkAccount,
  type LiveStoreState,
} from './lib/firestoreStore';
import { canInputReport, coachSpecialtyLabel, isAssistantSpecialty } from './lib/coachOrder';
import type { SessionUser } from './types';

const ADMIN_VERIFIED_UID_KEY = 'nedacis_admin_verified_uid';
const STAFF_TAB_STORAGE_KEY = 'nedacis_staff_tab';
const PLAYER_TAB_STORAGE_KEY = 'nedacis_player_tab';

const VALID_PLAYER_TABS: PlayerTab[] = ['home', 'attendance', 'schedule', 'tactics', 'report', 'gallery', 'coaches'];
const VALID_STAFF_TABS: StaffTab[] = ['overview', 'programs', 'selection', 'analysis', 'fut', 'attendance', 'schedule', 'report', 'idcard', 'gallery', 'coaches', 'admin'];

function readStoredTab<T extends string>(key: string, valid: readonly T[], fallback: T): T {
  if (typeof window === 'undefined') return fallback;
  try {
    const val = window.localStorage.getItem(key) as T | null;
    return val && valid.includes(val) ? val : fallback;
  } catch {
    return fallback;
  }
}

function AppShell() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [adminCodeVerified, setAdminCodeVerified] = useState(false);
  const [resolvingAccount, setResolvingAccount] = useState(false);

  const [store, setStore] = useState<LiveStoreState>(createEmptyStoreState);
  const [dataLoaded, setDataLoaded] = useState(false);

  // Navigation & UI state
  const [playerTab, setPlayerTab] = useState<PlayerTab>(() =>
    readStoredTab<PlayerTab>(PLAYER_TAB_STORAGE_KEY, VALID_PLAYER_TABS, 'home')
  );
  const [staffTab, setStaffTab] = useState<StaffTab>(() =>
    readStoredTab<StaffTab>(STAFF_TAB_STORAGE_KEY, VALID_STAFF_TABS, 'overview')
  );
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [optimisticReadNotifIds, setOptimisticReadNotifIds] = useState<string[]>([]);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [pushPerm, setPushPerm] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'default'
  );

  const toastTimerRef = useRef<number | null>(null);
  const activeUnsubRef = useRef<(() => void) | null>(null);
  const authEpochRef = useRef(0);
  const isLoggingOutRef = useRef(false);
  const markingScheduleIdsRef = useRef<Set<string>>(new Set());

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3800);
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(STAFF_TAB_STORAGE_KEY, staffTab);
    } catch {
      // ignore storage quota errors
    }
  }, [staffTab]);

  useEffect(() => {
    try {
      window.localStorage.setItem(PLAYER_TAB_STORAGE_KEY, playerTab);
    } catch {
      // ignore storage quota errors
    }
  }, [playerTab]);

  const performCleanSignOut = useCallback(async (reason?: string) => {
    if (isLoggingOutRef.current) return;
    isLoggingOutRef.current = true;
    authEpochRef.current += 1;

    // Detach all active Firestore listeners BEFORE deleting userAccounts/{uid} or signing out,
    // so Firestore never fires PERMISSION_DENIED on open snapshots during teardown.
    activeUnsubRef.current?.();
    activeUnsubRef.current = null;

    try {
      window.localStorage.removeItem(ADMIN_VERIFIED_UID_KEY);
      window.localStorage.removeItem(STAFF_TAB_STORAGE_KEY);
      window.localStorage.removeItem(PLAYER_TAB_STORAGE_KEY);
    } catch {
      // ignore
    }

    const current = auth.currentUser;
    const anonUid = current?.isAnonymous ? current.uid : null;

    setAdminCodeVerified(false);
    setUser(null);
    setStore(createEmptyStoreState());
    setOptimisticReadNotifIds([]);
    markingScheduleIdsRef.current.clear();
    setDataLoaded(false);
    setResolvingAccount(false);
    setMobileMoreOpen(false);
    if (reason) {
      showToast(reason, true);
    }

    try {
      if (anonUid) {
        await unlinkAccount(anonUid).catch(() => {});
      }
      await signOut(auth).catch(() => {});
    } finally {
      isLoggingOutRef.current = false;
    }
  }, [showToast]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (isLoggingOutRef.current) return;
      const epoch = ++authEpochRef.current;
      setFirebaseUser(fbUser);
      if (!fbUser) {
        activeUnsubRef.current?.();
        activeUnsubRef.current = null;
        try {
          window.localStorage.removeItem(ADMIN_VERIFIED_UID_KEY);
        } catch {
          // ignore
        }
        setUser(null);
        setAdminCodeVerified(false);
        setStore(createEmptyStoreState());
        setDataLoaded(false);
        setResolvingAccount(false);
        setAuthReady(true);
        return;
      }

      setResolvingAccount(true);
      try {
        const resolved = await resolveSessionAccount(fbUser);
        if (authEpochRef.current !== epoch || isLoggingOutRef.current) return;
        if (resolved?.role === 'admin') {
          let verifiedUid: string | null = null;
          try {
            verifiedUid = window.localStorage.getItem(ADMIN_VERIFIED_UID_KEY);
          } catch {
            verifiedUid = null;
          }
          setAdminCodeVerified(verifiedUid === fbUser.uid);
        } else {
          try {
            window.localStorage.removeItem(ADMIN_VERIFIED_UID_KEY);
          } catch {
            // ignore
          }
          setAdminCodeVerified(false);
        }
        setUser(resolved);
      } catch (err) {
        if (authEpochRef.current !== epoch || isLoggingOutRef.current) return;
        showToast(err instanceof Error ? err.message : 'Gagal memuat profil akun.', true);
        setUser(null);
      } finally {
        if (authEpochRef.current === epoch && !isLoggingOutRef.current) {
          setResolvingAccount(false);
          setAuthReady(true);
        }
      }
    });
    return unsub;
  }, [showToast]);

  // Attach real-time Firestore listeners only once auth + role + (for Admin) passcode are verified
  useEffect(() => {
    if (!authReady || !firebaseUser || !user) return;
    if (user.role === 'admin' && !adminCodeVerified) return;

    let cancelled = false;
    setDataLoaded(false);

    const startListeners = async () => {
      if (user.role === 'admin') {
        try {
          await seedFirestoreIfNeeded();
        } catch (err) {
          if (!cancelled) {
            showToast(err instanceof Error ? err.message : 'Gagal inisialisasi data awal Cloud.', true);
          }
        }
      }
      if (cancelled || isLoggingOutRef.current) return;
      activeUnsubRef.current?.();
      activeUnsubRef.current = subscribeAllData(
        user,
        (patch) => {
          if (cancelled || isLoggingOutRef.current) return;
          setStore((prev) => ({ ...prev, ...patch }));
          setDataLoaded(true);
        },
        (reason) => {
          if (!cancelled) {
            void performCleanSignOut(reason);
          }
        },
        (syncedUser) => {
          if (!cancelled && !isLoggingOutRef.current) {
            setUser(syncedUser);
            showToast('Peran akun pelatih telah diperbarui oleh Admin.');
          }
        }
      );
    };

    startListeners().catch((err) => {
      if (!cancelled) {
        showToast(err instanceof Error ? err.message : 'Gagal menyinkronkan data Cloud.', true);
      }
    });

    return () => {
      cancelled = true;
      activeUnsubRef.current?.();
      activeUnsubRef.current = null;
    };
  }, [authReady, firebaseUser, user, adminCodeVerified, showToast, performCleanSignOut]);

  const handleAuthenticated = (sessionUser: SessionUser) => {
    authEpochRef.current += 1;
    setResolvingAccount(false);
    setAuthReady(true);
    setUser(sessionUser);
    setOptimisticReadNotifIds([]);
    markingScheduleIdsRef.current.clear();
    setPlayerTab('home');
    setStaffTab('overview');
    setMobileMoreOpen(false);
  };

  const handleAdminUnlocked = (adminUser: SessionUser) => {
    authEpochRef.current += 1;
    const uid = auth.currentUser?.uid || firebaseUser?.uid;
    if (uid) {
      try {
        window.localStorage.setItem(ADMIN_VERIFIED_UID_KEY, uid);
      } catch {
        // ignore
      }
    }
    setResolvingAccount(false);
    setAuthReady(true);
    setAdminCodeVerified(true);
    setUser(adminUser);
    setStaffTab('overview');
    setMobileMoreOpen(false);
  };

  const handleLogout = async () => {
    await performCleanSignOut();
  };

  const requestPushPermission = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast('Browser Anda tidak mendukung Web Push Notification.', true);
      return;
    }
    const perm = await window.Notification.requestPermission();
    setPushPerm(perm);
    if (perm === 'granted') {
      showToast('Notifikasi push browser diaktifkan!');
    } else {
      showToast('Izin notifikasi browser tidak diberikan. Notifikasi tetap tampil di dalam aplikasi.', true);
    }
  };

  const unreadScheduleNotifs = useMemo(() => {
    if (!user) return [];
    const optSet = new Set(optimisticReadNotifIds);
    return store.notifications.filter(
      (n) => n.type === 'jadwal' && !n.readBy.includes(user.userKey) && !optSet.has(n.id)
    );
  }, [store.notifications, user, optimisticReadNotifIds]);

  const hasUnreadSchedule = unreadScheduleNotifs.length > 0;

  const unreadCount = useMemo(() => {
    if (!user) return 0;
    const optSet = new Set(optimisticReadNotifIds);
    return store.notifications.filter(
      (n) => !n.readBy.includes(user.userKey) && !optSet.has(n.id)
    ).length;
  }, [store.notifications, user, optimisticReadNotifIds]);

  const isScheduleTabActive =
    Boolean(user) &&
    dataLoaded &&
    (user?.role === 'player' ? playerTab === 'schedule' : staffTab === 'schedule');

  useEffect(() => {
    if (!user || !isScheduleTabActive || unreadScheduleNotifs.length === 0) return;
    const toMark = unreadScheduleNotifs.filter((n) => !markingScheduleIdsRef.current.has(n.id));
    if (toMark.length === 0) return;

    toMark.forEach((n) => markingScheduleIdsRef.current.add(n.id));
    const ids = toMark.map((n) => n.id);
    setOptimisticReadNotifIds((prev) => Array.from(new Set([...prev, ...ids])));

    markAllNotificationsRead(toMark, user.userKey)
      .catch(() => {})
      .finally(() => {
        ids.forEach((id) => markingScheduleIdsRef.current.delete(id));
      });
  }, [user, isScheduleTabActive, unreadScheduleNotifs]);

  const markAllRead = async () => {
    if (!user) return;
    const unreadIds = store.notifications
      .filter((n) => !n.readBy.includes(user.userKey))
      .map((n) => n.id);
    if (unreadIds.length > 0) {
      setOptimisticReadNotifIds((prev) => Array.from(new Set([...prev, ...unreadIds])));
    }
    await markAllNotificationsRead(store.notifications, user.userKey).catch(() => {});
  };

  const isWaitingAdminCode = user?.role === 'admin' && !adminCodeVerified;

  if (!authReady || resolvingAccount || !firebaseUser || !user || isWaitingAdminCode) {
    return (
      <LoginView
        firebaseUser={firebaseUser}
        pendingAdmin={isWaitingAdminCode ? user : null}
        authChecking={!authReady || resolvingAccount}
        onAuthenticated={handleAuthenticated}
        onAdminUnlocked={handleAdminUnlocked}
      />
    );
  }

  const {
    clubSettings,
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
    notifications,
  } = store;

  const currentSemester = clubSettings.currentSemester || 'Ganjil 2026/2027';
  const semesters = SEMESTERS.includes(currentSemester) ? SEMESTERS : [currentSemester, ...SEMESTERS];
  const currentPlayer = user.role === 'player' ? players.find((p) => p.id === user.playerId) : undefined;

  const playerNavItems: Array<{ id: PlayerTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Kartu FUT', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'attendance', label: 'Absensi', icon: <QrCode className="w-5 h-5" /> },
    { id: 'schedule', label: 'Jadwal', icon: <CalendarDays className="w-5 h-5" /> },
    { id: 'tactics', label: 'Video Taktik', icon: <Video className="w-5 h-5" /> },
    { id: 'report', label: 'Raport', icon: <Award className="w-5 h-5" /> },
    { id: 'gallery', label: 'Galeri', icon: <Images className="w-5 h-5" /> },
    { id: 'coaches', label: 'Biodata Pelatih', icon: <UserCheck className="w-5 h-5" /> },
  ];

  const mobilePlayerPrimary: Array<{ id: PlayerTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Kartu FUT', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'attendance', label: 'Absensi', icon: <QrCode className="w-5 h-5" /> },
    { id: 'schedule', label: 'Jadwal', icon: <CalendarDays className="w-5 h-5" /> },
    { id: 'report', label: 'Raport', icon: <Award className="w-5 h-5" /> },
  ];

  const mobilePlayerSecondary: Array<{ id: PlayerTab; label: string; icon: React.ReactNode }> = [
    { id: 'tactics', label: 'Video & Analisis Pertandingan', icon: <Video className="w-5 h-5" /> },
    { id: 'gallery', label: 'Galeri Kegiatan Tim', icon: <Images className="w-5 h-5" /> },
    { id: 'coaches', label: 'Biodata & Profil Pelatih', icon: <UserCheck className="w-5 h-5" /> },
  ];

  const isSecondaryPlayerTabActive = mobilePlayerSecondary.some((item) => item.id === playerTab);

  const allowReport = canInputReport(user.role, user.coachSpecialty);
  const isAsisten = user.role === 'coach' && isAssistantSpecialty(user.coachSpecialty);

  const staffNavItems: Array<{ id: StaffTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Beranda', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'programs', label: 'Program', icon: <Dumbbell className="w-5 h-5" /> },
    { id: 'selection', label: 'Seleksi Tim', icon: <ClipboardList className="w-5 h-5" /> },
    { id: 'analysis', label: 'Analisis Laga', icon: <Video className="w-5 h-5" /> },
    { id: 'fut', label: 'Nilai FUT', icon: <Sliders className="w-5 h-5" /> },
    { id: 'attendance', label: 'Absensi', icon: <QrCode className="w-5 h-5" /> },
    { id: 'schedule', label: isAsisten ? 'Jadwal & Info' : 'Jadwal', icon: <CalendarDays className="w-5 h-5" /> },
    ...(allowReport ? [{ id: 'report' as StaffTab, label: 'Raport', icon: <Award className="w-5 h-5" /> }] : []),
    ...(user.role === 'admin'
      ? [
          { id: 'idcard' as StaffTab, label: 'Kartu ID', icon: <BadgeCheck className="w-5 h-5" /> },
          { id: 'gallery' as StaffTab, label: 'Galeri', icon: <Images className="w-5 h-5" /> },
        ]
      : []),
    { id: 'coaches', label: 'Biodata Pelatih', icon: <UserCheck className="w-5 h-5" /> },
    ...(user.role === 'admin' ? [{ id: 'admin' as StaffTab, label: 'Admin & Setting', icon: <Shield className="w-5 h-5" /> }] : []),
  ];

  const mobileStaffPrimary: Array<{ id: StaffTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Beranda', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'programs', label: 'Program', icon: <Dumbbell className="w-5 h-5" /> },
    { id: 'attendance', label: 'Absensi', icon: <QrCode className="w-5 h-5" /> },
    { id: 'schedule', label: isAsisten ? 'Info' : 'Jadwal', icon: <CalendarDays className="w-5 h-5" /> },
  ];

  const mobileStaffSecondary: Array<{ id: StaffTab; label: string; icon: React.ReactNode }> = [
    { id: 'analysis', label: 'Analisis Video Pertandingan (AI)', icon: <Video className="w-5 h-5" /> },
    { id: 'selection', label: 'Seleksi Tim (Turnamen)', icon: <ClipboardList className="w-5 h-5" /> },
    { id: 'fut', label: 'Analisis & Nilai FUT', icon: <Sliders className="w-5 h-5" /> },
    ...(allowReport
      ? [{ id: 'report' as StaffTab, label: 'Raport Pendidikan & PDF', icon: <Award className="w-5 h-5" /> }]
      : []),
    ...(user.role === 'admin'
      ? [
          { id: 'idcard' as StaffTab, label: 'Generator Kartu ID Card', icon: <BadgeCheck className="w-5 h-5" /> },
          { id: 'gallery' as StaffTab, label: 'Galeri Kegiatan Tim', icon: <Images className="w-5 h-5" /> },
        ]
      : []),
    { id: 'coaches', label: 'Biodata & Profil Pelatih', icon: <UserCheck className="w-5 h-5" /> },
    ...(user.role === 'admin' ? [{ id: 'admin' as StaffTab, label: 'Panel Admin & Setting', icon: <Shield className="w-5 h-5" /> }] : []),
  ];

  const isSecondaryStaffTabActive = mobileStaffSecondary.some((item) => item.id === staffTab);

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar Navigation */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-slate-900 text-white border-r border-slate-800 z-30">
        <div className="p-5 border-b border-slate-800 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl overflow-hidden border border-amber-400/40 bg-slate-800 shrink-0">
            <img
              src={clubSettings.logoUrl || '/src/assets/images/futsal_club_crest_1796372630246.jpg'}
              alt={`Logo ${clubSettings.teamName}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="min-w-0">
            <div className="font-display font-bold text-base tracking-tight truncate">{clubSettings.teamName}</div>
            <div className="text-[11px] text-slate-400 truncate">{clubSettings.schoolName}</div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {user.role === 'player'
            ? playerNavItems.map((item) => {
                const showScheduleDot = item.id === 'schedule' && hasUnreadSchedule;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPlayerTab(item.id)}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                      playerTab === item.id
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="relative inline-flex shrink-0">
                      {item.icon}
                      {showScheduleDot && (
                        <span
                          aria-label="Jadwal baru belum dibaca"
                          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-slate-900"
                        />
                      )}
                    </span>
                    <span className="flex-1 text-left">{item.label}</span>
                    {showScheduleDot && (
                      <span className="relative flex h-2.5 w-2.5 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                      </span>
                    )}
                  </button>
                );
              })
            : staffNavItems.map((item) => {
                const showScheduleDot = item.id === 'schedule' && hasUnreadSchedule;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setStaffTab(item.id)}
                    className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                      staffTab === item.id
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <span className="relative inline-flex shrink-0">
                      {item.icon}
                      {showScheduleDot && (
                        <span
                          aria-label="Jadwal baru belum dibaca"
                          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-slate-900"
                        />
                      )}
                    </span>
                    <span className="flex-1 text-left">{item.label}</span>
                    {showScheduleDot && (
                      <span className="relative flex h-2.5 w-2.5 shrink-0">
                        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75" />
                        <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-rose-500" />
                      </span>
                    )}
                  </button>
                );
              })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {user.role === 'coach' && user.coachId
                ? coaches.find((c) => c.id === user.coachId)?.name || user.name
                : user.name}
            </div>
            <div className="text-[11px] text-slate-400 uppercase tracking-wider">
              {user.role === 'player'
                ? `Siswa · ${user.nisn}`
                : user.role === 'coach'
                  ? isAsisten || user.coachSpecialty === 'gk'
                    ? coachSpecialtyLabel(user.coachSpecialty)
                    : `Pelatih ${coachSpecialtyLabel(user.coachSpecialty)}`
                  : 'Administrator'}
            </div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-8">
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={clubSettings.logoUrl || '/src/assets/images/futsal_club_crest_1796372630246.jpg'}
              alt="Logo"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover lg:hidden shrink-0"
            />
            <span className="font-display font-bold text-base text-slate-900 truncate whitespace-nowrap">
              {user.role === 'player'
                ? `Portal Pemain · ${clubSettings.teamName}`
                : user.role === 'coach'
                  ? `Portal ${coachSpecialtyLabel(user.coachSpecialty)} · ${clubSettings.teamName}`
                  : `Panel Admin · ${clubSettings.teamName}`}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setNotifOpen(true)}
              aria-label="Buka Notifikasi"
              className="relative min-h-[40px] min-w-[40px] px-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center gap-1.5 transition-colors"
            >
              <span className="relative inline-flex">
                <Bell className="w-4 h-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-rose-500 ring-2 ring-white" />
                )}
              </span>
              {unreadCount > 0 && (
                <span className="font-mono text-xs font-bold text-rose-600 tabular-nums">{unreadCount}</span>
              )}
            </button>
            <button
              type="button"
              onClick={handleLogout}
              aria-label="Keluar"
              className="lg:hidden min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 flex items-center justify-center"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6">
          {!dataLoaded ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Menyinkronkan data {clubSettings.teamName} dari Cloud...
            </div>
          ) : user.role === 'player' ? (
            currentPlayer ? (
              <PlayerViews
                tab={playerTab}
                onChangeTab={setPlayerTab}
                player={currentPlayer}
                allPlayers={players}
                coaches={coaches}
                gallery={gallery}
                schedules={schedules}
                teamSelections={teamSelections}
                matchAnalyses={matchAnalyses}
                attendance={attendance}
                evaluations={evaluations}
                announcements={announcements}
                reports={reports}
                currentSemester={currentSemester}
                clubSettings={clubSettings}
                onFeedback={showToast}
              />
            ) : (
              <div className="py-16 text-center text-sm text-slate-500">
                Memuat profil pemain dari Cloud...
              </div>
            )
          ) : (
            <CoachAdminViews
              tab={
                (user.role === 'coach' && (staffTab === 'admin' || staffTab === 'idcard' || staffTab === 'gallery')) ||
                (!allowReport && staffTab === 'report')
                  ? 'overview'
                  : staffTab
              }
              onChangeTab={setStaffTab}
              role={user.role}
              coachId={user.coachId}
              coachSpecialty={user.coachSpecialty}
              players={players}
              coaches={coaches}
              gallery={gallery}
              schedules={schedules}
              programs={programs}
              teamSelections={teamSelections}
              matchAnalyses={matchAnalyses}
              attendance={attendance}
              evaluations={evaluations}
              announcements={announcements}
              reports={reports}
              semesters={semesters}
              currentSemester={currentSemester}
              clubSettings={clubSettings}
              storeState={store}
              actorName={
                user.role === 'coach' && user.coachId
                  ? coaches.find((c) => c.id === user.coachId)?.name || user.name
                  : user.name
              }
              onFeedback={showToast}
            />
          )}
        </main>

        <ClubFooter clubSettings={clubSettings} />
      </div>

      {/* Mobile Bottom App Navigation Bar */}
      <nav
        aria-label="Navigasi Mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-around px-1"
      >
        {user.role === 'player' ? (
          <>
            {mobilePlayerPrimary.map((item) => {
              const active = playerTab === item.id && !mobileMoreOpen;
              const showScheduleDot = item.id === 'schedule' && hasUnreadSchedule;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setPlayerTab(item.id);
                    setMobileMoreOpen(false);
                  }}
                  className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                    active ? 'text-emerald-600' : 'text-slate-500'
                  }`}
                >
                  <span className="relative inline-flex">
                    {item.icon}
                    {showScheduleDot && (
                      <span
                        aria-label="Jadwal baru belum dibaca"
                        className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white"
                      />
                    )}
                  </span>
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                mobileMoreOpen || isSecondaryPlayerTabActive ? 'text-emerald-600' : 'text-slate-500'
              }`}
            >
              <Menu className="w-5 h-5" />
              <span className="whitespace-nowrap">Menu</span>
            </button>
          </>
        ) : (
          <>
            {mobileStaffPrimary.map((item) => {
              const active = staffTab === item.id && !mobileMoreOpen;
              const showScheduleDot = item.id === 'schedule' && hasUnreadSchedule;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setStaffTab(item.id);
                    setMobileMoreOpen(false);
                  }}
                  className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                    active ? 'text-emerald-600' : 'text-slate-500'
                  }`}
                >
                  <span className="relative inline-flex">
                    {item.icon}
                    {showScheduleDot && (
                      <span
                        aria-label="Jadwal baru belum dibaca"
                        className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-white"
                      />
                    )}
                  </span>
                  <span className="whitespace-nowrap">{item.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setMobileMoreOpen((v) => !v)}
              className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                mobileMoreOpen || isSecondaryStaffTabActive ? 'text-emerald-600' : 'text-slate-500'
              }`}
            >
              <Menu className="w-5 h-5" />
              <span className="whitespace-nowrap">Menu</span>
            </button>
          </>
        )}
      </nav>

      {/* Mobile Secondary Menu Bottom Sheet */}
      {mobileMoreOpen && (
        <div
          className="lg:hidden fixed inset-0 z-30 bg-black/40 backdrop-blur-xs flex items-end pb-16"
          onClick={() => setMobileMoreOpen(false)}
        >
          <div
            className="w-full bg-white rounded-t-3xl p-5 space-y-2 shadow-2xl border-t border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-2 border-b border-slate-100">
              <span className="font-display font-bold text-sm text-slate-900">Menu Tambahan</span>
              <button
                type="button"
                onClick={() => setMobileMoreOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {(user.role === 'player' ? mobilePlayerSecondary : mobileStaffSecondary).map((item) => {
                const active = user.role === 'player' ? playerTab === item.id : staffTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (user.role === 'player') {
                        setPlayerTab(item.id as PlayerTab);
                      } else {
                        setStaffTab(item.id as StaffTab);
                      }
                      setMobileMoreOpen(false);
                    }}
                    className={`w-full min-h-[48px] px-4 py-3 rounded-xl text-sm font-semibold flex items-center gap-3 transition-colors ${
                      active ? 'bg-emerald-600 text-white' : 'bg-slate-50 text-slate-800 hover:bg-slate-100'
                    }`}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Notification Center Drawer */}
      {notifOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
          <div className="w-full max-w-md bg-white h-full shadow-2xl flex flex-col">
            <div className="p-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="font-display font-bold text-base text-slate-900">Pusat Notifikasi</h3>
                <p className="text-xs text-slate-500">Peringatan jadwal, absensi, FUT & raport</p>
              </div>
              <button
                type="button"
                onClick={() => setNotifOpen(false)}
                className="p-2 rounded-lg hover:bg-slate-100 text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-4 py-3 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              {pushPerm !== 'granted' ? (
                <button
                  type="button"
                  onClick={requestPushPermission}
                  className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
                >
                  Aktifkan Push Notifikasi Browser
                </button>
              ) : (
                <span className="text-xs text-emerald-700 font-semibold">Push Notifikasi Browser Aktif</span>
              )}
              <button
                type="button"
                onClick={markAllRead}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Tandai Dibaca</span>
              </button>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {notifications.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">Belum ada notifikasi.</div>
              ) : (
                notifications.map((n) => {
                  const isRead = n.readBy.includes(user.userKey) || optimisticReadNotifIds.includes(n.id);
                  return (
                    <div key={n.id} className={`p-4 ${isRead ? 'bg-white' : 'bg-emerald-50/50'}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          {n.type.replace('_', ' ')}
                        </span>
                        <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                          {new Date(n.createdAt).toLocaleDateString('id-ID')}
                        </span>
                      </div>
                      <div className="font-semibold text-sm text-slate-900 mt-1">{n.title}</div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">{n.message}</p>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Live Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed bottom-20 lg:bottom-6 right-4 left-4 sm:left-auto sm:max-w-sm z-50 px-4 py-3 rounded-xl shadow-lg border text-sm font-medium flex items-center justify-between gap-3 ${
            toast.isError
              ? 'bg-rose-950 border-rose-800 text-white'
              : 'bg-slate-900 border-slate-700 text-white'
          }`}
        >
          <span>{toast.msg}</span>
          <button type="button" onClick={() => setToast(null)} className="text-slate-400 hover:text-white shrink-0">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AppShell />
    </ErrorBoundary>
  );
}
