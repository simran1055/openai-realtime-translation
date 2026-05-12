'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import LanguageSelector from './LanguageSelector';
import { io } from 'socket.io-client';

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL ?? 'http://localhost:3001';

type Mode = 'create' | 'join';

export default function RoomEntry() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('create');
  const [name, setName] = useState('');
  const [language, setLanguage] = useState('en');
  const [roomCode, setRoomCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setError('Enter your name'); return; }
    if (mode === 'join' && !roomCode.trim()) { setError('Enter a room code'); return; }
    setLoading(true);
    setError('');

    try {
      const socket = io(BACKEND_URL, { transports: ['websocket'] });

      await new Promise<void>((resolve, reject) => {
        socket.once('connect', resolve);
        socket.once('connect_error', reject);
        setTimeout(() => reject(new Error('timeout')), 6000);
      });

      const store = (roomId: string, token: string, userId: string) => {
        sessionStorage.setItem(`token:${roomId}`, token);
        sessionStorage.setItem(`userId:${roomId}`, userId);
        sessionStorage.setItem('name', name.trim());
        sessionStorage.setItem('language', language);
        socket.disconnect();
        router.push(`/room/${roomId}`);
      };

      if (mode === 'create') {
        socket.emit(
          'room:create',
          { name: name.trim(), language },
          (res: { roomId: string; token: string; userId: string }) =>
            store(res.roomId, res.token, res.userId)
        );
      } else {
        socket.emit(
          'room:request_token',
          { roomId: roomCode.trim() },
          (res: { token?: string; userId?: string; error?: string }) => {
            if (res.error || !res.token || !res.userId) {
              setError(res.error ?? 'Room not found');
              socket.disconnect();
              setLoading(false);
              return;
            }
            store(roomCode.trim(), res.token, res.userId);
          }
        );
      }
    } catch {
      setError('Could not connect to server. Is the backend running?');
      setLoading(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Mode tabs */}
      <div className="flex gap-1 p-1 bg-[var(--color-surface)] rounded-lg border border-[var(--color-border)]">
        {(['create', 'join'] as Mode[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => { setMode(m); setError(''); }}
            className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
              mode === m
                ? 'bg-[var(--color-elevated)] text-[var(--color-text)]'
                : 'text-[var(--color-muted)] hover:text-[var(--color-text)]'
            }`}
          >
            {m === 'create' ? 'Create Room' : 'Join Room'}
          </button>
        ))}
      </div>

      {/* Name */}
      <div className="space-y-1.5">
        <label className="text-sm font-medium text-[var(--color-muted)]">
          Your name
        </label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Alice"
          maxLength={40}
          className="w-full px-3 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-sm placeholder:text-[var(--color-muted)] focus:outline-none focus:border-[var(--color-accent)] focus:ring-1 focus:ring-[var(--color-accent)] transition-colors"
        />
      </div>

      {/* Language */}
      <div className="space-y-1.5">
        <label className="text-sm font-medium text-[var(--color-muted)]">
          I want to hear in
        </label>
        <LanguageSelector value={language} onChange={setLanguage} />
      </div>

      {/* Room code (join mode only) */}
      {mode === 'join' && (
        <div className="space-y-1.5">
          <label className="text-sm font-medium text-[var(--color-muted)]">
            Room code
          </label>
          <input
            type="text"
            value={roomCode}
            onChange={(e) => setRoomCode(e.target.value)}
            placeholder="Paste room code here"
            className="w-full px-3 py-2.5 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-sm font-mono placeholder:text-[var(--color-muted)] focus:outline-none focus:border-[var(--color-accent)] focus:ring-1 focus:ring-[var(--color-accent)] transition-colors"
          />
        </div>
      )}

      {error && (
        <p className="text-[var(--color-danger)] text-sm">{error}</p>
      )}

      <button
        type="submit"
        disabled={loading}
        className="w-full py-2.5 bg-[var(--color-accent)] hover:bg-[var(--color-accent-light)] disabled:opacity-50 disabled:cursor-not-allowed text-white font-medium rounded-lg transition-colors text-sm"
      >
        {loading ? 'Connecting…' : mode === 'create' ? 'Create Room' : 'Join Room'}
      </button>
    </form>
  );
}
