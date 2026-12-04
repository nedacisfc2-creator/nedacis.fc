import React from 'react';
import type { AttendanceRecord, FutStats, FutsalPosition, SkillEvaluation, TrainingSchedule } from '../types';
import { getFutAttributesForPosition } from '../lib/futAttributes';

interface RadarProps {
  stats: FutStats;
  position?: FutsalPosition;
  compareStats?: FutStats;
  compareLabel?: string;
}

export const FutRadarChart: React.FC<RadarProps> = ({
  stats,
  position = 'FLK',
  compareStats,
  compareLabel = 'Rata-rata Tim',
}) => {
  const size = 260;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 88;
  const keys = getFutAttributesForPosition(position).map((attr) => ({
    key: attr.key,
    label: attr.code,
  }));

  const pointAt = (index: number, value: number) => {
    const angle = (Math.PI * 2 * index) / keys.length - Math.PI / 2;
    const r = (Math.max(20, Math.min(99, value)) / 100) * radius;
    return {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    };
  };

  const polygonPoints = (s: FutStats) =>
    keys
      .map((k, idx) => {
        const pt = pointAt(idx, s[k.key]);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(' ');

  const rings = [25, 50, 75, 100];

  return (
    <div className="flex flex-col items-center">
      <svg viewBox={`0 0 ${size} ${size}`} className="w-full max-w-[260px] h-auto" role="img" aria-label="Grafik Radar Atribut FUT">
        {rings.map((ring) => {
          const pts = keys
            .map((_, idx) => {
              const angle = (Math.PI * 2 * idx) / keys.length - Math.PI / 2;
              const r = (ring / 100) * radius;
              return `${(cx + Math.cos(angle) * r).toFixed(1)},${(cy + Math.sin(angle) * r).toFixed(1)}`;
            })
            .join(' ');
          return <polygon key={ring} points={pts} fill="none" stroke="#CBD5E1" strokeWidth="1" strokeDasharray={ring === 100 ? undefined : '3 3'} />;
        })}

        {keys.map((_, idx) => {
          const outer = pointAt(idx, 100);
          return <line key={idx} x1={cx} y1={cy} x2={outer.x} y2={outer.y} stroke="#CBD5E1" strokeWidth="1" />;
        })}

        {compareStats && (
          <polygon
            points={polygonPoints(compareStats)}
            fill="rgba(100, 116, 139, 0.16)"
            stroke="#64748B"
            strokeWidth="1.5"
            strokeDasharray="4 2"
          />
        )}

        <polygon
          points={polygonPoints(stats)}
          fill="rgba(5, 150, 105, 0.24)"
          stroke="#059669"
          strokeWidth="2.5"
        />

        {keys.map((k, idx) => {
          const pt = pointAt(idx, stats[k.key]);
          const labelPt = pointAt(idx, 118);
          return (
            <g key={k.key}>
              <circle cx={pt.x} cy={pt.y} r="4" fill="#059669" stroke="#FFFFFF" strokeWidth="1.5" />
              <text
                x={labelPt.x}
                y={labelPt.y}
                textAnchor="middle"
                dominantBaseline="middle"
                className="fill-slate-700 text-[10px] font-bold font-mono"
              >
                {k.label} {stats[k.key]}
              </text>
            </g>
          );
        })}
      </svg>

      {compareStats && (
        <div className="flex items-center gap-4 text-xs text-slate-600 mt-1">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-emerald-600 inline-block" />
            <span>Pemain</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-0.5 bg-slate-500 inline-block border-b border-dashed" />
            <span>{compareLabel}</span>
          </div>
        </div>
      )}
    </div>
  );
};

interface OvrTrendProps {
  evaluations: SkillEvaluation[];
  currentOvr: number;
}

export const OvrTrendChart: React.FC<OvrTrendProps> = ({ evaluations, currentOvr }) => {
  const ordered = [...evaluations].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const points =
    ordered.length > 0
      ? [
          { label: 'Awal', ovr: ordered[0].previousOvr },
          ...ordered.map((e, i) => ({
            label: e.matchTitle ? e.matchTitle.slice(0, 12) : `Eval ${i + 1}`,
            ovr: e.newOvr,
          })),
        ]
      : [
          { label: 'Awal', ovr: currentOvr },
          { label: 'Kini', ovr: currentOvr },
        ];

  const width = 360;
  const height = 140;
  const padX = 28;
  const padY = 22;
  const minVal = Math.max(40, Math.min(...points.map((p) => p.ovr)) - 5);
  const maxVal = Math.min(99, Math.max(...points.map((p) => p.ovr)) + 5);
  const span = Math.max(8, maxVal - minVal);

  const coords = points.map((p, i) => {
    const x = points.length === 1 ? width / 2 : padX + (i / (points.length - 1)) * (width - padX * 2);
    const y = height - padY - ((p.ovr - minVal) / span) * (height - padY * 2);
    return { ...p, x, y };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${height - padY} L ${coords[0].x.toFixed(1)} ${height - padY} Z`;

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full h-auto" role="img" aria-label="Grafik Perkembangan Rating OVR">
      <defs>
        <linearGradient id="ovrAreaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0F172A" stopOpacity="0.22" />
          <stop offset="100%" stopColor="#0F172A" stopOpacity="0.01" />
        </linearGradient>
      </defs>

      <line x1={padX} y1={height - padY} x2={width - padX} y2={height - padY} stroke="#E2E8F0" strokeWidth="1" />
      <path d={areaPath} fill="url(#ovrAreaGrad)" />
      <path d={linePath} fill="none" stroke="#0F172A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />

      {coords.map((c, idx) => (
        <g key={idx}>
          <circle cx={c.x} cy={c.y} r="4.5" fill="#D97706" stroke="#FFFFFF" strokeWidth="1.5" />
          <text x={c.x} y={c.y - 9} textAnchor="middle" className="fill-slate-900 text-[10px] font-mono font-bold">
            {c.ovr}
          </text>
          <text x={c.x} y={height - 6} textAnchor="middle" className="fill-slate-500 text-[8.5px]">
            {c.label}
          </text>
        </g>
      ))}
    </svg>
  );
};

interface AttendanceRingProps {
  playerId: string;
  schedules: TrainingSchedule[];
  attendance: AttendanceRecord[];
  semester: string;
}

export const AttendanceAnalyticsCard: React.FC<AttendanceRingProps> = ({
  playerId,
  schedules,
  attendance,
  semester,
}) => {
  const relevantSchedules = schedules.filter(
    (s) => s.semester === semester && (s.status === 'selesai' || s.status === 'berlangsung')
  );
  const attBySchedule = new Map(
    attendance.filter((a) => a.playerId === playerId).map((a) => [a.scheduleId, a])
  );

  let hadir = 0;
  let izin = 0;
  let sakit = 0;
  let alpa = 0;

  relevantSchedules.forEach((s) => {
    const rec = attBySchedule.get(s.id);
    if (rec?.status === 'hadir') hadir++;
    else if (rec?.status === 'izin') izin++;
    else if (rec?.status === 'sakit') sakit++;
    else if (rec?.status === 'alpa') alpa++;
  });

  const total = relevantSchedules.length;
  const pct = total > 0 ? Math.round((hadir / total) * 100) : 100;
  const r = 42;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference - (pct / 100) * circumference;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="font-display font-bold text-slate-900 text-base">Kehadiran Semester</h3>
          <p className="text-xs text-slate-500">{semester}</p>
        </div>
        <span className="text-xs font-mono font-semibold text-slate-600 tabular-nums">
          {hadir}/{total} Sesi
        </span>
      </div>

      <div className="flex items-center gap-6">
        <div className="relative w-28 h-28 shrink-0 flex items-center justify-center">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r={r} fill="none" stroke="#F1F5F9" strokeWidth="10" />
            <circle
              cx="50"
              cy="50"
              r={r}
              fill="none"
              stroke={pct >= 80 ? '#059669' : pct >= 60 ? '#D97706' : '#DC2626'}
              strokeWidth="10"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="font-display font-extrabold text-2xl text-slate-900 tabular-nums">{pct}%</span>
            <span className="text-[10px] font-medium text-slate-500">Hadir</span>
          </div>
        </div>

        <div className="flex-1 grid grid-cols-2 gap-3 text-sm">
          <div className="p-2.5 rounded-xl bg-emerald-50/70 border border-emerald-200/70">
            <div className="text-xs text-emerald-800 font-medium">Hadir</div>
            <div className="font-mono font-bold text-lg text-emerald-900 tabular-nums">{hadir}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-amber-50/70 border border-amber-200/70">
            <div className="text-xs text-amber-800 font-medium">Izin</div>
            <div className="font-mono font-bold text-lg text-amber-900 tabular-nums">{izin}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-sky-50/70 border border-sky-200/70">
            <div className="text-xs text-sky-800 font-medium">Sakit</div>
            <div className="font-mono font-bold text-lg text-sky-900 tabular-nums">{sakit}</div>
          </div>
          <div className="p-2.5 rounded-xl bg-rose-50/70 border border-rose-200/70">
            <div className="text-xs text-rose-800 font-medium">Alpa</div>
            <div className="font-mono font-bold text-lg text-rose-900 tabular-nums">{alpa}</div>
          </div>
        </div>
      </div>
    </div>
  );
};
