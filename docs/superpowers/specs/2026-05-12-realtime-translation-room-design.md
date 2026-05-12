# Realtime Multilingual Translation Room — Design Spec

**Date:** 2026-05-12  
**Status:** Approved  

---

## Overview

A production-grade realtime multilingual group calling platform built as an open-source GitHub showcase. Users create or join rooms, select their listening language, speak naturally, and hear others translated in real time via OpenAI Realtime Translation API. Designed to handle large concurrent rooms with low latency and minimal OpenAI API cost via language-group broadcasting and VAD gating.

---

## Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16 (App Router), React 19, Tailwind CSS v4, mediasoup-client |
| Backend | Node.js, TypeScript, Express, Socket.IO, mediasoup |
| Translation | OpenAI Realtime Translation WebSocket API |
| State / Scaling | Redis (Upstash free tier or local redis-server) |
| Auth | JWT (short-lived room tokens) |
| Dev runtime | tsx (no Docker required) |
| Deployment | Frontend → Vercel, Backend → any VPS with UDP 10000–59999 open |

---

## Repository Structure

```
/                          # Next.js 16 frontend
  app/
    page.tsx               # Landing — create or join room
    room/[id]/
      page.tsx             # Room call UI (client component)
  components/
    RoomEntry.tsx          # Create/join form
    CallRoom.tsx           # Main call surface
    ParticipantTile.tsx    # Per-user audio waveform + language badge
    LanguageSelector.tsx   # Dropdown for output language
    ActiveSpeakerRing.tsx  # Animated glow for active speaker
  hooks/
    useMediasoup.ts        # WebRTC transport lifecycle
    useSocket.ts           # Socket.IO connection + events
    useAudioStream.ts      # Mic capture, VAD, PCM16 encoding
  lib/
    socket.ts              # Socket.IO client singleton

backend/
  src/
    index.ts               # Entry point — Express + Socket.IO + mediasoup init
    auth/
      jwt.ts               # issue/verify room tokens
    rooms/
      roomManager.ts       # Create/destroy rooms, participant state (Redis-backed)
    media/
      mediasoupManager.ts  # Worker/Router/WebRtcTransport/Producer/Consumer lifecycle
    translation/
      languageGroupManager.ts  # 1 TranslationWorker per (speaker, targetLang)
      translationWorker.ts     # OpenAI WS session: sendAudio, onTranslatedAudio
    workers/
      workerPool.ts        # Pool of TranslationWorkers, reconnect, backpressure
    redis/
      redisClient.ts       # ioredis client
      socketAdapter.ts     # @socket.io/redis-adapter setup
    sockets/
      handlers.ts          # All Socket.IO event bindings
    utils/
      audioConverter.ts    # Opus → PCM16 24kHz mono conversion
      vad.ts               # Voice activity detection gate
```

---

## Data Flow

```
1. User lands on /  →  enters name + language  →  creates or joins room
2. Server issues JWT room token  →  client stores in memory
3. Client connects Socket.IO with token  →  server validates JWT
4. Signaling: client ↔ server exchange mediasoup transport params (ICE, DTLS)
5. Client creates mediasoup-client SendTransport  →  produces audio track
6. Server receives RTP audio from producer
7. VAD gate: only active speakers proceed
8. For each active speaker:
     for each unique target language in room:
       TranslationWorker.sendAudio(pcm16)  →  OpenAI WS
       OpenAI returns session.output_audio.delta
       Worker buffers + re-encodes to Opus
       mediasoup plain transport injects translated audio as new Producer
       All consumers of that language receive translated track
9. On speaker silence: VAD closes translation stream, pauses worker
10. On disconnect: room cleans up, idle workers return to pool
```

---

## Translation Scaling Rule

```
active sessions = activeSpeakers × uniqueTargetLanguages
```

**Never** create one session per listener pair. A 50-person room with 5 languages and 1 active speaker = **5 sessions**, not 50.

---

## TranslationWorker Contract

```typescript
class TranslationWorker {
  constructor(targetLanguage: string)   // connects to OpenAI WS, sends session.update
  sendAudio(pcm16Base64: string): void  // appends to input buffer
  onTranslatedAudio(cb: (delta: string) => void): void  // streams output deltas
  close(): void                         // graceful teardown
  // internal: auto-reconnect on disconnect, exponential backoff
  // internal: backpressure — queue if WS not yet open
}
```

