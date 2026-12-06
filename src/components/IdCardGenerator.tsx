import React, { useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { jsPDF } from 'jspdf';
import { Download, FileDown, Layers, RectangleHorizontal, RectangleVertical } from 'lucide-react';
import type { ClubSettings, Player } from '../types';
import { QrDisplay } from './QrComponents';
import { positionLabel } from '../lib/exportUtils';

interface IdCardGeneratorProps {
  players: Player[];
  clubSettings: ClubSettings;
  fixedPlayerId?: string;
  onFeedback?: (msg: string, isError?: boolean) => void;
}

type Orientation = 'vertical' | 'horizontal';
type CardTheme = 'navy-gold' | 'emerald-dark';

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

async function renderIdCardToCanvas(
  player: Player,
  clubSettings: ClubSettings,
  orientation: Orientation,
  theme: CardTheme
): Promise<HTMLCanvasElement> {
  const width = orientation === 'vertical' ? 640 : 1012;
  const height = orientation === 'vertical' ? 1012 : 640;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const palette =
    theme === 'navy-gold'
      ? {
          bgStart: '#0B1221',
          bgEnd: '#172542',
          accent: '#F59E0B',
          accentSoft: 'rgba(245, 158, 11, 0.16)',
          stripe: 'rgba(255, 255, 255, 0.05)',
          pillText: '#FCD34D',
        }
      : {
          bgStart: '#06201A',
          bgEnd: '#0F3D31',
          accent: '#10B981',
          accentSoft: 'rgba(16, 185, 129, 0.18)',
          stripe: 'rgba(255, 255, 255, 0.05)',
          pillText: '#6EE7B7',
        };

  // Base gradient card background
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.bgStart);
  grad.addColorStop(1, palette.bgEnd);
  drawRoundedRect(ctx, 0, 0, width, height, 32);
  ctx.fillStyle = grad;
  ctx.fill();

  // Geometric sporty diagonal stripes
  ctx.save();
  drawRoundedRect(ctx, 0, 0, width, height, 32);
  ctx.clip();
  ctx.fillStyle = palette.stripe;
  for (let i = -2; i < 6; i++) {
    ctx.beginPath();
    const x0 = i * 220;
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0 + 90, 0);
    ctx.lineTo(x0 - 210, height);
    ctx.lineTo(x0 - 300, height);
    ctx.closePath();
    ctx.fill();
  }
  // Top accent bar
  ctx.fillStyle = palette.accent;
  ctx.fillRect(0, 0, width, 14);
  ctx.restore();

  const qrPayload = JSON.stringify({ nisn: player.nisn, id: player.id, name: player.name });
  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 240,
    margin: 1,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });

  const [logoImg, avatarImg, qrImg] = await Promise.all([
    loadImage(clubSettings.logoUrl),
    loadImage(player.avatarUrl),
    loadImage(qrDataUrl),
  ]);

  if (orientation === 'vertical') {
    // Header: Logo + Team/School Name
    if (logoImg) {
      ctx.save();
      drawRoundedRect(ctx, 42, 46, 78, 78, 18);
      ctx.clip();
      ctx.drawImage(logoImg, 42, 46, 78, 78);
      ctx.restore();
    }
    ctx.fillStyle = palette.pillText;
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(clubSettings.tagline.toUpperCase(), 138, 72);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 30px sans-serif';
    ctx.fillText(clubSettings.teamName.slice(0, 22), 138, 106);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '18px sans-serif';
    ctx.fillText(clubSettings.schoolName.slice(0, 32), 138, 132);

    // Jersey & Position highlight strip
    ctx.fillStyle = palette.accentSoft;
    drawRoundedRect(ctx, 42, 160, width - 84, 54, 14);
    ctx.fill();
    ctx.fillStyle = palette.pillText;
    ctx.font = 'bold 22px monospace';
    ctx.fillText(`#${player.jerseyNumber}  ·  ${player.position}`, 64, 195);
    ctx.textAlign = 'right';
    ctx.fillText('ANGGOTA RESMI', width - 64, 195);
    ctx.textAlign = 'left';

    // Portrait frame centered
    const pSize = 260;
    const px = (width - pSize) / 2;
    const py = 240;
    ctx.save();
    drawRoundedRect(ctx, px, py, pSize, pSize, 28);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = palette.accent;
    ctx.stroke();
    ctx.clip();
    if (avatarImg) {
      ctx.drawImage(avatarImg, px, py, pSize, pSize);
    } else {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(px, py, pSize, pSize);
      ctx.fillStyle = palette.pillText;
      ctx.font = 'bold 76px sans-serif';
      ctx.textAlign = 'center';
      const initials = player.name.split(' ').slice(0, 2).map((s) => s[0]).join('').toUpperCase();
      ctx.fillText(initials, px + pSize / 2, py + pSize / 2 + 26);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    // Player Name & Metadata
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 34px sans-serif';
    ctx.fillText(player.name.slice(0, 24), width / 2, 552);

    ctx.fillStyle = palette.pillText;
    ctx.font = 'bold 21px sans-serif';
    ctx.fillText(`${positionLabel(player.position)} · ${player.gender} · Kelas ${player.className}`, width / 2, 588);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '20px monospace';
    ctx.fillText(`NISN: ${player.nisn}`, width / 2, 622);
    ctx.textAlign = 'left';

    // Bottom White QR Dock
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, 42, 668, width - 84, 270, 24);
    ctx.fill();

    if (qrImg) {
      ctx.drawImage(qrImg, 68, 694, 218, 218);
    }
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText('KARTU ANGGOTA RESMI', 308, 742);
    ctx.fillStyle = '#475569';
    ctx.font = '19px sans-serif';
    ctx.fillText('Scan QR untuk absensi', 308, 778);
    ctx.fillText('latihan & verifikasi pemain', 308, 804);

    ctx.fillStyle = '#059669';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText(`STATUS: ${player.status.toUpperCase()}`, 308, 856);
    ctx.fillStyle = '#64748B';
    ctx.font = '18px sans-serif';
    ctx.fillText(clubSettings.currentSemester, 308, 888);

    ctx.fillStyle = '#94A3B8';
    ctx.font = '16px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(clubSettings.schoolAddress.slice(0, 56), width / 2, 978);
    ctx.textAlign = 'left';
  } else {
    // HORIZONTAL CR80 LAYOUT (1012 x 640)
    // Header row
    if (logoImg) {
      ctx.save();
      drawRoundedRect(ctx, 44, 42, 72, 72, 16);
      ctx.clip();
      ctx.drawImage(logoImg, 44, 42, 72, 72);
      ctx.restore();
    }
    ctx.fillStyle = palette.pillText;
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`${clubSettings.tagline.toUpperCase()}  ·  ${clubSettings.schoolName.toUpperCase()}`, 134, 68);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText(clubSettings.teamName.slice(0, 28), 134, 106);

    // Top-right Jersey & Position badge
    ctx.fillStyle = palette.accentSoft;
    drawRoundedRect(ctx, width - 250, 44, 206, 68, 16);
    ctx.fill();
    ctx.fillStyle = palette.pillText;
    ctx.font = 'bold 26px monospace';
    ctx.textAlign = 'center';
    ctx.fillText(`#${player.jerseyNumber} · ${player.position}`, width - 147, 88);
    ctx.textAlign = 'left';

    // Left Portrait Box
    const pSize = 250;
    const px = 44;
    const py = 152;
    ctx.save();
    drawRoundedRect(ctx, px, py, pSize, pSize, 26);
    ctx.fillStyle = '#0F172A';
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = palette.accent;
    ctx.stroke();
    ctx.clip();
    if (avatarImg) {
      ctx.drawImage(avatarImg, px, py, pSize, pSize);
    } else {
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(px, py, pSize, pSize);
      ctx.fillStyle = palette.pillText;
      ctx.font = 'bold 72px sans-serif';
      ctx.textAlign = 'center';
      const initials = player.name.split(' ').slice(0, 2).map((s) => s[0]).join('').toUpperCase();
      ctx.fillText(initials, px + pSize / 2, py + pSize / 2 + 24);
      ctx.textAlign = 'left';
    }
    ctx.restore();

    // Middle Identity Info
    const mx = 324;
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 36px sans-serif';
    ctx.fillText(player.name.slice(0, 22), mx, 200);

    ctx.fillStyle = palette.pillText;
    ctx.font = 'bold 21px sans-serif';
    ctx.fillText(`${positionLabel(player.position)} · ${player.gender} · Kelas ${player.className}`, mx, 242);

    ctx.fillStyle = '#CBD5E1';
    ctx.font = '21px monospace';
    ctx.fillText(`NISN : ${player.nisn}`, mx, 288);
    ctx.fillText(`SEM  : ${clubSettings.currentSemester}`, mx, 322);
    ctx.fillText(`STAT : ${player.status.toUpperCase()}`, mx, 356);

    // Bottom Left/Mid strip (Official Identity Footer — no 1D barcode or FUT attributes)
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    drawRoundedRect(ctx, 44, 434, 636, 148, 20);
    ctx.fill();
    ctx.fillStyle = palette.pillText;
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('KARTU IDENTITAS ATLET RESMI', 68, 474);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 21px sans-serif';
    ctx.fillText(`${clubSettings.teamName} · ${clubSettings.schoolName}`.slice(0, 44), 68, 514);
    ctx.fillStyle = '#CBD5E1';
    ctx.font = '16px sans-serif';
    ctx.fillText(clubSettings.schoolAddress.slice(0, 54), 68, 554);

    // Right QR Dock (matched to Vertical QR dock style)
    ctx.fillStyle = '#FFFFFF';
    drawRoundedRect(ctx, 708, 152, 260, 430, 24);
    ctx.fill();
    if (qrImg) {
      ctx.drawImage(qrImg, 736, 174, 204, 204);
    }
    ctx.fillStyle = '#0F172A';
    ctx.textAlign = 'center';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText('KARTU ANGGOTA RESMI', 838, 410);
    ctx.fillStyle = '#475569';
    ctx.font = '16px sans-serif';
    ctx.fillText('Scan QR untuk absensi', 838, 440);
    ctx.fillText('latihan & verifikasi pemain', 838, 464);
    ctx.fillStyle = '#059669';
    ctx.font = 'bold 18px sans-serif';
    ctx.fillText(`STATUS: ${player.status.toUpperCase()}`, 838, 512);
    ctx.fillStyle = '#64748B';
    ctx.font = '16px sans-serif';
    ctx.fillText(clubSettings.currentSemester, 838, 544);
    ctx.textAlign = 'left';
  }

  return canvas;
}

