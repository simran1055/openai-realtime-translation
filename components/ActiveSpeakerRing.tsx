'use client';

interface Props {
  active: boolean;
  children: React.ReactNode;
}

export default function ActiveSpeakerRing({ active, children }: Props) {
  return (
    <div className="relative">
      {active && (
        <span
          aria-hidden
          className="absolute -inset-1 rounded-2xl"
          style={{
            animation: 'speakerPulse 1.5s ease-in-out infinite',
            boxShadow:
              '0 0 0 2px var(--color-accent), 0 0 12px 4px var(--color-accent-glow)',
          }}
        />
      )}
      {children}
    </div>
  );
}
