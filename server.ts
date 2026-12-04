import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import {
  DEFAULT_SEMESTER,
  SEMESTERS,
  calculateOvr,
  db,
  getClubSettings,
  getSetting,
  mapAnnouncement,
  mapAttendance,
  mapCoach,
  mapEvaluation,
  mapGalleryItem,
  mapNotification,
  mapPlayer,
  mapProgram,
  mapReport,
  mapSchedule,
  saveClubSettings,
  uid,
} from './server/db.ts';
import {
  type AuthenticatedRequest,
  claimInitialAdminCode,
  createSession,
  deleteSession,
  getSessionByToken,
  hashSecret,
  isAdminConfigured,
  requireAuth,
  verifyAdminCode,
  verifySecret,
} from './server/auth.ts';
import { generateProgressiveTrainingProgram } from './server/ai.ts';
import type {
  ActivityType,
  AnnouncementCategory,
  AttendanceMethod,
  AttendanceStatus,
  ClubSettings,
  CoachActivityPhoto,
  CoachSpecialty,
  EvaluationContext,
  FutStats,
  FutsalPosition,
  GalleryCategory,
  GradePredicate,
  ScheduleStatus,
  SessionUser,
  TrainingDrill,
} from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);

interface AuthedSocket extends WebSocket {
  user?: SessionUser;
}

const app = express();
app.use(express.json({ limit: '5mb' }));

const server = http.createServer(app);
const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  if (url.pathname === '/ws') {
    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  } else {
    socket.destroy();
  }
});

wss.on('connection', (ws: AuthedSocket) => {
  const authTimer = setTimeout(() => {
    if (!ws.user && ws.readyState === WebSocket.OPEN) {
      ws.close(4001, 'Auth timeout');
    }
  }, 8000);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString()) as { type?: string; token?: string };
      if (msg.type === 'auth' && typeof msg.token === 'string') {
        const user = getSessionByToken(msg.token);
        if (user) {
          ws.user = user;
          clearTimeout(authTimer);
          ws.send(JSON.stringify({ type: 'auth:ok', payload: { role: user.role } }));
        } else {
          ws.close(4003, 'Unauthorized');
        }
      }
    } catch {
      // ignore malformed messages
    }
  });

  ws.on('close', () => {
    clearTimeout(authTimer);
  });
});

function broadcastEvent(
  type: string,
  payload: unknown,
  predicate?: (user: SessionUser) => boolean
): void {
  const frame = JSON.stringify({ type, payload });
  wss.clients.forEach((client) => {
    const authed = client as AuthedSocket;
    if (authed.readyState === WebSocket.OPEN && authed.user) {
      if (!predicate || predicate(authed.user)) {
        authed.send(frame);
      }
    }
  });
}

function createAndBroadcastNotification(params: {
  targetRole: 'all' | 'player' | 'coach' | 'admin';
  targetPlayerId?: string | null;
  type: 'jadwal' | 'absensi' | 'fut_update' | 'pengumuman' | 'raport';
  title: string;
  message: string;
}): void {
  const now = new Date().toISOString();
  const id = uid('ntf');
  db.prepare(`
    INSERT INTO notifications (id, target_role, target_player_id, type, title, message, read_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, '[]', ?)
  `).run(id, params.targetRole, params.targetPlayerId ?? null, params.type, params.title, params.message, now);

  const row = db.prepare('SELECT * FROM notifications WHERE id = ?').get(id) as Record<string, unknown>;
  const notif = mapNotification(row);

  broadcastEvent('notification:created', notif, (user) => {
    if (notif.targetRole === 'all') return true;
    if (notif.targetRole !== user.role) return false;
    if (notif.targetPlayerId && user.playerId !== notif.targetPlayerId) return false;
    return true;
  });
}

function clampStat(val: unknown, fallback = 65): number {
  const num = Number(val);
  if (Number.isNaN(num)) return fallback;
  return Math.max(30, Math.min(99, Math.round(num)));
}

