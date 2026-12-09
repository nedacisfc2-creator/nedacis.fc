import { GoogleGenAI, Type } from '@google/genai';
import type { Player, SkillEvaluation, TrainingProgram } from '../src/types.ts';

let cachedAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY belum dikonfigurasi di Settings → Secrets.');
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
}

export interface GenerateProgramInput {
  teamName: string;
  schoolName: string;
  focusGoal: string;
  level: 'Dasar' | 'Menengah' | 'Kompetitif';
  durationMinutes: number;
  specialNotes: string;
  targetFocus?: 'all' | 'putra' | 'putri' | 'gk';
  players: Player[];
  recentPrograms: TrainingProgram[];
  recentEvaluations: SkillEvaluation[];
}

export interface GeneratedProgramDraft {
  title: string;
  focusArea: string;
  targetAttributes: string[];
  level: 'Dasar' | 'Menengah' | 'Kompetitif';
  durationMinutes: number;
  equipment: string;
  objective: string;
  progressionNote: string;
  drills: Array<{
    phase: 'Pemanasan' | 'Inti Teknik' | 'Taktik & Sistem' | 'Game Situasional' | 'Pendinginan';
    title: string;
    durationMinutes: number;
    description: string;
    coachingPoints: string;
  }>;
}

export async function generateProgressiveTrainingProgram(
  input: GenerateProgramInput
): Promise<GeneratedProgramDraft> {
  const ai = getAiClient();
  const isGk = input.targetFocus === 'gk';

  const scopedPlayers = isGk
    ? input.players.filter((p) => p.status === 'aktif' && p.position === 'GK')
    : input.players.filter((p) => p.status === 'aktif');
  const activePlayers = scopedPlayers.length > 0 ? scopedPlayers : input.players.filter((p) => p.status === 'aktif');
  const count = Math.max(1, activePlayers.length);
  const avg = activePlayers.reduce(
    (acc, p) => ({
      ovr: acc.ovr + p.ovr,
      pac: acc.pac + p.stats.pac,
      sho: acc.sho + p.stats.sho,
      pas: acc.pas + p.stats.pas,
      dri: acc.dri + p.stats.dri,
      def: acc.def + p.stats.def,
      phy: acc.phy + p.stats.phy,
    }),
    { ovr: 0, pac: 0, sho: 0, pas: 0, dri: 0, def: 0, phy: 0 }
  );

  const squadSummary = isGk
    ? {
        kelompokSasaran: 'Khusus Penjaga Gawang (GK)',
        jumlahKiperAktif: activePlayers.length,
        rataRataOvr: Math.round(avg.ovr / count),
        rataRataAtributKiper: {
          DIV: Math.round(avg.pac / count),
          HAN: Math.round(avg.sho / count),
          KIC: Math.round(avg.pas / count),
          REF: Math.round(avg.dri / count),
          SPD: Math.round(avg.def / count),
          POS: Math.round(avg.phy / count),
        },
      }
    : {
        kelompokSasaran:
          input.targetFocus === 'putra'
            ? 'Tim Putra'
            : input.targetFocus === 'putri'
              ? 'Tim Putri'
              : 'Seluruh Skuad Futsal',
        jumlahPemainAktif: activePlayers.length,
        rataRataOvr: Math.round(avg.ovr / count),
        rataRataAtribut: {
          PAC: Math.round(avg.pac / count),
          SHO: Math.round(avg.sho / count),
          PAS: Math.round(avg.pas / count),
          DRI: Math.round(avg.dri / count),
          DEF: Math.round(avg.def / count),
          PHY: Math.round(avg.phy / count),
        },
        komposisiPosisi: {
          GK: activePlayers.filter((p) => p.position === 'GK').length,
          ANC: activePlayers.filter((p) => p.position === 'ANC').length,
          FLK: activePlayers.filter((p) => p.position === 'FLK').length,
          PIV: activePlayers.filter((p) => p.position === 'PIV').length,
        },
      };

  const recentProgramSummary = input.recentPrograms.slice(0, 5).map((pr) => ({
    judul: pr.title,
    fokus: pr.focusArea,
    atribut: pr.targetAttributes,
    level: pr.level,
    catatanProgresi: pr.progressionNote,
  }));

  const recentEvalNotes = input.recentEvaluations.slice(0, 6).map((e) => ({
    konteks: e.matchTitle,
    catatan: e.notes,
  }));

  const systemInstruction = isGk
    ? 'Anda adalah Pelatih Khusus Penjaga Gawang Futsal Profesional (AFC Futsal Goalkeeping Specialist) untuk tim pelajar tingkat SMP. ' +
      'Tugas Anda menyusun program latihan KHUSUS PENJAGA GAWANG (GK) yang terstruktur, progresif, aman untuk usia SMP (12-15 tahun), serta langsung dapat digunakan sebagai sesi latihan kiper. ' +
      'Gunakan terminologi kiper futsal profesional dalam Bahasa Indonesia (seperti Split Save, Block Kaki/X-Block, Handling W-Grip & Scoop, Parrying & Rebound Recovery, Angle Closing/Cutting Angle, 1v1 Block, Quick Throw & Drop-Kick Distribution, Footwork Ladder & Sweeper-Keeper Build-up). ' +
      'Seluruh 5 fase drill harus berfokus murni pada kiper dan komunikasi lini belakang. Pastikan total durasi seluruh fase drill mendekati durasi sesi yang diminta.'
    : 'Anda adalah Direktur Teknik & Pelatih Kepala Futsal Profesional (AFC Futsal Level 2) untuk tim pelajar tingkat SMP. ' +
      'Tugas Anda menyusun program latihan futsal yang terstruktur, berkelanjutan (periodisasi progresif dari sesi sebelumnya), aman untuk usia SMP (12-15 tahun), serta langsung dapat dijadikan panduan sesi latihan rutin dan berkala. ' +
      'Gunakan terminologi futsal profesional yang jelas dalam Bahasa Indonesia (seperti Rondo, 1-2-1 Diamond, 2-2 Box, Sole Control, First-Touch, Second Post, Delay & Cover, Small-Sided Game). ' +
      'Pastikan total durasi seluruh fase drill mendekati durasi sesi yang diminta.';

  const prompt = `
Susun 1 program latihan ${isGk ? 'KHUSUS PENJAGA GAWANG (GK)' : 'futsal'} berkelanjutan berikutnya untuk tim "${input.teamName}" (${input.schoolName}).

Data ${isGk ? 'Penjaga Gawang' : 'Skuad'} Saat Ini (dari Kartu FUT Real-Time):
${JSON.stringify(squadSummary, null, 2)}

Riwayat Program Latihan Sebelumnya (agar materi berkesinambungan dan tidak mengulang persis):
${JSON.stringify(recentProgramSummary, null, 2)}

Catat Evaluasi Terakhir Pelatih:
${JSON.stringify(recentEvalNotes, null, 2)}

Permintaan Pelatih untuk Sesi Ini:
- Fokus Utama: ${
    input.focusGoal ||
    (isGk
      ? 'Tingkatkan refleks, positioning, 1v1 block, dan distribusi bola penjaga gawang secara progresif'
      : 'Tingkatkan atribut terendah tim secara progresif')
  }
- Level Intensitas: ${input.level}
- Total Durasi Sesi: ${input.durationMinutes} menit
- Kebutuhan Khusus: ${input.specialNotes || 'Tidak ada catatan tambahan'}

Hasilkan program latihan lengkap dengan 5 fase berurutan: Pemanasan, Inti Teknik, Taktik & Sistem, Game Situasional, dan Pendinginan.
`.trim();

  const response = await ai.models.generateContent({
    model: 'gemini-4-hydrogen',
    contents: prompt,
    config: {
      systemInstruction,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'Judul program latihan yang spesifik dan profesional' },
          focusArea: { type: Type.STRING, description: 'Ringkasan fokus utama materi latihan' },
          targetAttributes: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
            description: isGk
              ? 'Pilih 2-3 atribut FUT Kiper target dari DIV, HAN, KIC, REF, SPD, POS'
              : 'Pilih 2-3 atribut FUT target dari PAC, SHO, PAS, DRI, DEF, PHY',
          },
          level: { type: Type.STRING, description: 'Dasar, Menengah, atau Kompetitif' },
          durationMinutes: { type: Type.INTEGER, description: 'Total durasi latihan dalam menit' },
          equipment: { type: Type.STRING, description: 'Daftar perlengkapan latihan yang dibutuhkan' },
          objective: { type: Type.STRING, description: 'Tujuan terukur sesi latihan' },
          progressionNote: {
            type: Type.STRING,
            description: 'Penjelasan kesinambungan materi ini dengan latihan sebelumnya dan kebutuhan skuad',
          },
          drills: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                phase: {
                  type: Type.STRING,
                  description: 'Salah satu dari: Pemanasan, Inti Teknik, Taktik & Sistem, Game Situasional, Pendinginan',
                },
                title: { type: Type.STRING },
                durationMinutes: { type: Type.INTEGER },
                description: { type: Type.STRING },
                coachingPoints: { type: Type.STRING },
              },
              required: ['phase', 'title', 'durationMinutes', 'description', 'coachingPoints'],
            },
          },
        },
        required: [
          'title',
          'focusArea',
          'targetAttributes',
          'level',
          'durationMinutes',
          'equipment',
          'objective',
          'progressionNote',
          'drills',
        ],
      },
    },
  });

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new Error('Model AI tidak mengembalikan konten program latihan.');
  }

  const parsed = JSON.parse(text) as GeneratedProgramDraft;
  const fallbackAttrs = isGk ? ['REF', 'POS'] : ['PAS', 'DRI'];
  return {
    ...parsed,
    level: ['Dasar', 'Menengah', 'Kompetitif'].includes(parsed.level) ? parsed.level : input.level,
    durationMinutes: Number(parsed.durationMinutes) || input.durationMinutes,
    targetAttributes:
      Array.isArray(parsed.targetAttributes) && parsed.targetAttributes.length > 0
        ? parsed.targetAttributes.slice(0, 3)
        : fallbackAttrs,
    drills: Array.isArray(parsed.drills) ? parsed.drills : [],
  };
}

