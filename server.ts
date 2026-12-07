import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth as getAdminAuth } from 'firebase-admin/auth';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import { generateProgressiveTrainingProgram } from './server/ai.ts';
import type { Player, SkillEvaluation, TrainingProgram } from './src/types.ts';

const PORT = Number(process.env.PORT || 3000);

const adminApp = getApps().length ? getApp() : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAdminAuth(adminApp);

const app = express();
app.use(express.json({ limit: '5mb' }));
const server = http.createServer(app);

function safeCompareSecret(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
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