OpenAI requirements: PCM16, 24kHz, mono. The `audioConverter.ts` util handles Opus → PCM16 conversion server-side using `@discordjs/opus` (native binding) with ffmpeg fallback via `fluent-ffmpeg`. VAD uses WebRTC's built-in `RTCAudioSink` on the server-side mediasoup plain transport to detect energy above threshold before forwarding to OpenAI.

---

## Room State (Redis)

```
room:{id}:meta        HASH  { createdAt, hostId }
room:{id}:participants  SET  { userId, ... }
user:{id}:state       HASH  { name, language, socketId, muted }
```

TTL: 4 hours. Cleaned up on room empty or explicit close.

---

## Socket.IO Events

| Client → Server | Payload | Effect |
|---|---|---|
| `room:create` | `{ name, language }` | Create room, return `{ roomId, token }` |
| `room:join` | `{ roomId, name, language, token }` | Join room, emit `room:state` to all |
| `transport:create` | `{ direction }` | Create mediasoup transport, return params |
| `transport:connect` | `{ dtlsParameters }` | Connect transport |
| `producer:create` | `{ rtpParameters }` | Create server-side Producer |
| `consumer:resume` | `{ consumerId }` | Resume paused Consumer |
| `language:change` | `{ language }` | Update listener language preference |
| `room:leave` | — | Cleanup participant |

| Server → Client | Payload | Meaning |
|---|---|---|
| `room:state` | `{ participants[] }` | Full room participant list |
| `participant:joined` | `{ participant }` | New user joined |
| `participant:left` | `{ userId }` | User left |
| `consumer:new` | `{ consumerParams }` | New translated audio track ready |
| `speaker:active` | `{ userId }` | Active speaker changed |

---

## Frontend UI Design

**Design language:** Dark premium (Linear/Vercel aesthetic). No gradients for gradient's sake — purposeful motion.

**Landing page (`/`):**
- Full-viewport centered layout
- Large wordmark + tagline
- Two actions: "Create Room" (primary) + "Join with Code" (secondary)
- Language selector dropdown before entering
- Animated entrance

**Room page (`/room/[id]`):**
- Grid of `ParticipantTile` components — avatar, name, language badge, live audio waveform bar
- Active speaker: glowing ring animation
- Own tile: mute toggle, language selector
- Top bar: room code (click to copy), participant count, leave button
- Translation indicator: subtle "translating..." badge on active speaker tile
- Responsive: 1–4 col grid depending on participant count

**Color palette:** zinc-950 background, zinc-800 cards, violet-500 accent, white text.

---

## Auth

- On `room:create` or `room:join`, server issues a JWT signed with `JWT_SECRET`
- Token payload: `{ roomId, userId, iat, exp: +2h }`
- All subsequent socket events validated against token
- Token never sent to OpenAI or exposed in client URLs

---

## Environment Variables

**`backend/.env`**
```
PORT=3001
OPENAI_API_KEY=
JWT_SECRET=
REDIS_URL=redis://localhost:6379
MEDIASOUP_LISTEN_IP=0.0.0.0
MEDIASOUP_ANNOUNCED_IP=     # VPS public IP
TURN_SERVER_URL=
TURN_SERVER_USERNAME=
TURN_SERVER_PASSWORD=
```

**Frontend (`.env.local`)**
```
NEXT_PUBLIC_BACKEND_URL=http://localhost:3001
```

---

## Running Locally

```bash
# Terminal 1 — backend
cd backend && npm install && npx tsx src/index.ts

# Terminal 2 — frontend  
npm install && npm run dev
```

Redis required: `redis-server` locally or set `REDIS_URL` to Upstash free tier.

---

## Production Deployment

- Frontend → Vercel (set `NEXT_PUBLIC_BACKEND_URL` to VPS URL)
- Backend → VPS (Node.js 20+, open UDP 10000–59999 for mediasoup)
- Redis → Upstash or self-hosted

---

## Reliability

- TranslationWorker: exponential backoff reconnect to OpenAI WS
- Socket.IO: Redis adapter enables horizontal backend scaling
- mediasoup: multiple Workers (one per CPU core) via Worker pool
- Room state survives backend restart via Redis

---

## Out of Scope for v1

- Recording / transcription export
- Moderation / host controls
- Kubernetes manifests (documented as upgrade path)
- Mobile app (React Native)
- AI noise suppression
