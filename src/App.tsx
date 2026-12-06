import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BadgeCheck,
  Bell,
  CalendarDays,
  CheckCheck,
  Dumbbell,
  Images,
  LayoutDashboard,
  LogOut,
  Menu,
  QrCode,
  Shield,
  Sliders,
  UserCheck,
  X,
} from 'lucide-react';
import { LoginView } from './components/LoginView';
import { PlayerViews, type PlayerTab } from './components/PlayerViews';
import { CoachAdminViews, type StaffTab } from './components/CoachAdminViews';
import { ClubFooter } from './components/ClubFooter';
import { apiRequest } from './lib/api';
import { sortCoaches } from './lib/coachOrder';
import type {
  Announcement,
  AppNotification,
  AttendanceRecord,
  BootstrapData,
  ClubSettings,
  Coach,
  GalleryItem,
  Player,
  SemesterReport,
  SessionUser,
  SkillEvaluation,
  TrainingProgram,
  TrainingSchedule,
} from './types';

const DEFAULT_CLUB_SETTINGS: ClubSettings = {
  schoolName: 'SMPN 2 Ciamis',
  teamName: 'Nedacis Futsal',
  tagline: 'Ekstrakurikuler Futsal',
  schoolAddress: 'Jl. Jend. Sudirman No. 23, Kab. Ciamis, Jawa Barat',
  advisorName: 'Pembina Ekstrakurikuler Futsal',
  headCoachTitle: 'Pelatih Kepala Ekstrakurikuler Futsal',
  logoUrl: '/src/assets/images/futsal_club_crest_1796372630246.jpg',
  heroImageUrl: '/src/assets/images/hero_futsal_court_1796372631744.jpg',
  instagram: '@nedacis.futsal',
  tiktok: '@nedacis.futsal',
  youtube: 'Nedacis Futsal Official',
  whatsapp: '0265-771234',
  currentSemester: 'Ganjil 2026/2027',
  accentTheme: 'emerald',
};

