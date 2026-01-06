import Redis from 'ioredis';

let redis = null;

export async function getRedis() {
  if (redis) return redis;

  const url = process.env.REDIS_URL || 'redis://redis:6379';
  redis = new Redis(url, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: true
  });

  await redis.connect().catch(() => {
    // ioredis will auto-connect on demand too; but we want a clear error early.
    throw new Error(`Failed to connect to Redis at ${url}`);
  });

  return redis;
}
