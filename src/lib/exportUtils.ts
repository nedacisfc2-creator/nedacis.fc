import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import type { AttendanceRecord, ClubSettings, Player, PlayerGender, SemesterReport, TrainingSchedule } from '../types';
import { getFutAttributesForPosition } from './futAttributes';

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

export function downloadPlayerReportPdf(
  player: Player,
  report: SemesterReport,
  clubSettings?: ClubSettings
): void {
  const schoolName = (clubSettings?.schoolName || 'SMP Negeri 2 Ciamis').toUpperCase();
  const teamName = (clubSettings?.teamName || 'Nedacis Futsal').toUpperCase();
  const coachTitle = clubSettings?.headCoachTitle || 'Pelatih Ekstrakurikuler Futsal';
  const addressLine = clubSettings?.schoolAddress || 'Kabupaten Ciamis, Jawa Barat';

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });

  // Header Banner
  doc.setFillColor(15, 23, 42); // Slate-900 Navy
  doc.rect(0, 0, 210, 34, 'F');

  doc.setFillColor(217, 119, 6); // Gold accent strip
  doc.rect(0, 34, 210, 2, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text(addressLine.toUpperCase(), 14, 12);
  doc.setFontSize(16);
  doc.text(schoolName, 14, 20);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`LAPORAN HASIL BELAJAR EKSTRAKURIKULER FUTSAL (${teamName})`, 14, 27);

  // Student Identity Section
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('A. IDENTITAS ANGGOTA & SEMESTER', 14, 46);

  autoTable(doc, {
    startY: 50,
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 3, textColor: [30, 41, 59] },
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

  const afterIdentityY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

  // Attendance & FUT Performance Section
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('B. REKAP KEHADIRAN & EVALUASI PERFORMA FUTSAL (FUT)', 14, afterIdentityY);

  const attrMeta = getFutAttributesForPosition(player.position);

  autoTable(doc, {
    startY: afterIdentityY + 4,
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontStyle: 'bold' },
    styles: { fontSize: 9.5, halign: 'center', cellPadding: 3 },
    head: [['Kehadiran', 'Total Sesi', 'OVR FUT', ...attrMeta.map((a) => a.code)]],
    body: [[
      `${report.attendancePct}%`,
      `${report.presentCount}/${report.totalSessions}`,
      `${report.ovrScore}`,
      ...attrMeta.map((a) => `${player.stats[a.key]}`),
    ]],
  });

  const afterStatsY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 10;

  // Raport Grade & Description Section
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('C. PENILAIAN RAPORT PENDIDIKAN', 14, afterStatsY);

  autoTable(doc, {
    startY: afterStatsY + 4,
    theme: 'grid',
    styles: { fontSize: 10, cellPadding: 4, textColor: [15, 23, 42] },
    columnStyles: {
      0: { fontStyle: 'bold', fillColor: [241, 245, 249], cellWidth: 48 },
      1: { cellWidth: 134 },
    },
    body: [
      ['Predikat Nilai', report.predicate],
      ['Deskripsi Capaian', report.description],
      ['Statistik Musim', `${player.goals} Gol · ${player.assists} Assist · ${player.matchesPlayed} Pertandingan`],
    ],
  });

  const afterGradeY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 18;
  const dateLabel = new Date(report.publishedAt || report.updatedAt).toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text('Mengetahui,', 22, afterGradeY);
  doc.text('Orang Tua / Wali Murid', 22, afterGradeY + 6);
  doc.text('( ........................................ )', 22, afterGradeY + 28);

  doc.text(`Ciamis, ${dateLabel}`, 126, afterGradeY);
  doc.text(coachTitle, 126, afterGradeY + 6);
  doc.setFont('helvetica', 'bold');
  doc.text(report.coachName, 126, afterGradeY + 28);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(`Dokumen diterbitkan secara digital melalui Sistem ${clubSettings?.teamName || 'Futsal'} ${clubSettings?.schoolName || 'SMPN 2 Ciamis'}.`, 14, 284);

  const safeName = player.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  doc.save(`raport-futsal-${safeName}-${player.nisn}.pdf`);
}

export function downloadCollectiveReportPdf(
  semester: string,
  players: Player[],
  reports: SemesterReport[],
  clubSettings?: ClubSettings
): void {
  const schoolUpper = (clubSettings?.schoolName || 'SMPN 2 Ciamis').toUpperCase();
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(`REKAP NILAI RAPORT EKSTRAKURIKULER FUTSAL — ${schoolUpper} (${semester})`, 14, 16);

  const reportByPlayer = new Map(reports.filter((r) => r.semester === semester).map((r) => [r.playerId, r]));

  autoTable(doc, {
    startY: 32,
    theme: 'grid',
    headStyles: { fillColor: [15, 23, 42], textColor: [255, 255, 255], fontSize: 9 },
    styles: { fontSize: 8.5, cellPadding: 2.5 },
    head: [['No', 'NISN', 'Nama Siswa', 'Putra/Putri', 'Kelas', 'Posisi', 'Kehadiran', 'OVR', 'Predikat', 'Deskripsi Raport', 'Status']],
    body: players.map((p, idx) => {
      const rep = reportByPlayer.get(p.id);
      return [
        idx + 1,
        p.nisn,
        p.name,
        p.gender === 'Putri' ? 'Putri' : 'Putra',
        p.className,
        p.position,
        rep ? `${rep.attendancePct}% (${rep.presentCount}/${rep.totalSessions})` : '-',
        rep ? rep.ovrScore : p.ovr,
        rep ? rep.predicate : 'Belum Dinilai',
        rep ? rep.description : '-',
        rep ? (rep.status === 'final' ? 'Final' : 'Draft') : 'Kosong',
      ];
    }),
  });

  doc.save(`rekap-raport-futsal-smpn2-ciamis-${semester.replace(/[^a-z0-9]+/gi, '-')}.pdf`);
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
      const pac = Number(pick(r, ['pac', 'kecepatan', 'pace']) || 70);
      const sho = Number(pick(r, ['sho', 'tembakan', 'shooting']) || 68);
      const pas = Number(pick(r, ['pas', 'umpan', 'passing']) || 70);
      const dri = Number(pick(r, ['dri', 'dribbling', 'dribel']) || 70);
      const def = Number(pick(r, ['def', 'bertahan', 'defense']) || 65);
      const phy = Number(pick(r, ['phy', 'fisik', 'physical']) || 70);

      return {
        nisn,
        name,
        gender,
        className,
        position: ['GK', 'ANC', 'FLK', 'PIV'].includes(position) ? position : 'FLK',
        jerseyNumber: Number.isNaN(jersey) ? 10 : jersey,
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