function computeAttendanceMetrics(playerId: string, semester: string) {
  const schedules = db
    .prepare("SELECT id, status FROM schedules WHERE semester = ? AND status != 'dibatalkan'")
    .all(semester) as Array<{ id: string; status: string }>;

  const relevantIds = schedules.filter((s) => s.status === 'selesai' || s.status === 'berlangsung').map((s) => s.id);
  if (relevantIds.length === 0) {
    return { totalSessions: 0, presentCount: 0, attendancePct: 100 };
  }

  const placeholders = relevantIds.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT status FROM attendance WHERE player_id = ? AND schedule_id IN (${placeholders})`)
    .all(playerId, ...relevantIds) as Array<{ status: string }>;

  const presentCount = rows.filter((r) => r.status === 'hadir').length;
  const totalSessions = relevantIds.length;
  const attendancePct = Math.round((presentCount / totalSessions) * 1000) / 10;
  return { totalSessions, presentCount, attendancePct };
}

// ---------- AUTH ROUTES ----------
app.get('/api/auth/status', (_req, res) => {
  const playerCount = (db.prepare('SELECT COUNT(*) as cnt FROM players').get() as { cnt: number }).cnt;
  const coachCount = (db.prepare('SELECT COUNT(*) as cnt FROM coaches WHERE active = 1').get() as { cnt: number }).cnt;
  const samplePlayers = db
    .prepare('SELECT name, nisn, class_name, position FROM players ORDER BY ovr DESC LIMIT 3')
    .all() as Array<{ name: string; nisn: string; class_name: string; position: string }>;

  const gallery = (
    db.prepare('SELECT * FROM gallery_items ORDER BY event_date DESC, created_at DESC').all() as Array<Record<string, unknown>>
  ).map(mapGalleryItem);

  const coachProfiles = (
    db.prepare('SELECT * FROM coaches WHERE active = 1 ORDER BY created_at DESC').all() as Array<Record<string, unknown>>
  ).map((r) => ({
    ...mapCoach(r),
    codeHint: '',
  }));

  const clubSettings = getClubSettings();
  res.json({
    adminNeedsClaim: !isAdminConfigured(),
    playerCount,
    coachCount,
    samplePlayers,
    gallery,
    coachProfiles,
    clubSettings,
  });
});

app.post('/api/auth/admin-claim', (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (code.length < 6 || code.length > 64) {
    res.status(400).json({ error: 'Kode akses admin harus terdiri dari 6–64 karakter.' });
    return;
  }
  if (!claimInitialAdminCode(code)) {
    res.status(409).json({ error: 'Kode admin sudah diaktifkan sebelumnya. Silakan gunakan tab Masuk Admin.' });
    return;
  }
  const clubSettings = getClubSettings();
  const user: SessionUser = {
    userKey: 'admin',
    role: 'admin',
    name: `Administrator ${clubSettings.teamName}`,
    avatarUrl: clubSettings.logoUrl,
  };
  const token = createSession(user);
  res.json({ token, user });
});

app.post('/api/auth/login-admin', (req, res) => {
  if (!isAdminConfigured()) {
    res.status(400).json({ error: 'Kode admin belum diaktifkan. Silakan atur kode admin awal terlebih dahulu.' });
    return;
  }
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!code || !verifyAdminCode(code)) {
    res.status(401).json({ error: 'Kode akses admin tidak valid.' });
    return;
  }
  const clubSettings = getClubSettings();
  const user: SessionUser = {
    userKey: 'admin',
    role: 'admin',
    name: `Administrator ${clubSettings.teamName}`,
    avatarUrl: clubSettings.logoUrl,
  };
  const token = createSession(user);
  res.json({ token, user });
});

app.post('/api/auth/login-coach', (req, res) => {
  const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
  if (!code) {
    res.status(400).json({ error: 'Masukkan kode akses pelatih yang dibuat oleh admin.' });
    return;
  }
  const coaches = db.prepare('SELECT * FROM coaches WHERE active = 1').all() as Array<Record<string, unknown>>;
  const matched = coaches.find((c) => verifySecret(code, String(c.code_hash), String(c.code_salt)));
  if (!matched) {
    res.status(401).json({ error: 'Kode pelatih tidak ditemukan atau sudah dinonaktifkan.' });
    return;
  }
  const coach = mapCoach(matched);
  const user: SessionUser = {
    userKey: `coach:${coach.id}`,
    role: 'coach',
    name: coach.name,
    coachId: coach.id,
    coachSpecialty: coach.specialty,
    avatarUrl: coach.avatarUrl,
  };
  const token = createSession(user);
  res.json({ token, user });
});

app.post('/api/auth/login-player', (req, res) => {
  const nisn = typeof req.body?.nisn === 'string' ? req.body.nisn.trim() : '';
  if (!nisn) {
    res.status(400).json({ error: 'Masukkan NISN siswa untuk masuk.' });
    return;
  }
  const row = db.prepare('SELECT * FROM players WHERE nisn = ?').get(nisn) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'NISN tidak terdaftar pada anggota ekstrakurikuler Futsal SMPN 2 Ciamis.' });
    return;
  }
  const player = mapPlayer(row);
  if (player.status === 'nonaktif') {
    res.status(403).json({ error: 'Status keanggotaan Anda sedang nonaktif. Hubungi pelatih atau admin.' });
    return;
  }
  const user: SessionUser = {
    userKey: `player:${player.id}`,
    role: 'player',
    name: player.name,
    playerId: player.id,
    nisn: player.nisn,
    avatarUrl: player.avatarUrl,
  };
  const token = createSession(user);
  res.json({ token, user });
});

app.get('/api/auth/me', requireAuth(), (req: AuthenticatedRequest, res) => {
  res.json({ user: req.user });
});

app.post('/api/auth/logout', requireAuth(), (req, res) => {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (token) deleteSession(token);
  res.json({ ok: true });
});

// ---------- BOOTSTRAP DATA ----------
app.get('/api/bootstrap', requireAuth(), (req: AuthenticatedRequest, res) => {
  const user = req.user!;
  const allPlayers = (db.prepare('SELECT * FROM players ORDER BY ovr DESC, name ASC').all() as Array<Record<string, unknown>>).map(mapPlayer);
  const isGkCoach = user.role === 'coach' && user.coachSpecialty === 'gk';
  const players = isGkCoach ? allPlayers.filter((p) => p.position === 'GK') : allPlayers;

  const allCoaches = (db.prepare('SELECT * FROM coaches ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).map(mapCoach);
  const coaches =
    user.role === 'admin'
      ? allCoaches
      : allCoaches.filter((c) => c.active).map((c) => ({ ...c, codeHint: '' }));

  const gallery = (
    db.prepare('SELECT * FROM gallery_items ORDER BY event_date DESC, created_at DESC').all() as Array<Record<string, unknown>>
  ).map(mapGalleryItem);

  const schedules = (db.prepare('SELECT * FROM schedules ORDER BY date DESC, start_time DESC').all() as Array<Record<string, unknown>>).map(mapSchedule);
  const attendance = (db.prepare('SELECT * FROM attendance ORDER BY recorded_at DESC').all() as Array<Record<string, unknown>>).map(mapAttendance);
  const evaluations = (db.prepare('SELECT * FROM evaluations ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).map(mapEvaluation);
  const announcements = (db.prepare('SELECT * FROM announcements ORDER BY pinned DESC, created_at DESC').all() as Array<Record<string, unknown>>).map(mapAnnouncement);

  const allReports = (db.prepare('SELECT * FROM semester_reports ORDER BY updated_at DESC').all() as Array<Record<string, unknown>>).map(mapReport);
  const reports = user.role === 'player'
    ? allReports.filter((r) => r.playerId === user.playerId && r.status === 'final')
    : allReports;

  const allNotifications = (db.prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 60').all() as Array<Record<string, unknown>>).map(mapNotification);
  const notifications = allNotifications.filter((n) => {
    if (n.targetRole === 'all') return true;
    if (n.targetRole !== user.role) return false;
    if (n.targetPlayerId && user.playerId !== n.targetPlayerId) return false;
    return true;
  });

  const programs = (db.prepare('SELECT * FROM training_programs ORDER BY created_at DESC').all() as Array<Record<string, unknown>>).map(mapProgram);
  const clubSettings = getClubSettings();

  res.json({
    players,
    coaches,
    gallery,
    schedules,
    programs: user.role === 'admin' || user.role === 'coach' ? programs : [],
    attendance,
    evaluations,
    announcements,
    reports,
    notifications,
    semesters: SEMESTERS,
    currentSemester: clubSettings.currentSemester || getSetting('current_semester') || DEFAULT_SEMESTER,
    clubSettings,
  });
});

// ---------- CLUB & SCHOOL SETTINGS (ADMIN) ----------
function isSafeImageSource(candidate: string, maxLen: number): boolean {
  if (!candidate || candidate.length > maxLen) return false;
  return (
    candidate.startsWith('/') ||
    candidate.startsWith('https://') ||
    candidate.startsWith('http://') ||
    candidate.startsWith('data:image/png;base64,') ||
    candidate.startsWith('data:image/jpeg;base64,') ||
    candidate.startsWith('data:image/webp;base64,') ||
    candidate.startsWith('data:image/svg+xml;base64,')
  );
}

app.put('/api/settings/club', requireAuth(['admin']), (req, res) => {
  const current = getClubSettings();
  const schoolName = String(req.body?.schoolName ?? current.schoolName).trim().slice(0, 120);
  const teamName = String(req.body?.teamName ?? current.teamName).trim().slice(0, 80);
  const tagline = String(req.body?.tagline ?? current.tagline).trim().slice(0, 80);
  const schoolAddress = String(req.body?.schoolAddress ?? current.schoolAddress).trim().slice(0, 200);
  const advisorName = String(req.body?.advisorName ?? current.advisorName).trim().slice(0, 100);
  const headCoachTitle = String(req.body?.headCoachTitle ?? current.headCoachTitle).trim().slice(0, 100);
  const instagram = String(req.body?.instagram ?? current.instagram).trim().slice(0, 160);
  const tiktok = String(req.body?.tiktok ?? current.tiktok).trim().slice(0, 160);
  const youtube = String(req.body?.youtube ?? current.youtube).trim().slice(0, 160);
  const whatsapp = String(req.body?.whatsapp ?? current.whatsapp).trim().slice(0, 160);
  const currentSemester = String(req.body?.currentSemester ?? current.currentSemester).trim().slice(0, 40);
  const accentTheme = (['emerald', 'gold', 'crimson'].includes(req.body?.accentTheme)
    ? req.body.accentTheme
    : current.accentTheme) as ClubSettings['accentTheme'];

  let logoUrl = current.logoUrl;
  if (typeof req.body?.logoUrl === 'string' && req.body.logoUrl.trim()) {
    const candidate = req.body.logoUrl.trim();
    if (!isSafeImageSource(candidate, 900_000)) {
      res.status(400).json({ error: 'Format logo tidak valid atau ukuran gambar terlalu besar (maks 650 KB).' });
      return;
    }
    logoUrl = candidate;
  }

  let heroImageUrl = current.heroImageUrl;
  if (typeof req.body?.heroImageUrl === 'string' && req.body.heroImageUrl.trim()) {
    const candidate = req.body.heroImageUrl.trim();
    if (!isSafeImageSource(candidate, 1_800_000)) {
      res.status(400).json({ error: 'Format gambar beranda tidak valid atau ukuran gambar terlalu besar (maks 1,3 MB).' });
      return;
    }
    heroImageUrl = candidate;
  }

  if (!schoolName || !teamName) {
    res.status(400).json({ error: 'Nama sekolah dan nama tim wajib diisi.' });
    return;
  }

  const updated = saveClubSettings({
    schoolName,
    teamName,
    tagline: tagline || 'Ekstrakurikuler Futsal',
    schoolAddress,
    advisorName,
    headCoachTitle,
    logoUrl,
    heroImageUrl,
    instagram,
    tiktok,
    youtube,
    whatsapp,
    currentSemester: currentSemester || DEFAULT_SEMESTER,
    accentTheme,
  });

  broadcastEvent('settings:updated', updated);
  res.json({ clubSettings: updated });
});

// ---------- TRAINING PROGRAMS (MANUAL & AI) ----------
app.post('/api/programs/generate-ai', requireAuth(['coach', 'admin']), async (req, res) => {
  try {
    const clubSettings = getClubSettings();
    const players = (db.prepare('SELECT * FROM players ORDER BY ovr DESC').all() as Array<Record<string, unknown>>).map(mapPlayer);
    const recentPrograms = (db.prepare('SELECT * FROM training_programs ORDER BY created_at DESC LIMIT 5').all() as Array<Record<string, unknown>>).map(mapProgram);
    const recentEvaluations = (db.prepare('SELECT * FROM evaluations ORDER BY created_at DESC LIMIT 8').all() as Array<Record<string, unknown>>).map(mapEvaluation);

    const focusGoal = String(req.body?.focusGoal || '').trim();
    const level = (['Dasar', 'Menengah', 'Kompetitif'].includes(req.body?.level) ? req.body.level : 'Menengah') as 'Dasar' | 'Menengah' | 'Kompetitif';
    const durationMinutes = Math.max(45, Math.min(180, Number(req.body?.durationMinutes || 120)));
    const specialNotes = String(req.body?.specialNotes || '').trim();

    const draft = await generateProgressiveTrainingProgram({
      teamName: clubSettings.teamName,
      schoolName: clubSettings.schoolName,
      focusGoal,
      level,
      durationMinutes,
      specialNotes,
      players,
      recentPrograms,
      recentEvaluations,
    });

    res.json({ draft });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menyusun program latihan dengan AI.';
    res.status(500).json({ error: msg });
  }
});

app.post('/api/programs', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const title = String(req.body?.title || '').trim();
  const focusArea = String(req.body?.focusArea || '').trim();
  const level = (['Dasar', 'Menengah', 'Kompetitif'].includes(req.body?.level) ? req.body.level : 'Menengah') as 'Dasar' | 'Menengah' | 'Kompetitif';
  const durationMinutes = Math.max(30, Math.min(240, Number(req.body?.durationMinutes || 120)));
  const equipment = String(req.body?.equipment || '').trim();
  const objective = String(req.body?.objective || '').trim();
  const progressionNote = String(req.body?.progressionNote || '').trim();
  const source = req.body?.source === 'ai' ? 'ai' : 'manual';
  const targetAttributes = Array.isArray(req.body?.targetAttributes)
    ? req.body.targetAttributes.map((x: unknown) => String(x).toUpperCase()).slice(0, 4)
    : ['PAS', 'DRI'];
  const drills = Array.isArray(req.body?.drills) ? (req.body.drills as TrainingDrill[]) : [];

  if (!title || !focusArea || drills.length === 0) {
    res.status(400).json({ error: 'Judul, fokus latihan, dan minimal 1 fase drill wajib diisi.' });
    return;
  }

  const id = uid('prg');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO training_programs (
      id, title, focus_area, target_attributes, level, duration_minutes,
      equipment, objective, progression_note, drills, created_by, source, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    title,
    focusArea,
    JSON.stringify(targetAttributes),
    level,
    durationMinutes,
    equipment,
    objective,
    progressionNote,
    JSON.stringify(drills),
    req.user!.name,
    source,
    now,
    now
  );

  const program = mapProgram(db.prepare('SELECT * FROM training_programs WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('program:created', program, (u) => u.role === 'coach' || u.role === 'admin');
  res.status(201).json({ program });
});

app.delete('/api/programs/:id', requireAuth(['coach', 'admin']), (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM training_programs WHERE id = ?').run(id);
  broadcastEvent('program:deleted', { id }, (u) => u.role === 'coach' || u.role === 'admin');
  res.json({ ok: true });
});

app.post('/api/programs/:id/to-schedule', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM training_programs WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Program latihan tidak ditemukan.' });
    return;
  }
  const program = mapProgram(row);
  const startDate = String(req.body?.date || '').trim();
  const startTime = String(req.body?.startTime || '15:30').trim();
  const endTime = String(req.body?.endTime || '17:30').trim();
  const clubSettings = getClubSettings();
  const location = String(req.body?.location || `Lapangan Futsal ${clubSettings.schoolName}`).trim();
  const activityType = (['latihan_rutin', 'sparring', 'tes_berkala', 'latihan_fisik'].includes(req.body?.activityType)
    ? req.body.activityType
    : 'latihan_rutin') as ActivityType;
  const repeatWeeks = Math.max(1, Math.min(8, Number(req.body?.repeatWeeks || 1)));

  if (!startDate) {
    res.status(400).json({ error: 'Tanggal mulai jadwal wajib diisi.' });
    return;
  }

  const drillSummary = program.drills
    .map((d, i) => `${i + 1}. [${d.phase} · ${d.durationMinutes}m] ${d.title}`)
    .join('\n');
  const notes = `Tujuan: ${program.objective}\nPerlengkapan: ${program.equipment || '-'}\nMateri Latihan:\n${drillSummary}`;

  const createdSchedules = [];
  const baseDate = new Date(`${startDate}T00:00:00Z`);
  if (Number.isNaN(baseDate.getTime())) {
    res.status(400).json({ error: 'Format tanggal tidak valid.' });
    return;
  }

  const now = new Date().toISOString();
  const insertSch = db.prepare(`
    INSERT INTO schedules (
      id, title, activity_type, date, start_time, end_time, location,
      coach_name, notes, status, semester, program_id, active_session_token, session_activated_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'terjadwal', ?, ?, NULL, NULL, ?, ?)
  `);

  for (let w = 0; w < repeatWeeks; w++) {
    const d = new Date(baseDate.getTime() + w * 7 * 24 * 60 * 60 * 1000);
    const dateStr = d.toISOString().slice(0, 10);
    const schId = uid('sch');
    const titleWithWeek = repeatWeeks > 1 ? `${program.title} (Sesi ${w + 1}/${repeatWeeks})` : program.title;

    insertSch.run(
      schId,
      titleWithWeek,
      activityType,
      dateStr,
      startTime,
      endTime,
      location,
      req.user!.name,
      notes,
      clubSettings.currentSemester,
      program.id,
      now,
      now
    );
    const schedule = mapSchedule(db.prepare('SELECT * FROM schedules WHERE id = ?').get(schId) as Record<string, unknown>);
    createdSchedules.push(schedule);
    broadcastEvent('schedule:created', schedule);
  }

  createAndBroadcastNotification({
    targetRole: 'all',
    type: 'jadwal',
    title: repeatWeeks > 1 ? `${repeatWeeks} Jadwal Rutin Dibuat: ${program.title}` : `Jadwal Latihan: ${program.title}`,
    message: `Mulai ${startDate} pukul ${startTime}–${endTime} WIB di ${location}. Fokus: ${program.focusArea}.`,
  });

  res.status(201).json({ schedules: createdSchedules });
});

// ---------- PLAYERS (ADMIN & SELF AVATAR) ----------
function defaultAvatarForPosition(position: FutsalPosition): string {
  return position === 'GK'
    ? '/src/assets/images/player_avatar_keeper_1796372632249.jpg'
    : '/src/assets/images/player_avatar_striker_1796372632093.jpg';
}

function syncDefaultAvatarForPosition(currentAvatar: string, nextPosition: FutsalPosition): string {
  if (!currentAvatar || currentAvatar.startsWith('/src/assets/images/player_avatar_')) {
    return defaultAvatarForPosition(nextPosition);
  }
  return currentAvatar;
}

app.post('/api/players', requireAuth(['admin']), (req, res) => {
  const nisn = String(req.body?.nisn || '').trim();
  const name = String(req.body?.name || '').trim();
  const className = String(req.body?.className || '').trim();
  const position = (String(req.body?.position || 'FLK').toUpperCase() as FutsalPosition);
  const jerseyNumber = Math.max(1, Math.min(99, Number(req.body?.jerseyNumber || 10)));
  const status = (req.body?.status === 'cedera' || req.body?.status === 'nonaktif' ? req.body.status : 'aktif');

  if (!nisn || !name || !className) {
    res.status(400).json({ error: 'NISN, nama lengkap, dan kelas wajib diisi.' });
    return;
  }
  if (!['GK', 'ANC', 'FLK', 'PIV'].includes(position)) {
    res.status(400).json({ error: 'Posisi harus salah satu dari GK, ANC, FLK, atau PIV.' });
    return;
  }

  const rawAvatar = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : '';
  if (rawAvatar && !isSafeImageSource(rawAvatar, 900_000)) {
    res.status(400).json({ error: 'Format atau ukuran foto pemain tidak valid (maksimal 650KB).' });
    return;
  }

  const existing = db.prepare('SELECT id FROM players WHERE nisn = ?').get(nisn);
  if (existing) {
    res.status(409).json({ error: `NISN ${nisn} sudah terdaftar.` });
    return;
  }

  const stats: FutStats = {
    pac: clampStat(req.body?.stats?.pac, 70),
    sho: clampStat(req.body?.stats?.sho, 68),
    pas: clampStat(req.body?.stats?.pas, 70),
    dri: clampStat(req.body?.stats?.dri, 70),
    def: clampStat(req.body?.stats?.def, 65),
    phy: clampStat(req.body?.stats?.phy, 70),
  };
  const ovr = calculateOvr(position, stats);
  const avatarUrl = rawAvatar || defaultAvatarForPosition(position);

  const id = uid('ply');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO players (
      id, nisn, name, class_name, position, jersey_number, avatar_url, status,
      ovr, pac, sho, pas, dri, def, phy, goals, assists, matches_played, clean_sheets, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)
  `).run(
    id,
    nisn,
    name,
    className,
    position,
    jerseyNumber,
    avatarUrl,
    status,
    ovr,
    stats.pac,
    stats.sho,
    stats.pas,
    stats.dri,
    stats.def,
    stats.phy,
    now,
    now
  );

  const player = mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('player:created', player);
  res.status(201).json({ player });
});

