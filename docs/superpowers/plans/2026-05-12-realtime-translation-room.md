# Realtime Translation Room — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a production-grade realtime multilingual calling platform — users join rooms, select a language, speak, and hear each other translated in real time via OpenAI Realtime Translation API.

**Architecture:** Clients stream mic audio (PCM16 24 kHz mono) to the server via Socket.IO binary events. The server maintains exactly one `TranslationWorker` per active (speaker, targetLanguage) pair — never one per listener. VAD gates all OpenAI calls so silent users cost nothing. Translated audio streams back via Socket.IO and plays through the Web Audio API. A Redis-backed Socket.IO adapter enables horizontal scaling.

**Tech Stack:** Node.js 20+ · TypeScript · Express 5 · Socket.IO 4 · ioredis · `@socket.io/redis-adapter` · OpenAI Realtime Translation WS · Next.js 16 · React 19 · Tailwind CSS v4 · socket.io-client · Web Audio API · AudioWorklet

---

## File Map

### Backend — create everything under `backend/src/`

| File | Responsibility |
|---|---|
| `types/index.ts` | All shared TypeScript interfaces |
| `redis/redisClient.ts` | ioredis singleton |
| `auth/jwt.ts` | Issue + verify short-lived room tokens |
| `auth/jwt.test.ts` | Unit tests |
| `rooms/roomManager.ts` | In-memory room + participant CRUD |
| `rooms/roomManager.test.ts` | Unit tests |
| `translation/translationWorker.ts` | OpenAI WS wrapper — sendAudio, onTranslatedAudio, auto-reconnect |
| `translation/languageGroupManager.ts` | 1 worker per (speakerId, targetLang), VAD gate, idle pruning |
| `sockets/handlers.ts` | All Socket.IO event handlers |
| `index.ts` | Express + Socket.IO + Redis adapter boot |

### Frontend — modifications to existing project root

| File | Responsibility |
|---|---|
| `public/audio-processor.js` | AudioWorklet processor: Float32 → PCM16, 100 ms chunks |
| `app/globals.css` | Dark premium theme |
| `app/layout.tsx` | Root layout with Geist font |
| `app/page.tsx` | Landing page (server component) |
| `components/RoomEntry.tsx` | Create / join form (client component) |
| `components/LanguageSelector.tsx` | Language dropdown (12 languages) |
| `components/ActiveSpeakerRing.tsx` | Animated glow ring |
| `components/ParticipantTile.tsx` | Per-user card with avatar + waveform |
| `components/CallRoom.tsx` | Main call surface |
| `hooks/useRoom.ts` | Participants + active-speaker state |
| `hooks/useAudioStream.ts` | Mic capture → server + incoming audio playback |
| `app/room/[id]/page.tsx` | Room route |

---

## Task 1 — Backend scaffolding

**Files:**
- Modify: `backend/package.json`
- Create: `backend/tsconfig.json`
- Create: `backend/vitest.config.ts`
- Create: `backend/.env.example`
- Delete: `backend/index.ts` (old root-level file, replaced by `backend/src/index.ts`)
- Delete: `backend/translationWorker.ts` (replaced by `backend/src/translation/translationWorker.ts`)

- [ ] **Step 1: Install new backend dependencies**

```bash
cd backend && npm install @socket.io/redis-adapter ioredis
npm install --save-dev tsx typescript vitest @types/cors @types/jsonwebtoken @types/uuid @types/ws
```

Expected: `node_modules/@socket.io/redis-adapter` and `node_modules/ioredis` directories exist.

- [ ] **Step 2: Replace `backend/package.json`**

```json
{
  "name": "openai-realtime-translation-backend",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "start": "tsx src/index.ts",
    "dev": "tsx --watch src/index.ts",
    "test": "vitest run",
    "test:watch": "vitest",
    "type-check": "tsc --noEmit"
  },
  "dependencies": {
    "@socket.io/redis-adapter": "^8.3.0",
    "cors": "^2.8.6",
    "dotenv": "^17.4.2",
    "express": "^5.2.1",
    "ioredis": "^5.4.2",
    "jsonwebtoken": "^9.0.3",
    "socket.io": "^4.8.3",
    "uuid": "^14.0.0",
    "ws": "^8.20.0"
  },
  "devDependencies": {
    "@types/cors": "^2.8.17",
    "@types/express": "^5.0.6",
    "@types/jsonwebtoken": "^9.0.9",
    "@types/uuid": "^10.0.0",
    "@types/ws": "^8.5.14",
    "tsx": "^4.19.4",
    "typescript": "^5.8.3",
    "vitest": "^3.1.4"
  }
}
```

- [ ] **Step 3: Create `backend/tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "declaration": false
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules"]
}
```

- [ ] **Step 4: Create `backend/vitest.config.ts`**

```typescript
import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { environment: 'node' } });
```

- [ ] **Step 5: Create `backend/.env.example`**

```
PORT=3001
OPENAI_API_KEY=sk-...
JWT_SECRET=change-me-to-a-long-random-string
REDIS_URL=redis://localhost:6379
FRONTEND_URL=http://localhost:3000
```

- [ ] **Step 6: Create directory structure**

```bash
mkdir -p backend/src/types backend/src/redis backend/src/auth \
  backend/src/rooms backend/src/translation backend/src/sockets
```

- [ ] **Step 7: Remove old root-level backend files**

```bash
rm -f backend/index.ts backend/translationWorker.ts
```

- [ ] **Step 8: Copy `.env` to `backend/.env` if it doesn't exist there already, then verify**

```bash
ls backend/.env && echo "exists" || cp backend/.env.example backend/.env
```

- [ ] **Step 9: Commit**

```bash
cd backend && git add package.json tsconfig.json vitest.config.ts .env.example
git -C .. add backend/package.json backend/tsconfig.json backend/vitest.config.ts backend/.env.example
git -C .. commit -m "chore(backend): scaffold src layout, add mediasoup-free deps"
```

---

## Task 2 — Types + Redis client

**Files:**
- Create: `backend/src/types/index.ts`
- Create: `backend/src/redis/redisClient.ts`

