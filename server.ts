import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { analyzeMatchVideoWithAi, generateProgressiveTrainingProgram } from './server/ai.ts';
import type { Player, SkillEvaluation, TrainingProgram } from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);

const adminApp = getApps().length ? getApp() : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAdminAuth(adminApp);
const FIRESTORE_DB_ID = firebaseConfig.firestoreDatabaseId || '(default)';

const ADMIN_PRIMARY_EMAIL = 'nedacis.fc2@gmail.com';
const VIDEO_STORAGE_DIR = path.resolve(process.cwd(), 'data', 'match-videos');
fs.mkdirSync(VIDEO_STORAGE_DIR, { recursive: true });

const VIDEO_SIGNING_KEY =
  (process.env.VIDEO_SIGNING_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');

const MIME_TO_EXT: Record<string, string> = {
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'video/ogg': '.ogv',
};

const EXT_TO_MIME: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.ogv': 'video/ogg',
};

const app = express();
app.use(express.json({ limit: '5mb' }));
const server = http.createServer(app);

function safeCompareSecret(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

function isValidVideoId(id: string): boolean {
  return /^vid_[a-zA-Z0-9_-]{6,64}$/.test(id);
}

function resolveVideoFilePath(videoId: string): { filePath: string; mimeType: string } | null {
  if (!isValidVideoId(videoId)) return null;
  for (const [ext, mime] of Object.entries(EXT_TO_MIME)) {
    const candidate = path.resolve(VIDEO_STORAGE_DIR, `${videoId}${ext}`);
    if (!candidate.startsWith(VIDEO_STORAGE_DIR + path.sep)) continue;
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return { filePath: candidate, mimeType: mime };
    }
  }
  return null;
}

function signVideoAccess(videoId: string, uid: string, expMs: number): string {
  return crypto
    .createHmac('sha256', VIDEO_SIGNING_KEY)
    .update(`${videoId}:${uid}:${expMs}`)
    .digest('hex');
}

interface VerifiedCaller {
  uid: string;
  role: 'admin' | 'coach' | 'player';
}

type FirestoreRestFields = Record<
  string,
  { stringValue?: string; booleanValue?: boolean } | undefined
>;