app.put('/api/players/:id', requireAuth(['admin']), (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Pemain tidak ditemukan.' });
    return;
  }
  const current = mapPlayer(row);
  const nisn = String(req.body?.nisn ?? current.nisn).trim();
  const name = String(req.body?.name ?? current.name).trim();
  const className = String(req.body?.className ?? current.className).trim();
  const position = (String(req.body?.position ?? current.position).toUpperCase() as FutsalPosition);
  const jerseyNumber = Math.max(1, Math.min(99, Number(req.body?.jerseyNumber ?? current.jerseyNumber)));
  const status = (req.body?.status === 'cedera' || req.body?.status === 'nonaktif' || req.body?.status === 'aktif'
    ? req.body.status
    : current.status);

  if (!nisn || !name || !className || !['GK', 'ANC', 'FLK', 'PIV'].includes(position)) {
    res.status(400).json({ error: 'Data pemain tidak valid.' });
    return;
  }

  let nextAvatarUrl = current.avatarUrl;
  if (typeof req.body?.avatarUrl === 'string') {
    const trimmedAvatar = req.body.avatarUrl.trim();
    if (!trimmedAvatar) {
      nextAvatarUrl = defaultAvatarForPosition(position);
    } else if (!isSafeImageSource(trimmedAvatar, 900_000)) {
      res.status(400).json({ error: 'Format atau ukuran foto pemain tidak valid (maksimal 650KB).' });
      return;
    } else {
      nextAvatarUrl = trimmedAvatar;
    }
  }

  const dup = db.prepare('SELECT id FROM players WHERE nisn = ? AND id != ?').get(nisn, id);
  if (dup) {
    res.status(409).json({ error: `NISN ${nisn} sudah digunakan pemain lain.` });
    return;
  }

  const stats: FutStats = req.body?.stats
    ? {
        pac: clampStat(req.body.stats.pac, current.stats.pac),
        sho: clampStat(req.body.stats.sho, current.stats.sho),
        pas: clampStat(req.body.stats.pas, current.stats.pas),
        dri: clampStat(req.body.stats.dri, current.stats.dri),
        def: clampStat(req.body.stats.def, current.stats.def),
        phy: clampStat(req.body.stats.phy, current.stats.phy),
      }
    : current.stats;

  const ovr = calculateOvr(position, stats);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE players SET
      nisn = ?, name = ?, class_name = ?, position = ?, jersey_number = ?, avatar_url = ?, status = ?,
      ovr = ?, pac = ?, sho = ?, pas = ?, dri = ?, def = ?, phy = ?, updated_at = ?
    WHERE id = ?
  `).run(
    nisn,
    name,
    className,
    position,
    jerseyNumber,
    nextAvatarUrl,
    status,
    ovr,
    stats.pac,
    stats.sho,
    stats.pas,
    stats.dri,
    stats.def,
    stats.phy,
    now,
    id
  );

  const player = mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('player:updated', player);
  res.json({ player });
});

app.patch('/api/players/me/avatar', requireAuth(['player']), (req: AuthenticatedRequest, res) => {
  const playerId = req.user?.playerId;
  if (!playerId) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(playerId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Profil pemain tidak ditemukan.' });
    return;
  }
  const current = mapPlayer(row);

  let nextAvatarUrl: string;
  if (req.body?.reset === true || req.body?.avatarUrl === '') {
    nextAvatarUrl = defaultAvatarForPosition(current.position);
  } else {
    const candidate = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : '';
    if (!isSafeImageSource(candidate, 900_000)) {
      res.status(400).json({ error: 'Format atau ukuran foto tidak valid (maksimal 650KB, gunakan PNG/JPG/WebP).' });
      return;
    }
    nextAvatarUrl = candidate;
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE players SET avatar_url = ?, updated_at = ? WHERE id = ?').run(nextAvatarUrl, now, current.id);

  const player = mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(current.id) as Record<string, unknown>);
  broadcastEvent('player:updated', player);
  res.json({ player });
});

app.patch('/api/players/me/position', requireAuth(['player']), (req: AuthenticatedRequest, res) => {
  const playerId = req.user?.playerId;
  if (!playerId) {
    res.status(403).json({ error: 'Akses ditolak.' });
    return;
  }
  const nextPosition = String(req.body?.position || '').toUpperCase() as FutsalPosition;
  if (!['GK', 'ANC', 'FLK', 'PIV'].includes(nextPosition)) {
    res.status(400).json({ error: 'Posisi harus salah satu dari GK, ANC, FLK, atau PIV.' });
    return;
  }
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(playerId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Profil pemain tidak ditemukan.' });
    return;
  }
  const current = mapPlayer(row);
  const nextOvr = calculateOvr(nextPosition, current.stats);
  const nextAvatarUrl = syncDefaultAvatarForPosition(current.avatarUrl, nextPosition);
  const now = new Date().toISOString();

  db.prepare('UPDATE players SET position = ?, avatar_url = ?, ovr = ?, updated_at = ? WHERE id = ?')
    .run(nextPosition, nextAvatarUrl, nextOvr, now, current.id);

  const player = mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(current.id) as Record<string, unknown>);
  broadcastEvent('player:updated', player);
  res.json({ player });
});

app.patch('/api/players/:id/position', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const nextPosition = String(req.body?.position || '').toUpperCase() as FutsalPosition;
  if (!['GK', 'ANC', 'FLK', 'PIV'].includes(nextPosition)) {
    res.status(400).json({ error: 'Posisi harus salah satu dari GK, ANC, FLK, atau PIV.' });
    return;
  }
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Pemain tidak ditemukan.' });
    return;
  }
  const current = mapPlayer(row);
  if (req.user?.role === 'coach' && req.user?.coachSpecialty === 'gk' && current.position !== 'GK') {
    res.status(403).json({ error: 'Pelatih Penjaga Gawang hanya dapat mengelola pemain posisi GK.' });
    return;
  }
  const nextOvr = calculateOvr(nextPosition, current.stats);
  const nextAvatarUrl = syncDefaultAvatarForPosition(current.avatarUrl, nextPosition);
  const now = new Date().toISOString();

  db.prepare('UPDATE players SET position = ?, avatar_url = ?, ovr = ?, updated_at = ? WHERE id = ?')
    .run(nextPosition, nextAvatarUrl, nextOvr, now, id);

  const player = mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('player:updated', player);
  res.json({ player });
});

app.delete('/api/players/:id', requireAuth(['admin']), (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM attendance WHERE player_id = ?').run(id);
  db.prepare('DELETE FROM evaluations WHERE player_id = ?').run(id);
  db.prepare('DELETE FROM semester_reports WHERE player_id = ?').run(id);
  db.prepare('DELETE FROM players WHERE id = ?').run(id);
  broadcastEvent('player:deleted', { id });
  res.json({ ok: true });
});

app.post('/api/players/import', requireAuth(['admin']), (req, res) => {
  const rows = Array.isArray(req.body?.rows) ? req.body.rows : [];
  if (rows.length === 0) {
    res.status(400).json({ error: 'Tidak ada baris data yang dikirim.' });
    return;
  }

  let inserted = 0;
  let updated = 0;
  const errors: string[] = [];
  const now = new Date().toISOString();
  const importedPlayers: ReturnType<typeof mapPlayer>[] = [];

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i] as Record<string, unknown>;
    const nisn = String(r.nisn || '').trim();
    const name = String(r.name || '').trim();
    const className = String(r.className || 'VII-A').trim();
    const rawPos = String(r.position || 'FLK').trim().toUpperCase();
    const position: FutsalPosition = (['GK', 'ANC', 'FLK', 'PIV'].includes(rawPos) ? rawPos : 'FLK') as FutsalPosition;
    const jerseyNumber = Math.max(1, Math.min(99, Number(r.jerseyNumber || (10 + i))));

    if (!nisn || !name) {
      errors.push(`Baris ${i + 1}: NISN atau Nama kosong.`);
      continue;
    }

    const stats: FutStats = {
      pac: clampStat(r.pac, 70),
      sho: clampStat(r.sho, 68),
      pas: clampStat(r.pas, 70),
      dri: clampStat(r.dri, 70),
      def: clampStat(r.def, 65),
      phy: clampStat(r.phy, 70),
    };
    const ovr = calculateOvr(position, stats);

    const existing = db.prepare('SELECT id FROM players WHERE nisn = ?').get(nisn) as { id: string } | undefined;
    if (existing) {
      db.prepare(`
        UPDATE players SET
          name = ?, class_name = ?, position = ?, jersey_number = ?,
          ovr = ?, pac = ?, sho = ?, pas = ?, dri = ?, def = ?, phy = ?, updated_at = ?
        WHERE id = ?
      `).run(name, className, position, jerseyNumber, ovr, stats.pac, stats.sho, stats.pas, stats.dri, stats.def, stats.phy, now, existing.id);
      updated++;
      importedPlayers.push(mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(existing.id) as Record<string, unknown>));
    } else {
      const id = uid('ply');
      const avatarUrl =
        position === 'GK'
          ? '/src/assets/images/player_avatar_keeper_1796372632249.jpg'
          : '/src/assets/images/player_avatar_striker_1796372632093.jpg';
      db.prepare(`
        INSERT INTO players (
          id, nisn, name, class_name, position, jersey_number, avatar_url, status,
          ovr, pac, sho, pas, dri, def, phy, goals, assists, matches_played, clean_sheets, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'aktif', ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, 0, ?, ?)
      `).run(id, nisn, name, className, position, jerseyNumber, avatarUrl, ovr, stats.pac, stats.sho, stats.pas, stats.dri, stats.def, stats.phy, now, now);
      inserted++;
      importedPlayers.push(mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Record<string, unknown>));
    }
  }

  broadcastEvent('players:imported', { players: importedPlayers });
  res.json({ inserted, updated, errors });
});

// ---------- COACHES & BIODATA (ADMIN) ----------
function broadcastCoachUpdate(coach: ReturnType<typeof mapCoach>) {
  broadcastEvent('coach:updated', coach, (u) => u.role === 'admin');
  broadcastEvent('coach:updated', { ...coach, codeHint: '' }, (u) => u.role !== 'admin');
}

app.post('/api/coaches', requireAuth(['admin']), (req, res) => {
  const name = String(req.body?.name || '').trim().slice(0, 100);
  const title = String(req.body?.title || 'Pelatih Futsal').trim().slice(0, 100);
  const specialty: CoachSpecialty = req.body?.specialty === 'gk' ? 'gk' : 'all';
  const accessCode = String(req.body?.accessCode || '').trim();
  const bio = String(req.body?.bio || '').trim().slice(0, 1000);
  const license = String(req.body?.license || '').trim().slice(0, 160);
  const playingHistory = Array.isArray(req.body?.playingHistory)
    ? req.body.playingHistory.map((s: unknown) => String(s).trim().slice(0, 180)).filter(Boolean).slice(0, 20)
    : [];
  const coachingHistory = Array.isArray(req.body?.coachingHistory)
    ? req.body.coachingHistory.map((s: unknown) => String(s).trim().slice(0, 180)).filter(Boolean).slice(0, 20)
    : [];

  const rawAvatar = typeof req.body?.avatarUrl === 'string' ? req.body.avatarUrl.trim() : '';
  if (rawAvatar && !isSafeImageSource(rawAvatar, 950_000)) {
    res.status(400).json({ error: 'Format atau ukuran foto pelatih tidak valid.' });
    return;
  }
  const avatarUrl = rawAvatar || '/src/assets/images/coach_avatar_head_1796372631848.jpg';

  if (!name || accessCode.length < 4) {
    res.status(400).json({ error: 'Nama pelatih dan kode akses (minimal 4 karakter) wajib diisi.' });
    return;
  }

  // Ensure uniqueness of access code across active coaches
  const existingCoaches = db.prepare('SELECT code_hash, code_salt FROM coaches').all() as Array<{ code_hash: string; code_salt: string }>;
  if (existingCoaches.some((c) => verifySecret(accessCode, c.code_hash, c.code_salt))) {
    res.status(409).json({ error: 'Kode akses tersebut sudah digunakan oleh pelatih lain. Gunakan kode unik.' });
    return;
  }

  const { hash, salt } = hashSecret(accessCode);
  const hint =
    accessCode.length <= 4
      ? `${accessCode[0]}***`
      : `${accessCode.slice(0, 2)}***${accessCode.slice(-2)}`;
  const id = uid('cch');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO coaches (
      id, name, title, specialty, code_hash, code_salt, code_hint, avatar_url,
      bio, license, playing_history, coaching_history, activity_photos, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 1, ?)
  `).run(
    id,
    name,
    title,
    specialty,
    hash,
    salt,
    hint,
    avatarUrl,
    bio,
    license,
    JSON.stringify(playingHistory),
    JSON.stringify(coachingHistory),
    now
  );

  const coach = mapCoach(db.prepare('SELECT * FROM coaches WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastCoachUpdate(coach);
  res.status(201).json({ coach });
});

