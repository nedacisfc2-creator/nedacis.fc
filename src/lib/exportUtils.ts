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
  TrainingSchedule,
} from '../types';
import { getFutAttributesForPosition } from './futAttributes';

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

function coachRoleTitleFromSpecialty(specialty?: CoachSpecialty): string {
  switch (specialty) {
    case 'putra':
      return 'Pelatih Tim Putra';
    case 'putri':
      return 'Pelatih Tim Putri';
    case 'gk':
      return 'Pelatih Penjaga Gawang';
    default:
      return '';
  }
}

function resolveCoachSignatureForReport(
  player: Player,
  report: SemesterReport,
  coaches?: Coach[],
  clubSettings?: ClubSettings
): { title: string; name: string } {
  const rawCoachName = (report.coachName || '').trim();
  const matchedCoach = coaches?.find(
    (c) => c.name.trim().toLowerCase() === rawCoachName.toLowerCase()
  );

  let title = coachRoleTitleFromSpecialty(matchedCoach?.specialty);
  if (!title) {
    if (player.position === 'GK') {
      title = 'Pelatih Penjaga Gawang';
    } else if (player.gender === 'Putri') {
      title = 'Pelatih Tim Putri';
    } else {
      title = 'Pelatih Tim Putra';
    }
  }

  return {
    title,
    name: rawCoachName || matchedCoach?.name || clubSettings?.headCoachTitle || 'Pelatih Ekstrakurikuler Futsal',
  };
}