export interface AnalyzeMatchVideoInput {
  videoFilePath: string;
  mimeType: string;
  matchTitle: string;
  opponentName: string;
  matchDate: string;
  momentMode: 'live_jeda' | 'pasca_pertandingan';
  targetGroup: 'all' | 'putra' | 'putri' | 'gk' | 'seleksi';
  customGuidance: string;
  teamName: string;
}

export interface MatchAnalysisAiResult {
  summary: string;
  opponentPatterns: string[];
  opponentWeaknesses: string[];
  teamMistakes: string[];
  tacticalStrategy: string[];
  customInsights: string;
  keyMoments: Array<{
    timestamp: string;
    seconds: number;
    category: 'kelemahan_lawan' | 'kesalahan_tim' | 'peluang' | 'transisi';
    title: string;
    detail: string;
  }>;
}

function normalizeSecondsToTimestamp(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const mins = Math.floor(safe / 60);
  const rem = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export async function analyzeMatchVideoWithAi(
  input: AnalyzeMatchVideoInput
): Promise<MatchAnalysisAiResult> {
  const fsPromises = await import('node:fs/promises');
  const ai = getAiClient();
  const cleanMime = input.mimeType.split(';')[0].trim().toLowerCase() || 'video/mp4';
  const stat = await fsPromises.stat(input.videoFilePath);

  const INLINE_LIMIT_BYTES = 15 * 1024 * 1024;
  let uploadedFileName: string | null = null;
  let videoPart:
    | { inlineData: { data: string; mimeType: string } }
    | { fileData: { fileUri: string; mimeType: string } };

  try {
    if (stat.size <= INLINE_LIMIT_BYTES) {
      const buffer = await fsPromises.readFile(input.videoFilePath);
      videoPart = {
        inlineData: {
          data: buffer.toString('base64'),
          mimeType: cleanMime,
        },
      };
    } else {
      const uploaded = await ai.files.upload({
        file: input.videoFilePath,
        config: {
          mimeType: cleanMime,
          displayName: input.matchTitle.slice(0, 80) || 'Match Video',
        },
      });
      if (!uploaded.name) {
        throw new Error('Gagal mengunggah video ke layanan AI.');
      }
      uploadedFileName = uploaded.name;

      let fileInfo = uploaded;
      const startedAt = Date.now();
      while (fileInfo.state === 'PROCESSING') {
        if (Date.now() - startedAt > 90_000) {
          throw new Error('Pemrosesan video oleh AI melebihi batas waktu. Coba potong klip lebih singkat.');
        }
        await new Promise((r) => setTimeout(r, 2000));
        fileInfo = await ai.files.get({ name: uploaded.name });
      }
      if (fileInfo.state === 'FAILED' || !fileInfo.uri) {
        throw new Error('Video tidak dapat diproses oleh layanan AI. Pastikan format MP4 atau WebM valid.');
      }
      videoPart = {
        fileData: {
          fileUri: fileInfo.uri,
          mimeType: fileInfo.mimeType || cleanMime,
        },
      };
    }

    const modeContext =
      input.momentMode === 'live_jeda'
        ? 'MODE JEDA / SAAT PERTANDINGAN: Berikan analisis taktis yang ringkas, tajam, dan langsung bisa diterapkan pelatih sebagai instruksi instan pada babak ke-2 / timeout saat pertandingan berlangsung.'
        : 'MODE PASCA PERTANDINGAN: Berikan analisis menyeluruh untuk evaluasi tim dan penyusunan strategi latihan serta gameplan menghadapi pertandingan berikutnya.';

    const targetLabel =
      input.targetGroup === 'putra'
        ? 'Tim Putra'
        : input.targetGroup === 'putri'
          ? 'Tim Putri'
          : input.targetGroup === 'gk'
            ? 'Khusus Penjaga Gawang (GK)'
            : input.targetGroup === 'seleksi'
              ? 'Tim Seleksi Turnamen'
              : 'Skuad Utama';

    const systemInstruction =
      'Anda adalah Analis Taktik & Pelatih Kepala Futsal Berlisensi AFC Pro untuk tim pelajar SMP ("' +
      input.teamName +
      '"). ' +
      'Amati video pertandingan ini dengan sangat cermat frame-demi-frame: perhatikan pergerakan tanpa bola, jarak antarlini, pola build-up lawan, cara pressing lawan, kesalahan teknis & posisi tim sendiri, transisi attack-to-defense, eksekusi bola mati (kick-in/corner/free-kick), serta posisi penjaga gawang. ' +
      'Tuliskan seluruh analisis dalam Bahasa Indonesia yang jelas, objektif, konkret, dan langsung dapat dipahami pelatih maupun pemain SMP. Jangan mengarang momen yang tidak terlihat di video.';

    const userPrompt = `
Lakukan analisis taktis mendalam terhadap video pertandingan futsal berikut:
- Judul Sesi / Laga: ${input.matchTitle}
- Lawan: ${input.opponentName || 'Tidak disebutkan'}
- Tanggal: ${input.matchDate || '-'}
- Kelompok Tim: ${targetLabel}
- Konteks Analisis: ${modeContext}
- Keterangan / Fokus Khusus (Guiding dari Pelatih): ${
      input.customGuidance.trim() || 'Analisis menyeluruh pola permainan lawan, kelemahan lawan, kesalahan tim sendiri, dan rekomendasi strategi.'
    }

Berikan output JSON terstruktur yang mencakup:
1. Ringkasan taktis pertandingan secara objektif berdasarkan video.
2. Pola permainan lawan yang paling menonjol (formasi, arah serangan, pressing, pemain kunci, set-piece).
3. Kelemahan lawan yang terlihat dan paling efektif untuk dieksploitasi.
4. Kesalahan yang paling sering dilakukan tim sendiri dalam video beserta dampaknya.
5. Strategi konkret untuk pelatih (${input.momentMode === 'live_jeda' ? 'instruksi cepat di lapangan & penyesuaian taktik babak berikutnya' : 'rencana perbaikan latihan dan persiapan menghadapi pertandingan selanjutnya'}).
6. Analisis khusus menjawab arahan/guiding custom dari pelatih.
7. Daftar momen penting pada video (timestamp format MM:SS dan angka detik akurat) agar pelatih bisa memutar ulang bagian tersebut kepada pemain.
`.trim();

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          role: 'user',
          parts: [videoPart, { text: userPrompt }],
        },
      ],
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            summary: {
              type: Type.STRING,
              description: 'Ringkasan taktis situasi dan jalannya permainan yang tampak pada video.',
            },
            opponentPatterns: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3 sampai 6 poin pola permainan tim lawan yang terlihat jelas di video.',
            },
            opponentWeaknesses: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3 sampai 6 celah atau kelemahan tim lawan yang dapat dieksploitasi.',
            },
            teamMistakes: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '3 sampai 6 kesalahan teknis/taktis yang paling sering dilakukan tim sendiri di video.',
            },
            tacticalStrategy: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: '4 sampai 6 instruksi taktis konkret bagi pelatih untuk pertandingan ini maupun laga berikutnya.',
            },
            customInsights: {
              type: Type.STRING,
              description: 'Jawaban dan temuan detail sesuai keterangan guiding custom dari pelatih.',
            },
            keyMoments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  timestamp: { type: Type.STRING, description: 'Waktu pada video dalam format MM:SS' },
                  seconds: { type: Type.NUMBER, description: 'Posisi detik pada video (>= 0)' },
                  category: {
                    type: Type.STRING,
                    description: 'Salah satu dari: kelemahan_lawan, kesalahan_tim, peluang, transisi',
                  },
                  title: { type: Type.STRING, description: 'Judul singkat momen kunci' },
                  detail: { type: Type.STRING, description: 'Penjelasan taktis apa yang terjadi dan koreksinya' },
                },
                required: ['timestamp', 'seconds', 'category', 'title', 'detail'],
              },
              description: '3 sampai 8 momen penting di video lengkap dengan timestamp.',
            },
          },
          required: [
            'summary',
            'opponentPatterns',
            'opponentWeaknesses',
            'teamMistakes',
            'tacticalStrategy',
            'customInsights',
            'keyMoments',
          ],
        },
      },
    });

    const text = (response.text ?? '').trim();
    if (!text) {
      throw new Error('Model AI tidak mengembalikan hasil analisis pertandingan.');
    }

    const parsed = JSON.parse(text) as Partial<MatchAnalysisAiResult>;
    const validCategories = new Set(['kelemahan_lawan', 'kesalahan_tim', 'peluang', 'transisi']);

    const cleanStringList = (arr: unknown): string[] =>
      Array.isArray(arr)
        ? arr.map((item) => String(item || '').trim()).filter(Boolean).slice(0, 12)
        : [];

    const keyMoments = Array.isArray(parsed.keyMoments)
      ? parsed.keyMoments
          .map((m) => {
            const sec = Math.max(0, Number(m?.seconds) || 0);
            const cat = validCategories.has(String(m?.category))
              ? (String(m?.category) as 'kelemahan_lawan' | 'kesalahan_tim' | 'peluang' | 'transisi')
              : 'peluang';
            return {
              timestamp: String(m?.timestamp || normalizeSecondsToTimestamp(sec)).slice(0, 16),
              seconds: sec,
              category: cat,
              title: String(m?.title || 'Momen Taktis').slice(0, 160),
              detail: String(m?.detail || '').slice(0, 600),
            };
          })
          .filter((m) => m.title)
          .slice(0, 15)
      : [];

    return {
      summary: String(parsed.summary || '').slice(0, 3000),
      opponentPatterns: cleanStringList(parsed.opponentPatterns),
      opponentWeaknesses: cleanStringList(parsed.opponentWeaknesses),
      teamMistakes: cleanStringList(parsed.teamMistakes),
      tacticalStrategy: cleanStringList(parsed.tacticalStrategy),
      customInsights: String(parsed.customInsights || '').slice(0, 3000),
      keyMoments,
    };
  } finally {
    if (uploadedFileName) {
      await ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
  }
}

