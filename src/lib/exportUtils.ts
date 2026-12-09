import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type {
  AttendanceRecord,
  ClubSettings,
  Coach,
  CoachSpecialty,
  Player,
  PlayerGender,
  SemesterReport,
  TeamSelection,
  TrainingSchedule,
} from '../types';
import { getFutAttributesByGroup, getFutAttributesForPosition } from './futAttributes';
import { sortCoaches } from './coachOrder';

const PEMBINA_NAME = 'Galih Cipta Setia, S.Pd.';
const PEMBINA_NIP = 'NIP. 19890526 202221 1 006';
const DEFAULT_LOGO_FALLBACK = '/src/assets/images/futsal_club_crest_1796372630246.jpg';

async function loadLogoPngDataUrl(logoUrl?: string): Promise<string | null> {
  const candidates = [logoUrl?.trim(), DEFAULT_LOGO_FALLBACK].filter(
    (s): s is string => Boolean(s)
  );

  const tryLoad = (src: string): Promise<string | null> =>
    new Promise((resolve) => {
      if (typeof window === 'undefined' || typeof Image === 'undefined') {
        resolve(null);
        return;
      }
      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      }, 3500);

      const img = new Image();
      if (!src.startsWith('data:')) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        try {
          const size = 256;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }
          const scale = Math.min(size / img.width, size / img.height);
          const w = img.width * scale;
          const h = img.height * scale;
          const x = (size - w) / 2;
          const y = (size - h) / 2;
          ctx.clearRect(0, 0, size, size);
          ctx.drawImage(img, x, y, w, h);
          resolve(canvas.toDataURL('image/png'));
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        resolve(null);
      };
      img.src = src;
    });

  for (const src of candidates) {
    const dataUrl = await tryLoad(src);
    if (dataUrl) return dataUrl;
  }
  return null;
}

function resolvePembinaMeta(clubSettings?: ClubSettings): {
  title: string;
  name: string;
  nip: string;
} {
  const rawName = (clubSettings?.advisorName || '').trim();
  const name =
    rawName && rawName !== 'Pembina Ekstrakurikuler Futsal' ? rawName : PEMBINA_NAME;
  const nip = (clubSettings?.advisorNip || '').trim() || PEMBINA_NIP;
  const title = (clubSettings?.advisorTitle || '').trim() || 'Pembina Ekstrakurikuler';
  return { title, name, nip };
}

function findTeamCoachFromBiodata(
  team: 'putra' | 'putri',
  coaches?: Coach[]
): Coach | undefined {
  if (!coaches || coaches.length === 0) return undefined;
  const sorted = sortCoaches(coaches);
  const matchesTeam = (c: Coach) =>
    team === 'putri'
      ? c.specialty === 'putri'
      : c.specialty === 'putra' || c.specialty === 'all';
  return sorted.find((c) => c.active !== false && matchesTeam(c)) || sorted.find(matchesTeam);
}

function resolveCoachSignatureForReport(
  player: Player,
  report: SemesterReport,
  coaches?: Coach[],
  clubSettings?: ClubSettings
): { title: string; name: string } {
  const team: 'putra' | 'putri' = player.gender === 'Putri' ? 'putri' : 'putra';
  const biodataCoach = findTeamCoachFromBiodata(team, coaches);
  const title = team === 'putri' ? 'Pelatih Tim Putri' : 'Pelatih Tim Putra';
  const rawReportCoach = (report.coachName || '').trim();
  const safeReportCoach =
    rawReportCoach && rawReportCoach !== 'Administrator' ? rawReportCoach : '';

  return {
    title,
    name:
      biodataCoach?.name?.trim() ||
      safeReportCoach ||
      clubSettings?.headCoachTitle ||
      'Pelatih Ekstrakurikuler Futsal',
  };
}

function resolveCoachSignaturesForCollective(
  semester: string,
  players: Player[],
  reports: SemesterReport[],
  options?: {
    coaches?: Coach[];
    coachSpecialty?: CoachSpecialty;
    actorName?: string;
    clubSettings?: ClubSettings;
  }
): Array<{ title: string; name: string }> {
  const putraCoach = findTeamCoachFromBiodata('putra', options?.coaches);
  const putriCoach = findTeamCoachFromBiodata('putri', options?.coaches);
  const semesterReports = reports.filter(
    (r) => r.semester === semester && players.some((p) => p.id === r.playerId)
  );
  const safeFallbackReportName = (gender?: PlayerGender): string => {
    const match = semesterReports.find((r) => {
      const p = players.find((pl) => pl.id === r.playerId);
      const cname = (r.coachName || '').trim();
      return cname && cname !== 'Administrator' && (!gender || p?.gender === gender);
    });
    if (match?.coachName) return match.coachName.trim();
    const actor = (options?.actorName || '').trim();
    return actor && actor !== 'Administrator' ? actor : '( ........................................ )';
  };

  if (options?.coachSpecialty === 'putri') {
    return [
      {
        title: 'Pelatih Tim Putri',
        name: putriCoach?.name?.trim() || safeFallbackReportName('Putri'),
      },
    ];
  }
  if (options?.coachSpecialty === 'putra') {
    return [
      {
        title: 'Pelatih Tim Putra',
        name: putraCoach?.name?.trim() || safeFallbackReportName('Putra'),
      },
    ];
  }

  const hasPutra = players.some((p) => p.gender !== 'Putri');
  const hasPutri = players.some((p) => p.gender === 'Putri');

  if (hasPutra && hasPutri) {
    return [
      {
        title: 'Pelatih Tim Putra',
        name: putraCoach?.name?.trim() || safeFallbackReportName('Putra'),
      },
      {
        title: 'Pelatih Tim Putri',
        name: putriCoach?.name?.trim() || safeFallbackReportName('Putri'),
      },
    ];
  }

  if (hasPutri) {
    return [
      {
        title: 'Pelatih Tim Putri',
        name: putriCoach?.name?.trim() || safeFallbackReportName('Putri'),
      },
    ];
  }

  return [
    {
      title: 'Pelatih Tim Putra',
      name: putraCoach?.name?.trim() || safeFallbackReportName('Putra'),
    },
  ];
}