function resolveCoachSignatureForCollective(
  semester: string,
  players: Player[],
  reports: SemesterReport[],
  options?: {
    coaches?: Coach[];
    coachSpecialty?: CoachSpecialty;
    actorName?: string;
    clubSettings?: ClubSettings;
  }
): { title: string; name: string } {
  const semesterReports = reports.filter(
    (r) => r.semester === semester && players.some((p) => p.id === r.playerId)
  );
  const directTitle = coachRoleTitleFromSpecialty(options?.coachSpecialty);
  if (directTitle) {
    const matchedBySpecialty = options?.coaches?.find(
      (c) => c.specialty === options?.coachSpecialty
    );
    const coachNameFromReport = semesterReports.find((r) => r.coachName)?.coachName;
    return {
      title: directTitle,
      name:
        (options?.actorName && options.actorName !== 'Administrator'
          ? options.actorName
          : undefined) ||
        coachNameFromReport ||
        matchedBySpecialty?.name ||
        'Pelatih Ekstrakurikuler',
    };
  }

  const counts = new Map<string, number>();
  for (const r of semesterReports) {
    const cname = (r.coachName || '').trim();
    if (cname && cname !== 'Administrator') {
      counts.set(cname, (counts.get(cname) || 0) + 1);
    }
  }
  let topCoachName = '';
  let topCount = 0;
  for (const [cname, cnt] of counts.entries()) {
    if (cnt > topCount) {
      topCoachName = cname;
      topCount = cnt;
    }
  }

  const matchedCoach = topCoachName
    ? options?.coaches?.find((c) => c.name.trim().toLowerCase() === topCoachName.toLowerCase())
    : undefined;

  let title = coachRoleTitleFromSpecialty(matchedCoach?.specialty);
  if (!title) {
    const allGk = players.length > 0 && players.every((p) => p.position === 'GK');
    const allPutri = players.length > 0 && players.every((p) => p.gender === 'Putri');
    const allPutra = players.length > 0 && players.every((p) => p.gender !== 'Putri');
    if (allGk) title = 'Pelatih Penjaga Gawang';
    else if (allPutri) title = 'Pelatih Tim Putri';
    else if (allPutra) title = 'Pelatih Tim Putra';
    else title = options?.clubSettings?.headCoachTitle || 'Pelatih Ekstrakurikuler Futsal';
  }

  return {
    title,
    name:
      topCoachName ||
      matchedCoach?.name ||
      options?.actorName ||
      '( ........................................ )',
  };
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

  const attrMeta = getFutAttributesForPosition(player.position);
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

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Mengetahui,', 20, sigY);
  doc.text('Pembina Ekstrakurikuler', 20, sigY + 5.5);
  doc.setFont('helvetica', 'bold');
  doc.text(PEMBINA_NAME, 20, sigY + 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(PEMBINA_NIP, 20, sigY + 30);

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

  const coachSig = resolveCoachSignatureForCollective(semester, players, reports, {
    coaches: options?.coaches,
    coachSpecialty: options?.coachSpecialty,
    actorName: options?.actorName,
    clubSettings,
  });

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Mengetahui,', 22, sigY);
  doc.text('Pembina Ekstrakurikuler', 22, sigY + 5.5);
  doc.setFont('helvetica', 'bold');
  doc.text(PEMBINA_NAME, 22, sigY + 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(PEMBINA_NIP, 22, sigY + 30);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`Ciamis, ${dateLabel}`, 205, sigY);
  doc.text(coachSig.title, 205, sigY + 5.5);
  doc.setFont('helvetica', 'bold');
  doc.text(coachSig.name, 205, sigY + 25);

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

export function exportPlayersToSpreadsheet(players: Player[], format: 'xlsx' | 'csv'): void {
  const rows = players.map((p) => ({
    NISN: p.nisn,
    'Nama Lengkap': p.name,
    'Jenis Kelamin': p.gender === 'Putri' ? 'Putri' : 'Putra',
    Kelas: p.className,
    Posisi: p.position,
    'No Punggung': p.jerseyNumber,
    Status: p.status,
    OVR: p.ovr,
    PAC: p.stats.pac,
    SHO: p.stats.sho,
    PAS: p.stats.pas,
    DRI: p.stats.dri,
    DEF: p.stats.def,
    PHY: p.stats.phy,
    Gol: p.goals,
    Assist: p.assists,
    Pertandingan: p.matchesPlayed,
  }));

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

export function downloadImportTemplate(format: 'xlsx' | 'csv'): void {
  const sample = [
    {
      NISN: '0091234098',
      'Nama Lengkap': 'Contoh Siswa Putra',
      'Jenis Kelamin': 'Putra',
      Kelas: 'VIII-A',
      Posisi: 'FLK',
      'No Punggung': 15,
      PAC: 74,
      SHO: 70,
      PAS: 72,
      DRI: 75,
      DEF: 62,
      PHY: 71,
    },
    {
      NISN: '0091234099',
      'Nama Lengkap': 'Contoh Siswi Putri',
      'Jenis Kelamin': 'Putri',
      Kelas: 'VIII-B',
      Posisi: 'PIV',
      'No Punggung': 16,
      PAC: 73,
      SHO: 74,
      PAS: 71,
      DRI: 76,
      DEF: 60,
      PHY: 69,
    },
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

export async function parsePlayersSpreadsheet(file: File): Promise<ParsedImportRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.Sheets[wb.SheetNames[0]];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(firstSheet, { defval: '' });

  const pick = (obj: Record<string, unknown>, keys: string[]): string => {
    for (const k of Object.keys(obj)) {
      const normalized = k.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      if (keys.includes(normalized)) {
        return String(obj[k] ?? '').trim();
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
      const jersey = Number(pick(r, ['nopunggung', 'jersey', 'jerseynumber', 'nomor']) || 10 + idx);
      const statusRaw = pick(r, ['status', 'keaktifan', 'statuspemain']).toLowerCase();
      const status: Player['status'] = (['aktif', 'cedera', 'nonaktif'].includes(statusRaw)
        ? statusRaw
        : 'aktif') as Player['status'];
      const goalsRaw = pick(r, ['gol', 'goals']);
      const assistsRaw = pick(r, ['assist', 'assists']);
      const matchesRaw = pick(r, ['pertandingan', 'matches', 'matchesplayed']);
      const pac = Number(pick(r, ['pac', 'kecepatan', 'pace']) || 70);
      const sho = Number(pick(r, ['sho', 'tembakan', 'shooting']) || 68);
      const pas = Number(pick(r, ['pas', 'umpan', 'passing']) || 70);
      const dri = Number(pick(r, ['dri', 'dribbling', 'dribel']) || 70);
      const def = Number(pick(r, ['def', 'bertahan', 'defense']) || 65);
      const phy = Number(pick(r, ['phy', 'fisik', 'physical']) || 70);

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
        position: ['GK', 'ANC', 'FLK', 'PIV'].includes(position) ? position : 'FLK',
        jerseyNumber: Number.isNaN(jersey) ? 10 : jersey,
        status,
        goals: parseOptCount(goalsRaw),
        assists: parseOptCount(assistsRaw),
        matchesPlayed: parseOptCount(matchesRaw),
        pac: Number.isNaN(pac) ? 70 : pac,
        sho: Number.isNaN(sho) ? 68 : sho,
        pas: Number.isNaN(pas) ? 70 : pas,
        dri: Number.isNaN(dri) ? 70 : dri,
        def: Number.isNaN(def) ? 65 : def,
        phy: Number.isNaN(phy) ? 70 : phy,
      };
    })
    .filter((row) => row.nisn.length > 0 && row.name.length > 0);
}