app.patch('/api/coaches/:id', requireAuth(['admin']), (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM coaches WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Pelatih tidak ditemukan.' });
    return;
  }

  if (typeof req.body?.active === 'boolean') {
    db.prepare('UPDATE coaches SET active = ? WHERE id = ?').run(req.body.active ? 1 : 0, id);
  }
  if (req.body?.specialty === 'gk' || req.body?.specialty === 'all') {
    db.prepare('UPDATE coaches SET specialty = ? WHERE id = ?').run(req.body.specialty, id);
  }
  if (typeof req.body?.newCode === 'string' && req.body.newCode.trim().length >= 4) {
    const newCode = req.body.newCode.trim();
    const { hash, salt } = hashSecret(newCode);
    const hint = newCode.length <= 4 ? `${newCode[0]}***` : `${newCode.slice(0, 2)}***${newCode.slice(-2)}`;
    db.prepare('UPDATE coaches SET code_hash = ?, code_salt = ?, code_hint = ? WHERE id = ?').run(hash, salt, hint, id);
  }

  const coach = mapCoach(db.prepare('SELECT * FROM coaches WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastCoachUpdate(coach);
  res.json({ coach });
});

app.put('/api/coaches/me/profile', requireAuth(['coach']), (req: AuthenticatedRequest, res) => {
  const coachId = req.user?.coachId;
  if (!coachId) {
    res.status(403).json({ error: 'Akun pelatih tidak valid.' });
    return;
  }
  const row = db.prepare('SELECT * FROM coaches WHERE id = ? AND active = 1').get(coachId) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Profil pelatih tidak ditemukan atau sudah dinonaktifkan.' });
    return;
  }
  const current = mapCoach(row);

  const name = String(req.body?.name ?? current.name).trim().slice(0, 100);
  const title = String(req.body?.title ?? current.title).trim().slice(0, 100);
  const bio = String(req.body?.bio ?? current.bio).trim().slice(0, 1500);
  const license = String(req.body?.license ?? current.license).trim().slice(0, 200);

  if (!name) {
    res.status(400).json({ error: 'Nama pelatih wajib diisi.' });
    return;
  }

  let avatarUrl = current.avatarUrl;
  if (typeof req.body?.avatarUrl === 'string') {
    const trimmed = req.body.avatarUrl.trim();
    if (!trimmed) {
      avatarUrl = '/src/assets/images/coach_avatar_head_1796372631848.jpg';
    } else if (!isSafeImageSource(trimmed, 950_000)) {
      res.status(400).json({ error: 'Format atau ukuran foto profil pelatih tidak valid.' });
      return;
    } else {
      avatarUrl = trimmed;
    }
  }

  const playingHistory = Array.isArray(req.body?.playingHistory)
    ? req.body.playingHistory.map((s: unknown) => String(s).trim().slice(0, 200)).filter(Boolean).slice(0, 25)
    : current.playingHistory;

  const coachingHistory = Array.isArray(req.body?.coachingHistory)
    ? req.body.coachingHistory.map((s: unknown) => String(s).trim().slice(0, 200)).filter(Boolean).slice(0, 25)
    : current.coachingHistory;

  let activityPhotos: CoachActivityPhoto[] = current.activityPhotos;
  if (Array.isArray(req.body?.activityPhotos)) {
    const validated: CoachActivityPhoto[] = [];
    for (const item of req.body.activityPhotos.slice(0, 24)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const imgUrl = String(obj.imageUrl || '').trim();
      if (!isSafeImageSource(imgUrl, 950_000)) {
        res.status(400).json({ error: 'Salah satu foto kegiatan pelatih tidak valid atau terlalu besar.' });
        return;
      }
      validated.push({
        id: String(obj.id || uid('cph')).slice(0, 40),
        imageUrl: imgUrl,
        caption: String(obj.caption || '').trim().slice(0, 220),
        date: String(obj.date || '').trim().slice(0, 30),
      });
    }
    activityPhotos = validated;
  }

  db.prepare(`
    UPDATE coaches SET
      name = ?, title = ?, avatar_url = ?, bio = ?, license = ?,
      playing_history = ?, coaching_history = ?, activity_photos = ?
    WHERE id = ?
  `).run(
    name,
    title,
    avatarUrl,
    bio,
    license,
    JSON.stringify(playingHistory),
    JSON.stringify(coachingHistory),
    JSON.stringify(activityPhotos),
    coachId
  );

  db.prepare('UPDATE sessions SET name = ?, avatar_url = ? WHERE coach_id = ?').run(name, avatarUrl, coachId);

  const coach = mapCoach(db.prepare('SELECT * FROM coaches WHERE id = ?').get(coachId) as Record<string, unknown>);
  broadcastCoachUpdate(coach);
  res.json({ coach: { ...coach, codeHint: '' } });
});

