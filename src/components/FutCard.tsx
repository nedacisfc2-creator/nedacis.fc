import React, { useState } from 'react';
import { QrCode, RotateCw } from 'lucide-react';
import type { ClubSettings, Player } from '../types';
import { QrDisplay } from './QrComponents';
import { getFutCardGridAttributes } from '../lib/futAttributes';

interface FutCardProps {
  player: Player;
  clubSettings?: ClubSettings;
  deltaOvr?: number;
  showQrFlip?: boolean;
  compact?: boolean;
  onClick?: () => void;
}

const DEFAULT_CREST_URL = '/src/assets/images/futsal_club_crest_1796372630246.jpg';

export const FutCard: React.FC<FutCardProps> = ({
  player,
  clubSettings,
  deltaOvr,
  showQrFlip = false,
  compact = false,
  onClick,
}) => {
  const [flipped, setFlipped] = useState(false);
  const crestUrl = clubSettings?.logoUrl || DEFAULT_CREST_URL;
  const schoolUpper = (clubSettings?.schoolName || 'SMPN 2 CIAMIS').toUpperCase();

  const tier =
    player.ovr >= 84
      ? {
          bg: 'from-[#101829] via-[#1C2A45] to-[#0B1120]',
          border: 'border-amber-400/70',
          frame: 'from-amber-200 via-amber-400 to-yellow-600',
          accentText: 'text-amber-300',
          label: 'ELITE SQUAD',
          statColor: 'text-amber-50',
          mutedColor: 'text-amber-300/80',
          divider: 'bg-amber-400/30',
        }
      : player.ovr >= 75
        ? {
            bg: 'from-[#FEF3C7] via-[#FDE68A] to-[#D97706]',
            border: 'border-amber-600/50',
            frame: 'from-amber-700 via-yellow-800 to-amber-950',
            accentText: 'text-slate-900',
            label: 'GOLD PRO',
            statColor: 'text-slate-950',
            mutedColor: 'text-slate-800/80',
            divider: 'bg-slate-900/20',
          }
        : {
            bg: 'from-[#F1F5F9] via-[#E2E8F0] to-[#94A3B8]',
            border: 'border-slate-400/60',
            frame: 'from-slate-600 via-slate-700 to-slate-900',
            accentText: 'text-slate-900',
            label: 'ACADEMY',
            statColor: 'text-slate-950',
            mutedColor: 'text-slate-700',
            divider: 'bg-slate-900/15',
          };

  const initials = player.name
    .split(' ')
    .slice(0, 2)
    .map((n) => n[0])
    .join('')
    .toUpperCase();

  const qrPayload = JSON.stringify({ nisn: player.nisn, id: player.id, name: player.name });

  if (flipped && showQrFlip) {
    return (
      <div
        className={`relative select-none rounded-[26px] border-2 ${tier.border} bg-slate-900 text-white shadow-xl overflow-hidden transition-transform duration-200 ${
          compact ? 'w-[240px] p-4' : 'w-full max-w-[300px] p-5'
        }`}
      >
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-semibold tracking-wider text-amber-300">KARTU IDENTITAS ABSENSI</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setFlipped(false);
            }}
            className="min-h-[36px] px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium flex items-center gap-1.5 transition-colors"
          >
            <RotateCw className="w-3.5 h-3.5" />
            <span>Kartu FUT</span>
          </button>
        </div>

        <div className="bg-white rounded-2xl p-3 flex flex-col items-center justify-center">
          <QrDisplay value={qrPayload} size={compact ? 150 : 185} />
        </div>

        <div className="mt-3 text-center">
          <p className="font-display font-bold text-base truncate">{player.name}</p>
          <p className="font-mono text-xs text-slate-300 tabular-nums mt-0.5">
            NISN: {player.nisn} · {player.className}
          </p>
          <p className="text-[11px] text-slate-400 mt-1.5">
            Tunjukkan QR ini ke pelatih untuk absensi cepat
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      onClick={onClick}
      className={`relative select-none rounded-[26px] border-2 ${tier.border} bg-gradient-to-br ${tier.bg} shadow-xl overflow-hidden transition-transform duration-200 ${
        onClick ? 'cursor-pointer hover:-translate-y-1' : ''
      } ${compact ? 'w-[240px]' : 'w-full max-w-[300px]'}`}
    >
      {/* Subtle geometric diagonal stadium sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(135deg, rgba(255,255,255,0.35) 0%, transparent 42%, transparent 58%, rgba(255,255,255,0.18) 100%)',
        }}
      />

      {/* Top header strip */}
      <div className={`relative px-4 pt-3.5 flex items-center justify-between text-[11px] font-semibold tracking-wider ${tier.mutedColor}`}>
        <span className="truncate max-w-[160px]">{schoolUpper}</span>
        <div className="flex items-center gap-1.5">
          <span>#{player.jerseyNumber}</span>
          {showQrFlip && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFlipped(true);
              }}
              aria-label="Lihat QR Absensi Pemain"
              className="p-1.5 rounded-lg bg-black/15 hover:bg-black/25 transition-colors text-current"
            >
              <QrCode className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Rating + Portrait row */}
      <div className={`relative px-4 ${compact ? 'pt-1 pb-2' : 'pt-2 pb-3'} flex items-end justify-between gap-2`}>
        {/* Left column: OVR, Pos, Crest */}
        <div className="flex flex-col items-center z-10 min-w-[64px]">
          <div className="flex items-baseline gap-1">
            <span className={`font-display font-extrabold leading-none tabular-nums ${compact ? 'text-4xl' : 'text-5xl'} ${tier.accentText}`}>
              {player.ovr}
            </span>
          </div>
          {typeof deltaOvr === 'number' && deltaOvr !== 0 && (
            <span
              className={`text-[11px] font-mono font-bold tabular-nums mt-0.5 ${
                deltaOvr > 0 ? 'text-emerald-400' : 'text-rose-400'
              }`}
            >
              {deltaOvr > 0 ? `+${deltaOvr}` : deltaOvr} OVR
            </span>
          )}
          <span className={`font-display font-bold text-sm tracking-widest mt-1 ${tier.accentText}`}>
            {player.position}
          </span>
          <div className={`w-8 h-[1px] my-1.5 ${tier.divider}`} />
          <div className="w-9 h-9 rounded-xl overflow-hidden border border-white/25 bg-slate-900 shadow-sm">
            <img
              src={crestUrl}
              alt={`Logo ${clubSettings?.teamName || 'Futsal'}`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </div>

        {/* Right column: Player Portrait */}
        <div className={`relative flex-1 flex justify-end items-end ${compact ? 'h-[126px]' : 'h-[154px]'}`}>
          {player.avatarUrl ? (
            <div className={`relative overflow-hidden rounded-2xl border border-white/20 shadow-md bg-slate-900/40 ${compact ? 'w-[120px] h-[120px]' : 'w-[148px] h-[148px]'}`}>
              <img
                src={player.avatarUrl}
                alt={player.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-top"
              />
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-black/45 to-transparent"
              />
            </div>
          ) : (
            <div
              className={`rounded-2xl border border-white/20 bg-slate-800/80 flex flex-col items-center justify-center text-white shadow-md ${
                compact ? 'w-[120px] h-[120px]' : 'w-[148px] h-[148px]'
              }`}
            >
              <span className="font-display font-bold text-3xl tracking-wider text-amber-300">{initials}</span>
              <span className="text-[10px] text-slate-300 mt-1">{player.className}</span>
            </div>
          )}
        </div>
      </div>

      {/* Player Nameplate */}
      <div className={`relative mx-4 border-y py-2 text-center ${player.ovr >= 84 ? 'border-amber-400/25' : 'border-slate-900/15'}`}>
        <h3 className={`font-display font-extrabold uppercase tracking-wide truncate ${compact ? 'text-base' : 'text-lg'} ${tier.statColor}`}>
          {player.name}
        </h3>
        <p className={`text-[11px] font-medium mt-0.5 ${tier.mutedColor}`}>
          Kelas {player.className} · {tier.label}
        </p>
      </div>

      {/* 6 FUT Attributes Grid */}
      <div className={`relative px-5 ${compact ? 'py-3' : 'py-3.5'} grid grid-cols-2 gap-x-6 gap-y-1.5`}>
        {getFutCardGridAttributes(player.position, clubSettings).map((attr) => (
          <div key={attr.key} className="flex items-center justify-between text-sm">
            <span className={`font-mono font-bold tabular-nums text-base ${tier.statColor}`}>{player.stats[attr.key]}</span>
            <span className={`font-display font-bold tracking-wider text-xs ${tier.mutedColor}`}>{attr.code}</span>
          </div>
        ))}
      </div>

      {/* Bottom Season Footer */}
      <div className={`relative px-4 pb-3 pt-1 flex items-center justify-center gap-3 text-[11px] font-mono tabular-nums ${tier.mutedColor}`}>
        <span>{player.goals} GOL</span>
        <span aria-hidden="true">·</span>
        <span>{player.assists} AST</span>
        <span aria-hidden="true">·</span>
        <span>{player.matchesPlayed} MAIN</span>
      </div>
    </div>
  );
};