async function fetchFirestoreDocAsUser(
  docPath: string,
  idToken: string
): Promise<FirestoreRestFields | null> {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    firebaseConfig.projectId
  )}/databases/${encodeURIComponent(FIRESTORE_DB_ID)}/documents/${docPath}`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (res.status === 404 || res.status === 403) return null;
  if (!res.ok) {
    throw new Error('Gagal memverifikasi peran pengguna dengan database.');
  }
  const json = (await res.json()) as { fields?: FirestoreRestFields };
  return json.fields || {};
}

async function resolveVerifiedCaller(req: express.Request): Promise<VerifiedCaller> {
  const authHeader = req.headers.authorization || '';
  const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!idToken) {
    throw new Error('UNAUTH:Token autentikasi Firebase diperlukan.');
  }
  const decoded = await adminAuth.verifyIdToken(idToken);
  const provider = decoded.firebase?.sign_in_provider;
  if (!decoded.uid || (decoded.email_verified !== true && provider !== 'anonymous')) {
    throw new Error('FORBIDDEN:Sesi login terverifikasi diperlukan.');
  }

  // Check Admin (Google verified + primary email or admins/{uid})
  if (decoded.email_verified === true && provider === 'google.com') {
    const email = (decoded.email || '').toLowerCase();
    if (email === ADMIN_PRIMARY_EMAIL) {
      return { uid: decoded.uid, role: 'admin' };
    }
    const adminFields = await fetchFirestoreDocAsUser(`admins/${encodeURIComponent(decoded.uid)}`, idToken);
    if (adminFields) {
      return { uid: decoded.uid, role: 'admin' };
    }
  }

  const accFields = await fetchFirestoreDocAsUser(`userAccounts/${encodeURIComponent(decoded.uid)}`, idToken);
  if (!accFields) {
    throw new Error('FORBIDDEN:Akun belum tertaut ke profil pelatih atau pemain.');
  }
  const accRole = accFields.role?.stringValue;
  const coachId = accFields.coachId?.stringValue;
  const playerId = accFields.playerId?.stringValue;

  if (accRole === 'coach' && coachId) {
    const coachFields = await fetchFirestoreDocAsUser(`coaches/${encodeURIComponent(coachId)}`, idToken);
    if (coachFields && coachFields.active?.booleanValue === true) {
      return { uid: decoded.uid, role: 'coach' };
    }
  }
  if (accRole === 'player' && playerId) {
    const playerFields = await fetchFirestoreDocAsUser(`players/${encodeURIComponent(playerId)}`, idToken);
    if (playerFields && playerFields.status?.stringValue !== 'nonaktif') {
      return { uid: decoded.uid, role: 'player' };
    }
  }
  throw new Error('FORBIDDEN:Akses ditolak. Akun tidak aktif.');
}

async function requireStaffMiddleware(
  req: express.Request,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  try {
    const caller = await resolveVerifiedCaller(req);
    if (caller.role !== 'admin' && caller.role !== 'coach') {
      res.status(403).json({ error: 'Hanya Admin dan Pelatih yang dapat mengelola atau menganalisis video laga.' });
      return;
    }
    (req as express.Request & { verifiedCaller?: VerifiedCaller }).verifiedCaller = caller;
    next();
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Autentikasi gagal.';
    if (msg.startsWith('FORBIDDEN:')) {
      res.status(403).json({ error: msg.slice('FORBIDDEN:'.length) });
      return;
    }
    res.status(401).json({ error: msg.replace(/^UNAUTH:/, '') || 'Token autentikasi tidak valid.' });
  }
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/admin/passcode-status', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      res.status(401).json({ error: 'Token autentikasi Google diperlukan.' });
      return;
    }
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.uid || decoded.email_verified !== true || decoded.firebase?.sign_in_provider !== 'google.com') {
      res.status(403).json({ error: 'Akun Google terverifikasi diperlukan.' });
      return;
    }
    const envCode = (process.env.ADMIN_ACCESS_CODE || '').trim();
    res.json({ envConfigured: envCode.length > 0 });
  } catch {
    res.status(401).json({ error: 'Token autentikasi tidak valid.' });
  }
});

app.post('/api/admin/verify-code', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      res.status(401).json({ error: 'Token autentikasi Google diperlukan.' });
      return;
    }
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.uid || decoded.email_verified !== true || decoded.firebase?.sign_in_provider !== 'google.com') {
      res.status(403).json({ error: 'Akun Google terverifikasi diperlukan untuk masuk sebagai Admin.' });
      return;
    }
    const envCode = (process.env.ADMIN_ACCESS_CODE || '').trim();
    if (!envCode) {
      res.status(400).json({ error: 'ADMIN_ACCESS_CODE belum diatur di environment server.' });
      return;
    }
    const supplied = String((req.body as { accessCode?: string } | undefined)?.accessCode || '').trim();
    if (!supplied || !safeCompareSecret(supplied, envCode)) {
      res.status(401).json({ error: 'Kode akses Admin tidak sesuai.' });
      return;
    }
    res.json({ ok: true });
  } catch {
    res.status(401).json({ error: 'Token autentikasi tidak valid.' });
  }
});

app.post('/api/programs/generate-ai', async (req, res) => {
  try {
    const authHeader = req.headers.authorization || '';
    const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!idToken) {
      res.status(401).json({ error: 'Token autentikasi Firebase diperlukan.' });
      return;
    }

    const decoded = await adminAuth.verifyIdToken(idToken);
    const provider = decoded.firebase?.sign_in_provider;
    if (!decoded.uid || (decoded.email_verified !== true && provider !== 'anonymous')) {
      res.status(403).json({ error: 'Sesi terautentikasi diperlukan untuk menyusun program AI.' });
      return;
    }

    const body = (req.body || {}) as {
      teamName?: string;
      schoolName?: string;
      focusGoal?: string;
      level?: 'Dasar' | 'Menengah' | 'Kompetitif';
      durationMinutes?: number;
      specialNotes?: string;
      targetFocus?: 'all' | 'putra' | 'putri' | 'gk';
      players?: Player[];
      recentPrograms?: TrainingProgram[];
      recentEvaluations?: SkillEvaluation[];
    };

    const level = ['Dasar', 'Menengah', 'Kompetitif'].includes(String(body.level))
      ? (body.level as 'Dasar' | 'Menengah' | 'Kompetitif')
      : 'Menengah';

    const targetFocus = ['all', 'putra', 'putri', 'gk'].includes(String(body.targetFocus))
      ? (body.targetFocus as 'all' | 'putra' | 'putri' | 'gk')
      : 'all';

    const draft = await generateProgressiveTrainingProgram({
      teamName: String(body.teamName || 'Nedacis Futsal'),
      schoolName: String(body.schoolName || 'SMP Negeri 2 Ciamis'),
      focusGoal: String(body.focusGoal || ''),
      level,
      durationMinutes: Math.max(30, Math.min(240, Number(body.durationMinutes) || 120)),
      specialNotes: String(body.specialNotes || ''),
      targetFocus,
      players: Array.isArray(body.players) ? body.players : [],
      recentPrograms: Array.isArray(body.recentPrograms) ? body.recentPrograms : [],
      recentEvaluations: Array.isArray(body.recentEvaluations) ? body.recentEvaluations : [],
    });

    res.json({ draft });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menyusun program latihan AI.';
    const status = message.toLowerCase().includes('id token') || message.toLowerCase().includes('firebase') ? 401 : 500;
    res.status(status).json({ error: message });
  }
});

// Upload recorded or selected match video (Admin & Coach only, max 120 MB)
app.post(
  '/api/match-videos/upload',
  requireStaffMiddleware,
  express.raw({
    type: ['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg'],
    limit: '120mb',
  }),
  async (req, res) => {
    try {
      const rawContentType = String(req.headers['content-type'] || '');
      const baseMime = rawContentType.split(';')[0].trim().toLowerCase();
      const ext = MIME_TO_EXT[baseMime];
      if (!ext) {
        res.status(400).json({ error: 'Format video tidak didukung. Gunakan MP4, WebM, MOV, atau OGG.' });
        return;
      }

      const buf = req.body;
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        res.status(400).json({ error: 'File video kosong atau gagal dibaca.' });
        return;
      }

      const videoId = `vid_${Date.now().toString(36)}_${crypto.randomBytes(6).toString('hex')}`;
      const targetPath = path.resolve(VIDEO_STORAGE_DIR, `${videoId}${ext}`);
      if (!targetPath.startsWith(VIDEO_STORAGE_DIR + path.sep)) {
        res.status(400).json({ error: 'Path penyimpanan tidak valid.' });
        return;
      }

      await fs.promises.writeFile(targetPath, buf);
      res.json({
        videoId,
        mimeType: baseMime,
        sizeBytes: buf.length,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menyimpan video pertandingan.';
      res.status(500).json({ error: message });
    }
  }
);

// Mint short-lived signed playback URL for Admin, Coach, or active Player
app.post('/api/match-videos/sign-url', async (req, res) => {
  try {
    const caller = await resolveVerifiedCaller(req);
    const videoId = String((req.body as { videoId?: string } | undefined)?.videoId || '').trim();
    if (!isValidVideoId(videoId)) {
      res.status(400).json({ error: 'ID video tidak valid.' });
      return;
    }

    const found = resolveVideoFilePath(videoId);
    if (!found) {
      res.json({ exists: false, streamUrl: null });
      return;
    }

    const expMs = Date.now() + 2 * 60 * 60 * 1000;
    const sig = signVideoAccess(videoId, caller.uid, expMs);
    const streamUrl = `/api/match-videos/stream/${encodeURIComponent(videoId)}?exp=${expMs}&uid=${encodeURIComponent(
      caller.uid
    )}&sig=${sig}`;

    res.json({
      exists: true,
      mimeType: found.mimeType,
      streamUrl,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal membuat akses video.';
    const status = msg.startsWith('FORBIDDEN:') ? 403 : msg.startsWith('UNAUTH:') ? 401 : 500;
    res.status(status).json({ error: msg.replace(/^(FORBIDDEN:|UNAUTH:)/, '') });
  }
});

// Stream stored video with HTTP Range (206 Partial Content) support verified via HMAC token
app.get('/api/match-videos/stream/:videoId', (req, res) => {
  try {
    const videoId = String(req.params.videoId || '').trim();
    const expMs = Number(req.query.exp || 0);
    const uid = String(req.query.uid || '').trim();
    const sig = String(req.query.sig || '').trim();

    if (!isValidVideoId(videoId) || !uid || !sig || !Number.isFinite(expMs) || Date.now() > expMs) {
      res.status(403).send('Tautan video kedaluwarsa atau tidak valid.');
      return;
    }

    const expectedSig = signVideoAccess(videoId, uid, expMs);
    if (!safeCompareSecret(sig, expectedSig)) {
      res.status(403).send('Tanda tangan akses video tidak sah.');
      return;
    }

    const found = resolveVideoFilePath(videoId);
    if (!found) {
      res.status(404).send('File video tidak ditemukan di server.');
      return;
    }

    const stat = fs.statSync(found.filePath);
    const fileSize = stat.size;
    const range = req.headers.range;

    if (range) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!match) {
        res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const start = match[1] ? Number(match[1]) : 0;
      const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;
      if (start >= fileSize || end < start) {
        res.status(416).set('Content-Range', `bytes */${fileSize}`).end();
        return;
      }
      const chunkSize = end - start + 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': chunkSize,
        'Content-Type': found.mimeType,
        'Cache-Control': 'private, max-age=300',
      });
      fs.createReadStream(found.filePath, { start, end }).pipe(res);
      return;
    }

    res.writeHead(200, {
      'Content-Length': fileSize,
      'Content-Type': found.mimeType,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, max-age=300',
    });
    fs.createReadStream(found.filePath).pipe(res);
  } catch {
    res.status(500).send('Gagal memutar video.');
  }
});

// Delete saved match video file (Admin & Coach only)
app.delete('/api/match-videos/:videoId', requireStaffMiddleware, async (req, res) => {
  try {
    const videoId = String(req.params.videoId || '').trim();
    if (!isValidVideoId(videoId)) {
      res.status(400).json({ error: 'ID video tidak valid.' });
      return;
    }
    const found = resolveVideoFilePath(videoId);
    if (found) {
      await fs.promises.unlink(found.filePath).catch(() => {});
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal menghapus file video.' });
  }
});

// Run AI tactical match analysis on stored video (Admin & Coach only)
app.post('/api/match-analysis/analyze-ai', requireStaffMiddleware, async (req, res) => {
  try {
    const body = (req.body || {}) as {
      videoId?: string;
      matchTitle?: string;
      opponentName?: string;
      matchDate?: string;
      momentMode?: 'live_jeda' | 'pasca_pertandingan';
      targetGroup?: 'all' | 'putra' | 'putri' | 'gk' | 'seleksi';
      customGuidance?: string;
      teamName?: string;
    };

    const videoId = String(body.videoId || '').trim();
    const found = resolveVideoFilePath(videoId);
    if (!found) {
      res.status(404).json({ error: 'Video pertandingan belum tersedia di server. Silakan unggah ulang video.' });
      return;
    }

    const momentMode = body.momentMode === 'live_jeda' ? 'live_jeda' : 'pasca_pertandingan';
    const targetGroup = ['all', 'putra', 'putri', 'gk', 'seleksi'].includes(String(body.targetGroup))
      ? (body.targetGroup as 'all' | 'putra' | 'putri' | 'gk' | 'seleksi')
      : 'all';

    const analysis = await analyzeMatchVideoWithAi({
      videoFilePath: found.filePath,
      mimeType: found.mimeType,
      matchTitle: String(body.matchTitle || 'Analisis Pertandingan').slice(0, 160),
      opponentName: String(body.opponentName || '').slice(0, 120),
      matchDate: String(body.matchDate || '').slice(0, 30),
      momentMode,
      targetGroup,
      customGuidance: String(body.customGuidance || '').slice(0, 1000),
      teamName: String(body.teamName || 'Nedacis Futsal').slice(0, 80),
    });

    res.json({ analysis });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menganalisis video pertandingan dengan AI.';
    res.status(500).json({ error: message });
  }
});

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