- [ ] **Step 1: Create `backend/src/types/index.ts`**

```typescript
export interface Participant {
  userId: string;
  name: string;
  socketId: string;
  language: string;
  muted: boolean;
  joinedAt: number;
}

export interface Room {
  id: string;
  participants: Map<string, Participant>;
  createdAt: number;
}

export interface TokenPayload {
  roomId: string;
  userId: string;
  iat: number;
  exp: number;
}
```

- [ ] **Step 2: Create `backend/src/redis/redisClient.ts`**

```typescript
import { Redis } from 'ioredis';

let client: Redis | null = null;

export function getRedisClient(): Redis {
  if (!client) {
    client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => Math.min(times * 100, 3000),
      lazyConnect: true,
    });
    client.on('error', (err: Error) =>
      console.error('[Redis] error:', err.message)
    );
    client.on('connect', () => console.log('[Redis] connected'));
  }
  return client;
}
```

- [ ] **Step 3: Commit**

```bash
git -C .. add backend/src/types/index.ts backend/src/redis/redisClient.ts
git -C .. commit -m "feat(backend): add types and Redis client singleton"
```

---

## Task 3 — JWT auth (TDD)

**Files:**
- Create: `backend/src/auth/jwt.ts`
- Create: `backend/src/auth/jwt.test.ts`

- [ ] **Step 1: Write the failing tests first — create `backend/src/auth/jwt.test.ts`**

```typescript
import { describe, it, expect } from 'vitest';
import { issueToken, verifyToken } from './jwt.ts';

describe('issueToken', () => {
  it('returns a three-part JWT and a UUID userId', () => {
    const { token, userId } = issueToken('room-abc');
    expect(token.split('.')).toHaveLength(3);
    expect(userId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('embeds roomId in the payload', () => {
    const { token } = issueToken('room-xyz');
    expect(verifyToken(token)?.roomId).toBe('room-xyz');
  });
});

describe('verifyToken', () => {
  it('returns full payload for a valid token', () => {
    const { token, userId } = issueToken('room-1');
    const payload = verifyToken(token);
    expect(payload?.userId).toBe(userId);
    expect(payload?.roomId).toBe('room-1');
  });

  it('returns null for a tampered token', () => {
    const { token } = issueToken('room-1');
    expect(verifyToken(token.slice(0, -3) + 'xxx')).toBeNull();
  });

  it('returns null for garbage input', () => {
    expect(verifyToken('not.a.token')).toBeNull();
    expect(verifyToken('')).toBeNull();
  });
});
```

- [ ] **Step 2: Run tests — confirm they fail**

```bash
cd backend && npx vitest run src/auth/jwt.test.ts
```

Expected: `Cannot find module './jwt.ts'`

- [ ] **Step 3: Implement `backend/src/auth/jwt.ts`**

```typescript
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import type { TokenPayload } from '../types/index.ts';

function secret(): string {
  return process.env.JWT_SECRET ?? 'dev-insecure-secret-change-in-production';
}

export function issueToken(roomId: string): { token: string; userId: string } {
  const userId = uuidv4();
  const token = jwt.sign({ roomId, userId }, secret(), { expiresIn: '2h' });
  return { token, userId };
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    return jwt.verify(token, secret()) as TokenPayload;
  } catch {
    return null;
  }
}
```

- [ ] **Step 4: Run tests — confirm they pass**

```bash
cd backend && npx vitest run src/auth/jwt.test.ts
```

Expected: `5 passed`

- [ ] **Step 5: Commit**

```bash
git -C .. add backend/src/auth/jwt.ts backend/src/auth/jwt.test.ts
git -C .. commit -m "feat(backend): JWT issue/verify with tests"
```

---

## Task 4 — Room manager (TDD)

**Files:**
- Create: `backend/src/rooms/roomManager.ts`
- Create: `backend/src/rooms/roomManager.test.ts`

- [ ] **Step 1: Write failing tests — create `backend/src/rooms/roomManager.test.ts`**

```typescript
import { describe, it, expect } from 'vitest';
import {
  createRoom, roomExists, joinRoom, leaveRoom,
  getRoomParticipants, updateParticipant,
} from './roomManager.ts';

const mkParticipant = (override: Record<string, unknown> = {}) => ({
  userId: 'u1', name: 'Alice', socketId: 's1', language: 'en', muted: false,
  ...override,
});

describe('createRoom', () => {
  it('returns a unique UUID each time', () => {
    const a = createRoom();
    const b = createRoom();
    expect(a).not.toBe(b);
    expect(roomExists(a)).toBe(true);
  });
});

describe('joinRoom', () => {
  it('adds participant and returns it with joinedAt', () => {
    const id = createRoom();
    const p = joinRoom(id, mkParticipant());
    expect(p).not.toBeNull();
    expect(p!.joinedAt).toBeGreaterThan(0);
    expect(getRoomParticipants(id)).toHaveLength(1);
  });

  it('returns null for non-existent room', () => {
    expect(joinRoom('no-such-room', mkParticipant())).toBeNull();
  });
});

describe('leaveRoom', () => {
  it('removes participant', () => {
    const id = createRoom();
    joinRoom(id, mkParticipant({ userId: 'u1' }));
    joinRoom(id, mkParticipant({ userId: 'u2' }));
    leaveRoom(id, 'u1');
    expect(getRoomParticipants(id)).toHaveLength(1);
  });

  it('deletes room when last participant leaves', () => {
    const id = createRoom();
    joinRoom(id, mkParticipant());
    leaveRoom(id, 'u1');
    expect(roomExists(id)).toBe(false);
  });
});

describe('updateParticipant', () => {
  it('patches language and muted', () => {
    const id = createRoom();
    joinRoom(id, mkParticipant({ userId: 'u1', language: 'en' }));
    updateParticipant(id, 'u1', { language: 'es', muted: true });
    const [p] = getRoomParticipants(id);
    expect(p.language).toBe('es');
    expect(p.muted).toBe(true);
  });
});
```

- [ ] **Step 2: Run tests — confirm they fail**

```bash
cd backend && npx vitest run src/rooms/roomManager.test.ts
```