export const IdCardGenerator: React.FC<IdCardGeneratorProps> = ({
  players,
  clubSettings,
  fixedPlayerId,
  onFeedback,
}) => {
  const [selectedId, setSelectedId] = useState<string>(fixedPlayerId || players[0]?.id || '');
  const [orientation, setOrientation] = useState<Orientation>('vertical');
  const [theme, setTheme] = useState<CardTheme>('navy-gold');
  const [exporting, setExporting] = useState(false);

  const player = useMemo(
    () => players.find((p) => p.id === (fixedPlayerId || selectedId)) || players[0],
    [players, fixedPlayerId, selectedId]
  );

  if (!player) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-sm text-slate-500">
        Belum ada data pemain untuk dibuatkan Kartu ID.
      </div>
    );
  }

  const qrPayload = JSON.stringify({ nisn: player.nisn, id: player.id, name: player.name });
  const initials = player.name
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();

  const handleDownloadPng = async () => {
    setExporting(true);
    try {
      const canvas = await renderIdCardToCanvas(player, clubSettings, orientation, theme);
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `id-card-${player.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${orientation}.png`;
      a.click();
      onFeedback?.(`Kartu ID PNG untuk ${player.name} berhasil diunduh.`);
    } catch {
      onFeedback?.('Gagal merender kartu ID PNG.', true);
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadSinglePdf = async () => {
    setExporting(true);
    try {
      const canvas = await renderIdCardToCanvas(player, clubSettings, orientation, theme);
      const imgData = canvas.toDataURL('image/png');
      const doc = new jsPDF({
        orientation: orientation === 'vertical' ? 'portrait' : 'landscape',
        unit: 'mm',
        format: [54, 85.6],
      });
      const w = orientation === 'vertical' ? 54 : 85.6;
      const h = orientation === 'vertical' ? 85.6 : 54;
      doc.addImage(imgData, 'PNG', 0, 0, w, h);
      doc.save(`id-card-${player.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${orientation}.pdf`);
      onFeedback?.(`Kartu ID PDF siap cetak untuk ${player.name} berhasil diunduh.`);
    } catch {
      onFeedback?.('Gagal mengekspor kartu ID ke PDF.', true);
    } finally {
      setExporting(false);
    }
  };

  const handleDownloadAllBatchPdf = async () => {
    setExporting(true);
    try {
      const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
      const cardW = orientation === 'vertical' ? 54 : 85.6;
      const cardH = orientation === 'vertical' ? 85.6 : 54;
      const cols = orientation === 'vertical' ? 3 : 2;
      const rows = orientation === 'vertical' ? 3 : 4;
      const marginX = orientation === 'vertical' ? 14 : 13;
      const marginY = 14;
      const gapX = 10;
      const gapY = 8;

      for (let i = 0; i < players.length; i++) {
        if (i > 0 && i % (cols * rows) === 0) {
          doc.addPage();
        }
        const slot = i % (cols * rows);
        const col = slot % cols;
        const row = Math.floor(slot / cols);
        const x = marginX + col * (cardW + gapX);
        const y = marginY + row * (cardH + gapY);

        const canvas = await renderIdCardToCanvas(players[i], clubSettings, orientation, theme);
        doc.addImage(canvas.toDataURL('image/png'), 'PNG', x, y, cardW, cardH);
      }

      doc.save(`semua-id-card-${clubSettings.teamName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${orientation}.pdf`);
      onFeedback?.(`Semua ${players.length} Kartu ID skuad berhasil diekspor dalam format A4 siap cetak.`);
    } catch {
      onFeedback?.('Gagal mengekspor batch Kartu ID.', true);
    } finally {
      setExporting(false);
    }
  };

  const themeBg =
    theme === 'navy-gold'
      ? 'from-[#0B1221] via-[#131F38] to-[#1D2E52] border-amber-400/60'
      : 'from-[#06201A] via-[#0B2E25] to-[#124537] border-emerald-400/60';
  const accentText = theme === 'navy-gold' ? 'text-amber-300' : 'text-emerald-300';
  const accentBorder = theme === 'navy-gold' ? 'border-amber-400' : 'border-emerald-400';
  const topBarBg = theme === 'navy-gold' ? 'bg-amber-400' : 'bg-emerald-400';

  return (
    <div className="space-y-6">
      {/* Controls Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 flex-1">
          {!fixedPlayerId && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih Pemain</label>
              <select
                value={player.id}
                onChange={(e) => setSelectedId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-slate-300 text-sm font-medium"
              >
                {players.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.gender} · {p.position} · {p.className})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Orientasi Kartu</label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setOrientation('vertical')}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  orientation === 'vertical' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <RectangleVertical className="w-3.5 h-3.5" />
                <span>Vertikal</span>
              </button>
              <button
                type="button"
                onClick={() => setOrientation('horizontal')}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  orientation === 'horizontal' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                }`}
              >
                <RectangleHorizontal className="w-3.5 h-3.5" />
                <span>Horizontal</span>
              </button>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tema Desain Sporty</label>
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 rounded-xl">
              <button
                type="button"
                onClick={() => setTheme('navy-gold')}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  theme === 'navy-gold' ? 'bg-slate-900 text-amber-300 shadow-xs' : 'text-slate-600'
                }`}
              >
                Navy Gold
              </button>
              <button
                type="button"
                onClick={() => setTheme('emerald-dark')}
                className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  theme === 'emerald-dark' ? 'bg-emerald-900 text-emerald-200 shadow-xs' : 'text-slate-600'
                }`}
              >
                Emerald Pro
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownloadPng}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            <span>Unduh PNG</span>
          </button>
          <button
            type="button"
            disabled={exporting}
            onClick={handleDownloadSinglePdf}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
          >
            <FileDown className="w-4 h-4" />
            <span>Unduh PDF</span>
          </button>
          {!fixedPlayerId && players.length > 1 && (
            <button
              type="button"
              disabled={exporting}
              onClick={handleDownloadAllBatchPdf}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Layers className="w-4 h-4" />
              <span>Cetak Semua ({players.length})</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Sporty Card Preview Stage */}
      <div className="bg-slate-100 border border-slate-200 rounded-3xl p-6 sm:p-10 flex items-center overflow-x-auto">
        {orientation === 'vertical' ? (
          <div
            className={`relative mx-auto w-[320px] shrink-0 rounded-[24px] border-2 bg-gradient-to-br ${themeBg} text-white shadow-2xl overflow-hidden`}
          >
            <div className={`h-2 w-full ${topBarBg}`} />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-10"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(-45deg, transparent, transparent 22px, rgba(255,255,255,0.2) 22px, rgba(255,255,255,0.2) 44px)',
              }}
            />

            <div className="relative p-5 space-y-4">
              {/* Club Header */}
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-xl overflow-hidden border border-white/20 bg-slate-900 shrink-0">
                  <img
                    src={clubSettings.logoUrl || '/src/assets/images/futsal_club_crest_1796372630246.jpg'}
                    alt="Logo Tim"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0">
                  <div className={`text-[10px] font-bold tracking-widest uppercase truncate ${accentText}`}>
                    {clubSettings.tagline}
                  </div>
                  <div className="font-display font-extrabold text-base leading-tight truncate">
                    {clubSettings.teamName}
                  </div>
                  <div className="text-[11px] text-slate-300 truncate">{clubSettings.schoolName}</div>
                </div>
              </div>

              {/* Number & Position Ribbon */}
              <div className="px-3.5 py-2 rounded-xl bg-white/10 flex items-center justify-between font-mono text-xs font-bold">
                <span className={accentText}>
                  #{player.jerseyNumber} · {player.position}
                </span>
                <span className="text-white">ANGGOTA RESMI</span>
              </div>

              {/* Portrait */}
              <div className="flex justify-center">
                <div className={`w-36 h-36 rounded-2xl border-2 ${accentBorder} overflow-hidden bg-slate-900 shadow-lg flex items-center justify-center`}>
                  {player.avatarUrl ? (
                    <img
                      src={player.avatarUrl}
                      alt={player.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  ) : (
                    <span className={`font-display font-extrabold text-4xl ${accentText}`}>{initials}</span>
                  )}
                </div>
              </div>

              {/* Identity */}
              <div className="text-center">
                <h3 className="font-display font-extrabold text-xl tracking-tight truncate">{player.name}</h3>
                <p className={`text-xs font-semibold mt-0.5 ${accentText}`}>
                  {positionLabel(player.position)} · {player.gender} · Kelas {player.className}
                </p>
                <p className="font-mono text-xs text-slate-300 tabular-nums mt-1">NISN: {player.nisn}</p>
              </div>

              {/* White QR Dock */}
              <div className="bg-white rounded-2xl p-3 text-slate-900 flex items-center gap-3">
                <div className="shrink-0">
                  <QrDisplay value={qrPayload} size={96} />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-bold tracking-wider text-slate-500 uppercase">
                    Kartu Anggota Resmi
                  </div>
                  <div className="text-xs font-semibold text-slate-800 mt-0.5 leading-snug">
                    Scan QR untuk absensi latihan & verifikasi pemain
                  </div>
                  <div className="text-[11px] font-bold text-emerald-700 mt-1.5 uppercase">
                    Status: {player.status}
                  </div>
                  <div className="text-[10px] text-slate-400">{clubSettings.currentSemester}</div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div
            className={`relative mx-auto w-[540px] shrink-0 rounded-[24px] border-2 bg-gradient-to-br ${themeBg} text-white shadow-2xl overflow-hidden`}
          >
            <div className={`h-2 w-full ${topBarBg}`} />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 opacity-10"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(-45deg, transparent, transparent 22px, rgba(255,255,255,0.2) 22px, rgba(255,255,255,0.2) 44px)',
              }}
            />

            <div className="relative p-5 space-y-4">
              {/* Top Header */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-xl overflow-hidden border border-white/20 bg-slate-900 shrink-0">
                    <img
                      src={clubSettings.logoUrl || '/src/assets/images/futsal_club_crest_1796372630246.jpg'}
                      alt="Logo Tim"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className={`text-[10px] font-bold tracking-widest uppercase truncate ${accentText}`}>
                      {clubSettings.tagline} · {clubSettings.schoolName}
                    </div>
                    <div className="font-display font-extrabold text-lg leading-tight truncate">
                      {clubSettings.teamName}
                    </div>
                  </div>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-white/10 font-mono text-xs font-bold shrink-0">
                  <span className={accentText}>#{player.jerseyNumber}</span>
                  <span className="mx-1.5 text-slate-400">·</span>
                  <span>{player.position}</span>
                </div>
              </div>

              {/* Body Split */}
              <div className="flex items-stretch gap-4">
                <div className="flex-1 flex flex-col justify-between gap-3">
                  <div className="flex items-center gap-4">
                    <div className={`w-28 h-28 rounded-2xl border-2 ${accentBorder} overflow-hidden bg-slate-900 shrink-0 flex items-center justify-center`}>
                      {player.avatarUrl ? (
                        <img
                          src={player.avatarUrl}
                          alt={player.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover object-top"
                        />
                      ) : (
                        <span className={`font-display font-extrabold text-3xl ${accentText}`}>{initials}</span>
                      )}
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-display font-extrabold text-xl leading-tight truncate">{player.name}</h3>
                      <p className={`text-xs font-semibold mt-1 ${accentText}`}>
                        {positionLabel(player.position)} · {player.gender} · Kelas {player.className}
                      </p>
                      <div className="mt-2 space-y-0.5 font-mono text-[11px] text-slate-300 tabular-nums">
                        <div>NISN: {player.nisn}</div>
                        <div>SEM : {clubSettings.currentSemester}</div>
                        <div>STAT: {player.status.toUpperCase()}</div>
                      </div>
                    </div>
                  </div>

                  <div className="px-3.5 py-2.5 rounded-xl bg-white/10 text-[11px]">
                    <div className={`font-bold tracking-wider uppercase mb-0.5 ${accentText}`}>
                      KARTU IDENTITAS ATLET RESMI
                    </div>
                    <div className="font-semibold text-white truncate">
                      {clubSettings.teamName} · {clubSettings.schoolName}
                    </div>
                    {clubSettings.schoolAddress && (
                      <div className="text-slate-300 truncate mt-0.5">{clubSettings.schoolAddress}</div>
                    )}
                  </div>
                </div>

                {/* Right QR Dock (styled to match Vertical QR dock) */}
                <div className="w-[152px] shrink-0 bg-white rounded-2xl p-3 text-slate-900 flex flex-col items-center justify-center text-center">
                  <QrDisplay value={qrPayload} size={112} />
                  <div className="text-[10px] font-bold tracking-wider text-slate-500 uppercase mt-2">
                    Kartu Anggota Resmi
                  </div>
                  <div className="text-[10px] font-medium text-slate-700 mt-0.5 leading-tight">
                    Scan QR untuk absensi & verifikasi
                  </div>
                  <div className="text-[10px] font-bold text-emerald-700 mt-1.5 uppercase">
                    Status: {player.status}
                  </div>
                  <div className="text-[9px] text-slate-400">{clubSettings.currentSemester}</div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
