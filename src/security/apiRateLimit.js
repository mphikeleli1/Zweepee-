const encoder = new TextEncoder();

async function sha256(value) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(String(value)));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
}

async function incrementBucket(db, bucketKey, now, windowMs) {
  const row = await db.prepare(`INSERT INTO api_rate_limit_buckets
    (bucket_key, window_started_at, hit_count, expires_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(bucket_key) DO UPDATE SET
      hit_count = CASE WHEN api_rate_limit_buckets.window_started_at <= ? THEN 1 ELSE api_rate_limit_buckets.hit_count + 1 END,
      window_started_at = CASE WHEN api_rate_limit_buckets.window_started_at <= ? THEN excluded.window_started_at ELSE api_rate_limit_buckets.window_started_at END,
      expires_at = excluded.expires_at
    RETURNING hit_count`)
    .bind(bucketKey, now, now + windowMs * 2, now - windowMs, now - windowMs).first();
  return Number(row?.hit_count);
}

/**
 * Atomic, cross-isolate fixed-window rate limits stored in D1.
 * IP and credential identities get independent hashed buckets. Raw values
 * are never persisted, and a distributed IP attack cannot evade token limits.
 */
export async function consumeApiRateLimit(db, request, route, { limit, windowMs, identity = '' }) {
  if (!db?.prepare) return { allowed: false, reason: 'DATABASE_UNAVAILABLE' };
  const ip = request?.headers?.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  const ipKey = await sha256(`${route}:ip:${ip}`);
  const ipCount = await incrementBucket(db, ipKey, now, windowMs);
  let identityCount = 0;
  if (identity) {
    const identityKey = await sha256(`${route}:identity:${identity}`);
    identityCount = await incrementBucket(db, identityKey, now, windowMs);
  }
  const count = Math.max(ipCount, identityCount);
  return { allowed: Number.isFinite(count) && count <= limit, remaining: Math.max(0, limit - count), retryAfterSeconds: Math.ceil(windowMs / 1000) };
}
