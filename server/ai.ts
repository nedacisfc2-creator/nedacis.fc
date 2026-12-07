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