Expected: `Cannot find module './roomManager.ts'`

- [ ] **Step 3: Implement `backend/src/rooms/roomManager.ts`**

```typescript
import { v4 as uuidv4 } from 'uuid';
import type { Participant, Room } from '../types/index.ts';

const rooms = new Map<string, Room>();

export function createRoom(): string {
  const id = uuidv4();
  rooms.set(id, { id, participants: new Map(), createdAt: Date.now() });
  return id;
}

export function roomExists(roomId: string): boolean {
  return rooms.has(roomId);
}

export function joinRoom(
  roomId: string,
  data: Omit<Participant, 'joinedAt'>
): Participant | null {
  const room = rooms.get(roomId);
  if (!room) return null;
  const participant: Participant = { ...data, joinedAt: Date.now() };
  room.participants.set(data.userId, participant);
  return participant;
}

export function leaveRoom(roomId: string, userId: string): void {
  const room = rooms.get(roomId);
  if (!room) return;
  room.participants.delete(userId);
  if (room.participants.size === 0) rooms.delete(roomId);
}

export function getRoomParticipants(roomId: string): Participant[] {
  return Array.from(rooms.get(roomId)?.participants.values() ?? []);
}

export function updateParticipant(
  roomId: string,
  userId: string,
  updates: Partial<Pick<Participant, 'language' | 'muted' | 'socketId'>>
): void {
  const p = rooms.get(roomId)?.participants.get(userId);
  if (p) Object.assign(p, updates);
}
```

- [ ] **Step 4: Run tests — confirm they pass**

```bash
cd backend && npx vitest run src/rooms/roomManager.test.ts
```

Expected: `8 passed`

- [ ] **Step 5: Commit**

```bash
git -C .. add backend/src/rooms/roomManager.ts backend/src/rooms/roomManager.test.ts
git -C .. commit -m "feat(backend): in-memory room manager with tests"
```

---

## Task 5 — TranslationWorker

**Files:**
- Create: `backend/src/translation/translationWorker.ts`

- [ ] **Step 1: Create `backend/src/translation/translationWorker.ts`**

```typescript
import WebSocket from 'ws';

type AudioCallback = (base64PCM16: string) => void;

const MAX_PENDING = 50;
const BACKOFF_CAP_MS = 30_000;

export class TranslationWorker {
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private audioCallback: AudioCallback | null = null;
  private pending: string[] = [];

  constructor(private readonly targetLanguage: string) {
    this.connect();
  }

  private connect(): void {
    if (this.closed) return;

    this.ws = new WebSocket(
      'wss://api.openai.com/v1/realtime/translations?model=gpt-realtime-translate',
      { headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` } }
    );

    this.ws.once('open', () => {
      this.reconnectAttempts = 0;
      this.ws!.send(
        JSON.stringify({
          type: 'session.update',
          session: { audio: { output: { language: this.targetLanguage } } },
        })
      );
      for (const chunk of this.pending) this.sendNow(chunk);
      this.pending = [];
    });

    this.ws.on('message', (data) => {
      try {
        const event = JSON.parse(data.toString()) as {
          type: string;
          delta?: string;
        };
        if (event.type === 'session.output_audio.delta' && event.delta) {
          this.audioCallback?.(event.delta);
        }
      } catch { /* ignore malformed frames */ }
    });

    this.ws.on('close', () => {
      if (!this.closed) this.scheduleReconnect();
    });

    this.ws.on('error', (err) => {
      console.error(`[TranslationWorker:${this.targetLanguage}]`, err.message);
      this.ws?.terminate();
    });
  }

  private scheduleReconnect(): void {
    const delay = Math.min(500 * 2 ** this.reconnectAttempts, BACKOFF_CAP_MS);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
  }

  private sendNow(base64PCM16: string): void {
    this.ws?.send(
      JSON.stringify({
        type: 'session.input_audio_buffer.append',
        audio: base64PCM16,
      })
    );
  }

  sendAudio(base64PCM16: string): void {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.sendNow(base64PCM16);
    } else if (this.pending.length < MAX_PENDING) {
      this.pending.push(base64PCM16);
    }
  }

  onTranslatedAudio(callback: AudioCallback): void {
    this.audioCallback = callback;
  }

  close(): void {
    this.closed = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
  }
}
```

- [ ] **Step 2: Verify TypeScript compiles**

```bash
cd backend && npx tsc --noEmit
```

Expected: no errors

- [ ] **Step 3: Commit**

```bash
git -C .. add backend/src/translation/translationWorker.ts
git -C .. commit -m "feat(backend): TranslationWorker with auto-reconnect and backpressure"
```

---

## Task 6 — Language group manager

**Files:**
- Create: `backend/src/translation/languageGroupManager.ts`

- [ ] **Step 1: Create `backend/src/translation/languageGroupManager.ts`**

```typescript
import { TranslationWorker } from './translationWorker.ts';
import type { Participant } from '../types/index.ts';

// RMS energy threshold below which audio is considered silent.
// Prevents sending silent frames to OpenAI.
const RMS_THRESHOLD = 150;

interface WorkerEntry {
  worker: TranslationWorker;
  lastUsed: number;
}

const workerMap = new Map<string, WorkerEntry>();

function key(speakerId: string, targetLanguage: string): string {
  return `${speakerId}::${targetLanguage}`;
}

function isSilent(base64PCM16: string): boolean {
  const buf = Buffer.from(base64PCM16, 'base64');
  if (buf.length < 4) return true;
  const samples = new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength >> 1);
  let sum = 0;
  for (const s of samples) sum += s * s;
  return Math.sqrt(sum / samples.length) < RMS_THRESHOLD;
}

/**
 * Route one audio chunk from a speaker to all relevant TranslationWorkers.
 * Creates workers on demand; one per (speakerId, targetLanguage) pair.
 */
