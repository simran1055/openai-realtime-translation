import RoomEntry from '@/components/RoomEntry';

export default function HomePage() {
  return (
    <main className="min-h-screen flex items-center justify-center p-6">
      <div className="w-full max-w-md space-y-10">
        {/* Header */}
        <div className="text-center space-y-4">
          <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-wide text-[var(--color-accent)] bg-[var(--color-accent-glow)] border border-[var(--color-accent)]/30 px-3 py-1 rounded-full">
            <span className="w-1.5 h-1.5 bg-[var(--color-accent-light)] rounded-full animate-pulse" />
            OpenAI Realtime Translation
          </span>
          <h1 className="text-4xl font-bold tracking-tight leading-tight">
            Speak any language.
            <br />
            <span className="text-[var(--color-muted)]">
              Be heard in every language.
            </span>
          </h1>
          <p className="text-[var(--color-muted)] text-sm leading-relaxed max-w-sm mx-auto">
            Create a room, share the code, pick your language. Realtime AI
            translation handles everything else.
          </p>
        </div>

        {/* Card */}
        <div className="bg-[var(--color-surface)] border border-[var(--color-border)] rounded-2xl p-6 shadow-xl shadow-black/30">
          <RoomEntry />
        </div>

        {/* Footer */}
        <p className="text-center text-xs text-[var(--color-muted)]">
          Open source ·{' '}
          <a
            href="https://github.com/simran1055/openai-realtime-translation"
            className="underline underline-offset-2 hover:text-[var(--color-text)] transition-colors"
            target="_blank"
            rel="noopener noreferrer"
          >
            View on GitHub
          </a>
        </p>
      </div>
    </main>
  );
}
