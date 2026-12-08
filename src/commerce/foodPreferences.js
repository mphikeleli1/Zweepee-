const MAX_AGE = 17;

function uniquePreferences(values) {
  return [...new Set(values.map((v) => String(v || '').trim().toLowerCase()).filter(Boolean))];
}

/** Extract explicit food preferences for storage in the customer's KV-backed profile. */
export function extractFoodPreferences(message, existing = {}) {
  const text = String(message || '').toLowerCase();
  const next = { ...(existing && typeof existing === 'object' ? existing : {}) };
  let changed = false;

  const ageMatch = text.match(/\b(\d{1,2})[- ](?:year|yr)[- ]old\b|\b(?:my\s+)?(?:son|daughter|child|kid)\s+(?:is\s+)?(\d{1,2})\b/);
  const age = Number(ageMatch?.[1] || ageMatch?.[2]);
  if (Number.isInteger(age) && age > 0 && age <= MAX_AGE) {
    next.childAge = age;
    next.childFriendly = true;
    changed = true;
  }

  if (/\b(?:not spicy|no spice|mild|doesn.t like spicy|does not like spicy|can't handle spicy)\b/.test(text)) {
    next.preference = uniquePreferences([...String(next.preference || '').split(', '), 'mild']).join(', ');
    changed = true;
  } else if (/\bspicy\b/.test(text)) {
    next.preference = uniquePreferences([...String(next.preference || '').split(', '), 'spicy']).join(', ');
    changed = true;
  }

  for (const [value, pattern] of [
    ['quick', /\bquick|fast\b/],
    ['fancy', /\bfancy|upmarket|special occasion\b/],
    ['lekker', /\blekker|tasty|delicious\b/]
  ]) {
    if (pattern.test(text)) {
      next.preference = uniquePreferences([...String(next.preference || '').split(', '), value]).join(', ');
      changed = true;
    }
  }
  return changed ? next : null;
}
