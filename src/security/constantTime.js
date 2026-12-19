export async function constantTimeSecretMatch(expected, supplied) {
  if (typeof expected !== 'string' || expected.length < 24 || typeof supplied !== 'string') return false;
  const a = new TextEncoder().encode(expected);
  const b = new TextEncoder().encode(supplied);
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
