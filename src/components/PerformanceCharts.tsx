import React from 'react';
import type { AttendanceRecord, ClubSettings, FutStats, FutsalPosition, Player, SkillEvaluation, TrainingSchedule } from '../types';
import { getFutAttributesByGroup, getFutAttributesForPosition } from '../lib/futAttributes';

interface RadarProps {
  stats: FutStats;
  position?: FutsalPosition;
  clubSettings?: ClubSettings;
  compareStats?: FutStats;
  compareLabel?: string;
}

export const FutRadarChart: React.FC<RadarProps> = ({
  stats,
  position = 'FLK',
  clubSettings,
  compareStats,
  compareLabel = 'Rata-rata Tim',
}) => {
  const size = 260;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 88;
  const keys = getFutAttributesForPosition(position, clubSettings).map((attr) => ({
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

export interface ClassDistributionDatum {
  className: string;
  grade: 'VII' | 'VIII' | 'IX' | 'Lainnya';
  total: number;
  putra: number;
  putri: number;
}

interface ClassDistributionChartProps {
  classes: ClassDistributionDatum[];
  gradeCounts: Record<'VII' | 'VIII' | 'IX' | 'Lainnya', number>;
  showGenderSplit?: boolean;
}

const GRADE_BAR_COLORS: Record<'VII' | 'VIII' | 'IX' | 'Lainnya', { fill: string; light: string }> = {
  VII: { fill: '#059669', light: '#D1FAE5' },
  VIII: { fill: '#0284C7', light: '#E0F2FE' },
  IX: { fill: '#D97706', light: '#FEF3C7' },
  Lainnya: { fill: '#475569', light: '#E2E8F0' },
};

export const ClassDistributionChart: React.FC<ClassDistributionChartProps> = ({
  classes,
  gradeCounts,
  showGenderSplit = true,
}) => {
  const [hoveredClass, setHoveredClass] = React.useState<string | null>(null);
  const activeItem = classes.find((c) => c.className === hoveredClass) || null;

  const maxTotal = Math.max(1, ...classes.map((c) => c.total));
  const yMax = Math.max(4, Math.ceil(maxTotal / 2) * 2);
  const yMid = Math.round(yMax / 2);

  const svgWidth = Math.max(660, classes.length * 64 + 68);
  const svgHeight = 232;
  const padLeft = 36;
  const padRight = 20;
  const padTop = 28;
  const padBottom = 42;
  const plotWidth = svgWidth - padLeft - padRight;
  const plotHeight = svgHeight - padTop - padBottom;
  const stepX = classes.length > 0 ? plotWidth / classes.length : plotWidth;
  const barWidth = Math.min(38, Math.max(20, stepX * 0.54));

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-3.5">
        <div>
          <h2 className="font-display font-bold text-base sm:text-lg text-slate-900">
            Grafik Jumlah Pemain Berdasarkan Kelas
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeItem
              ? showGenderSplit
                ? `Kelas ${activeItem.className}: ${activeItem.total} pemain (${activeItem.putra} Putra · ${activeItem.putri} Putri)`
                : `Kelas ${activeItem.className}: ${activeItem.total} pemain`
              : `Tingkat VII (${gradeCounts.VII}) · Tingkat VIII (${gradeCounts.VIII}) · Tingkat IX (${gradeCounts.IX})${
                  gradeCounts.Lainnya > 0 ? ` · Lainnya (${gradeCounts.Lainnya})` : ''
                }`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-600">
          {showGenderSplit ? (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                <span>Putra</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" />
                <span>Putri</span>
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                <span>Kelas VII</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 inline-block" />
                <span>Kelas VIII</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-medium">
                <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
                <span>Kelas IX</span>
              </span>
            </>
          )}
        </div>
      </div>

      {classes.length === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500">
          Belum ada data kelas pemain untuk ditampilkan dalam grafik.
        </div>
      ) : (
        <div className="overflow-x-auto pb-1">
          <svg
            viewBox={`0 0 ${svgWidth} ${svgHeight}`}
            style={{ minWidth: classes.length > 9 ? `${svgWidth}px` : undefined }}
            className="w-full h-auto select-none"
            role="img"
            aria-label="Grafik Jumlah Pemain Berdasarkan Kelas"
          >
            <defs>
              <linearGradient id="barPutraGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#10B981" />
                <stop offset="100%" stopColor="#047857" />
              </linearGradient>
              <linearGradient id="barPutriGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FBBF24" />
                <stop offset="100%" stopColor="#D97706" />
              </linearGradient>
              {classes.map((cls, idx) => {
                const totalH = (cls.total / yMax) * plotHeight;
                const barY = padTop + plotHeight - totalH;
                const x = padLeft + idx * stepX + (stepX - barWidth) / 2;
                return (
                  <clipPath key={`clip-${cls.className}`} id={`class-bar-clip-${idx}`}>
                    <rect x={x} y={barY} width={barWidth} height={Math.max(0, totalH)} rx={6} ry={6} />
                  </clipPath>
                );
              })}
            </defs>

            {/* Horizontal grid lines */}
            {[0, yMid, yMax].map((tick) => {
              const y = padTop + plotHeight - (tick / yMax) * plotHeight;
              return (
                <g key={tick}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={svgWidth - padRight}
                    y2={y}
                    stroke={tick === 0 ? '#CBD5E1' : '#E2E8F0'}
                    strokeWidth={tick === 0 ? 1.2 : 1}
                    strokeDasharray={tick === 0 ? undefined : '4 4'}
                  />
                  <text
                    x={padLeft - 8}
                    y={y}
                    textAnchor="end"
                    dominantBaseline="middle"
                    className="fill-slate-400 text-[10px] font-mono"
                  >
                    {tick}
                  </text>
                </g>
              );
            })}

            {/* Bars */}
            {classes.map((cls, idx) => {
              const cx = padLeft + idx * stepX + stepX / 2;
              const barX = cx - barWidth / 2;
              const totalH = (cls.total / yMax) * plotHeight;
              const totalY = padTop + plotHeight - totalH;
              const putraH = (cls.putra / yMax) * plotHeight;
              const putriH = (cls.putri / yMax) * plotHeight;
              const isHovered = hoveredClass === cls.className;
              const gradeStyle = GRADE_BAR_COLORS[cls.grade];

              return (
                <g
                  key={cls.className}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredClass(cls.className)}
                  onMouseLeave={() => setHoveredClass(null)}
                  onClick={() =>
                    setHoveredClass((prev) => (prev === cls.className ? null : cls.className))
                  }
                >
                  {/* Subtle full-height column backdrop */}
                  <rect
                    x={barX}
                    y={padTop}
                    width={barWidth}
                    height={plotHeight}
                    rx={6}
                    fill={isHovered ? '#F1F5F9' : '#F8FAFC'}
                  />

                  {showGenderSplit ? (
                    <g clipPath={`url(#class-bar-clip-${idx})`}>
                      {cls.putra > 0 && (
                        <rect
                          x={barX}
                          y={padTop + plotHeight - putraH}
                          width={barWidth}
                          height={putraH + 4}
                          fill="url(#barPutraGrad)"
                          opacity={hoveredClass && !isHovered ? 0.55 : 1}
                        />
                      )}
                      {cls.putri > 0 && (
                        <rect
                          x={barX}
                          y={totalY}
                          width={barWidth}
                          height={putriH + (cls.putra > 0 ? 1 : 4)}
                          fill="url(#barPutriGrad)"
                          opacity={hoveredClass && !isHovered ? 0.55 : 1}
                        />
                      )}
                    </g>
                  ) : (
                    <rect
                      x={barX}
                      y={totalY}
                      width={barWidth}
                      height={Math.max(2, totalH)}
                      rx={6}
                      fill={gradeStyle.fill}
                      opacity={hoveredClass && !isHovered ? 0.55 : 1}
                    />
                  )}

                  {/* Value label above bar */}
                  <text
                    x={cx}
                    y={Math.max(12, totalY - 7)}
                    textAnchor="middle"
                    className={`font-mono text-[11px] font-bold ${
                      isHovered ? 'fill-slate-950' : 'fill-slate-700'
                    }`}
                  >
                    {cls.total}
                  </text>

                  {/* Class label on X-axis */}
                  <text
                    x={cx}
                    y={svgHeight - 20}
                    textAnchor="middle"
                    className={`text-[11px] font-bold ${
                      isHovered ? 'fill-emerald-700' : 'fill-slate-800'
                    }`}
                  >
                    {cls.className}
                  </text>

                  {/* Sub-label on hover or gender split */}
                  {showGenderSplit && (
                    <text
                      x={cx}
                      y={svgHeight - 7}
                      textAnchor="middle"
                      className="fill-slate-400 text-[9px] font-mono"
                    >
                      {cls.putra}Pa/{cls.putri}Pi
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
};

type TeamFilterOption = 'all' | 'Putra' | 'Putri';

interface TeamAnalyticsSectionProps {
  players: Player[];
  clubSettings?: ClubSettings;
  isGkCoach?: boolean;
  lockedTeam?: 'Putra' | 'Putri';
}

interface ComputedTeamMetrics {
  count: number;
  avgOvr: number;
  avgStats: FutStats;
  totalGoals: number;
  totalAssists: number;
  totalCleanSheets: number;
  totalMatches: number;
  topPlayer: Player | null;
  positionCounts: Record<FutsalPosition, number>;
}

function computeTeamMetrics(subset: Player[]): ComputedTeamMetrics {
  const count = subset.length;
  const positionCounts: Record<FutsalPosition, number> = { GK: 0, ANC: 0, FLK: 0, PIV: 0 };
  if (count === 0) {
    return {
      count: 0,
      avgOvr: 0,
      avgStats: { pac: 0, sho: 0, pas: 0, dri: 0, def: 0, phy: 0 },
      totalGoals: 0,
      totalAssists: 0,
      totalCleanSheets: 0,
      totalMatches: 0,
      topPlayer: null,
      positionCounts,
    };
  }

  let pac = 0;
  let sho = 0;
  let pas = 0;
  let dri = 0;
  let def = 0;
  let phy = 0;
  let ovr = 0;
  let totalGoals = 0;
  let totalAssists = 0;
  let totalCleanSheets = 0;
  let totalMatches = 0;
  let topPlayer: Player = subset[0];

  for (const p of subset) {
    pac += p.stats.pac;
    sho += p.stats.sho;
    pas += p.stats.pas;
    dri += p.stats.dri;
    def += p.stats.def;
    phy += p.stats.phy;
    ovr += p.ovr;
    totalGoals += p.goals || 0;
    totalAssists += p.assists || 0;
    totalCleanSheets += p.cleanSheets || 0;
    totalMatches += p.matchesPlayed || 0;
    positionCounts[p.position] = (positionCounts[p.position] || 0) + 1;
    if (p.ovr > topPlayer.ovr) topPlayer = p;
  }

  return {
    count,
    avgOvr: Math.round(ovr / count),
    avgStats: {
      pac: Math.round(pac / count),
      sho: Math.round(sho / count),
      pas: Math.round(pas / count),
      dri: Math.round(dri / count),
      def: Math.round(def / count),
      phy: Math.round(phy / count),
    },
    totalGoals,
    totalAssists,
    totalCleanSheets,
    totalMatches,
    topPlayer,
    positionCounts,
  };
}

export const TeamAnalyticsSection: React.FC<TeamAnalyticsSectionProps> = ({
  players,
  clubSettings,
  isGkCoach = false,
  lockedTeam,
}) => {
  const [teamFilter, setTeamFilter] = React.useState<TeamFilterOption>(lockedTeam || 'all');

  React.useEffect(() => {
    if (lockedTeam) setTeamFilter(lockedTeam);
  }, [lockedTeam]);

  const effectiveFilter: TeamFilterOption = lockedTeam || teamFilter;

  const putraPlayers = React.useMemo(
    () => players.filter((p) => p.gender !== 'Putri'),
    [players]
  );
  const putriPlayers = React.useMemo(
    () => players.filter((p) => p.gender === 'Putri'),
    [players]
  );

  const putraMetrics = React.useMemo(() => computeTeamMetrics(putraPlayers), [putraPlayers]);
  const putriMetrics = React.useMemo(() => computeTeamMetrics(putriPlayers), [putriPlayers]);
  const allMetrics = React.useMemo(() => computeTeamMetrics(players), [players]);

  const activeMetrics =
    effectiveFilter === 'Putra'
      ? putraMetrics
      : effectiveFilter === 'Putri'
        ? putriMetrics
        : allMetrics;

  const attrMeta = getFutAttributesByGroup(isGkCoach, clubSettings);
  const showDualComparison =
    effectiveFilter === 'all' && putraMetrics.count > 0 && putriMetrics.count > 0;

  const strongestAttr = React.useMemo(() => {
    if (activeMetrics.count === 0) return null;
    return attrMeta.reduce((best, cur) =>
      activeMetrics.avgStats[cur.key] > activeMetrics.avgStats[best.key] ? cur : best
    );
  }, [activeMetrics, attrMeta]);

  const weakestAttr = React.useMemo(() => {
    if (activeMetrics.count === 0) return null;
    return attrMeta.reduce((low, cur) =>
      activeMetrics.avgStats[cur.key] < activeMetrics.avgStats[low.key] ? cur : low
    );
  }, [activeMetrics, attrMeta]);

  // Radar SVG geometry
  const size = 280;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 92;
  const rings = [25, 50, 75, 100];

  const pointAt = (index: number, value: number) => {
    const angle = (Math.PI * 2 * index) / attrMeta.length - Math.PI / 2;
    const clamped = value <= 0 ? 0 : Math.max(15, Math.min(99, value));
    const r = (clamped / 100) * radius;
    return {
      x: cx + Math.cos(angle) * r,
      y: cy + Math.sin(angle) * r,
    };
  };

  const buildPolygon = (s: FutStats) =>
    attrMeta
      .map((a, idx) => {
        const pt = pointAt(idx, s[a.key]);
        return `${pt.x.toFixed(1)},${pt.y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
      {/* Header & Team Toggle */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="font-display font-bold text-base sm:text-lg text-slate-900">
            Radar & Statistik Atribut Tim ({effectiveFilter === 'all' ? 'Putra & Putri' : `Tim ${effectiveFilter}`})
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {isGkCoach
              ? `Rata-rata profil atribut penjaga gawang (${attrMeta.map((a) => a.code).join(' · ')}) dan kontribusi skuad`
              : `Rata-rata profil atribut futsal (${attrMeta.map((a) => a.code).join(' · ')}) dan statistik kolektif tim`}
          </p>
        </div>

        {!lockedTeam && (
          <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 border border-slate-200 self-start lg:self-auto">
            {(
              [
                { id: 'all', label: 'Putra & Putri' },
                { id: 'Putra', label: `Tim Putra (${putraMetrics.count})` },
                { id: 'Putri', label: `Tim Putri (${putriMetrics.count})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTeamFilter(opt.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  effectiveFilter === opt.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {activeMetrics.count === 0 ? (
        <div className="py-10 text-center text-xs text-slate-500">
          Belum ada data pemain pada kategori tim yang dipilih.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          {/* Radar Chart Column */}
          <div className="lg:col-span-5 flex flex-col items-center bg-slate-50/80 border border-slate-200/80 rounded-2xl p-4 sm:p-5">
            <svg
              viewBox={`0 0 ${size} ${size}`}
              className="w-full max-w-[270px] h-auto"
              role="img"
              aria-label="Radar Atribut Tim"
            >
              {rings.map((ring) => {
                const pts = attrMeta
                  .map((_, idx) => {
                    const angle = (Math.PI * 2 * idx) / attrMeta.length - Math.PI / 2;
                    const r = (ring / 100) * radius;
                    return `${(cx + Math.cos(angle) * r).toFixed(1)},${(cy + Math.sin(angle) * r).toFixed(1)}`;
                  })
                  .join(' ');
                return (
                  <polygon
                    key={ring}
                    points={pts}
                    fill="none"
                    stroke="#CBD5E1"
                    strokeWidth="1"
                    strokeDasharray={ring === 100 ? undefined : '3 3'}
                  />
                );
              })}

              {attrMeta.map((_, idx) => {
                const outer = pointAt(idx, 100);
                return (
                  <line
                    key={idx}
                    x1={cx}
                    y1={cy}
                    x2={outer.x}
                    y2={outer.y}
                    stroke="#CBD5E1"
                    strokeWidth="1"
                  />
                );
              })}

              {showDualComparison ? (
                <>
                  <polygon
                    points={buildPolygon(putraMetrics.avgStats)}
                    fill="rgba(5, 150, 105, 0.22)"
                    stroke="#059669"
                    strokeWidth="2.4"
                  />
                  <polygon
                    points={buildPolygon(putriMetrics.avgStats)}
                    fill="rgba(217, 119, 6, 0.20)"
                    stroke="#D97706"
                    strokeWidth="2.4"
                  />
                  {attrMeta.map((a, idx) => {
                    const ptPa = pointAt(idx, putraMetrics.avgStats[a.key]);
                    const ptPi = pointAt(idx, putriMetrics.avgStats[a.key]);
                    return (
                      <g key={`dots-${a.key}`}>
                        <circle cx={ptPa.x} cy={ptPa.y} r="3.8" fill="#059669" stroke="#FFFFFF" strokeWidth="1.3" />
                        <circle cx={ptPi.x} cy={ptPi.y} r="3.8" fill="#D97706" stroke="#FFFFFF" strokeWidth="1.3" />
                      </g>
                    );
                  })}
                </>
              ) : (
                <>
                  <polygon
                    points={buildPolygon(activeMetrics.avgStats)}
                    fill={effectiveFilter === 'Putri' ? 'rgba(217, 119, 6, 0.22)' : 'rgba(5, 150, 105, 0.24)'}
                    stroke={effectiveFilter === 'Putri' ? '#D97706' : '#059669'}
                    strokeWidth="2.5"
                  />
                  {attrMeta.map((a, idx) => {
                    const pt = pointAt(idx, activeMetrics.avgStats[a.key]);
                    return (
                      <circle
                        key={`dot-${a.key}`}
                        cx={pt.x}
                        cy={pt.y}
                        r="4"
                        fill={effectiveFilter === 'Putri' ? '#D97706' : '#059669'}
                        stroke="#FFFFFF"
                        strokeWidth="1.5"
                      />
                    );
                  })}
                </>
              )}

              {/* Axis Labels */}
              {attrMeta.map((a, idx) => {
                const angle = (Math.PI * 2 * idx) / attrMeta.length - Math.PI / 2;
                const labelRadius = radius + 24;
                const lx = cx + Math.cos(angle) * labelRadius;
                const ly = cy + Math.sin(angle) * labelRadius;
                return (
                  <text
                    key={a.key}
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    className="fill-slate-800 text-[10.5px] font-bold font-mono"
                  >
                    {showDualComparison
                      ? a.code
                      : `${a.code} ${activeMetrics.avgStats[a.key]}`}
                  </text>
                );
              })}
            </svg>

            {/* Legend */}
            <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 text-xs">
              {showDualComparison ? (
                <>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 inline-block" />
                    <span>Tim Putra (OVR {putraMetrics.avgOvr})</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                    <span className="w-2.5 h-2.5 rounded-xs bg-amber-600 inline-block" />
                    <span>Tim Putri (OVR {putriMetrics.avgOvr})</span>
                  </span>
                </>
              ) : (
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                  <span
                    className={`w-2.5 h-2.5 rounded-xs inline-block ${
                      effectiveFilter === 'Putri' ? 'bg-amber-600' : 'bg-emerald-600'
                    }`}
                  />
                  <span>
                    {effectiveFilter === 'all' ? 'Semua Tim' : `Tim ${effectiveFilter}`} · {activeMetrics.count} Pemain · Rata-rata OVR {activeMetrics.avgOvr}
                  </span>
                </span>
              )}
            </div>
          </div>

          {/* Team Attribute Statistics Column */}
          <div className="lg:col-span-7 space-y-5">
            {/* 6 Attribute Progress Breakdown */}
            <div className="space-y-3">
              {attrMeta.map((attr) => {
                const avgVal = activeMetrics.avgStats[attr.key];
                const paVal = putraMetrics.avgStats[attr.key];
                const piVal = putriMetrics.avgStats[attr.key];
                const isStrongest = strongestAttr?.key === attr.key;

                return (
                  <div key={attr.key} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900">{attr.label}</span>
                        {isStrongest && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[10px] font-semibold">
                            Unggulan
                          </span>
                        )}
                      </div>

                      {showDualComparison ? (
                        <div className="font-mono text-xs tabular-nums flex items-center gap-3">
                          <span className="text-emerald-700 font-bold">Pa {paVal}</span>
                          <span className="text-amber-700 font-bold">Pi {piVal}</span>
                        </div>
                      ) : (
                        <span className="font-mono font-bold text-sm text-slate-900 tabular-nums">
                          {avgVal}
                        </span>
                      )}
                    </div>

                    {showDualComparison ? (
                      <div className="space-y-1">
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-600 transition-all"
                            style={{ width: `${Math.min(100, Math.max(4, paVal))}%` }}
                          />
                        </div>
                        <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-amber-500 transition-all"
                            style={{ width: `${Math.min(100, Math.max(4, piVal))}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="h-2.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            effectiveFilter === 'Putri'
                              ? 'bg-amber-500'
                              : avgVal >= 75
                                ? 'bg-emerald-600'
                                : 'bg-sky-600'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(4, avgVal))}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Collective Team Performance Summary Strip */}
            <div className="pt-4 border-t border-slate-200 grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div>
                <div className="text-[11px] font-medium text-slate-500">Rata-rata OVR</div>
                <div className="font-mono font-bold text-xl text-slate-900 tabular-nums mt-0.5">
                  {activeMetrics.avgOvr}
                </div>
                {showDualComparison && (
                  <div className="text-[11px] text-slate-500 font-mono">
                    Pa {putraMetrics.avgOvr} · Pi {putriMetrics.avgOvr}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">Gol & Assist Tim</div>
                <div className="font-mono font-bold text-xl text-emerald-700 tabular-nums mt-0.5">
                  {activeMetrics.totalGoals}G / {activeMetrics.totalAssists}A
                </div>
                <div className="text-[11px] text-slate-500">
                  {activeMetrics.totalCleanSheets} Clean Sheet
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">Atribut Terkuat</div>
                <div className="font-mono font-bold text-base text-slate-900 mt-0.5">
                  {strongestAttr ? `${strongestAttr.code} (${activeMetrics.avgStats[strongestAttr.key]})` : '-'}
                </div>
                <div className="text-[11px] text-slate-500">
                  Fokus: {weakestAttr ? `${weakestAttr.code} (${activeMetrics.avgStats[weakestAttr.key]})` : '-'}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-medium text-slate-500">OVR Tertinggi</div>
                <div className="font-semibold text-xs text-slate-900 truncate mt-1">
                  {activeMetrics.topPlayer ? activeMetrics.topPlayer.name : '-'}
                </div>
                <div className="text-[11px] font-mono text-amber-700 font-bold">
                  {activeMetrics.topPlayer
                    ? `OVR ${activeMetrics.topPlayer.ovr} · ${activeMetrics.topPlayer.position}`
                    : '-'}
                </div>
              </div>
            </div>

            {/* Position Mix Line */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 pt-1">
              <span>
                Komposisi Posisi: <strong className="text-slate-700">GK {activeMetrics.positionCounts.GK}</strong> ·{' '}
                <strong className="text-slate-700">ANC {activeMetrics.positionCounts.ANC}</strong> ·{' '}
                <strong className="text-slate-700">FLK {activeMetrics.positionCounts.FLK}</strong> ·{' '}
                <strong className="text-slate-700">PIV {activeMetrics.positionCounts.PIV}</strong>
              </span>
              <span className="font-mono tabular-nums">
                Total Laga Tercatat: <strong className="text-slate-700">{activeMetrics.totalMatches}</strong>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