app.put('/api/coaches/:id/profile', requireAuth(['admin']), (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM coaches WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Pelatih tidak ditemukan.' });
    return;
  }
  const current = mapCoach(row);

  const name = String(req.body?.name ?? current.name).trim().slice(0, 100);
  const title = String(req.body?.title ?? current.title).trim().slice(0, 100);
  const specialty: CoachSpecialty =
    req.body?.specialty === 'gk' ? 'gk' : req.body?.specialty === 'all' ? 'all' : current.specialty;
  const bio = String(req.body?.bio ?? current.bio).trim().slice(0, 1500);
  const license = String(req.body?.license ?? current.license).trim().slice(0, 200);

  if (!name) {
    res.status(400).json({ error: 'Nama pelatih wajib diisi.' });
    return;
  }

  let avatarUrl = current.avatarUrl;
  if (typeof req.body?.avatarUrl === 'string') {
    const trimmed = req.body.avatarUrl.trim();
    if (!trimmed) {
      avatarUrl = '/src/assets/images/coach_avatar_head_1796372631848.jpg';
    } else if (!isSafeImageSource(trimmed, 950_000)) {
      res.status(400).json({ error: 'Format atau ukuran foto profil pelatih tidak valid.' });
      return;
    } else {
      avatarUrl = trimmed;
    }
  }

  const playingHistory = Array.isArray(req.body?.playingHistory)
    ? req.body.playingHistory.map((s: unknown) => String(s).trim().slice(0, 200)).filter(Boolean).slice(0, 25)
    : current.playingHistory;

  const coachingHistory = Array.isArray(req.body?.coachingHistory)
    ? req.body.coachingHistory.map((s: unknown) => String(s).trim().slice(0, 200)).filter(Boolean).slice(0, 25)
    : current.coachingHistory;

  let activityPhotos: CoachActivityPhoto[] = current.activityPhotos;
  if (Array.isArray(req.body?.activityPhotos)) {
    const validated: CoachActivityPhoto[] = [];
    for (const item of req.body.activityPhotos.slice(0, 24)) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const imgUrl = String(obj.imageUrl || '').trim();
      if (!isSafeImageSource(imgUrl, 950_000)) {
        res.status(400).json({ error: 'Salah satu foto kegiatan pelatih tidak valid atau terlalu besar.' });
        return;
      }
      validated.push({
        id: String(obj.id || uid('cph')).slice(0, 40),
        imageUrl: imgUrl,
        caption: String(obj.caption || '').trim().slice(0, 220),
        date: String(obj.date || '').trim().slice(0, 30),
      });
    }
    activityPhotos = validated;
  }

  db.prepare(`
    UPDATE coaches SET
      name = ?, title = ?, specialty = ?, avatar_url = ?, bio = ?, license = ?,
      playing_history = ?, coaching_history = ?, activity_photos = ?
    WHERE id = ?
  `).run(
    name,
    title,
    specialty,
    avatarUrl,
    bio,
    license,
    JSON.stringify(playingHistory),
    JSON.stringify(coachingHistory),
    JSON.stringify(activityPhotos),
    id
  );

  const coach = mapCoach(db.prepare('SELECT * FROM coaches WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastCoachUpdate(coach);
  res.json({ coach });
});

