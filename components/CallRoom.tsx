'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { io, Socket } from 'socket.io-client';
import { useRoom } from '@/hooks/useRoom';
import { useAudioStream } from '@/hooks/useAudioStream';
import ParticipantTile from './ParticipantTile';
import LanguageSelector from './LanguageSelector';

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:3001';

interface Props {
  roomId: string;
}

export default function CallRoom({ roomId }: Props) {
  const router = useRouter();
  const socketRef = useRef<Socket | null>(null);
  const [socketReady, setSocketReady] = useState(false);
  const [selfId, setSelfId] = useState('');
  const [language, setLanguage] = useState('en');
  const [copied, setCopied] = useState(false);

  const { participants, activeSpeakerId, joined, joinRoom, markSpeaking } =
    useRoom(socketRef.current, roomId);

  const { startMic, stopMic, toggleMute, muted, hasPermission } =
    useAudioStream(socketRef.current, markSpeaking);

  useEffect(() => {
    const token = sessionStorage.getItem(`token:${roomId}`);
    const userId = sessionStorage.getItem(`userId:${roomId}`);
    const name = sessionStorage.getItem('name') ?? 'Anonymous';
    const lang = sessionStorage.getItem('language') ?? 'en';

    if (!token || !userId) {
      router.replace('/');
      return;
    }

    setSelfId(userId);
    setLanguage(lang);

    const socket = io(BACKEND_URL, {
      transports: ['websocket'],
      reconnection: true,
      reconnectionAttempts: 10,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketReady(true);
      socket.emit(
        'room:join',
        { roomId, name, language: lang, token },
        (res: { ok: boolean; error?: string }) => {
          if (!res.ok) { router.replace('/'); }
        }
      );
    });

    socket.on('disconnect', () => setSocketReady(false));

    startMic();

    return () => {
      stopMic();
      socket.disconnect();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  function handleLanguageChange(lang: string) {
    setLanguage(lang);
    sessionStorage.setItem('language', lang);
    socketRef.current?.emit('language:change', { language: lang });
  }

  function handleMuteToggle() {
    const next = !muted;
    toggleMute();
    socketRef.current?.emit('mute:toggle', { muted: next });
  }

  function copyCode() {
    navigator.clipboard.writeText(roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function leaveRoom() {
    router.push('/');
  }

  if (!socketReady) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-[var(--color-accent)] border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-[var(--color-muted)]">Connecting…</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top bar */}
      <header className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-border)] bg-[var(--color-surface)]/60 backdrop-blur-sm sticky top-0 z-10">
        <div className="flex items-center gap-3">
          <span className="w-2 h-2 bg-[var(--color-success)] rounded-full" />
          <span className="text-sm font-medium">
            {participants.length} participant{participants.length !== 1 ? 's' : ''}
          </span>
          <button
            onClick={copyCode}
            title="Copy invite code"
            className="hidden sm:block text-xs font-mono text-[var(--color-muted)] bg-[var(--color-elevated)] border border-[var(--color-border)] px-2 py-1 rounded-md hover:text-[var(--color-text)] transition-colors"
          >
            {copied ? '✓ Copied' : roomId.slice(0, 8) + '…'}
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={copyCode}
            className="sm:hidden text-xs text-[var(--color-accent)] px-2 py-1"
          >
            {copied ? 'Copied!' : 'Share'}
          </button>
          <button
            onClick={leaveRoom}
            className="text-xs text-[var(--color-danger)] hover:bg-[var(--color-danger)]/10 px-3 py-1.5 rounded-lg transition-colors font-medium"
          >
            Leave
          </button>
        </div>
      </header>

      {/* Participants */}
      <main className="flex-1 p-4 sm:p-6">
        {participants.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center gap-4 text-center py-20">
            <div className="w-16 h-16 rounded-full bg-[var(--color-elevated)] flex items-center justify-center text-3xl">
              🌐
            </div>
            <div>
              <p className="font-medium">Waiting for others…</p>
              <p className="text-sm text-[var(--color-muted)] mt-1">
                Share your room code to invite people
              </p>
            </div>
            <button
              onClick={copyCode}
              className="text-sm text-[var(--color-accent)] underline underline-offset-2"
            >
              {copied ? 'Copied!' : 'Copy room code'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 max-w-4xl mx-auto">
            {participants.map((p) => (
              <ParticipantTile
                key={p.userId}
                userId={p.userId}
                name={p.name}
                language={p.language}
                muted={p.muted}
                isActive={activeSpeakerId === p.userId}
                isSelf={p.userId === selfId}
              />
            ))}
          </div>
        )}

        {hasPermission === false && (
          <p className="mt-4 text-center text-sm text-[var(--color-danger)]">
            Microphone access denied. Please allow mic access and reload.
          </p>
        )}
      </main>

      {/* Controls */}
      <footer className="border-t border-[var(--color-border)] px-4 py-4 flex items-center justify-center gap-3 bg-[var(--color-surface)]/60 backdrop-blur-sm">
        <LanguageSelector
          value={language}
          onChange={handleLanguageChange}
          className="w-48"
        />
        <button
          onClick={handleMuteToggle}
          title={muted ? 'Unmute' : 'Mute'}
          className={`w-11 h-11 rounded-full flex items-center justify-center text-xl transition-colors flex-shrink-0 ${
            muted
              ? 'bg-[var(--color-danger)] text-white'
              : 'bg-[var(--color-elevated)] text-[var(--color-text)] hover:bg-[var(--color-border)]'
          }`}
        >
          {muted ? '🔇' : '🎤'}
        </button>
      </footer>
    </div>
  );
}
