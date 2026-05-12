# Realtime Translation Room

> Speak in any language. Be heard in every language.

A production-grade open-source demo built on the [OpenAI Realtime Translation API](https://platform.openai.com/docs/guides/realtime-translation). Users join rooms, choose their listening language, and hear everyone else translated in real time — sub-second latency.

## Features

- **Create or join rooms** via a shareable room code
- **12 languages** — English, Spanish, French, German, Chinese, Japanese, Arabic, Hindi, Portuguese, Russian, Korean, Italian
- **Language-group broadcasting** — 1 translation session per active speaker x target language, not per listener
- **VAD-gated translation** — silent users cost zero OpenAI API calls
- **Auto-reconnect** — translation workers reconnect automatically on OpenAI WebSocket drops
- **Redis-backed Socket.IO** — horizontally scalable via `@socket.io/redis-adapter`
- **Dark premium UI** — responsive, works on desktop and mobile

## Architecture

```
Browser (Next.js 16)
  |
  |  Socket.IO over WebSocket
  |  +- Signaling: room:create / room:join / language:change / mute:toggle
  |  +- audio:send  -->  PCM16 24 kHz base64 (mic -> server)
  |  +- audio:receive <-- translated PCM16 (server -> listener)
  |
Node.js Backend (Express + Socket.IO)
  |
  +- RoomManager        in-memory participant state
  +- JWT auth           short-lived room tokens
  +- Redis adapter      horizontal Socket.IO scaling
  |
  +- LanguageGroupManager
       1 TranslationWorker per (speakerId x targetLanguage)
       VAD gate -- skips silent frames
       Auto-reconnect with exponential backoff
         |
         +- wss://api.openai.com/v1/realtime/translations
```

**Scaling formula:** `translation sessions = active speakers x unique target languages`
A 100-person room with 1 active speaker and 5 languages = **5 sessions**, not 100.

## Quick Start

### Prerequisites

- Node.js 20+
- Redis — [Upstash](https://upstash.com) free tier or `redis-server` locally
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
# Edit .env: set OPENAI_API_KEY, JWT_SECRET, REDIS_URL
npm install
npm run start
# -> [server] listening on :3001
```

### 3. Frontend

```bash
# from project root
cp .env.local.example .env.local
# Edit .env.local if backend is not on localhost:3001
npm install
npm run dev
# -> http://localhost:3000
```

Open two browser tabs at [http://localhost:3000](http://localhost:3000), create a room in one, join with the code in the other, and speak.

## Tests

```bash
cd backend && npm test
# 11 unit tests -- JWT auth + room manager
```

## Environment Variables

### Backend (`backend/.env`)

| Variable | Description |
|---|---|
| `PORT` | Server port (default `3001`) |
| `OPENAI_API_KEY` | Your OpenAI API key |
| `JWT_SECRET` | Long random secret for signing room tokens |
| `REDIS_URL` | Redis connection string (e.g. `redis://localhost:6379`) |
| `FRONTEND_URL` | CORS allowed origin (e.g. `http://localhost:3000`) |

### Frontend (`.env.local`)

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_BACKEND_URL` | Backend URL (default `http://localhost:3001`) |

## Production Deployment

**Frontend -> Vercel**

```bash
vercel --prod
# Set NEXT_PUBLIC_BACKEND_URL env var in Vercel dashboard
```

**Backend -> VPS**

```bash
# Install Node 20 and Redis, then:
npm install -g pm2
cd backend && npm install
pm2 start --name translation-backend "npm run start"
```

Open firewall port `3001` (TCP) for WebSocket connections.

## Scaling Path

This demo runs on a single Node.js process. To scale further:

1. **Multiple backend pods** — the Redis Socket.IO adapter shares room state automatically across pods
2. **Add mediasoup SFU** — replace Socket.IO audio with WebRTC for lower latency and better codec efficiency at large room sizes
3. **Kubernetes + HPA** — horizontal pod autoscaling based on CPU/connection count

## Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 16, React 19, Tailwind CSS v4 |
| Signaling + Audio | Socket.IO 4, Web Audio API, AudioWorklet |
| Backend | Node.js 20, Express 5, TypeScript |
| Translation | OpenAI Realtime Translation WS API |
| Scaling | Redis, `@socket.io/redis-adapter` |
| Auth | JWT (short-lived room tokens) |

## License

MIT
