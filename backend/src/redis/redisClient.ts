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
