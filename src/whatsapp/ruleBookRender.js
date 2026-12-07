/**
 * Honest renderer for rule-book matches.
 * Uses ONLY the declared facts (what the service is, where it goes, what it will
 * prepare/track, which connection is a declared gap, where approval is required).
 * It deliberately ignores `finalRenderText`, which contains specifics nobody supplied
 * (references, "pre-filled", "ready") and must not be shown as if they were real.
 */
const clean = (v) => (typeof v === 'string' ? v.trim() : '');

export function renderRuleBook(match) {
  const fv = match?.fourVerbs || {};
  const understand = clean(fv.understand);
  if (!understand) return null;

  const lines = [`🧭 *${understand}*`, ''];
  if (clean(fv.locate)) lines.push(`📍 *Where this goes:* ${clean(fv.locate)}`);
  if (clean(fv.prepare)) lines.push(`📄 *What I'll prepare:* ${clean(fv.prepare)}`);
  if (clean(fv.track)) lines.push(`🔎 *What I'll track:* ${clean(fv.track)}`);

  const gap = clean(match.fetcherOutputOrGap);
  const gapName = (gap.match(/^(.*?)\s*\(DECLARED_GAP/i) || [])[1];
  lines.push('', `ℹ️ *Not live yet:* ${clean(gapName) || 'the live connection for this service'} is not connected.`);

  if (match.sentinelPause === 'Y' && clean(match.sentinelPauseLocation)) {
    const loc = clean(match.sentinelPauseLocation).replace(/^mandatory sentinel pause:\s*/i, '');
    lines.push(`🛑 *Your approval:* I will stop and ask you ${/^before/i.test(loc) ? loc.charAt(0).toLowerCase() + loc.slice(1) : `at this point: ${loc}`}.`);
  }

  lines.push('', 'Nothing has been prepared, filed, sent or paid. This service is on the build list.');
  return lines.join('\n');
}