app.delete('/api/coaches/:id', requireAuth(['admin']), (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM coaches WHERE id = ?').run(id);
  broadcastEvent('coach:deleted', { id });
  res.json({ ok: true });
});

// ---------- TEAM GALLERY (ADMIN) ----------
app.post('/api/gallery', requireAuth(['admin']), (req: AuthenticatedRequest, res) => {
  const title = String(req.body?.title || '').trim().slice(0, 120);
  const caption = String(req.body?.caption || '').trim().slice(0, 400);
  const rawCat = String(req.body?.category || 'latihan').trim();
  const category: GalleryCategory = (['latihan', 'pertandingan', 'prestasi', 'kebersamaan'].includes(rawCat)
    ? rawCat
    : 'latihan') as GalleryCategory;
  const eventDate = String(req.body?.eventDate || new Date().toISOString().slice(0, 10)).trim().slice(0, 20);
  const imageUrl = String(req.body?.imageUrl || '').trim();

  if (!title) {
    res.status(400).json({ error: 'Judul foto galeri wajib diisi.' });
    return;
  }
  if (!isSafeImageSource(imageUrl, 950_000)) {
    res.status(400).json({ error: 'Format atau ukuran foto galeri tidak valid (maksimal 700KB).' });
    return;
  }

  const id = uid('gal');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO gallery_items (id, title, caption, category, event_date, image_url, uploaded_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, title, caption, category, eventDate, imageUrl, req.user!.name, now);

  const item = mapGalleryItem(db.prepare('SELECT * FROM gallery_items WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('gallery:created', item);
  res.status(201).json({ item });
});

app.put('/api/gallery/:id', requireAuth(['admin']), (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM gallery_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Foto galeri tidak ditemukan.' });
    return;
  }
  const current = mapGalleryItem(row);
  const title = String(req.body?.title ?? current.title).trim().slice(0, 120);
  const caption = String(req.body?.caption ?? current.caption).trim().slice(0, 400);
  const rawCat = String(req.body?.category ?? current.category).trim();
  const category: GalleryCategory = (['latihan', 'pertandingan', 'prestasi', 'kebersamaan'].includes(rawCat)
    ? rawCat
    : current.category) as GalleryCategory;
  const eventDate = String(req.body?.eventDate ?? current.eventDate).trim().slice(0, 20);

  let imageUrl = current.imageUrl;
  if (typeof req.body?.imageUrl === 'string' && req.body.imageUrl.trim()) {
    const candidate = req.body.imageUrl.trim();
    if (!isSafeImageSource(candidate, 950_000)) {
      res.status(400).json({ error: 'Format atau ukuran foto galeri tidak valid.' });
      return;
    }
    imageUrl = candidate;
  }

  if (!title) {
    res.status(400).json({ error: 'Judul foto galeri wajib diisi.' });
    return;
  }

  db.prepare(`
    UPDATE gallery_items SET title = ?, caption = ?, category = ?, event_date = ?, image_url = ?
    WHERE id = ?
  `).run(title, caption, category, eventDate, imageUrl, id);

  const item = mapGalleryItem(db.prepare('SELECT * FROM gallery_items WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('gallery:updated', item);
  res.json({ item });
});

app.delete('/api/gallery/:id', requireAuth(['admin']), (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM gallery_items WHERE id = ?').run(id);
  broadcastEvent('gallery:deleted', { id });
  res.json({ ok: true });
});

// ---------- FUT EVALUATION (COACH & ADMIN) ----------
app.post('/api/players/:id/evaluate', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Pemain tidak ditemukan.' });
    return;
  }
  const player = mapPlayer(row);
  if (req.user?.role === 'coach' && req.user?.coachSpecialty === 'gk' && player.position !== 'GK') {
    res.status(403).json({ error: 'Pelatih Penjaga Gawang hanya dapat menilai pemain posisi GK.' });
    return;
  }
  const requestedPos = typeof req.body?.position === 'string' ? req.body.position.trim().toUpperCase() : '';
  const nextPosition: FutsalPosition = ['GK', 'ANC', 'FLK', 'PIV'].includes(requestedPos)
    ? (requestedPos as FutsalPosition)
    : player.position;
  const nextAvatarUrl =
    nextPosition !== player.position
      ? syncDefaultAvatarForPosition(player.avatarUrl, nextPosition)
      : player.avatarUrl;

  const stats: FutStats = {
    pac: clampStat(req.body?.stats?.pac, player.stats.pac),
    sho: clampStat(req.body?.stats?.sho, player.stats.sho),
    pas: clampStat(req.body?.stats?.pas, player.stats.pas),
    dri: clampStat(req.body?.stats?.dri, player.stats.dri),
    def: clampStat(req.body?.stats?.def, player.stats.def),
    phy: clampStat(req.body?.stats?.phy, player.stats.phy),
  };
  const newOvr = calculateOvr(nextPosition, stats);
  const context = (['latihan', 'pertandingan', 'tes_berkala'].includes(req.body?.context)
    ? req.body.context
    : 'latihan') as EvaluationContext;
  const matchTitle = String(req.body?.matchTitle || (context === 'pertandingan' ? 'Pertandingan Tim' : context === 'tes_berkala' ? 'Tes Berkala Skill' : 'Evaluasi Latihan')).trim();
  const goalsAdded = Math.max(0, Math.min(20, Math.round(Number(req.body?.goalsAdded || 0))));
  const assistsAdded = Math.max(0, Math.min(20, Math.round(Number(req.body?.assistsAdded || 0))));
  const cleanSheetsAdded = Math.max(0, Math.min(5, Math.round(Number(req.body?.cleanSheetsAdded || 0))));
  const matchIncrement = context === 'pertandingan' ? 1 : 0;
  const notes = String(req.body?.notes || '').trim();
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE players SET
      position = ?, avatar_url = ?, ovr = ?, pac = ?, sho = ?, pas = ?, dri = ?, def = ?, phy = ?,
      goals = goals + ?, assists = assists + ?, clean_sheets = clean_sheets + ?, matches_played = matches_played + ?,
      updated_at = ?
    WHERE id = ?
  `).run(
    nextPosition,
    nextAvatarUrl,
    newOvr,
    stats.pac,
    stats.sho,
    stats.pas,
    stats.dri,
    stats.def,
    stats.phy,
    goalsAdded,
    assistsAdded,
    cleanSheetsAdded,
    matchIncrement,
    now,
    id
  );

  const evalId = uid('evl');
  db.prepare(`
    INSERT INTO evaluations (
      id, player_id, evaluator_name, evaluator_role, context, match_title,
      previous_ovr, new_ovr, pac, sho, pas, dri, def, phy,
      goals_added, assists_added, clean_sheets_added, notes, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    evalId,
    id,
    req.user!.name,
    req.user!.role === 'admin' ? 'admin' : 'coach',
    context,
    matchTitle,
    player.ovr,
    newOvr,
    stats.pac,
    stats.sho,
    stats.pas,
    stats.dri,
    stats.def,
    stats.phy,
    goalsAdded,
    assistsAdded,
    cleanSheetsAdded,
    notes,
    now
  );

  const updatedPlayer = mapPlayer(db.prepare('SELECT * FROM players WHERE id = ?').get(id) as Record<string, unknown>);
  const evaluation = mapEvaluation(db.prepare('SELECT * FROM evaluations WHERE id = ?').get(evalId) as Record<string, unknown>);

  broadcastEvent('player:updated', updatedPlayer);
  broadcastEvent('evaluation:created', evaluation);

  const delta = newOvr - player.ovr;
  const deltaText = delta > 0 ? `+${delta}` : `${delta}`;
  createAndBroadcastNotification({
    targetRole: 'player',
    targetPlayerId: id,
    type: 'fut_update',
    title: `Kartu FUT Diperbarui (OVR ${newOvr})`,
    message: `${req.user!.name} memperbarui nilai FUT Anda pada "${matchTitle}" (OVR ${player.ovr} → ${newOvr}, ${deltaText}). ${notes ? `Catatan: ${notes}` : ''}`.trim(),
  });

  res.json({ player: updatedPlayer, evaluation });
});

// ---------- SCHEDULES & SESSION ACTIVATION ----------
app.post('/api/schedules', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const title = String(req.body?.title || '').trim();
  const activityType = (['latihan_rutin', 'sparring', 'tes_berkala', 'latihan_fisik'].includes(req.body?.activityType)
    ? req.body.activityType
    : 'latihan_rutin') as ActivityType;
  const date = String(req.body?.date || '').trim();
  const startTime = String(req.body?.startTime || '15:30').trim();
  const endTime = String(req.body?.endTime || '17:30').trim();
  const location = String(req.body?.location || 'Lapangan Futsal SMPN 2 Ciamis').trim();
  const coachName = String(req.body?.coachName || req.user!.name).trim();
  const notes = String(req.body?.notes || '').trim();
  const semester = String(req.body?.semester || getSetting('current_semester') || DEFAULT_SEMESTER);

  if (!title || !date) {
    res.status(400).json({ error: 'Judul kegiatan dan tanggal wajib diisi.' });
    return;
  }

  const id = uid('sch');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO schedules (
      id, title, activity_type, date, start_time, end_time, location,
      coach_name, notes, status, semester, active_session_token, session_activated_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'terjadwal', ?, NULL, NULL, ?, ?)
  `).run(id, title, activityType, date, startTime, endTime, location, coachName, notes, semester, now, now);

  const schedule = mapSchedule(db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('schedule:created', schedule);

  createAndBroadcastNotification({
    targetRole: 'all',
    type: 'jadwal',
    title: `Jadwal Baru: ${title}`,
    message: `Dijadwalkan ${date} pukul ${startTime}–${endTime} WIB di ${location}.`,
  });

  res.status(201).json({ schedule });
});

app.put('/api/schedules/:id', requireAuth(['coach', 'admin']), (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    return;
  }
  const cur = mapSchedule(row);
  const title = String(req.body?.title ?? cur.title).trim();
  const activityType = (['latihan_rutin', 'sparring', 'tes_berkala', 'latihan_fisik'].includes(req.body?.activityType)
    ? req.body.activityType
    : cur.activityType) as ActivityType;
  const date = String(req.body?.date ?? cur.date).trim();
  const startTime = String(req.body?.startTime ?? cur.startTime).trim();
  const endTime = String(req.body?.endTime ?? cur.endTime).trim();
  const location = String(req.body?.location ?? cur.location).trim();
  const coachName = String(req.body?.coachName ?? cur.coachName).trim();
  const notes = String(req.body?.notes ?? cur.notes).trim();
  const status = (['terjadwal', 'berlangsung', 'diubah', 'dibatalkan', 'selesai'].includes(req.body?.status)
    ? req.body.status
    : 'diubah') as ScheduleStatus;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE schedules SET
      title = ?, activity_type = ?, date = ?, start_time = ?, end_time = ?,
      location = ?, coach_name = ?, notes = ?, status = ?, updated_at = ?
    WHERE id = ?
  `).run(title, activityType, date, startTime, endTime, location, coachName, notes, status, now, id);

  const schedule = mapSchedule(db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('schedule:updated', schedule);

  createAndBroadcastNotification({
    targetRole: 'all',
    type: 'jadwal',
    title: status === 'dibatalkan' ? `Jadwal Dibatalkan: ${title}` : `Perubahan Jadwal: ${title}`,
    message:
      status === 'dibatalkan'
        ? `Kegiatan tanggal ${date} (${location}) dibatalkan. ${notes}`
        : `Diperbarui menjadi ${date} pukul ${startTime}–${endTime} WIB di ${location}.`,
  });

  res.json({ schedule });
});

