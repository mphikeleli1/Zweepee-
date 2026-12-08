/**
 * Back office: quotes and invoices (data on the generic flow engine).
 * Maths is done in whole cents, no AI. Nothing is invented: every figure comes from the user's own lines.
 * VAT (15%) is added ONLY if the user gives a VAT number. Everything is a DRAFT: nothing is sent to anyone.
 */
export const VAT_RATE_PERCENT = 15;

const toCents = (raw) => {
  let t = String(raw).replace(/[Rr]\s*/g, '').replace(/\s+/g, '');
  const kk = t.match(/^(\d+(?:[.,]\d+)?)[kK]$/); if (kk) return Math.round(parseFloat(kk[1].replace(',', '.')) * 1000 * 100);
  if (/,\d{1,2}$/.test(t) && !t.includes('.')) t = t.replace(',', '.'); else t = t.replace(/,/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(parseFloat(t) * 100);
};
export const fmt = (cents) => {
  const neg = cents < 0; const c = Math.abs(cents);
  const rands = String(Math.floor(c / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${neg ? '-' : ''}R${rands}.${String(c % 100).padStart(2, '0')}`;
};
export const fmtQty = (q) => (Number.isInteger(q) ? String(q) : String(q));
const tidyDesc = (d) => { const t = d.replace(/^[\s\-–•*\d.)]+(?=[A-Za-z])/, '').replace(/[\s\-–:,@]+$/, '').trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; };

/** Parse one line: "Tiles 20 x R150", "Labour 2 x 450", "Call-out fee R350", "Paint, 5, 120". */
export function parseItemLine(line) {
  const r = parseItemLineRaw(line);
  // A description that still contains a price means several items ran together: refuse rather than guess.
  return r && !/\bR\s*\d|\d\s*(?:x|×|\*)\s*R?\s*\d/i.test(r.desc) ? r : null;
}

function parseItemLineRaw(line) {
  const l = line.trim();
  if (!l) return null;
  let m = l.match(/^(.*?)[\s,\-–:@]*?(\d+(?:[.,]\d+)?)\s*(?:x|×|\*|@|,\s)\s*R?\s*(\d[\d\s]*(?:,\d{3})*(?:[.,]\d{1,2})?k?)\s*(?:each|ea|per unit)?$/i);
  if (m && m[1].trim()) {
    const qty = parseFloat(m[2].replace(',', '.')); const unit = toCents(m[3]);
    if (qty > 0 && unit !== null) return { desc: tidyDesc(m[1]), qty, unit };
  }
  m = l.match(/^(.*?)[\s,\-–:@]*R\s*(\d[\d\s]*(?:,\d{3})*(?:[.,]\d{1,2})?k?)$/i) || l.match(/^(.*?)[\s,\-–:@]+(\d[\d\s]*(?:,\d{3})*(?:[.,]\d{1,2})?k?)$/);
  if (m && m[1].trim() && /[A-Za-z]/.test(m[1])) {
    const unit = toCents(m[2]);
    if (unit !== null) return { desc: tidyDesc(m[1]), qty: 1, unit };
  }
  return null;
}

/** One line may hold several items. Split on a separator only when EVERY part parses; otherwise keep it as one line. */
const SEPARATORS = [/\s*,\s*/, /\s+and\s+/i, /\s*&\s*/, /\s*\+\s*/, /\s+plus\s+/i, /\s+[-–]\s+/];
export function parseLineMulti(l) {
  const whole = parseItemLine(l);
  for (const sep of [...SEPARATORS, /\s*,\s*|\s+and\s+|\s*&\s*|\s*\+\s*|\s+plus\s+|\s+[-–]\s+/i]) {
    const parts = String(l).split(sep).map((x) => x.trim()).filter(Boolean);
    if (parts.length > 1 && parts.every((x) => parseItemLine(x))) return parts.map((x) => parseItemLine(x));
  }
  return whole ? [whole] : [];
}

/** Messy input with no separators at all ("pipe 5xR80 labour R600"): cut after each R-price. All segments must parse. */
export function scanByPrices(text) {
  const segs = String(text).match(/\S[^]*?(?:\b|(?<=[xX×*]))R\s*\d+(?:[ ,]\d{3})*(?:[.,]\d{1,2})?k?(?=\s|$|[,;.!?])/gi) || [];
  const items = segs.map((x) => parseItemLine(x.trim()));
  return items.length > 1 && items.every(Boolean) ? items : [];
}

export function parseItems(text) {
  const lines = String(text).split(/\n|;/).map((x) => x.trim()).filter(Boolean);
  const items = []; const bad = [];
  for (const ln of lines) { const got = parseLineMulti(ln); if (got.length) items.push(...got); else bad.push(ln); }
  return { items, bad };
}

export function totals(items, vatRegistered) {
  const sub = items.reduce((s, it) => s + Math.round(it.qty * it.unit), 0);
  const vat = vatRegistered ? Math.round((sub * VAT_RATE_PERCENT) / 100) : 0;
  return { sub, vat, total: sub + vat };
}

const SMALL = new Set(['and', 'of', 'the', 'for', 't/a']);
// Capitalises the first letter of each word. Never lower-cases anything the user typed (keeps "KFC", "McDonald's").
export const titleName = (s) => String(s || '').replace(/\s+/g, ' ').trim().split(' ').map((w, i) => (i > 0 && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1))).join(' ');
export const saDate = () => { const d = new Date(Date.now() + 2 * 3600 * 1000); return { iso: d.toISOString().slice(0, 10), ref: d.toISOString().slice(0, 16).replace(/[-:T]/g, '') }; };

export const ITEMS_PROMPT = 'List what you are charging for, one line each, like this:\nTiles 20 x R150\nLabour 2 x R450\nCall-out fee R350\n\n(item, quantity x price. No quantity means 1.)';

export const itemsValidate = (v) => {
  const { items, bad } = parseItems(v);
  if (!items.length || bad.length) {
    return `I could not read ${bad.length ? `this line: "${bad[0]}"` : 'any items'}. I will not guess prices.\n\nPlease send each item on its own line, for example:\nTiles 20 x R150\nCall-out fee R350`;
  }
  return null;
};
export const customerValidate = (v) => (/\bR\s*\d|\d\s*[x×*]\s*R?\d|\b(quote|quotation|invoice|estimate)\b/i.test(v) || v.trim().split(/\s+/).length > 6 ? 'That does not look like a customer name. Who is the customer? (for example *Mrs Zulu* or *Pika Mobile*) Say *cancel* to stop.' : null);
export const vatValidate = (v) => {
  if (/^(no|nope|n|not registered|not vat registered|none)[\s.!]*$/i.test(v)) return null;
  return /^\d{10}$/.test(v.replace(/\s+/g, '')) ? null : 'A VAT number has 10 digits. Send your VAT number, or say *no* if you are not VAT-registered.';
};

export function summarise(kind, a) {
  const { items } = parseItems(a.items);
  const vatNo = /^(no|nope|n|not registered|not vat registered|none)[\s.!]*$/i.test(a.vat) ? '' : a.vat.replace(/\s+/g, '');
  return { kind, customer: titleName(a.customer), business: titleName(a.business), total: totals(items, !!vatNo).total, date: saDate().iso };
}

const build = (kind) => (a, rb, ctx = {}) => {
  const { items } = parseItems(a.items);
  const vatNo = /^(no|nope|n|not registered|not vat registered|none)[\s.!]*$/i.test(a.vat) ? '' : a.vat.replace(/\s+/g, '');
  const t = totals(items, !!vatNo);
  const d = saDate();
  const doc = kind === 'INVOICE' ? 'INVOICE' : 'QUOTATION';
  const lines = items.map((it, i) => `${i + 1}. ${it.desc}: ${fmtQty(it.qty)} x ${fmt(it.unit)} = ${fmt(Math.round(it.qty * it.unit))}`);
  const out = [
    `📄 *${doc} (DRAFT, not sent)*`,
    `*From:* ${titleName(a.business)}${vatNo ? `  (VAT no. ${vatNo})` : ''}`,
    `*To:* ${titleName(a.customer)}`,
    `*Date:* ${d.iso}   *Ref:* ${(ctx.numbers && ctx.numbers[kind]) || `${kind === 'INVOICE' ? 'INV' : 'QUO'}-${d.ref}`}`,
    '',
    lines.join('\n'),
    '',
    vatNo ? `Subtotal (excl. VAT): ${fmt(t.sub)}\nVAT ${VAT_RATE_PERCENT}%: ${fmt(t.vat)}\n*Total: ${fmt(t.total)}*` : `*Total: ${fmt(t.total)}*  (no VAT charged)`
  ];
  if (a.extra) out.push('', `*Notes / payment details:* ${a.extra}`);
  out.push('', '✅ I only used the lines and numbers you gave me, and the maths was done by calculator, not guessed.');
  if (vatNo) out.push('Your prices were treated as *excluding* VAT. If they already include VAT, tell me and I will redo it.');
  out.push('I have *not* sent this to anyone. Copy it to send, or tell me if something needs changing.');
  return out.join('\n');
};

const common = (kind) => [
  { key: 'business', prompt: 'What is your business name (as it should appear on the document)?', minLength: 2, maxLength: 80 },
  { key: 'vat', prompt: 'Are you VAT-registered? Send your 10-digit VAT number, or say *no*.', minLength: 2, maxLength: 20, validate: vatValidate },
  { key: 'customer', prompt: `Who is the ${kind === 'INVOICE' ? 'invoice' : 'quote'} for? (customer name)`, minLength: 2, maxLength: 80, validate: customerValidate },
  { key: 'items', prompt: ITEMS_PROMPT, minLength: 3, maxLength: 1200, raw: true, validate: itemsValidate },
  { key: 'extra', prompt: kind === 'INVOICE' ? 'Banking or payment details to show on the invoice? Or a due date or note. Only what you type is shown.' : 'Any note to add, for example how long the quote is valid, or deposit terms? Only what you type is shown.', optional: true, minLength: 2, maxLength: 300 }
];

export const QUOTE = {
  id: 'QUOTE',
  intro: (name) => `🧾 *Let's do it, ${name}.* I'll ask a few short questions and prepare a clean draft with the maths done properly.`,
  clarifyQuestion: 'Is this a *quote* (before the work) or an *invoice* (asking to be paid)?',
  fallbackProblem: 'QUOTE',
  problems: [
    { id: 'INVOICE', match: /invoice/, questions: common('INVOICE'), finish: build('INVOICE') },
    { id: 'QUOTE', match: /quot(e|ation)|estimate/, questions: common('QUOTE'), finish: build('QUOTE') }
  ]
};

const NOT_A_NAME = /^(my|the|a|an|our|his|her|their|this|that|customer|client|him|her|them|someone|somebody)\b/i;
/**
 * Reads what the person already put in their first message: item lines, "for <customer>", "valid N days".
 * Only what parses cleanly is used; everything else is asked. Nothing is guessed.
 */
const CMD_PHRASE = /^\s*(?:please\s+|pls\s+|can you\s+|could you\s+)?(?:send|make|create|do|draft|give|prepare|write)\s+(?:me\s+)?(?:a\s+|an\s+|the\s+)?(?:quote|quotation|invoice|estimate)\b\s*/i;
const TITLE_START = /^(mr|mrs|ms|miss|dr|prof|mnr|mev|mme|ntate|bra|sis)\b/i;
export function fastLane(text) {
  const stripped = String(text || '').replace(/[,;]?\s*\bvalid(?:\s+for)?\s+\d{1,2}\s*days?\b\.?/gi, '');
  const lines = stripped.split(/\n|;/).map((x) => x.trim()).filter(Boolean);
  let items = []; const header = [];
  for (const ln of lines) {
    const lab = ln.match(/^(.*?)(?::|\s[-–]\s)\s*(.+)$/);
    if (lab && /\b(quote|quotation|invoice|estimate|for|to)\b/i.test(lab[1]) && !/\d/.test(lab[1])) { const got = parseLineMulti(lab[2]); if (got.length) { header.push(lab[1]); items.push(...got); continue; } }
    const got = parseLineMulti(ln);
    if (got.length) { items.push(...got); continue; }
    header.push(ln);
  }
  if (!items.length) {
    const body = stripped.replace(CMD_PHRASE, '');
    const scanned = scanByPrices(body);
    // Without a separator we cannot tell where a customer name ends, so only accept when the first item looks like an item.
    if (scanned.length && scanned[0].desc.split(/\s+/).length <= 4 && !TITLE_START.test(scanned[0].desc) && !/\b(for|to)\b/i.test(scanned[0].desc)) items = scanned;
  }
  // Items that contain sentence filler or are very long mean the message was a sentence, not a list: ask instead of guessing.
  if (items.some((it) => it.desc.split(/\s+/).length > 5 || FILLER_IN_ITEM.test(it.desc))) items = [];
  const prefill = {}; const found = [];
  if (items.length) {
    prefill.items = items.map((it) => `${it.desc} ${it.qty} x R${(it.unit / 100).toFixed(2)}`).join('\n');
    found.push(`${items.length} item${items.length === 1 ? '' : 's'}`);
  }
  const head = header.join(' ');
  const c = head.match(/\b(?:for|to)\s+([A-Za-z][\w'&. -]{1,40}?)(?=\s+(?:valid|due|by)\b|[,.!?]?\s*$)/i);
  if (c && !/\d/.test(c[1]) && !NOT_A_NAME.test(c[1].trim())) { prefill.customer = c[1].trim(); found.push(`customer ${titleName(prefill.customer)}`); }
  const v = String(text || '').match(/\bvalid(?:\s+for)?\s+(\d{1,2})\s*days?\b/i);
  if (v && parseInt(v[1], 10) >= 1 && parseInt(v[1], 10) <= 90) { prefill.valid = String(parseInt(v[1], 10)); found.push(`valid ${prefill.valid} days`); }
  return { prefill, found };
}

/** Normalises common typos and local-language words for MATCHING only ("qoute", "invioce", "i-quote", "kwotasie", "faktuur"). */
export function fixQuoteWords(text) {
  return String(text || '')
    .replace(/\bi-?(quote|qoute|invoice|invois[ey]?|invoyisi)\b/gi, '$1')
    .replace(/\b(qoute|quot|qute|quoute|kwotasie|kwotasi|kwota)s?\b/gi, 'quote')
    .replace(/\b(qoutation|quatation|quotasion)\b/gi, 'quotation')
    .replace(/\b(invioce|invoce|inovice|invoise|invoyisi|inv0ice|faktuur|faktura)s?\b/gi, 'invoice');
}
const FILLER_IN_ITEM = /\b(quote|quotation|invoice|estimate|please|pls|need|make|send|customer|client|ok|okay|so|its|it's|can|you|me|for|to)\b/i;
