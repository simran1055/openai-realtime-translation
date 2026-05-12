# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

---

## Project Goal

Build a production-grade realtime multilingual group calling platform. Users create or join rooms, select a listening language, speak in their own language, and hear others translated in real time. Target scale: thousands of concurrent users, hundreds of rooms, multi-region.

---

## Core Stack

**Frontend:** React Native, `react-native-webrtc`, `socket.io-client`

**Backend:** Node.js + TypeScript, Express, Socket.IO, mediasoup (SFU), OpenAI Realtime Translation API

**Infrastructure:** Redis, Docker, Kubernetes, horizontal autoscaling

---

## Architecture

```
Participants
      ↓
WebRTC SFU (mediasoup)
      ↓
Media Router
      ↓
Translation Workers (1 per active-speaker × target-language)
      ↓
OpenAI Realtime Translation WebSocket
      ↓
Translated Audio Tracks
      ↓
Broadcast by Language Group
```

---

## Folder Structure

```
backend/
  src/
    auth/          # JWT, signed room tokens
    rooms/         # room state, participant tracking
    sockets/       # Socket.IO event handlers
    translation/   # OpenAI WS sessions, language group management
    workers/       # TranslationWorker pool, reconnect, backpressure
    media/         # mediasoup router/transport/producer/consumer
    redis/         # pub/sub, Socket.IO adapter, room state sync
    utils/

frontend/
  src/
    screens/
    components/
    hooks/
    sockets/
    services/
    webrtc/        # getUserMedia, RTCPeerConnection, track management
```

---

## Commands

### Backend
```bash
cd backend
cp .env.example .env   # fill in secrets
npx tsx src/index.ts   # dev
```

Required `backend/.env`:
```
PORT=
OPENAI_API_KEY=
JWT_SECRET=
REDIS_URL=
MEDIASOUP_LISTEN_IP=
TURN_SERVER_URL=
TURN_SERVER_USERNAME=
TURN_SERVER_PASSWORD=
```

### Frontend (React Native)
```bash
cd frontend
npm install
npx expo start   # or npx react-native start
```

---

## Critical Architecture Rules

### SFU — Never Mesh P2P
All media goes through mediasoup. Direct participant-to-participant connections do not scale. The SFU handles: audio forwarding, selective subscriptions, simulcast, congestion control, packet loss recovery, active speaker detection.

### Translation Scaling — Per Language Group, Not Per User

**Correct:**
```
1 active speaker → 1 TranslationWorker per target language → broadcast to all listeners
```
- English speaker with Spanish + French + Hindi listeners = **3 translation sessions total**

**Wrong:** one session per listener pair. That scales as `O(participants²)`.

**Formula:** `translation sessions ≈ active speakers × target languages`

### VAD / Active Speaker Optimization
Only translate currently speaking participants. Implement VAD + active speaker tracking. Never send silent tracks to OpenAI. This is the primary cost and CPU control lever.

### Audio Pipeline
```
Client mic → WebRTC (Opus) → mediasoup → backend
backend → Opus decode → PCM16 24kHz mono → OpenAI WS
OpenAI WS → translated PCM16 → re-encode Opus → mediasoup → listeners
```

OpenAI requires PCM16, 24kHz mono. Do not send raw PCM between clients — use Opus compression end-to-end.

---

## TranslationWorker Contract

- One instance per (speaker, target-language) pair
- Connects to `wss://api.openai.com/v1/realtime/translations` on construction
- Sends `session.update` to configure output language immediately on open
- `sendAudio(pcm16Base64)` — pushes audio to OpenAI input buffer
- `onTranslatedAudio(cb)` — streams `session.output_audio.delta` back
- Must implement: auto-reconnect, disconnect recovery, buffering, backpressure, session cleanup
- Must implement: worker pooling and language-session caching (reuse existing session if language already active)

---

## Redis Usage

- Socket.IO horizontal scaling adapter (`@socket.io/redis-adapter`)
- Room state sync across nodes
- Participant presence and heartbeat
- Distributed pub/sub for translated audio broadcast
- Worker coordination across pods

---

## Security

- JWT auth on all socket connections
- Signed room tokens (short-lived, room-scoped)
- `OPENAI_API_KEY` never leaves backend `.env` — never exposed to clients
- Rate limiting on room creation and join
- DDOS protection, abuse prevention, room access validation
- TLS everywhere in production

---

## TURN/STUN

Required for NAT traversal (enterprise networks, mobile carriers). Use STUN for discovery, TURN relay as fallback. Recommended self-hosted: coturn.

---

## Room State

Each room tracks: participant list, language preferences per participant, mute/unmute state, active speaker state, reconnect recovery data. In-memory for MVP; Redis-backed for production.

---

## MVP Build Order

1. Room create/join (Socket.IO signaling)
2. 2-user call with direct WebRTC (no SFU)
3. Single translation language, translated audio playback
4. Add mediasoup SFU
5. Multi-participant + language groups
6. VAD + active speaker optimization
7. Redis scaling + Socket.IO adapter
8. Kubernetes + autoscaling

---

## Frontend Responsibilities

Joins/creates rooms, manages WebRTC lifecycle, captures mic, plays translated audio tracks, language selection, active speaker display, subtitle overlay, reconnect state handling.

## Backend Responsibilities

Auth, room management, mediasoup transport lifecycle, TranslationWorker management, OpenAI WebSocket sessions, translated track broadcast, disconnected session cleanup.

---

## Monitoring

Prometheus + Grafana. Track: translation latency, WebSocket failure rate, active speaker count, worker load, packet loss, OpenAI session reconnects.

---

## Future Features

Realtime subtitles/captions, meeting recording, AI summaries, voice cloning, speaker diarization, moderation tools, AI noise suppression, transcript exports.