app.delete('/api/schedules/:id', requireAuth(['coach', 'admin']), (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM attendance WHERE schedule_id = ?').run(id);
  db.prepare('DELETE FROM schedules WHERE id = ?').run(id);
  broadcastEvent('schedule:deleted', { id });
  res.json({ ok: true });
});

app.post('/api/schedules/:id/remind', requireAuth(['coach', 'admin']), (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    return;
  }
  const s = mapSchedule(row);
  createAndBroadcastNotification({
    targetRole: 'all',
    type: 'jadwal',
    title: `Pengingat Dini: ${s.title}`,
    message: `Jangan lupa latihan pada ${s.date} pukul ${s.startTime} WIB di ${s.location}. ${s.notes || 'Hadir 15 menit lebih awal.'}`,
  });
  res.json({ ok: true });
});

app.post('/api/schedules/:id/activate-session', requireAuth(['coach', 'admin']), (req, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    return;
  }
  const token = `NDC-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE schedules SET status = 'berlangsung', active_session_token = ?, session_activated_at = ?, updated_at = ?
    WHERE id = ?
  `).run(token, now, now, id);

  const schedule = mapSchedule(db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('schedule:updated', schedule);

  createAndBroadcastNotification({
    targetRole: 'player',
    type: 'absensi',
    title: `Sesi Absensi Dibuka: ${schedule.title}`,
    message: `Pelatih telah mengaktifkan barcode absensi. Buka menu Absensi di akun Anda dan scan barcode sekarang.`,
  });

  res.json({ schedule });
});

app.post('/api/schedules/:id/close-session', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Jadwal tidak ditemukan.' });
    return;
  }
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE schedules SET status = 'selesai', active_session_token = NULL, updated_at = ?
    WHERE id = ?
  `).run(now, id);

  // Mark unmarked active players as 'alpa' if requested
  if (req.body?.markAbsentAlpa !== false) {
    const activePlayers = db.prepare("SELECT id FROM players WHERE status = 'aktif'").all() as Array<{ id: string }>;
    for (const p of activePlayers) {
      const att = db.prepare('SELECT id FROM attendance WHERE schedule_id = ? AND player_id = ?').get(id, p.id);
      if (!att) {
        db.prepare(`
          INSERT INTO attendance (id, schedule_id, player_id, status, method, recorded_by, recorded_at, notes)
          VALUES (?, ?, ?, 'alpa', 'manual', ?, ?, 'Otomatis saat sesi ditutup')
        `).run(uid('att'), id, p.id, req.user!.name, now);
      }
    }
  }

  const schedule = mapSchedule(db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as Record<string, unknown>);
  const sessionAttendance = (db.prepare('SELECT * FROM attendance WHERE schedule_id = ?').all(id) as Array<Record<string, unknown>>).map(mapAttendance);
  broadcastEvent('schedule:updated', schedule);
  broadcastEvent('attendance:batch', { scheduleId: id, records: sessionAttendance });

  res.json({ schedule, attendance: sessionAttendance });
});

// ---------- ATTENDANCE (BARCODE & MANUAL) ----------
app.post('/api/attendance/scan-session', requireAuth(['player']), (req: AuthenticatedRequest, res) => {
  const playerId = req.user!.playerId!;
  let rawCode = String(req.body?.code || '').trim();
  let scheduleId = String(req.body?.scheduleId || '').trim();

  // Support JSON QR payload {"scheduleId":"...","token":"NDC-..."} or plain token string NDC-XXXXXX
  if (rawCode.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawCode) as { scheduleId?: string; token?: string };
      if (parsed.scheduleId) scheduleId = String(parsed.scheduleId);
      if (parsed.token) rawCode = String(parsed.token);
    } catch {
      // keep rawCode
    }
  }

  if (!rawCode) {
    res.status(400).json({ error: 'Kode barcode sesi latihan tidak valid.' });
    return;
  }

  const row = scheduleId
    ? (db.prepare("SELECT * FROM schedules WHERE id = ? AND active_session_token = ? AND status = 'berlangsung'").get(scheduleId, rawCode) as Record<string, unknown> | undefined)
    : (db.prepare("SELECT * FROM schedules WHERE active_session_token = ? AND status = 'berlangsung'").get(rawCode) as Record<string, unknown> | undefined);

  if (!row) {
    res.status(404).json({ error: 'Barcode sesi tidak aktif atau kode absensi tidak cocok.' });
    return;
  }

  const schedule = mapSchedule(row);
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT id FROM attendance WHERE schedule_id = ? AND player_id = ?').get(schedule.id, playerId) as { id: string } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE attendance SET status = 'hadir', method = 'barcode_siswa', recorded_by = ?, recorded_at = ?, notes = 'Scan barcode mandiri'
      WHERE id = ?
    `).run(req.user!.name, now, existing.id);
  } else {
    db.prepare(`
      INSERT INTO attendance (id, schedule_id, player_id, status, method, recorded_by, recorded_at, notes)
      VALUES (?, ?, ?, 'hadir', 'barcode_siswa', ?, ?, 'Scan barcode mandiri')
    `).run(uid('att'), schedule.id, playerId, req.user!.name, now);
  }

  const record = mapAttendance(
    db.prepare('SELECT * FROM attendance WHERE schedule_id = ? AND player_id = ?').get(schedule.id, playerId) as Record<string, unknown>
  );

  broadcastEvent('attendance:updated', record);
  res.json({ record, schedule });
});

app.post('/api/attendance/mark', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const scheduleId = String(req.body?.scheduleId || '').trim();
  let playerId = String(req.body?.playerId || '').trim();
  const nisnOrCode = String(req.body?.nisn || '').trim();
  const status = (['hadir', 'izin', 'sakit', 'alpa'].includes(req.body?.status)
    ? req.body.status
    : 'hadir') as AttendanceStatus;
  const method = (['barcode_pelatih', 'manual'].includes(req.body?.method)
    ? req.body.method
    : 'manual') as AttendanceMethod;
  const notes = String(req.body?.notes || '').trim();

  if (!scheduleId) {
    res.status(400).json({ error: 'ID jadwal latihan wajib dipilih.' });
    return;
  }

  // Support scanning student's personal NISN QR payload {"nisn":"..."} or plain NISN
  if (!playerId && nisnOrCode) {
    let targetNisn = nisnOrCode;
    if (nisnOrCode.startsWith('{')) {
      try {
        const parsed = JSON.parse(nisnOrCode) as { nisn?: string };
        if (parsed.nisn) targetNisn = String(parsed.nisn);
      } catch {
        // keep
      }
    }
    const pRow = db.prepare('SELECT id FROM players WHERE nisn = ?').get(targetNisn) as { id: string } | undefined;
    if (!pRow) {
      res.status(404).json({ error: `Siswa dengan NISN "${targetNisn}" tidak ditemukan.` });
      return;
    }
    playerId = pRow.id;
  }

  if (!playerId) {
    res.status(400).json({ error: 'Pemain tidak valid.' });
    return;
  }

  if (req.user?.role === 'coach' && req.user?.coachSpecialty === 'gk') {
    const pPosRow = db.prepare('SELECT position FROM players WHERE id = ?').get(playerId) as { position: string } | undefined;
    if (!pPosRow || pPosRow.position !== 'GK') {
      res.status(403).json({ error: 'Pelatih Penjaga Gawang hanya dapat mencatat absensi pemain posisi GK.' });
      return;
    }
  }

  const now = new Date().toISOString();
  const existing = db.prepare('SELECT id FROM attendance WHERE schedule_id = ? AND player_id = ?').get(scheduleId, playerId) as { id: string } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE attendance SET status = ?, method = ?, recorded_by = ?, recorded_at = ?, notes = ?
      WHERE id = ?
    `).run(status, method, req.user!.name, now, notes, existing.id);
  } else {
    db.prepare(`
      INSERT INTO attendance (id, schedule_id, player_id, status, method, recorded_by, recorded_at, notes)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uid('att'), scheduleId, playerId, status, method, req.user!.name, now, notes);
  }

  const record = mapAttendance(
    db.prepare('SELECT * FROM attendance WHERE schedule_id = ? AND player_id = ?').get(scheduleId, playerId) as Record<string, unknown>
  );
  broadcastEvent('attendance:updated', record);
  res.json({ record });
});

