import React from 'react';
import { Instagram, MapPin, MessageCircle, Music2, Youtube } from 'lucide-react';
import type { ClubSettings } from '../types';

interface ClubFooterProps {
  clubSettings: ClubSettings;
  compact?: boolean;
}

function resolveSafeSocialHref(
  platform: 'instagram' | 'tiktok' | 'youtube' | 'whatsapp',
  raw: string
): string | null {
  const val = raw.trim();
  if (!val) return null;

  if (val.startsWith('https://') || val.startsWith('http://')) {
    return val;
  }
  // Reject any unsafe protocol such as javascript: or data:
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(val)) {
    return null;
  }

  const handle = val.replace(/^@+/, '');
  switch (platform) {
    case 'instagram':
      return `https://instagram.com/${encodeURIComponent(handle)}`;
    case 'tiktok':
      return `https://www.tiktok.com/@${encodeURIComponent(handle)}`;
    case 'youtube':
      return val.startsWith('@')
        ? `https://www.youtube.com/@${encodeURIComponent(handle)}`
        : `https://www.youtube.com/results?search_query=${encodeURIComponent(val)}`;
    case 'whatsapp': {
      const digits = val.replace(/[^0-9]/g, '');
      if (digits.length < 6) return null;
      const normalized = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
      return `https://wa.me/${normalized}`;
    }
  }
}

export const ClubFooter: React.FC<ClubFooterProps> = ({ clubSettings, compact = false }) => {
  const socials = [
    {
      key: 'instagram' as const,
      label: 'Instagram',
      value: clubSettings.instagram,
      href: resolveSafeSocialHref('instagram', clubSettings.instagram),
      icon: <Instagram className="w-4 h-4 shrink-0" />,
    },
    {
      key: 'tiktok' as const,
      label: 'TikTok',
      value: clubSettings.tiktok,
      href: resolveSafeSocialHref('tiktok', clubSettings.tiktok),
      icon: <Music2 className="w-4 h-4 shrink-0" />,
    },
    {
      key: 'youtube' as const,
      label: 'YouTube',
      value: clubSettings.youtube,
      href: resolveSafeSocialHref('youtube', clubSettings.youtube),
      icon: <Youtube className="w-4 h-4 shrink-0" />,
    },
    {
      key: 'whatsapp' as const,
      label: 'WhatsApp',
      value: clubSettings.whatsapp,
      href: resolveSafeSocialHref('whatsapp', clubSettings.whatsapp),
      icon: <MessageCircle className="w-4 h-4 shrink-0" />,
    },
  ].filter((item) => item.value.trim().length > 0);

  if (compact) {
    return (
      <footer className="pt-4 border-t border-slate-200 space-y-2.5 text-xs text-slate-500">
        <div className="font-semibold text-slate-700">
          {clubSettings.schoolName} · {clubSettings.teamName}
        </div>
        {clubSettings.schoolAddress && (
          <div className="flex items-start gap-1.5 text-slate-500">
            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <span>{clubSettings.schoolAddress}</span>
          </div>
        )}
        {socials.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-1">
            {socials.map((s) =>
              s.href ? (
                <a
                  key={s.key}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-slate-600 hover:text-emerald-700 font-medium transition-colors"
                >
                  {s.icon}
                  <span className="truncate max-w-[160px]">{s.value}</span>
                </a>
              ) : (
                <span key={s.key} className="inline-flex items-center gap-1.5 text-slate-600">
                  {s.icon}
                  <span>{s.value}</span>
                </span>
              )
            )}
          </div>
        )}
      </footer>
    );
  }

  return (
    <footer className="bg-white border-t border-slate-200 mt-auto">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <img
            src={clubSettings.logoUrl || '/src/assets/images/futsal_club_crest_1796372630246.jpg'}
            alt={`Logo ${clubSettings.teamName}`}
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-xl object-cover border border-slate-200 shrink-0"
          />
          <div className="min-w-0">
            <div className="font-display font-bold text-sm text-slate-900">
              {clubSettings.teamName} · {clubSettings.schoolName}
            </div>
            {clubSettings.schoolAddress && (
              <div className="flex items-start gap-1.5 text-xs text-slate-500 mt-0.5">
                <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                <span>{clubSettings.schoolAddress}</span>
              </div>
            )}
          </div>
        </div>

        {socials.length > 0 && (
          <div className="flex flex-wrap items-center gap-3">
            {socials.map((s) =>
              s.href ? (
                <a
                  key={s.key}
                  href={s.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-emerald-50 hover:border-emerald-200 text-xs font-medium text-slate-700 hover:text-emerald-800 inline-flex items-center gap-1.5 transition-colors"
                >
                  {s.icon}
                  <span>{s.value}</span>
                </a>
              ) : (
                <span
                  key={s.key}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5"
                >
                  {s.icon}
                  <span>{s.value}</span>
                </span>
              )
            )}
          </div>
        )}
      </div>
    </footer>
  );
};
