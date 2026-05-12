'use client';

import { LANGUAGES } from './LanguageSelector';
import ActiveSpeakerRing from './ActiveSpeakerRing';

interface Props {
  userId: string;
  name: string;
  language: string;
  muted: boolean;
  isActive: boolean;
  isSelf: boolean;
}

function initials(name: string): string {
  return name
    .split(' ')
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || '?';
}

const AVATAR_COLORS = [
  '#7c3aed', '#2563eb', '#059669', '#d97706',
  '#dc2626', '#0891b2', '#9333ea', '#c2410c',
];

function avatarColor(userId: string): string {
  let h = 0;
  for (const c of userId) h = (h * 31 + c.charCodeAt(0)) | 0;
  return AVATAR_COLORS[Math.abs(h) % AVATAR_COLORS.length];
}

export default function ParticipantTile({
  userId,
  name,
  language,
  muted,
  isActive,
  isSelf,
}: Props) {
  const lang = LANGUAGES.find((l) => l.code === language);

  return (
    <ActiveSpeakerRing active={isActive}>
      <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-4 flex flex-col items-center gap-3 transition-colors duration-200 select-none">
        {/* Avatar */}
        <div
          className="w-14 h-14 rounded-full flex items-center justify-center text-white font-bold text-xl relative flex-shrink-0"
          style={{ background: avatarColor(userId) }}
        >
          {initials(name)}
          {muted && (
            <span className="absolute -bottom-1 -right-1 bg-[var(--color-danger)] text-white rounded-full w-5 h-5 flex items-center justify-center text-[10px]">
              ✕
            </span>
          )}
        </div>

        {/* Name + language */}
        <div className="text-center w-full">
          <p className="text-sm font-medium truncate">
            {name}
            {isSelf && (
              <span className="text-[var(--color-muted)] font-normal"> (you)</span>
            )}
          </p>
          <p className="text-xs text-[var(--color-muted)] mt-0.5">
            {lang?.flag} {lang?.name}
          </p>
        </div>

        {/* Live waveform when speaking */}
        {isActive && !muted && (
          <div
            className="flex gap-0.5 items-center"
            style={{ height: '16px' }}
            aria-label="speaking"
          >
            {[0, 1, 2, 3].map((i) => (
              <div
                key={i}
                className="w-1 bg-[var(--color-accent)] rounded-full origin-bottom"
                style={{
                  height: '100%',
                  animation: `waveBar 0.7s ease-in-out ${i * 0.12}s infinite alternate`,
                }}
              />
            ))}
          </div>
        )}
      </div>
    </ActiveSpeakerRing>
  );
}
