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
  // Fail fast on missing required secrets in non-test environments
  if (process.env.NODE_ENV !== 'test') {
    if (!process.env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY is required');
    if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is required');
  }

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