// ---------- ANNOUNCEMENTS ----------
app.post('/api/announcements', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || '').trim();
  const category = (['penting', 'jadwal', 'pertandingan', 'umum'].includes(req.body?.category)
    ? req.body.category
    : 'umum') as AnnouncementCategory;
  const pinned = req.body?.pinned ? 1 : 0;

  if (!title || !content) {
    res.status(400).json({ error: 'Judul dan isi pengumuman wajib diisi.' });
    return;
  }

  const id = uid('ann');
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO announcements (id, title, content, category, pinned, author_name, author_role, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, title, content, category, pinned, req.user!.name, req.user!.role === 'admin' ? 'admin' : 'coach', now);

  const announcement = mapAnnouncement(db.prepare('SELECT * FROM announcements WHERE id = ?').get(id) as Record<string, unknown>);
  broadcastEvent('announcement:created', announcement);

  createAndBroadcastNotification({
    targetRole: 'all',
    type: 'pengumuman',
    title: `Pengumuman: ${title}`,
    message: content.length > 140 ? `${content.slice(0, 137)}...` : content,
  });

  res.status(201).json({ announcement });
});

app.delete('/api/announcements/:id', requireAuth(['coach', 'admin']), (req, res) => {
  const { id } = req.params;
  db.prepare('DELETE FROM announcements WHERE id = ?').run(id);
  broadcastEvent('announcement:deleted', { id });
  res.json({ ok: true });
});

// ---------- SEMESTER REPORTS (RAPORT PENDIDIKAN) ----------
app.post('/api/reports/save', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const semester = String(req.body?.semester || getSetting('current_semester') || DEFAULT_SEMESTER);
  const playerId = String(req.body?.playerId || '').trim();
  const predicate = (['Sangat Baik (A)', 'Baik (B)', 'Cukup (C)', 'Kurang (D)'].includes(req.body?.predicate)
    ? req.body.predicate
    : 'Baik (B)') as GradePredicate;
  const description = String(req.body?.description || '').trim();
  const status = req.body?.status === 'final' ? 'final' : 'draft';

  const playerRow = db.prepare('SELECT * FROM players WHERE id = ?').get(playerId) as Record<string, unknown> | undefined;
  if (!playerRow) {
    res.status(404).json({ error: 'Pemain tidak ditemukan.' });
    return;
  }
  const player = mapPlayer(playerRow);
  if (req.user?.role === 'coach' && req.user?.coachSpecialty === 'gk' && player.position !== 'GK') {
    res.status(403).json({ error: 'Pelatih Penjaga Gawang hanya dapat mengelola raport pemain posisi GK.' });
    return;
  }

  if (!description) {
    res.status(400).json({ error: 'Deskripsi nilai raport pendidikan wajib diisi.' });
    return;
  }

  const { totalSessions, presentCount, attendancePct } = computeAttendanceMetrics(playerId, semester);
  const now = new Date().toISOString();
  const publishedAt = status === 'final' ? now : null;

  const existing = db.prepare('SELECT id FROM semester_reports WHERE semester = ? AND player_id = ?').get(semester, playerId) as { id: string } | undefined;
  if (existing) {
    db.prepare(`
      UPDATE semester_reports SET
        attendance_pct = ?, total_sessions = ?, present_count = ?, ovr_score = ?,
        predicate = ?, description = ?, coach_name = ?, status = ?, published_at = COALESCE(?, published_at), updated_at = ?
      WHERE id = ?
    `).run(attendancePct, totalSessions, presentCount, player.ovr, predicate, description, req.user!.name, status, publishedAt, now, existing.id);
  } else {
    db.prepare(`
      INSERT INTO semester_reports (
        id, semester, player_id, attendance_pct, total_sessions, present_count, ovr_score,
        predicate, description, coach_name, status, published_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uid('rep'), semester, playerId, attendancePct, totalSessions, presentCount, player.ovr, predicate, description, req.user!.name, status, publishedAt, now);
  }

  const report = mapReport(
    db.prepare('SELECT * FROM semester_reports WHERE semester = ? AND player_id = ?').get(semester, playerId) as Record<string, unknown>
  );

  broadcastEvent('report:updated', report, (u) => {
    if (u.role === 'coach' || u.role === 'admin') return true;
    return u.playerId === playerId && report.status === 'final';
  });

  if (status === 'final') {
    createAndBroadcastNotification({
      targetRole: 'player',
      targetPlayerId: playerId,
      type: 'raport',
      title: `Nilai Raport Semester ${semester} Terbit`,
      message: `Pelatih mengunggah nilai final ekstrakurikuler Futsal Anda dengan predikat "${predicate}". Unduh laporan PDF di menu Raport untuk dibagikan ke orang tua.`,
    });
  }

  res.json({ report });
});

app.post('/api/reports/publish-all', requireAuth(['coach', 'admin']), (req: AuthenticatedRequest, res) => {
  const semester = String(req.body?.semester || getSetting('current_semester') || DEFAULT_SEMESTER);
  const now = new Date().toISOString();
  const drafts = db
    .prepare("SELECT * FROM semester_reports WHERE semester = ? AND status = 'draft'")
    .all(semester) as Array<Record<string, unknown>>;

  for (const d of drafts) {
    const rep = mapReport(d);
    const { totalSessions, presentCount, attendancePct } = computeAttendanceMetrics(rep.playerId, semester);
    const pRow = db.prepare('SELECT ovr FROM players WHERE id = ?').get(rep.playerId) as { ovr: number } | undefined;
    const ovrScore = pRow ? pRow.ovr : rep.ovrScore;

    db.prepare(`
      UPDATE semester_reports SET
        status = 'final', attendance_pct = ?, total_sessions = ?, present_count = ?, ovr_score = ?,
        coach_name = ?, published_at = ?, updated_at = ?
      WHERE id = ?
    `).run(attendancePct, totalSessions, presentCount, ovrScore, req.user!.name, now, now, rep.id);

    const updated = mapReport(db.prepare('SELECT * FROM semester_reports WHERE id = ?').get(rep.id) as Record<string, unknown>);
    broadcastEvent('report:updated', updated, (u) => u.role !== 'player' || u.playerId === rep.playerId);

    createAndBroadcastNotification({
      targetRole: 'player',
      targetPlayerId: rep.playerId,
      type: 'raport',
      title: `Nilai Raport Semester ${semester} Terbit`,
      message: `Nilai final ekstrakurikuler Futsal Anda (${updated.predicate}) telah diterbitkan dan siap diunduh dalam format PDF.`,
    });
  }

  res.json({ publishedCount: drafts.length });
});

// ---------- NOTIFICATIONS ----------
app.post('/api/notifications/:id/read', requireAuth(), (req: AuthenticatedRequest, res) => {
  const { id } = req.params;
  const row = db.prepare('SELECT read_by FROM notifications WHERE id = ?').get(id) as { read_by: string } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Notifikasi tidak ditemukan.' });
    return;
  }
  let readBy: string[] = [];
  try {
    readBy = JSON.parse(row.read_by || '[]');
  } catch {
    readBy = [];
  }
  if (!readBy.includes(req.user!.userKey)) {
    readBy.push(req.user!.userKey);
    db.prepare('UPDATE notifications SET read_by = ? WHERE id = ?').run(JSON.stringify(readBy), id);
  }
  res.json({ ok: true });
});

app.post('/api/notifications/read-all', requireAuth(), (req: AuthenticatedRequest, res) => {
  const rows = db.prepare('SELECT id, read_by FROM notifications').all() as Array<{ id: string; read_by: string }>;
  const update = db.prepare('UPDATE notifications SET read_by = ? WHERE id = ?');
  for (const r of rows) {
    let readBy: string[] = [];
    try {
      readBy = JSON.parse(r.read_by || '[]');
    } catch {
      readBy = [];
    }
    if (!readBy.includes(req.user!.userKey)) {
      readBy.push(req.user!.userKey);
      update.run(JSON.stringify(readBy), r.id);
    }
  }
  res.json({ ok: true });
});

// ---------- VITE / STATIC SERVING ----------
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Nedacis Futsal server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