export function handleSpeakerAudio(
  speakerId: string,
  speakerLanguage: string,
  base64PCM16: string,
  roomParticipants: Participant[],
  onTranslated: (targetLanguage: string, base64PCM16: string) => void
): void {
  if (isSilent(base64PCM16)) return;

  const targetLanguages = new Set(
    roomParticipants
      .filter((p) => p.userId !== speakerId && !p.muted)
      .map((p) => p.language)
  );

  for (const targetLang of targetLanguages) {
    const k = key(speakerId, targetLang);
    if (!workerMap.has(k)) {
      const worker = new TranslationWorker(targetLang);
      worker.onTranslatedAudio((audio) => onTranslated(targetLang, audio));
      workerMap.set(k, { worker, lastUsed: Date.now() });
    }
    const entry = workerMap.get(k)!;
    entry.lastUsed = Date.now();
    entry.worker.sendAudio(base64PCM16);
  }
}

/** Close all workers belonging to a speaker (call on disconnect). */
export function cleanupSpeaker(speakerId: string): void {
  for (const [k, entry] of workerMap) {
    if (k.startsWith(`${speakerId}::`)) {
      entry.worker.close();
      workerMap.delete(k);
    }
  }
}

/** Close workers idle for more than `idleMs` ms (called on a 30 s interval). */
export function pruneIdleWorkers(idleMs = 30_000): void {
  const now = Date.now();
  for (const [k, entry] of workerMap) {
    if (now - entry.lastUsed > idleMs) {
      entry.worker.close();
      workerMap.delete(k);
    }
  }
}
```

- [ ] **Step 2: Commit**

```bash
git -C .. add backend/src/translation/languageGroupManager.ts
git -C .. commit -m "feat(backend): language group manager with VAD gate and idle pruning"
```

---

## Task 7 — Socket.IO handlers

**Files:**
- Create: `backend/src/sockets/handlers.ts`

- [ ] **Step 1: Create `backend/src/sockets/handlers.ts`**

```typescript
import type { Server, Socket } from 'socket.io';
import { issueToken, verifyToken } from '../auth/jwt.ts';
import {
  createRoom,
  roomExists,
  joinRoom,
  leaveRoom,
  getRoomParticipants,
  updateParticipant,
} from '../rooms/roomManager.ts';
import {
  handleSpeakerAudio,
  cleanupSpeaker,
} from '../translation/languageGroupManager.ts';

type CB<T> = (res: T) => void;

export function registerHandlers(io: Server, socket: Socket): void {
  // room:create — open to anyone; issues a token for the new room
  socket.on(
    'room:create',
    (
      _data: { name: string; language: string },
      cb: CB<{ roomId: string; token: string; userId: string }>
    ) => {
      const roomId = createRoom();
      const { token, userId } = issueToken(roomId);
      cb({ roomId, token, userId });
    }
  );

  // room:request_token — lets joiners get a token without creating a room
  socket.on(
    'room:request_token',
    (
      { roomId }: { roomId: string },
      cb: CB<{ token: string; userId: string } | { error: string }>
    ) => {
      if (!roomExists(roomId)) return cb({ error: 'room not found' });
      cb(issueToken(roomId));
    }
  );

  // room:join — attach to room after obtaining token
  socket.on(
    'room:join',
    (
      {
        roomId,
        name,
        language,
        token,
      }: { roomId: string; name: string; language: string; token: string },
      cb: CB<{ ok: boolean; error?: string; userId?: string }>
    ) => {
      const payload = verifyToken(token);
      if (!payload || payload.roomId !== roomId)
        return cb({ ok: false, error: 'invalid token' });
      if (!roomExists(roomId)) return cb({ ok: false, error: 'room not found' });

      const participant = joinRoom(roomId, {
        userId: payload.userId,
        name,
        socketId: socket.id,
        language,
        muted: false,
      });
      if (!participant) return cb({ ok: false, error: 'join failed' });

      socket.join(roomId);
      socket.data.userId = payload.userId;
      socket.data.roomId = roomId;

      io.to(roomId).emit('room:participants', getRoomParticipants(roomId));
      cb({ ok: true, userId: payload.userId });
    }
  );

  // audio:send — PCM16 base64 chunk from a speaking client
  socket.on('audio:send', ({ audio }: { audio: string }) => {
    const { userId, roomId } = socket.data as {
      userId?: string;
      roomId?: string;
    };
    if (!userId || !roomId) return;

    const participants = getRoomParticipants(roomId);
    const speaker = participants.find((p) => p.userId === userId);
    if (!speaker || speaker.muted) return;

    handleSpeakerAudio(
      userId,
      speaker.language,
      audio,
      participants,
      (targetLang, translatedAudio) => {
        const listeners = participants.filter(
          (p) => p.language === targetLang && p.userId !== userId
        );
        for (const listener of listeners) {
          io.to(listener.socketId).emit('audio:receive', {
            speakerId: userId,
            audio: translatedAudio,
          });
        }
      }
    );
  });

  socket.on('language:change', ({ language }: { language: string }) => {
    const { userId, roomId } = socket.data as {
      userId?: string;
      roomId?: string;
    };
    if (!userId || !roomId) return;
    updateParticipant(roomId, userId, { language });
    io.to(roomId).emit('room:participants', getRoomParticipants(roomId));
  });

  socket.on('mute:toggle', ({ muted }: { muted: boolean }) => {
    const { userId, roomId } = socket.data as {
      userId?: string;
      roomId?: string;
    };
    if (!userId || !roomId) return;
    updateParticipant(roomId, userId, { muted });
    io.to(roomId).emit('room:participants', getRoomParticipants(roomId));
  });

  socket.on('disconnect', () => {
    const { userId, roomId } = socket.data as {
      userId?: string;
      roomId?: string;
    };
    if (userId && roomId) {
      leaveRoom(roomId, userId);
      cleanupSpeaker(userId);
      io.to(roomId).emit('room:participants', getRoomParticipants(roomId));
    }
  });
}
```

- [ ] **Step 2: Commit**

```bash
git -C .. add backend/src/sockets/handlers.ts
git -C .. commit -m "feat(backend): Socket.IO event handlers"
```

---

## Task 8 — Backend entry point

**Files:**
- Create: `backend/src/index.ts`

- [ ] **Step 1: Create `backend/src/index.ts`**

```typescript
import 'dotenv/config';
import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import { createAdapter } from '@socket.io/redis-adapter';
import { getRedisClient } from './redis/redisClient.ts';
import { registerHandlers } from './sockets/handlers.ts';
import { pruneIdleWorkers } from './translation/languageGroupManager.ts';

