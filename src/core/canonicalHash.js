const normalize = (value) => Array.isArray(value) ? value.map(normalize) :
  value && typeof value === "object" ? Object.fromEntries(Object.keys(value).sort().map((key) => [key,normalize(value[key])])) : value;

export async function hashActionPayload(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(normalize(payload)));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2,"0")).join("");
}