export default function App() {
  // Auth token kept strictly in React memory (never localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loadingData, setLoadingData] = useState(false);

  // Domain state
  const [players, setPlayers] = useState<Player[]>([]);
  const [coaches, setCoaches] = useState<Coach[]>([]);
  const [gallery, setGallery] = useState<GalleryItem[]>([]);
  const [schedules, setSchedules] = useState<TrainingSchedule[]>([]);
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [evaluations, setEvaluations] = useState<SkillEvaluation[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [reports, setReports] = useState<SemesterReport[]>([]);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [semesters, setSemesters] = useState<string[]>(['Ganjil 2026/2027']);
  const [currentSemester, setCurrentSemester] = useState('Ganjil 2026/2027');
  const [clubSettings, setClubSettings] = useState<ClubSettings>(DEFAULT_CLUB_SETTINGS);

  // Navigation & UI state
  const [playerTab, setPlayerTab] = useState<PlayerTab>('home');
  const [staffTab, setStaffTab] = useState<StaffTab>('overview');
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);
  const [pushPerm, setPushPerm] = useState<NotificationPermission>(
    typeof window !== 'undefined' && 'Notification' in window ? window.Notification.permission : 'default'
  );

  const wsRef = useRef<WebSocket | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const logoUrlRef = useRef<string>(DEFAULT_CLUB_SETTINGS.logoUrl);

  useEffect(() => {
    logoUrlRef.current = clubSettings.logoUrl;
  }, [clubSettings.logoUrl]);

  const showToast = useCallback((msg: string, isError = false) => {
    setToast({ msg, isError });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3800);
  }, []);

  const loadBootstrap = useCallback(
    async (activeToken: string) => {
      setLoadingData(true);
      try {
        const data = await apiRequest<BootstrapData>('/api/bootstrap', { token: activeToken });
        setPlayers(data.players);
        setCoaches(sortCoaches(data.coaches));
        setGallery(data.gallery || []);
        setSchedules(data.schedules);
        setPrograms(data.programs || []);
        setAttendance(data.attendance);
        setEvaluations(data.evaluations);
        setAnnouncements(data.announcements);
        setReports(data.reports);
        setNotifications(data.notifications);
        setSemesters(data.semesters);
        setCurrentSemester(data.currentSemester);
        if (data.clubSettings) setClubSettings(data.clubSettings);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Gagal memuat data.', true);
      } finally {
        setLoadingData(false);
      }
    },
    [showToast]
  );

  // Real-time WebSocket connection
  useEffect(() => {
    if (!token || !user) return;
    let disposed = false;
    let reconnectTimer: number | null = null;

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'auth', token }));
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data) as { type: string; payload: unknown };
          switch (msg.type) {
            case 'settings:updated': {
              const s = msg.payload as ClubSettings;
              setClubSettings(s);
              if (s.currentSemester) setCurrentSemester(s.currentSemester);
              break;
            }
            case 'program:created': {
              const prg = msg.payload as TrainingProgram;
              setPrograms((prev) => (prev.some((x) => x.id === prg.id) ? prev : [prg, ...prev]));
              break;
            }
            case 'program:deleted': {
              const { id } = msg.payload as { id: string };
              setPrograms((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'player:created': {
              const p = msg.payload as Player;
              if (user.role === 'coach' && user.coachSpecialty === 'gk' && p.position !== 'GK') {
                break;
              }
              setPlayers((prev) => (prev.some((x) => x.id === p.id) ? prev : [p, ...prev]));
              break;
            }
            case 'player:updated': {
              const p = msg.payload as Player;
              if (user.role === 'coach' && user.coachSpecialty === 'gk') {
                setPlayers((prev) => {
                  if (p.position !== 'GK') {
                    return prev.filter((x) => x.id !== p.id);
                  }
                  return prev.some((x) => x.id === p.id) ? prev.map((x) => (x.id === p.id ? p : x)) : [p, ...prev];
                });
                break;
              }
              setPlayers((prev) => prev.map((x) => (x.id === p.id ? p : x)));
              break;
            }
            case 'player:deleted': {
              const { id } = msg.payload as { id: string };
              setPlayers((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'players:imported': {
              const { players: imported } = msg.payload as { players: Player[] };
              const filteredImported =
                user.role === 'coach' && user.coachSpecialty === 'gk'
                  ? imported.filter((p) => p.position === 'GK')
                  : imported;
              setPlayers((prev) => {
                const map = new Map(prev.map((x) => [x.id, x]));
                filteredImported.forEach((p) => map.set(p.id, p));
                return Array.from(map.values()).sort((a, b) => b.ovr - a.ovr);
              });
              break;
            }
            case 'coach:updated': {
              const c = msg.payload as Coach;
              setCoaches((prev) =>
                sortCoaches(prev.some((x) => x.id === c.id) ? prev.map((x) => (x.id === c.id ? c : x)) : [c, ...prev])
              );
              break;
            }
            case 'coaches:reordered': {
              const list = msg.payload as Coach[];
              if (Array.isArray(list)) {
                setCoaches(sortCoaches(list));
              }
              break;
            }
            case 'coach:deleted': {
              const { id } = msg.payload as { id: string };
              setCoaches((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'gallery:created': {
              const item = msg.payload as GalleryItem;
              setGallery((prev) => (prev.some((x) => x.id === item.id) ? prev : [item, ...prev]));
              break;
            }
            case 'gallery:updated': {
              const item = msg.payload as GalleryItem;
              setGallery((prev) => prev.map((x) => (x.id === item.id ? item : x)));
              break;
            }
            case 'gallery:deleted': {
              const { id } = msg.payload as { id: string };
              setGallery((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'schedule:created': {
              const s = msg.payload as TrainingSchedule;
              setSchedules((prev) => (prev.some((x) => x.id === s.id) ? prev : [s, ...prev]));
              break;
            }
            case 'schedule:updated': {
              const s = msg.payload as TrainingSchedule;
              setSchedules((prev) => prev.map((x) => (x.id === s.id ? s : x)));
              break;
            }
            case 'schedule:deleted': {
              const { id } = msg.payload as { id: string };
              setSchedules((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'attendance:updated': {
              const rec = msg.payload as AttendanceRecord;
              setAttendance((prev) => {
                const idx = prev.findIndex((x) => x.id === rec.id);
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = rec;
                  return next;
                }
                return [rec, ...prev];
              });
              break;
            }
            case 'attendance:batch': {
              const { scheduleId, records } = msg.payload as { scheduleId: string; records: AttendanceRecord[] };
              setAttendance((prev) => [...records, ...prev.filter((x) => x.scheduleId !== scheduleId)]);
              break;
            }
            case 'evaluation:created': {
              const ev = msg.payload as SkillEvaluation;
              setEvaluations((prev) => (prev.some((x) => x.id === ev.id) ? prev : [ev, ...prev]));
              break;
            }
            case 'announcement:created': {
              const ann = msg.payload as Announcement;
              setAnnouncements((prev) => (prev.some((x) => x.id === ann.id) ? prev : [ann, ...prev]));
              break;
            }
            case 'announcement:deleted': {
              const { id } = msg.payload as { id: string };
              setAnnouncements((prev) => prev.filter((x) => x.id !== id));
              break;
            }
            case 'report:updated': {
              const rep = msg.payload as SemesterReport;
              setReports((prev) => {
                const idx = prev.findIndex((x) => x.id === rep.id);
                if (idx >= 0) {
                  const next = [...prev];
                  next[idx] = rep;
                  return next;
                }
                return [rep, ...prev];
              });
              break;
            }
            case 'notification:created': {
              const n = msg.payload as AppNotification;
              setNotifications((prev) => (prev.some((x) => x.id === n.id) ? prev : [n, ...prev]));
              showToast(`${n.title}: ${n.message}`);
              if (typeof window !== 'undefined' && 'Notification' in window && window.Notification.permission === 'granted') {
                try {
                  new window.Notification(n.title, { body: n.message, icon: logoUrlRef.current });
                } catch {
                  // ignore browser notification error
                }
              }
              break;
            }
          }
        } catch {
          // ignore invalid frame
        }
      };

      ws.onclose = () => {
        if (!disposed) {
          reconnectTimer = window.setTimeout(connect, 2500);
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [token, user, showToast]);

  const handleLoginSuccess = (newToken: string, loggedUser: SessionUser) => {
    setToken(newToken);
    setUser(loggedUser);
    setPlayerTab('home');
    setStaffTab('overview');
    setMobileMoreOpen(false);
    loadBootstrap(newToken);
  };

  const handleLogout = async () => {
    if (token) {
      await apiRequest('/api/auth/logout', { method: 'POST', token }).catch(() => {});
    }
    wsRef.current?.close();
    setToken(null);
    setUser(null);
    setPlayers([]);
    setCoaches([]);
    setGallery([]);
    setPrograms([]);
    setMobileMoreOpen(false);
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

  const unreadCount = useMemo(() => {
    if (!user) return 0;
    return notifications.filter((n) => !n.readBy.includes(user.userKey)).length;
  }, [notifications, user]);

  const markAllRead = async () => {
    if (!token || !user) return;
    await apiRequest('/api/notifications/read-all', { method: 'POST', token }).catch(() => {});
    setNotifications((prev) =>
      prev.map((n) => (n.readBy.includes(user.userKey) ? n : { ...n, readBy: [...n.readBy, user.userKey] }))
    );
  };

  if (!token || !user) {
    return <LoginView onLoginSuccess={handleLoginSuccess} />;
  }

  const currentPlayer = user.role === 'player' ? players.find((p) => p.id === user.playerId) : undefined;

  const playerNavItems: Array<{ id: PlayerTab; label: string; icon: React.ReactNode }> = [
    { id: 'home', label: 'Kartu FUT', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'attendance', label: 'Absensi', icon: <QrCode className="w-5 h-5" /> },
    { id: 'schedule', label: 'Jadwal', icon: <CalendarDays className="w-5 h-5" /> },
    { id: 'report', label: 'Raport', icon: <Award className="w-5 h-5" /> },
    { id: 'idcard', label: 'ID Card', icon: <BadgeCheck className="w-5 h-5" /> },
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
    { id: 'idcard', label: 'Kartu ID Card Saya', icon: <BadgeCheck className="w-5 h-5" /> },
    { id: 'gallery', label: 'Galeri Kegiatan Tim', icon: <Images className="w-5 h-5" /> },
    { id: 'coaches', label: 'Biodata & Profil Pelatih', icon: <UserCheck className="w-5 h-5" /> },
  ];

  const isSecondaryPlayerTabActive = mobilePlayerSecondary.some((item) => item.id === playerTab);

  const staffNavItems: Array<{ id: StaffTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Beranda', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'programs', label: 'Program', icon: <Dumbbell className="w-5 h-5" /> },
    { id: 'fut', label: 'Nilai FUT', icon: <Sliders className="w-5 h-5" /> },
    { id: 'attendance', label: 'Absensi', icon: <QrCode className="w-5 h-5" /> },
    { id: 'schedule', label: 'Jadwal', icon: <CalendarDays className="w-5 h-5" /> },
    { id: 'report', label: 'Raport', icon: <Award className="w-5 h-5" /> },
    { id: 'idcard', label: 'Kartu ID', icon: <BadgeCheck className="w-5 h-5" /> },
    { id: 'gallery', label: 'Galeri', icon: <Images className="w-5 h-5" /> },
    { id: 'coaches', label: 'Biodata Pelatih', icon: <UserCheck className="w-5 h-5" /> },
    ...(user.role === 'admin' ? [{ id: 'admin' as StaffTab, label: 'Admin & Setting', icon: <Shield className="w-5 h-5" /> }] : []),
  ];

  const mobileStaffPrimary: Array<{ id: StaffTab; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Beranda', icon: <LayoutDashboard className="w-5 h-5" /> },
    { id: 'programs', label: 'Program', icon: <Dumbbell className="w-5 h-5" /> },
    { id: 'attendance', label: 'Absensi', icon: <QrCode className="w-5 h-5" /> },
    { id: 'schedule', label: 'Jadwal', icon: <CalendarDays className="w-5 h-5" /> },
  ];

  const mobileStaffSecondary: Array<{ id: StaffTab; label: string; icon: React.ReactNode }> = [
    { id: 'fut', label: 'Analisis & Nilai FUT', icon: <Sliders className="w-5 h-5" /> },
    { id: 'report', label: 'Raport Pendidikan & PDF', icon: <Award className="w-5 h-5" /> },
    { id: 'idcard', label: 'Generator Kartu ID Card', icon: <BadgeCheck className="w-5 h-5" /> },
    { id: 'gallery', label: 'Galeri Kegiatan Tim', icon: <Images className="w-5 h-5" /> },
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
              src={clubSettings.logoUrl}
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
            ? playerNavItems.map((item) => (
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
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))
            : staffNavItems.map((item) => (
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
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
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
                  ? user.coachSpecialty === 'gk'
                    ? 'Pelatih Kiper (GK)'
                    : 'Pelatih Tim'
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
        {/* Compact Top Header */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={clubSettings.logoUrl}
              alt="Logo"
              referrerPolicy="no-referrer"
              className="w-8 h-8 rounded-lg object-cover lg:hidden shrink-0"
            />
            <span className="font-display font-bold text-base text-slate-900 truncate whitespace-nowrap">
              {user.role === 'player'
                ? `Portal Pemain · ${clubSettings.teamName}`
                : user.role === 'coach'
                  ? user.coachSpecialty === 'gk'
                    ? `Portal Pelatih Kiper (GK) · ${clubSettings.teamName}`
                    : `Portal Pelatih · ${clubSettings.teamName}`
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
              <Bell className="w-4 h-4" />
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

        {/* Page Content */}
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 sm:py-6">
          {loadingData ? (
            <div className="py-16 text-center text-sm text-slate-500">
              Memuat data {clubSettings.teamName} ({clubSettings.schoolName})...
            </div>
          ) : user.role === 'player' && currentPlayer ? (
            <PlayerViews
              tab={playerTab}
              onChangeTab={setPlayerTab}
              player={currentPlayer}
              allPlayers={players}
              coaches={coaches}
              gallery={gallery}
              schedules={schedules}
              attendance={attendance}
              evaluations={evaluations}
              announcements={announcements}
              reports={reports}
              currentSemester={currentSemester}
              clubSettings={clubSettings}
              token={token}
              onFeedback={showToast}
            />
          ) : (
            <CoachAdminViews
              tab={staffTab}
              onChangeTab={setStaffTab}
              role={user.role}
              coachId={user.coachId}
              coachSpecialty={user.coachSpecialty}
              players={players}
              coaches={coaches}
              gallery={gallery}
              schedules={schedules}
              programs={programs}
              attendance={attendance}
              evaluations={evaluations}
              announcements={announcements}
              reports={reports}
              semesters={semesters}
              currentSemester={currentSemester}
              clubSettings={clubSettings}
              token={token}
              onFeedback={showToast}
              onReloadData={() => {
                if (token) void loadBootstrap(token);
              }}
            />
          )}
        </main>

        <ClubFooter clubSettings={clubSettings} />
      </div>

      {/* Mobile Bottom App Navigation Bar (<= 5 spacious items) */}
      <nav
        aria-label="Navigasi Mobile"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center justify-around px-1"
      >
        {user.role === 'player' ? (
          <>
            {mobilePlayerPrimary.map((item) => {
              const active = playerTab === item.id && !mobileMoreOpen;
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
                  {item.icon}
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
                  {item.icon}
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
                  const isRead = n.readBy.includes(user.userKey);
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