const app = express();
app.use(cors({ origin: process.env.FRONTEND_URL ?? '*' }));
app.use(express.json());
app.get('/health', (_req, res) => res.json({ ok: true, ts: Date.now() }));

const httpServer = http.createServer(app);

const io = new Server(httpServer, {
  cors: { origin: process.env.FRONTEND_URL ?? '*' },
  maxHttpBufferSize: 1e7, // 10 MB — allows large audio chunks
});

async function boot(): Promise<void> {
  const pubClient = getRedisClient();
  const subClient = pubClient.duplicate();
  await Promise.all([pubClient.connect(), subClient.connect()]);
  io.adapter(createAdapter(pubClient, subClient));
  console.log('[socket.io] Redis adapter attached');

  io.on('connection', (socket) => {
    socket.data = { userId: null, roomId: null };
    registerHandlers(io, socket);
  });

  // Prune translation workers that have been idle for 30 s
  setInterval(() => pruneIdleWorkers(), 30_000);

  const PORT = process.env.PORT ?? 3001;
  httpServer.listen(PORT, () =>
    console.log(`[server] listening on :${PORT}`)
  );
}

boot().catch((err) => {
  console.error('[server] boot failed:', err);
  process.exit(1);
});
```

- [ ] **Step 2: Run type-check across entire backend**

```bash
cd backend && npx tsc --noEmit
```

Expected: no errors

- [ ] **Step 3: Run all backend tests**

```bash
cd backend && npx vitest run
```

Expected: `13 passed`

- [ ] **Step 4: Smoke-test the server (requires Redis running locally or Upstash URL in .env)**

```bash
cd backend && npm run start
```

Expected output includes:
```
[Redis] connected
[socket.io] Redis adapter attached
[server] listening on :3001
```

Hit Ctrl+C to stop.

- [ ] **Step 5: Commit**

```bash
git -C .. add backend/src/index.ts
git -C .. commit -m "feat(backend): server entry point — Express + Socket.IO + Redis adapter"
```

---

## Task 9 — Frontend dependencies

**Files:**
- Modify: `package.json` (root)
- Create: `.env.local.example`

> **IMPORTANT:** Before writing any Next.js code, read `node_modules/next/dist/docs/` for Next.js 16 specifics. The App Router conventions, `params` shape, and font APIs may differ from earlier versions.

- [ ] **Step 1: Install frontend deps**

```bash
npm install socket.io-client
```

Expected: `node_modules/socket.io-client` exists.

- [ ] **Step 2: Create `.env.local.example`**

```
NEXT_PUBLIC_BACKEND_URL=http://localhost:3001
```

- [ ] **Step 3: Copy to `.env.local`**

```bash
cp .env.local.example .env.local
```

- [ ] **Step 4: Commit**

```bash
git add package.json package-lock.json .env.local.example
git commit -m "chore(frontend): add socket.io-client, env template"
```

---

## Task 10 — Global CSS + layout

**Files:**
- Modify: `app/globals.css`
- Modify: `app/layout.tsx`

- [ ] **Step 1: Check Next.js 16 font API**

```bash
grep -r "next/font" node_modules/next/dist/docs/ 2>/dev/null | head -5
# If the docs directory doesn't contain font docs, check:
ls node_modules/next/dist/docs/
```

Verify `Geist` is still importable from `next/font/google` in Next.js 16. If the import path changed, use the correct path from the docs.

- [ ] **Step 2: Replace `app/globals.css`**

```css
@import "tailwindcss";

@theme {
  --color-bg: #09090b;
  --color-surface: #18181b;
  --color-elevated: #27272a;
  --color-border: #3f3f46;
  --color-text: #fafafa;
  --color-muted: #a1a1aa;
  --color-accent: #7c3aed;
  --color-accent-light: #8b5cf6;
  --color-accent-glow: rgba(124, 58, 237, 0.4);
  --color-success: #22c55e;
  --color-danger: #ef4444;
}

*, *::before, *::after { box-sizing: border-box; }

html, body {
  height: 100%;
  margin: 0;
  background: var(--color-bg);
  color: var(--color-text);
  -webkit-font-smoothing: antialiased;
}

::selection { background: var(--color-accent-glow); }

::-webkit-scrollbar { width: 6px; }
::-webkit-scrollbar-track { background: var(--color-surface); }
::-webkit-scrollbar-thumb { background: var(--color-border); border-radius: 3px; }

@keyframes speakerPulse {
  0%, 100% {
    box-shadow: 0 0 0 2px var(--color-accent), 0 0 12px 4px var(--color-accent-glow);
    opacity: 1;
  }
  50% {
    box-shadow: 0 0 0 3px var(--color-accent), 0 0 22px 8px var(--color-accent-glow);
    opacity: 0.75;
  }
}

@keyframes waveBar {
  from { transform: scaleY(0.4); }
  to   { transform: scaleY(1); }
}
```

- [ ] **Step 3: Replace `app/layout.tsx`**

```typescript
import type { Metadata } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import './globals.css';

const geistSans = Geist({ variable: '--font-geist-sans', subsets: ['latin'] });
const geistMono = Geist_Mono({ variable: '--font-geist-mono', subsets: ['latin'] });

