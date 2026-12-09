const encoder = new TextEncoder();

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * Atomic, cross-isolate fixed-window rate limit stored in D1.
 * Keys are hashed before persistence; raw IPs/tokens are never stored.
 */
export async function consumeApiRateLimit(db, request, route, { limit, windowMs, identity = '' }) {
  if (!db?.prepare) return { allowed: false, reason: 'DATABASE_UNAVAILABLE' };
  const ip = request?.headers?.get('CF-Connecting-IP') || 'unknown';
  const bucketKey = await sha256(`${route}:${ip}:${String(identity || '')}`);
  const now = Date.now();
  const row = await db.prepare(`INSERT INTO api_rate_limit_buckets
    (bucket_key, window_started_at, hit_count, expires_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(bucket_key) DO UPDATE SET
      hit_count = CASE WHEN api_rate_limit_buckets.window_started_at <= ? THEN 1 ELSE api_rate_limit_buckets.hit_count + 1 END,
      window_started_at = CASE WHEN api_rate_limit_buckets.window_started_at <= ? THEN excluded.window_started_at ELSE api_rate_limit_buckets.window_started_at END,
      expires_at = excluded.expires_at
    RETURNING hit_count`)
    .bind(bucketKey, now, now + windowMs * 2, now - windowMs, now - windowMs).first();
  const count = Number(row?.hit_count);
  return { allowed: Number.isFinite(count) && count <= limit, remaining: Math.max(0, limit - count), retryAfterSeconds: Math.ceil(windowMs / 1000) };
}