export function genderLabel(gender: Player['gender']): string {
  return gender === 'Putri' ? 'Putri' : 'Putra';
}

export function normalizePlayerGender(raw: string): PlayerGender {
  const norm = raw.trim().toLowerCase().replace(/[^a-z]/g, '');
  if (['putri', 'p', 'perempuan', 'pr', 'wanita', 'cewek', 'female', 'f', 'w'].includes(norm)) {
    return 'Putri';
  }
  return 'Putra';
}

export function positionLabel(pos: Player['position']): string {
  switch (pos) {
    case 'GK':
      return 'Kiper (GK)';
    case 'ANC':
      return 'Anchor (ANC)';
    case 'FLK':
      return 'Flank (FLK)';
    case 'PIV':
      return 'Pivot (PIV)';
    default:
      return pos;
  }
}

export async function downloadPlayerReportPdf(
  player: Player,
  report: SemesterReport,
  clubSettings?: ClubSettings,
  coaches?: Coach[]
): Promise<void> {
  const schoolRaw = clubSettings?.schoolName || 'SMP Negeri 2 Ciamis';
  const teamRaw = clubSettings?.teamName || 'Nedacis Futsal';
  const schoolName = schoolRaw.toUpperCase();
  const teamName = teamRaw.toUpperCase();
  const addressLine = clubSettings?.schoolAddress || 'Kabupaten Ciamis, Jawa Barat';
  const logoPng = await loadLogoPngDataUrl(clubSettings?.logoUrl);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  const textStartX = logoPng ? 41 : 14;
  const headerMaxWidth = 210 - textStartX - 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const schoolLines: string[] = doc.splitTextToSize(schoolName, headerMaxWidth).slice(0, 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const titleLines: string[] = doc
    .splitTextToSize(`LAPORAN HASIL BELAJAR EKSTRAKURIKULER FUTSAL — ${teamName}`, headerMaxWidth)
    .slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const addressLines: string[] = doc.splitTextToSize(addressLine, headerMaxWidth).slice(0, 2);

  // Calculate exact vertical layout so lines never collide
  const schoolY = 12;
  const titleY = schoolY + (schoolLines.length - 1) * 5.2 + 5.8;
  const addressY = titleY + (titleLines.length - 1) * 3.8 + 4.8;
  const bannerHeight = Math.max(35, addressY + (addressLines.length - 1) * 3.2 + 5.5);

  // Header Banner
  doc.setFillColor(15, 23, 42); // Slate-900 Navy
  doc.rect(0, 0, 210, bannerHeight, 'F');

  doc.setFillColor(217, 119, 6); // Gold accent strip
  doc.rect(0, bannerHeight, 210, 1.8, 'F');

  if (logoPng) {
    const logoSize = 21;
    const logoY = (bannerHeight - logoSize) / 2;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.4);
    doc.roundedRect(14, logoY, logoSize, logoSize, 3, 3, 'FD');
    doc.addImage(logoPng, 'PNG', 15.2, logoY + 1.2, logoSize - 2.4, logoSize - 2.4);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  schoolLines.forEach((line, idx) => {
    doc.text(line, textStartX, schoolY + idx * 5.2);
  });

  doc.setTextColor(253, 230, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  titleLines.forEach((line, idx) => {
    doc.text(line, textStartX, titleY + idx * 3.8);
  });

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  addressLines.forEach((line, idx) => {
    doc.text(line, textStartX, addressY + idx * 3.2);
  });

  // Student Identity Section
  const sectionAY = bannerHeight + 9;
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('A. IDENTITAS ANGGOTA & SEMESTER', 14, sectionAY);

  autoTable(doc, {
    startY: sectionAY + 2.5,
    margin: { left: 14, right: 14 },
    tableWidth: 182,
    theme: 'grid',
    styles: {
      fontSize: 9.5,
      cellPadding: 2.5,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 48 },
      1: { cellWidth: 134 },
    },
    body: [
      ['Nama Lengkap', player.name],
      ['Jenis Kelamin', genderLabel(player.gender)],
      ['NISN', player.nisn],
      ['Kelas', player.className],
      ['Posisi & No. Punggung', `${positionLabel(player.position)} — #${player.jerseyNumber}`],
      ['Semester / Tahun Ajaran', report.semester],
      ['Status Dokumen', report.status === 'final' ? 'Final (Resmi Diterbitkan)' : 'Draft Evaluasi'],
    ],
  });

  const afterIdentityY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Attendance & FUT Performance Section
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('B. REKAP KEHADIRAN & EVALUASI PERFORMA FUTSAL (FUT)', 14, afterIdentityY);

  const attrMeta = getFutAttributesForPosition(player.position, clubSettings);
  const attrColWidth = (182 - (26 + 26 + 22)) / Math.max(1, attrMeta.length);
  const statsColStyles: Record<number, { cellWidth: number }> = {
    0: { cellWidth: 26 },
    1: { cellWidth: 26 },
    2: { cellWidth: 22 },
  };
  attrMeta.forEach((_, idx) => {
    statsColStyles[3 + idx] = { cellWidth: attrColWidth };
  });

  autoTable(doc, {
    startY: afterIdentityY + 2.5,
    margin: { left: 14, right: 14 },
    tableWidth: 182,
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 9,
      halign: 'center',
      cellPadding: 2.5,
    },
    styles: {
      fontSize: 9.5,
      halign: 'center',
      cellPadding: 2.6,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
    },
    columnStyles: statsColStyles,
    head: [['Kehadiran', 'Total Sesi', 'OVR FUT', ...attrMeta.map((a) => a.code)]],
    body: [[
      `${report.attendancePct}%`,
      `${report.presentCount}/${report.totalSessions}`,
      `${report.ovrScore}`,
      ...attrMeta.map((a) => `${player.stats[a.key]}`),
    ]],
  });

  const afterStatsY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  // Raport Grade & Description Section
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.text('C. PENILAIAN RAPORT PENDIDIKAN', 14, afterStatsY);

  autoTable(doc, {
    startY: afterStatsY + 2.5,
    margin: { left: 14, right: 14 },
    tableWidth: 182,
    theme: 'grid',
    styles: {
      fontSize: 9.5,
      cellPadding: 3,
      textColor: [15, 23, 42],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
      valign: 'top',
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 48 },
      1: { cellWidth: 134 },
    },
    body: [
      ['Predikat Nilai', report.predicate],
      ['Deskripsi Capaian', report.description],
      ['Statistik Musim', `${player.goals} Gol · ${player.assists} Assist · ${player.matchesPlayed} Pertandingan`],
    ],
  });

  const afterGradeY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;
  let sigY = Math.max(afterGradeY + 14, 194);
  if (sigY + 38 > 274) {
    if (afterGradeY + 46 <= 274) {
      sigY = afterGradeY + 12;
    } else {
      doc.addPage();
      sigY = 24;
    }
  }

  const dateLabel = new Date(report.publishedAt || report.updatedAt).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const coachSig = resolveCoachSignatureForReport(player, report, coaches, clubSettings);
  const pembina = resolvePembinaMeta(clubSettings);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Mengetahui,', 20, sigY);
  doc.text(pembina.title, 20, sigY + 5.5);
  doc.setFont('helvetica', 'bold');
  doc.text(pembina.name, 20, sigY + 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(pembina.nip, 20, sigY + 30);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Ciamis, ${dateLabel}`, 124, sigY);
  doc.text(coachSig.title, 124, sigY + 5.5);
  doc.setFont('helvetica', 'bold');
  doc.text(coachSig.name, 124, sigY + 25);

  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(14, 278, 196, 278);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dokumen diterbitkan secara digital melalui Sistem ${teamRaw} ${schoolRaw}.`,
    105,
    284,
    { align: 'center' }
  );

  const safeName = player.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`raport-futsal-${safeName}-${player.nisn}.pdf`);
}