export const metadata: Metadata = {
  title: 'Realtime Translation Room',
  description: 'Multilingual group calls powered by OpenAI Realtime Translation',
  openGraph: {
    title: 'Realtime Translation Room',
    description: 'Speak in any language, be heard in every language.',
    type: 'website',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`}>
      <body style={{ fontFamily: 'var(--font-geist-sans), system-ui, sans-serif' }}>
        {children}
      </body>
    </html>
  );
}
```

- [ ] **Step 4: Verify dev server starts**

```bash
npm run dev
```

Open `http://localhost:3000`. Expect: black background, no errors in terminal.

- [ ] **Step 5: Commit**

```bash
git add app/globals.css app/layout.tsx
git commit -m "feat(frontend): dark premium theme and root layout"
```

---

## Task 11 — AudioWorklet processor

**Files:**
- Create: `public/audio-processor.js`

- [ ] **Step 1: Create `public/audio-processor.js`**

```javascript
/**
 * AudioWorklet processor — runs in the audio thread.
 * Converts Float32 samples to Int16 PCM, batches 100 ms chunks (2400 samples
 * at 24 kHz), and posts each chunk's ArrayBuffer to the main thread.
 */
class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this._buf = [];
    this._chunkSize = 2400; // 100 ms @ 24 kHz
  }

  process(inputs) {
    const ch = inputs[0]?.[0];
    if (!ch) return true;

    for (let i = 0; i < ch.length; i++) this._buf.push(ch[i]);

    while (this._buf.length >= this._chunkSize) {
      const chunk = this._buf.splice(0, this._chunkSize);
      const pcm16 = new Int16Array(this._chunkSize);
      for (let i = 0; i < this._chunkSize; i++) {
        const s = Math.max(-1, Math.min(1, chunk[i]));
        pcm16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage({ type: 'chunk', buffer: pcm16.buffer }, [
        pcm16.buffer,
      ]);
    }
    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);
```

- [ ] **Step 2: Verify file is served**

```bash
npm run dev
# In a second terminal:
curl -I http://localhost:3000/audio-processor.js
```

Expected: `HTTP/1.1 200 OK` with `content-type: text/javascript`

- [ ] **Step 3: Commit**

```bash
git add public/audio-processor.js
git commit -m "feat(frontend): AudioWorklet PCM16 processor"
```

---

## Task 12 — Landing page

**Files:**
- Create: `components/LanguageSelector.tsx`
- Modify: `app/page.tsx`
- Create: `components/RoomEntry.tsx`

- [ ] **Step 1: Create `components/LanguageSelector.tsx`**

```typescript
'use client';

export const LANGUAGES = [
  { code: 'en', name: 'English',    flag: '🇺🇸' },
  { code: 'es', name: 'Spanish',    flag: '🇪🇸' },
  { code: 'fr', name: 'French',     flag: '🇫🇷' },
  { code: 'de', name: 'German',     flag: '🇩🇪' },
  { code: 'zh', name: 'Chinese',    flag: '🇨🇳' },
  { code: 'ja', name: 'Japanese',   flag: '🇯🇵' },
  { code: 'ar', name: 'Arabic',     flag: '🇸🇦' },
  { code: 'hi', name: 'Hindi',      flag: '🇮🇳' },
  { code: 'pt', name: 'Portuguese', flag: '🇧🇷' },
  { code: 'ru', name: 'Russian',    flag: '🇷🇺' },
  { code: 'ko', name: 'Korean',     flag: '🇰🇷' },
  { code: 'it', name: 'Italian',    flag: '🇮🇹' },
];

interface Props {
  value: string;
  onChange: (lang: string) => void;
  className?: string;
}

export default function LanguageSelector({ value, onChange, className = '' }: Props) {
  const selected = LANGUAGES.find((l) => l.code === value);
  return (
    <div className={`relative ${className}`}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full appearance-none px-3 py-2.5 pl-9 bg-[var(--color-surface)] border border-[var(--color-border)] rounded-lg text-sm focus:outline-none focus:border-[var(--color-accent)] focus:ring-1 focus:ring-[var(--color-accent)] transition-colors cursor-pointer"
      >
        {LANGUAGES.map((l) => (
          <option key={l.code} value={l.code}>
            {l.flag} {l.name}
          </option>
        ))}
      </select>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none">
        {selected?.flag}
      </span>
      <span className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-[var(--color-muted)] text-xs">
        ▾
      </span>
    </div>
  );
}
```

- [ ] **Step 2: Create `components/RoomEntry.tsx`**

```typescript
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
```

- [ ] **Step 3: Replace `app/page.tsx`**

```typescript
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
```

- [ ] **Step 4: Check dev server — landing page renders correctly**

```bash
npm run dev
```

Open `http://localhost:3000`. Expect: dark background, "Speak any language" headline, create/join tabs, name + language fields.

- [ ] **Step 5: Commit**

```bash
git add components/LanguageSelector.tsx components/RoomEntry.tsx app/page.tsx
git commit -m "feat(frontend): landing page with create/join form"
```

---

## Task 13 — useRoom hook

**Files:**
- Create: `hooks/useRoom.ts`

- [ ] **Step 1: Create `hooks/useRoom.ts`**

```typescript
'use client';

import { useState, useEffect, useCallback } from 'react';
import type { Socket } from 'socket.io-client';

export interface RoomParticipant {
  userId: string;
  name: string;
  language: string;
  muted: boolean;
  socketId: string;
  joinedAt: number;
}

export function useRoom(socket: Socket | null, roomId: string) {
  const [participants, setParticipants] = useState<RoomParticipant[]>([]);
  const [activeSpeakerId, setActiveSpeakerId] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);

  useEffect(() => {
    if (!socket) return;
    const handler = (list: RoomParticipant[]) => setParticipants(list);
    socket.on('room:participants', handler);
    return () => { socket.off('room:participants', handler); };
  }, [socket]);

  const joinRoom = useCallback(
    (name: string, language: string, token: string) => {
      if (!socket) return;
      socket.emit(
        'room:join',
        { roomId, name, language, token },
        (res: { ok: boolean; error?: string }) => {
          if (res.ok) setJoined(true);
          else console.error('[room:join]', res.error);
        }
      );
    },
    [socket, roomId]
  );

  const markSpeaking = useCallback((speakerId: string) => {
    setActiveSpeakerId(speakerId);
    // Clear the indicator after 1.5 s of silence
    setTimeout(() => setActiveSpeakerId((cur) => (cur === speakerId ? null : cur)), 1500);
  }, []);

  return { participants, activeSpeakerId, joined, joinRoom, markSpeaking };
}
```

- [ ] **Step 2: Commit**

```bash
git add hooks/useRoom.ts
git commit -m "feat(frontend): useRoom hook — participants + active speaker"
```

---

## Task 14 — useAudioStream hook

**Files:**
- Create: `hooks/useAudioStream.ts`

- [ ] **Step 1: Create `hooks/useAudioStream.ts`**

```typescript
'use client';

import { useRef, useState, useCallback, useEffect } from 'react';
import type { Socket } from 'socket.io-client';

const SAMPLE_RATE = 24_000;

/** Decode base64 PCM16 → Float32Array for Web Audio playback. */
function decodePCM16(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const pcm16 = new Int16Array(bytes.buffer);
  const f32 = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i++) f32[i] = pcm16[i] / 32768;
  return f32;
}

/** Encode ArrayBuffer → base64 string for Socket.IO transmission. */
function encodeBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function useAudioStream(
  socket: Socket | null,
  onIncomingAudio: (speakerId: string) => void
) {
  const audioCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const workletRef = useRef<AudioWorkletNode | null>(null);
  const nextPlayTimeRef = useRef<number>(0);
  const muteRef = useRef(false);

  const [muted, setMuted] = useState(false);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);

  // Keep muteRef in sync so the worklet message handler always sees latest value
  useEffect(() => { muteRef.current = muted; }, [muted]);

  // Listen for incoming translated audio
  useEffect(() => {
    if (!socket) return;
    const handler = ({ speakerId, audio }: { speakerId: string; audio: string }) => {
      const ctx = audioCtxRef.current;
      if (!ctx) return;
      if (ctx.state === 'suspended') ctx.resume();

      onIncomingAudio(speakerId);

      const f32 = decodePCM16(audio);
      const buf = ctx.createBuffer(1, f32.length, SAMPLE_RATE);
      buf.copyToChannel(f32, 0);

      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);

      // Schedule contiguously to avoid gaps between chunks
      const startAt = Math.max(ctx.currentTime + 0.04, nextPlayTimeRef.current);
      src.start(startAt);
      nextPlayTimeRef.current = startAt + buf.duration;
    };

    socket.on('audio:receive', handler);
    return () => { socket.off('audio:receive', handler); };
  }, [socket, onIncomingAudio]);

  const startMic = useCallback(async () => {
    if (typeof window === 'undefined') return;
    try {
      const ctx = new AudioContext({ sampleRate: SAMPLE_RATE });
      audioCtxRef.current = ctx;
      await ctx.audioWorklet.addModule('/audio-processor.js');

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          sampleRate: SAMPLE_RATE,
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      streamRef.current = stream;
      setHasPermission(true);

      const source = ctx.createMediaStreamSource(stream);
      const worklet = new AudioWorkletNode(ctx, 'audio-processor');
      workletRef.current = worklet;

      worklet.port.onmessage = ({
        data,
      }: MessageEvent<{ type: string; buffer: ArrayBuffer }>) => {
        if (data.type !== 'chunk' || muteRef.current || !socket) return;
        socket.emit('audio:send', { audio: encodeBase64(data.buffer) });
      };

      source.connect(worklet);
      // connect to destination keeps the worklet graph alive in some browsers
      worklet.connect(ctx.destination);
    } catch (err) {
      console.error('[mic]', err);
      setHasPermission(false);
    }
  }, [socket]);

  const stopMic = useCallback(() => {
    workletRef.current?.disconnect();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    audioCtxRef.current?.close();
    audioCtxRef.current = null;
  }, []);

  const toggleMute = useCallback(() => setMuted((m) => !m), []);

  return { startMic, stopMic, toggleMute, muted, hasPermission };
}
```

- [ ] **Step 2: Commit**

```bash
git add hooks/useAudioStream.ts
git commit -m "feat(frontend): useAudioStream — mic capture and translated audio playback"
```

---

## Task 15 — UI components

**Files:**
- Create: `components/ActiveSpeakerRing.tsx`
- Create: `components/ParticipantTile.tsx`

- [ ] **Step 1: Create `components/ActiveSpeakerRing.tsx`**

```typescript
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
```

- [ ] **Step 2: Create `components/ParticipantTile.tsx`**

```typescript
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
```

- [ ] **Step 3: Commit**

```bash
git add components/ActiveSpeakerRing.tsx components/ParticipantTile.tsx
git commit -m "feat(frontend): ActiveSpeakerRing and ParticipantTile components"
```

---

## Task 16 — CallRoom component

**Files:**
- Create: `components/CallRoom.tsx`

- [ ] **Step 1: Create `components/CallRoom.tsx`**

```typescript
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

  // Bootstrap: connect socket → join room → start mic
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
```

- [ ] **Step 2: Commit**

```bash
git add components/CallRoom.tsx
git commit -m "feat(frontend): CallRoom — full call surface with controls"
```

---

## Task 17 — Room page

**Files:**
- Create: `app/room/[id]/page.tsx`

> **Note:** In Next.js 15+, dynamic route `params` may be a Promise. Check `node_modules/next/dist/docs/` for the exact shape of `params` in Next.js 16. If it is async, use `const { id } = await params` instead.

- [ ] **Step 1: Check params type in Next.js 16**

```bash
grep -r "params" node_modules/next/dist/docs/ 2>/dev/null | grep -i "promise\|async" | head -10
```

- [ ] **Step 2: Create `app/room/[id]/page.tsx`**

If `params` is synchronous (pre-15 style):
```typescript
import CallRoom from '@/components/CallRoom';

interface Props {
  params: { id: string };
}

export default function RoomPage({ params }: Props) {
  return <CallRoom roomId={params.id} />;
}
```

If `params` is a Promise (Next.js 15+ style — likely in Next.js 16):
```typescript
import CallRoom from '@/components/CallRoom';

interface Props {
  params: Promise<{ id: string }>;
}

export default async function RoomPage({ params }: Props) {
  const { id } = await params;
  return <CallRoom roomId={id} />;
}
```

- [ ] **Step 3: Run type-check**

```bash
npm run lint
```

Expected: no errors

- [ ] **Step 4: Full end-to-end smoke test**

Start both servers:
```bash
# Terminal 1
cd backend && npm run start

# Terminal 2 (project root)
npm run dev
```

Open two browser tabs at `http://localhost:3000`.

Tab 1: Enter name "Alice", select English → Create Room → lands on `/room/[id]`
Tab 2: Enter name "Bob", select Spanish → Join Room → paste same room ID → lands on same room

Verify: both participants appear in each other's tile grids.
Verify: speaking in Tab 1 shows the waveform animation on Alice's tile in Tab 2.
Verify (requires real `OPENAI_API_KEY`): translated audio plays in Tab 2.

- [ ] **Step 5: Commit**

```bash
git add app/room/
git commit -m "feat(frontend): room page route"
```

---

## Task 18 — README + env files

**Files:**
- Modify: `README.md`
- Modify: `backend/.gitignore` (or root `.gitignore`)

- [ ] **Step 1: Update root `.gitignore` — make sure .env files are ignored**

```bash
grep "\.env" .gitignore || echo ".env" >> .gitignore
grep "\.env.local" .gitignore || echo ".env.local" >> .gitignore
```

- [ ] **Step 2: Rewrite `README.md`**

````markdown
# 🌐 Realtime Translation Room

> Speak in any language. Be heard in every language.

A production-grade open-source demo for [OpenAI Realtime Translation](https://platform.openai.com/docs/guides/realtime-translation). Users join rooms, choose their listening language, and hear everyone else translated in real time — with near-zero latency.

![demo screenshot](docs/assets/screenshot.png)

## ✨ Features

- **Create or join rooms** via a shareable room code
- **12 languages** — English, Spanish, French, German, Chinese, Japanese, Arabic, Hindi, Portuguese, Russian, Korean, Italian
- **Language-group broadcasting** — 1 translation session per active speaker × target language (not per listener)
- **VAD-gated translation** — silent users cost zero OpenAI API calls
- **Auto-reconnect** — translation workers reconnect automatically on OpenAI WS drops
- **Horizontally scalable** — Redis-backed Socket.IO adapter

## 🏗 Architecture

```
Client browser (Next.js)
  │
  │  Socket.IO (WebSocket)
  │  ├─ signaling: room:create / room:join / language:change
  │  ├─ audio:send  →  PCM16 24 kHz base64 chunks (mic → server)
  │  └─ audio:receive ←  translated PCM16 (server → listeners)
  │
Backend (Node.js + Express + Socket.IO)
  │
  ├─ RoomManager      (in-memory participant state)
  ├─ JWT auth         (short-lived room tokens)
  │
  ├─ LanguageGroupManager
  │    One TranslationWorker per (speakerId × targetLanguage)
  │    VAD gate: skip silent frames
  │
  └─ TranslationWorker
       WebSocket → wss://api.openai.com/v1/realtime/translations
       Auto-reconnect with exponential backoff
```

## 🚀 Quick Start

### Prerequisites

- Node.js 20+
- Redis (local or [Upstash](https://upstash.com) free tier)
- OpenAI API key with Realtime Translation access

### 1. Clone

```bash
git clone https://github.com/simran1055/openai-realtime-translation.git
cd openai-realtime-translation
```

### 2. Backend

```bash
cd backend
cp .env.example .env
# Fill in OPENAI_API_KEY, JWT_SECRET, REDIS_URL
npm install
npm run start
```

### 3. Frontend

```bash
# from project root
cp .env.local.example .env.local
# Set NEXT_PUBLIC_BACKEND_URL if backend is not on localhost:3001
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## 🧪 Tests

```bash
cd backend && npm test
# 13 unit tests for JWT auth + room manager
```

## ⚙️ Environment Variables

### Backend (`backend/.env`)

| Variable | Description |
|---|---|
| `PORT` | Server port (default `3001`) |
| `OPENAI_API_KEY` | OpenAI API key |
| `JWT_SECRET` | Random secret for signing room tokens |
| `REDIS_URL` | Redis connection URL |
| `FRONTEND_URL` | Allowed CORS origin |

### Frontend (`.env.local`)

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_BACKEND_URL` | Backend URL (default `http://localhost:3001`) |

## 📡 Production Deployment

**Frontend → Vercel**
```bash
vercel --prod
# Set NEXT_PUBLIC_BACKEND_URL to your backend URL
```

**Backend → Any VPS (Ubuntu example)**
```bash
# Install Node 20 + Redis
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs redis-server
# Clone repo, install, start with PM2
npm install -g pm2
cd backend && npm install
pm2 start --name translation-backend "npm run start"
```

## 🔮 Scaling Path

This demo runs on a single Node process. To scale to thousands of users:

1. **Horizontal pod scaling** — the Redis Socket.IO adapter means multiple backend pods share room state automatically
2. **Add mediasoup SFU** — replace Socket.IO audio with WebRTC via mediasoup for lower latency at large room sizes
3. **Kubernetes** — `k8s/` manifests (future)

## 📄 License

MIT
````

- [ ] **Step 3: Commit README**

```bash
git add README.md .gitignore
git commit -m "docs: comprehensive README with architecture, quick start, deployment"
```

- [ ] **Step 4: Tag v0.1.0**

```bash
git tag v0.1.0
echo "Tagged v0.1.0"
```

---

## Self-Review Checklist (run before executing)

- [x] **Spec coverage:** JWT auth ✓ · Room manager ✓ · TranslationWorker with reconnect ✓ · Language group broadcasting ✓ · VAD gate ✓ · Idle worker pruning ✓ · Redis adapter ✓ · Dark premium UI ✓ · Landing page ✓ · Room page ✓ · Mute toggle ✓ · Language change ✓ · Active speaker indicator ✓ · Waveform animation ✓ · README ✓
- [x] **No placeholders** — all steps contain actual code or commands
- [x] **Type consistency** — `Participant` interface defined in Task 2, used consistently in Tasks 4, 6, 7, 8. `RoomParticipant` in frontend hook mirrors it. `handleSpeakerAudio` signature in Task 6 matches usage in Task 7.
- [x] **ESM compliance** — all backend imports use `.ts` extension for local imports (required for `module: NodeNext`)
- [x] **Next.js 16 caveat** — Tasks 10 and 17 both note to verify font API and params type against `node_modules/next/dist/docs/`
