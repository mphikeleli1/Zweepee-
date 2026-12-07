/**
 * Voice notes: download from Green API (allow-listed hosts only) and transcribe with Workers AI Whisper.
 * Returns plain text only. The text then goes through the exact same flow as a typed message.
 */
export const STT_MODELS = Object.freeze(['@cf/openai/whisper-large-v3-turbo']);
export const MAX_AUDIO_BYTES = 3 * 1024 * 1024;

export function isAllowedMediaUrl(url, env = {}) {
  let u;
  try { u = new URL(String(url)); } catch (_) { return false; }
  if (u.protocol !== 'https:') return false;
  const host = u.hostname.toLowerCase();
  if (host === 'green-api.com' || host.endsWith('.green-api.com')) return true;
  try { if (env.GREEN_API_URL && new URL(env.GREEN_API_URL).hostname.toLowerCase() === host) return true; } catch (_) {}
  return false;
}

export function bytesToBase64(bytes) {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

export async function transcribeVoiceNote(env, audio, fetchImpl = (...a) => fetch(...a)) {
  if (!env?.AI || typeof env.AI.run !== 'function') return { ok: false, reason: 'AI binding not configured' };
  if (!audio?.url || !isAllowedMediaUrl(audio.url, env)) return { ok: false, reason: 'audio link not from an allowed host' };
  let bytes;
  try {
    const res = await fetchImpl(audio.url);
    if (!res.ok) return { ok: false, reason: `download failed (HTTP ${res.status})` };
    const len = Number(res.headers?.get?.('content-length') || 0);
    if (len > MAX_AUDIO_BYTES) return { ok: false, reason: 'voice note too large' };
    bytes = new Uint8Array(await res.arrayBuffer());
  } catch (err) {
    return { ok: false, reason: `download error: ${String(err?.message || err).slice(0, 80)}` };
  }
  if (!bytes.length) return { ok: false, reason: 'empty audio' };
  if (bytes.length > MAX_AUDIO_BYTES) return { ok: false, reason: 'voice note too large' };

  const b64 = bytesToBase64(bytes);
  const errors = [];
  for (const model of STT_MODELS) {
    try {
      const out = await env.AI.run(model, { audio: b64, vad_filter: true });
      const text = String(out?.text ?? out?.response ?? '').replace(/\s+/g, ' ').trim();
      if (text.length < 2) { errors.push(`${model}: no speech detected`); continue; }
      return { ok: true, text: text.slice(0, 1000), model, bytes: bytes.length };
    } catch (err) {
      errors.push(`${model}: ${String(err?.message || err).slice(0, 100)}`);
    }
  }
  return { ok: false, reason: errors.join(' || ').slice(0, 300) };
}