export async function downloadCollectiveReportPdf(
  semester: string,
  players: Player[],
  reports: SemesterReport[],
  clubSettings?: ClubSettings,
  options?: {
    coaches?: Coach[];
    coachSpecialty?: CoachSpecialty;
    actorName?: string;
    attendanceResolver?: (playerId: string) => { pct: number; present: number; total: number };
  }
): Promise<void> {
  const schoolRaw = clubSettings?.schoolName || 'SMP Negeri 2 Ciamis';
  const teamRaw = clubSettings?.teamName || 'Nedacis Futsal';
  const schoolUpper = schoolRaw.toUpperCase();
  const teamUpper = teamRaw.toUpperCase();
  const logoPng = await loadLogoPngDataUrl(clubSettings?.logoUrl);

  const dateLabel = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  // Header Banner
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 28, 'F');
  doc.setFillColor(217, 119, 6);
  doc.rect(0, 28, 297, 1.6, 'F');

  let headerTextX = 12;
  if (logoPng) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(245, 158, 11);
    doc.setLineWidth(0.4);
    doc.roundedRect(12, 4.5, 19, 19, 2.5, 2.5, 'FD');
    doc.addImage(logoPng, 'PNG', 13, 5.5, 17, 17);
    headerTextX = 35;
  }

  doc.setTextColor(253, 230, 138);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(`${schoolUpper}  ·  ${teamUpper}`, headerTextX, 9.8);

  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13.5);
  doc.text('REKAP NILAI RAPORT PENDIDIKAN EKSTRAKURIKULER FUTSAL', headerTextX, 16.5);

  doc.setTextColor(226, 232, 240);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(
    `Semester ${semester}  ·  Total ${players.length} Siswa  ·  Dicetak ${dateLabel}`,
    headerTextX,
    22.5
  );

  const reportByPlayer = new Map(
    reports.filter((r) => r.semester === semester).map((r) => [r.playerId, r])
  );

  autoTable(doc, {
    startY: 33.5,
    margin: { top: 14, left: 12, right: 12, bottom: 16 },
    tableWidth: 273,
    showHead: 'everyPage',
    theme: 'grid',
    headStyles: {
      fillColor: [15, 23, 42],
      textColor: [255, 255, 255],
      fontSize: 8,
      fontStyle: 'bold',
      halign: 'center',
      valign: 'middle',
      cellPadding: 2.4,
    },
    styles: {
      fontSize: 7.8,
      cellPadding: 2.1,
      textColor: [30, 41, 59],
      valign: 'middle',
      lineColor: [226, 232, 240],
      lineWidth: 0.2,
      overflow: 'linebreak',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252],
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 22, halign: 'center' },
      2: { cellWidth: 39, halign: 'left', fontStyle: 'bold' },
      3: { cellWidth: 16, halign: 'center' },
      4: { cellWidth: 13, halign: 'center' },
      5: { cellWidth: 12, halign: 'center' },
      6: { cellWidth: 22, halign: 'center' },
      7: { cellWidth: 11, halign: 'center', fontStyle: 'bold' },
      8: { cellWidth: 25, halign: 'center' },
      9: { cellWidth: 89, halign: 'left' },
      10: { cellWidth: 16, halign: 'center' },
    },
    head: [
      [
        'No',
        'NISN',
        'Nama Siswa',
        'Putra/Putri',
        'Kelas',
        'Posisi',
        'Kehadiran',
        'OVR',
        'Predikat',
        'Deskripsi Raport',
        'Status',
      ],
    ],
    body: players.map((p, idx) => {
      const rep = reportByPlayer.get(p.id);
      const liveAtt = options?.attendanceResolver ? options.attendanceResolver(p.id) : null;
      const attendanceCell = rep
        ? `${rep.attendancePct}% (${rep.presentCount}/${rep.totalSessions})`
        : liveAtt
          ? `${liveAtt.pct}% (${liveAtt.present}/${liveAtt.total})`
          : '-';
      return [
        idx + 1,
        p.nisn,
        p.name,
        p.gender === 'Putri' ? 'Putri' : 'Putra',
        p.className,
        p.position,
        attendanceCell,
        rep ? rep.ovrScore : p.ovr,
        rep ? rep.predicate : 'Belum Dinilai',
        rep ? rep.description : '-',
        rep ? (rep.status === 'final' ? 'Final' : 'Draft') : 'Kosong',
      ];
    }),
  });

  const afterTableY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;
  let sigY = afterTableY;
  if (sigY + 34 > 194) {
    doc.addPage();
    sigY = 20;
  }

  const coachSigs = resolveCoachSignaturesForCollective(semester, players, reports, {
    coaches: options?.coaches,
    coachSpecialty: options?.coachSpecialty,
    actorName: options?.actorName,
    clubSettings,
  });
  const pembina = resolvePembinaMeta(clubSettings);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Mengetahui,', 22, sigY);
  doc.text(pembina.title, 22, sigY + 5.5);
  doc.setFont('helvetica', 'bold');
  doc.text(pembina.name, 22, sigY + 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(pembina.nip, 22, sigY + 30);

  if (coachSigs.length >= 2) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(coachSigs[0].title, 120, sigY + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.text(coachSigs[0].name, 120, sigY + 25);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Ciamis, ${dateLabel}`, 212, sigY);
    doc.text(coachSigs[1].title, 212, sigY + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.text(coachSigs[1].name, 212, sigY + 25);
  } else {
    const sig = coachSigs[0];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.text(`Ciamis, ${dateLabel}`, 205, sigY);
    doc.text(sig.title, 205, sigY + 5.5);
    doc.setFont('helvetica', 'bold');
    doc.text(sig.name, 205, sigY + 25);
  }

  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(12, 198, 285, 198);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(`${teamRaw} — ${schoolRaw}`, 12, 203);
    doc.text(`Halaman ${i} dari ${pageCount}`, 285, 203, { align: 'right' });
  }

  doc.save(`rekap-raport-futsal-smpn2-ciamis-${semester.replace(/[^a-z0-9]+/gi, '-')}.pdf`);
}

export function downloadCollectiveReportExcel(
  semester: string,
  players: Player[],
  reports: SemesterReport[],
  clubSettings?: ClubSettings,
  attendanceResolver?: (playerId: string) => { pct: number; present: number; total: number }
): void {
  const schoolName = clubSettings?.schoolName || 'SMP Negeri 2 Ciamis';
  const teamName = clubSettings?.teamName || 'Nedacis Futsal';
  const reportByPlayer = new Map(reports.filter((r) => r.semester === semester).map((r) => [r.playerId, r]));

  const rows = players.map((p, idx) => {
    const rep = reportByPlayer.get(p.id);
    const liveAtt = attendanceResolver ? attendanceResolver(p.id) : null;
    const attendanceText = rep
      ? `${rep.attendancePct}% (${rep.presentCount}/${rep.totalSessions})`
      : liveAtt
        ? `${liveAtt.pct}% (${liveAtt.present}/${liveAtt.total})`
        : '-';

    return {
      No: idx + 1,
      NISN: p.nisn,
      'Nama Siswa': p.name,
      'Jenis Kelamin': p.gender === 'Putri' ? 'Putri' : 'Putra',
      Kelas: p.className,
      Posisi: p.position,
      Kehadiran: attendanceText,
      OVR: rep ? rep.ovrScore : p.ovr,
      Predikat: rep ? rep.predicate : 'Belum Dinilai',
      'Deskripsi Raport': rep ? rep.description : '-',
      Status: rep ? (rep.status === 'final' ? 'Final' : 'Draft') : 'Kosong',
      Semester: semester,
      'Pelatih Penilai': rep ? rep.coachName : '-',
      Sekolah: schoolName,
      Tim: teamName,
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  ws['!cols'] = [
    { wch: 5 },
    { wch: 15 },
    { wch: 28 },
    { wch: 14 },
    { wch: 10 },
    { wch: 10 },
    { wch: 16 },
    { wch: 8 },
    { wch: 18 },
    { wch: 65 },
    { wch: 12 },
    { wch: 18 },
    { wch: 24 },
    { wch: 24 },
    { wch: 18 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Rekap Raport');
  XLSX.writeFile(
    wb,
    `rekap-raport-futsal-smpn2-ciamis-${semester.replace(/[^a-z0-9]+/gi, '-')}.xlsx`,
    { bookType: 'xlsx' }
  );
}

export function exportPlayersToSpreadsheet(
  players: Player[],
  format: 'xlsx' | 'csv',
  clubSettings?: ClubSettings
): void {
  const outAttrs = getFutAttributesByGroup(false, clubSettings);
  const gkAttrs = getFutAttributesByGroup(true, clubSettings);
  const outCodeSet = new Set(outAttrs.map((a) => a.code));

  const rows = players.map((p) => {
    const isGk = p.position === 'GK';
    const row: Record<string, string | number> = {
      NISN: p.nisn,
      'Nama Lengkap': p.name,
      'Jenis Kelamin': p.gender === 'Putri' ? 'Putri' : 'Putra',
      Kelas: p.className,
      Posisi: p.position,
      'No Punggung': p.jerseyNumber,
      Status: p.status,
      OVR: p.ovr,
    };
    outAttrs.forEach((attr) => {
      row[attr.code] = isGk ? '' : p.stats[attr.key];
    });
    gkAttrs.forEach((attr) => {
      const colName = outCodeSet.has(attr.code) ? `${attr.code} (GK)` : attr.code;
      row[colName] = isGk ? p.stats[attr.key] : '';
    });
    row['Gol'] = p.goals;
    row['Assist'] = p.assists;
    row['Pertandingan'] = p.matchesPlayed;
    row['Clean Sheet'] = p.cleanSheets;
    return row;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Pemain Futsal');
  XLSX.writeFile(wb, `data-pemain-futsal-smpn2-ciamis.${format}`, { bookType: format });
}

export function exportAttendanceToSpreadsheet(
  players: Player[],
  schedules: TrainingSchedule[],
  attendance: AttendanceRecord[],
  format: 'xlsx' | 'csv'
): void {
  const attMap = new Map<string, AttendanceRecord>();
  attendance.forEach((a) => attMap.set(`${a.scheduleId}:${a.playerId}`, a));

  const finished = schedules.filter((s) => s.status !== 'dibatalkan');
  const rows = players.map((p) => {
    const row: Record<string, string | number> = {
      NISN: p.nisn,
      Nama: p.name,
      'Jenis Kelamin': p.gender === 'Putri' ? 'Putri' : 'Putra',
      Kelas: p.className,
    };
    let hadir = 0;
    let total = 0;
    finished.forEach((s) => {
      const rec = attMap.get(`${s.id}:${p.id}`);
      if (s.status === 'selesai' || s.status === 'berlangsung') {
        total++;
        if (rec?.status === 'hadir') hadir++;
      }
      row[`${s.date} (${s.title.slice(0, 18)})`] = rec ? rec.status.toUpperCase() : '-';
    });
    row['Persentase Hadir'] = total > 0 ? `${Math.round((hadir / total) * 100)}%` : '100%';
    return row;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Laporan Absensi');
  XLSX.writeFile(wb, `laporan-absensi-futsal-smpn2-ciamis.${format}`, { bookType: format });
}

export function downloadImportTemplate(format: 'xlsx' | 'csv', clubSettings?: ClubSettings): void {
  const outAttrs = getFutAttributesByGroup(false, clubSettings);
  const gkAttrs = getFutAttributesByGroup(true, clubSettings);
  const outCodeSet = new Set(outAttrs.map((a) => a.code));

  const buildSampleRow = (
    base: Record<string, string | number>,
    isGk: boolean,
    values: [number, number, number, number, number, number]
  ) => {
    const row: Record<string, string | number> = { ...base };
    outAttrs.forEach((attr, idx) => {
      row[attr.code] = isGk ? '' : values[idx];
    });
    gkAttrs.forEach((attr, idx) => {
      const colName = outCodeSet.has(attr.code) ? `${attr.code} (GK)` : attr.code;
      row[colName] = isGk ? values[idx] : '';
    });
    return row;
  };

  const sample = [
    buildSampleRow(
      {
        NISN: '0091234098',
        'Nama Lengkap': 'Contoh Siswa Putra (Outfield)',
        'Jenis Kelamin': 'Putra',
        Kelas: 'VIII-A',
        Posisi: 'FLK',
        'No Punggung': 15,
      },
      false,
      [74, 70, 72, 75, 62, 71]
    ),
    buildSampleRow(
      {
        NISN: '0091234099',
        'Nama Lengkap': 'Contoh Siswi Putri (Outfield)',
        'Jenis Kelamin': 'Putri',
        Kelas: 'VIII-B',
        Posisi: 'PIV',
        'No Punggung': 16,
      },
      false,
      [73, 74, 71, 76, 60, 69]
    ),
    buildSampleRow(
      {
        NISN: '0091234100',
        'Nama Lengkap': 'Contoh Kiper (GK)',
        'Jenis Kelamin': 'Putra',
        Kelas: 'VIII-C',
        Posisi: 'GK',
        'No Punggung': 1,
      },
      true,
      [76, 78, 72, 80, 68, 75]
    ),
  ];
  const ws = XLSX.utils.json_to_sheet(sample);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Template Import');
  XLSX.writeFile(wb, `template-import-pemain-futsal.${format}`, { bookType: format });
}

export interface ParsedImportRow {
  nisn: string;
  name: string;
  gender: PlayerGender;
  className: string;
  position: string;
  jerseyNumber: number;
  status: Player['status'];
  goals?: number;
  assists?: number;
  matchesPlayed?: number;
  pac: number;
  sho: number;
  pas: number;
  dri: number;
  def: number;
  phy: number;
}

export async function parsePlayersSpreadsheet(
  file: File,
  clubSettings?: ClubSettings
): Promise<ParsedImportRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

  const outAttrs = getFutAttributesByGroup(false, clubSettings);
  const gkAttrs = getFutAttributesByGroup(true, clubSettings);
  const normKey = (v: string) => v.trim().toLowerCase().replace(/[^a-z0-9]/g, '');

  const pick = (obj: Record<string, unknown>, keys: string[]): string => {
    for (const k of Object.keys(obj)) {
      const normalized = normKey(k);
      if (keys.includes(normalized)) {
        const val = String(obj[k] ?? '').trim();
        if (val !== '') return val;
      }
    }
    return '';
  };

  return rawRows
    .map((r, idx) => {
      const nisn = pick(r, ['nisn', 'id', 'nomorinduk']).replace(/\.0$/, '');
      const name = pick(r, ['namalengkap', 'nama', 'name', 'namapemain', 'namasiswa']);
      const genderRaw = pick(r, ['jeniskelamin', 'gender', 'jk', 'kelamin', 'sex', 'kategori', 'putraputri']);
      const gender = normalizePlayerGender(genderRaw || 'Putra');
      const className = pick(r, ['kelas', 'class', 'classname']) || 'VII-A';
      const position = (pick(r, ['posisi', 'position', 'pos']) || 'FLK').toUpperCase();
      const posNormalized = ['GK', 'ANC', 'FLK', 'PIV'].includes(position) ? position : 'FLK';
      const isGk = posNormalized === 'GK';
      const jersey = Number(pick(r, ['nopunggung', 'jersey', 'jerseynumber', 'nomor']) || 10 + idx);
      const statusRaw = pick(r, ['status', 'keaktifan', 'statuspemain']).toLowerCase();
      const status: Player['status'] = (['aktif', 'cedera', 'nonaktif'].includes(statusRaw)
        ? statusRaw
        : 'aktif') as Player['status'];
      const goalsRaw = pick(r, ['gol', 'goals']);
      const assistsRaw = pick(r, ['assist', 'assists']);
      const matchesRaw = pick(r, ['pertandingan', 'matches', 'matchesplayed']);

      const parseStat = (
        slotIdx: number,
        gkDefaults: string[],
        outDefaults: string[],
        fallback: number
      ): number => {
        const customGk = gkAttrs[slotIdx];
        const customOut = outAttrs[slotIdx];
        const gkKeys = Array.from(
          new Set([
            ...gkDefaults,
            normKey(`${customGk.code}gk`),
            normKey(customGk.code),
            normKey(customGk.name),
          ].filter(Boolean))
        );
        const outKeys = Array.from(
          new Set([
            ...outDefaults,
            normKey(customOut.code),
            normKey(customOut.name),
          ].filter(Boolean))
        );
        const raw = isGk
          ? pick(r, gkKeys) || pick(r, outKeys)
          : pick(r, outKeys) || pick(r, gkKeys);
        if (!raw) return fallback;
        const n = Number(raw);
        return Number.isFinite(n) ? n : fallback;
      };

      const pac = parseStat(0, ['div', 'diving'], ['pac', 'kecepatan', 'pace'], isGk ? 75 : 70);
      const sho = parseStat(1, ['han', 'handling'], ['sho', 'tembakan', 'shooting'], isGk ? 76 : 68);
      const pas = parseStat(2, ['kic', 'kicking'], ['pas', 'umpan', 'passing'], isGk ? 72 : 70);
      const dri = parseStat(3, ['ref', 'reflexes', 'reflex'], ['dri', 'dribbling', 'dribel'], isGk ? 78 : 70);
      const def = parseStat(4, ['spd', 'speed'], ['def', 'bertahan', 'defense'], isGk ? 66 : 65);
      const phy = parseStat(5, ['pos', 'positioning'], ['phy', 'fisik', 'physical'], isGk ? 76 : 70);

      const parseOptCount = (raw: string): number | undefined => {
        if (!raw) return undefined;
        const n = Number(raw);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : undefined;
      };

      return {
        nisn,
        name,
        gender,
        className,
        position: posNormalized,
        jerseyNumber: Number.isNaN(jersey) ? 10 : jersey,
        status,
        goals: parseOptCount(goalsRaw),
        assists: parseOptCount(assistsRaw),
        matchesPlayed: parseOptCount(matchesRaw),
        pac,
        sho,
        pas,
        dri,
        def,
        phy,
      };
    })
    .filter((row) => row.nisn.length > 0 && row.name.length > 0);
}

export async function downloadTeamSelectionPdf(
  selection: TeamSelection,
  players: Player[],
  coaches?: Coach[],
  clubSettings?: ClubSettings
): Promise<void> {
  const schoolRaw = clubSettings?.schoolName || 'SMP Negeri 2 Ciamis';
  const teamRaw = clubSettings?.teamName || 'Nedacis Futsal';
  const schoolUpper = schoolRaw.toUpperCase();
  const teamUpper = teamRaw.toUpperCase();
  const addressLine = clubSettings?.schoolAddress || 'Kabupaten Ciamis, Jawa Barat';
  const logoPng = await loadLogoPngDataUrl(clubSettings?.logoUrl);

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const textStartX = logoPng ? 41 : 14;
  const headerMaxWidth = 210 - textStartX - 14;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  const schoolLines: string[] = doc.splitTextToSize(schoolUpper, headerMaxWidth).slice(0, 2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  const titleLines: string[] = doc
    .splitTextToSize(`DAFTAR SELEKSI & PENGELOMPOKAN SKUAD — ${teamUpper}`, headerMaxWidth)
    .slice(0, 2);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  const addressLines: string[] = doc.splitTextToSize(addressLine, headerMaxWidth).slice(0, 2);

  const schoolY = 12;
  const titleY = schoolY + (schoolLines.length - 1) * 5.2 + 5.8;
  const addressY = titleY + (titleLines.length - 1) * 3.8 + 4.8;
  const bannerHeight = Math.max(35, addressY + (addressLines.length - 1) * 3.2 + 5.5);

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 210, bannerHeight, 'F');
  doc.setFillColor(16, 185, 129);
  doc.rect(0, bannerHeight, 210, 1.8, 'F');

  if (logoPng) {
    const logoSize = 21;
    const logoY = (bannerHeight - logoSize) / 2;
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(16, 185, 129);
    doc.setLineWidth(0.4);
    doc.roundedRect(14, logoY, logoSize, logoSize, 3, 3, 'FD');
    doc.addImage(logoPng, 'PNG', 15.2, logoY + 1.2, logoSize - 2.4, logoSize - 2.4);
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  schoolLines.forEach((line, idx) => doc.text(line, textStartX, schoolY + idx * 5.2));

  doc.setTextColor(167, 243, 208);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.8);
  titleLines.forEach((line, idx) => doc.text(line, textStartX, titleY + idx * 3.8));

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  addressLines.forEach((line, idx) => doc.text(line, textStartX, addressY + idx * 3.2));

  const eventTypeLabel =
    selection.eventType === 'turnamen'
      ? 'Turnamen / Kejuaraan'
      : selection.eventType === 'pertandingan'
        ? 'Pertandingan Resmi'
        : 'Uji Coba / Sparring';

  const groupScopeLabel =
    selection.targetGroup === 'putra'
      ? 'Tim Putra'
      : selection.targetGroup === 'putri'
        ? 'Tim Putri'
        : selection.targetGroup === 'gk'
          ? 'Penjaga Gawang (GK)'
          : 'Semua Tim (Putra & Putri)';

  const metaY = bannerHeight + 8;
  autoTable(doc, {
    startY: metaY,
    margin: { left: 14, right: 14 },
    tableWidth: 182,
    theme: 'grid',
    styles: {
      fontSize: 9,
      cellPadding: 2.3,
      textColor: [30, 41, 59],
      lineColor: [203, 213, 225],
      lineWidth: 0.25,
    },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [248, 250, 252], cellWidth: 44 },
      1: { cellWidth: 138 },
    },
    body: [
      ['Nama Agenda / Turnamen', selection.title],
      ['Jenis & Kategori', `${eventTypeLabel} · ${groupScopeLabel}`],
      ['Tanggal & Lokasi', `${selection.eventDate || '-'} · ${selection.location || '-'}`],
      ['Status Skuad', selection.status === 'final' ? 'FINAL (Skuad Resmi)' : 'DRAFT SELEKSI'],
      ...(selection.notes ? [['Catatan Pelatih', selection.notes]] : []),
    ],
  });

  let cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  const playerMap = new Map(players.map((p) => [p.id, p]));

  const sections: Array<{ key: 'inti' | 'cadangan' | 'standby'; heading: string; headBg: [number, number, number] }> = [
    { key: 'inti', heading: '1. SKUAD INTI / LINEUP UTAMA', headBg: [6, 95, 70] },
    { key: 'cadangan', heading: '2. PEMAIN CADANGAN (ROTASI)', headBg: [15, 23, 42] },
    { key: 'standby', heading: '3. DAFTAR TUNGGU / STANDBY', headBg: [71, 85, 105] },
  ];

  sections.forEach((sec) => {
    const items = selection.entries.filter((e) => e.group === sec.key);
    if (items.length === 0) return;

    if (cursorY > 245) {
      doc.addPage();
      cursorY = 18;
    }

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.text(`${sec.heading} (${items.length} Pemain)`, 14, cursorY);

    const rows = items.map((entry, idx) => {
      const p = playerMap.get(entry.playerId);
      if (!p) {
        return [String(idx + 1), entry.playerId, '-', '-', '-', '-', entry.roleNote || '-'];
      }
      return [
        String(idx + 1),
        p.name,
        p.className,
        `#${p.jerseyNumber}`,
        p.position,
        String(p.ovr),
        entry.roleNote || (p.status !== 'aktif' ? p.status.toUpperCase() : '-'),
      ];
    });

    autoTable(doc, {
      startY: cursorY + 2.5,
      margin: { left: 14, right: 14 },
      tableWidth: 182,
      theme: 'grid',
      headStyles: {
        fillColor: sec.headBg,
        textColor: [255, 255, 255],
        fontStyle: 'bold',
        fontSize: 8.5,
        cellPadding: 2.2,
      },
      styles: {
        fontSize: 8.5,
        cellPadding: 2.2,
        textColor: [15, 23, 42],
        lineColor: [203, 213, 225],
        lineWidth: 0.25,
      },
      columnStyles: {
        0: { cellWidth: 10, halign: 'center' },
        1: { cellWidth: 56 },
        2: { cellWidth: 22, halign: 'center' },
        3: { cellWidth: 16, halign: 'center' },
        4: { cellWidth: 18, halign: 'center' },
        5: { cellWidth: 14, halign: 'center', fontStyle: 'bold' },
        6: { cellWidth: 46 },
      },
      head: [['No', 'Nama Pemain', 'Kelas', 'No. P', 'Pos', 'OVR', 'Peran / Catatan']],
      body: rows,
    });

    cursorY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 7;
  });

  if (cursorY > 230) {
    doc.addPage();
    cursorY = 24;
  } else {
    cursorY += 4;
  }

  const pembina = resolvePembinaMeta(clubSettings);
  const coachTeam = selection.targetGroup === 'putri' ? 'putri' : 'putra';
  const matchedCoach = findTeamCoachFromBiodata(coachTeam, coaches);
  const coachName = matchedCoach?.name?.trim() || selection.createdBy || 'Pelatih Ekstrakurikuler';
  const coachTitle =
    selection.targetGroup === 'putri'
      ? 'Pelatih Tim Putri'
      : selection.targetGroup === 'gk'
        ? 'Pelatih Penjaga Gawang'
        : 'Pelatih Tim Putra';
  const dateLabel = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text('Mengetahui,', 20, cursorY);
  doc.text(pembina.title, 20, cursorY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(pembina.name, 20, cursorY + 23);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(pembina.nip, 20, cursorY + 28);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.text(`Ciamis, ${dateLabel}`, 124, cursorY);
  doc.text(coachTitle, 124, cursorY + 5);
  doc.setFont('helvetica', 'bold');
  doc.text(coachName, 124, cursorY + 23);

  const safeSlug = selection.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'skuad';
  doc.save(`seleksi-tim-${safeSlug}.pdf`);
}
