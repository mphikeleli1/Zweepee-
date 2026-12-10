/**
 * Back office ledger: the documents prepared through mrAI for one business owner.
 * Stored in USERS_KV under `ledger:<waId>`. Sequential numbers (QUO-0001, INV-0001). No AI, no guessing.
 * "Paid" is only ever set when the owner says so. We do not know about payments that happen outside the chat.
 */
import { fmt } from './quoteRuleBook.js';

const mem = new Map();
const keyOf = (waId) => `ledger:${String(waId || '').trim()}`;
const pad = (n) => String(n).padStart(4, '0');
const PREFIX = { QUOTE: 'QUO', INVOICE: 'INV' };
const emptyLedger = () => ({ seq: { QUOTE: 0, INVOICE: 0 }, docs: [] });

function requireLedgerOwner(waId) {
  const owner = String(waId || '').trim();
  if (!owner || owner.length > 128) throw new TypeError('A valid ledger owner is required.');
  return owner;
}

function normalizeLedger(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Array.isArray(value.docs)) {
    const error = new Error('Business ledger data is not in a recognised format.');
    error.code = 'LEDGER_DATA_CORRUPT';
    throw error;
  }
  const seq = { QUOTE: 0, INVOICE: 0 };
  for (const kind of Object.keys(seq)) {
    const supplied = Number(value.seq?.[kind]);
    seq[kind] = Number.isSafeInteger(supplied) && supplied >= 0 ? supplied : 0;
    const prefix = PREFIX[kind];
    for (const doc of value.docs) {
      const number = String(doc?.no || '');
      const suffix = number.startsWith(prefix + '-') ? number.slice(prefix.length + 1) : '';
      const digitsOnly = suffix.length > 0 && [...suffix].every(char => char >= '0' && char <= '9');
      if (digitsOnly) seq[kind] = Math.max(seq[kind], Number(suffix));
    }
  }
  return { ...value, seq, docs: value.docs };
}

export async function loadLedger(kv, waId) {
  const owner = requireLedgerOwner(waId);
  let raw = null;
  if (kv) {
    try { raw = await kv.get(keyOf(owner)); }
    catch (cause) {
      const error = new Error('Business ledger could not be read; existing records were not changed.');
      error.code = 'LEDGER_READ_FAILED';
      error.cause = cause;
      throw error;
    }
  } else {
    raw = mem.get(keyOf(owner)) ?? null;
  }
  if (raw == null) return emptyLedger();
  let parsed;
  try { parsed = typeof raw === 'string' ? JSON.parse(raw) : raw; }
  catch (cause) {
    const error = new Error('Business ledger data is unreadable; existing records were not changed.');
    error.code = 'LEDGER_DATA_CORRUPT';
    error.cause = cause;
    throw error;
  }
  return normalizeLedger(parsed);
}

export async function saveLedger(kv, waId, ledger) {
  const owner = requireLedgerOwner(waId);
  const safeLedger = normalizeLedger(ledger);
  safeLedger.docs = safeLedger.docs.slice(-500);
  const raw = JSON.stringify(safeLedger);
  if (kv) await kv.put(keyOf(owner), raw);
  else mem.set(keyOf(owner), raw);
}
export const nextNumber = (ledger, kind) => `${PREFIX[kind]}-${pad((ledger.seq[kind] || 0) + 1)}`;

export function addDoc(ledger, { kind, no, customer, total, date, business, text }) {
  ledger.seq[kind] = (ledger.seq[kind] || 0) + 1;
  ledger.docs.push({ no, kind, customer, total, date, business, text: text || '', paid: false });
  return ledger;
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const unpaid = (l) => l.docs.filter((d) => d.kind === 'INVOICE' && !d.paid);

export function owedText(l) {
  const u = unpaid(l);
  if (!u.length) return l.docs.some((d) => d.kind === 'INVOICE') ? '✅ Every invoice I prepared for you is marked as paid.' : 'You have no invoices with me yet. Say *make me an invoice* to start one.';
  const total = u.reduce((s, d) => s + d.total, 0);
  return [`💰 *Invoices still marked unpaid:*`, u.map((d) => `• ${d.no}  ${d.customer}  ${fmt(d.total)}  (${d.date})`).join('\n'), `*Total owed to you: ${fmt(total)}*`,
    'This only covers invoices made here. When a customer pays, say for example *INV-0001 paid* and I will tick it off. I cannot see your bank, so I only know what you tell me.'].join('\n\n');
}

export function listText(l, kind) {
  const d = l.docs.filter((x) => x.kind === kind);
  if (!d.length) return kind === 'QUOTE' ? 'No quotes yet. Say *make me a quote* to start one.' : 'No invoices yet. Say *make me an invoice* to start one.';
  return [`📒 *Your ${kind === 'QUOTE' ? 'quotes' : 'invoices'} (last ${Math.min(d.length, 15)}):*`, d.slice(-15).map((x) => `• ${x.no}  ${x.customer}  ${fmt(x.total)}  ${x.kind === 'INVOICE' ? (x.paid ? '✅ paid' : '⏳ unpaid') : ''}`.trimEnd()).join('\n')].join('\n\n');
}

export function customersText(l) {
  const by = new Map();
  for (const d of l.docs) { const k = norm(d.customer); const c = by.get(k) || { name: d.customer, n: 0, owed: 0 }; c.n += 1; if (d.kind === 'INVOICE' && !d.paid) c.owed += d.total; by.set(k, c); }
  if (!by.size) return 'No customers yet. They appear here once you make a quote or invoice.';
  return ['👥 *Your customers:*', [...by.values()].map((c) => `• ${c.name}  (${c.n} document${c.n === 1 ? '' : 's'})${c.owed ? `  owes ${fmt(c.owed)}` : ''}`).join('\n')].join('\n\n');
}

/** Mark paid by number ("INV-0003 paid", "invoice 3 paid") or by customer name ("Pika Mobile paid"). */
export function markPaid(l, text) {
  const t = String(text);
  const num = t.match(/\bINV\s*-?\s*0*(\d+)\b/i) || t.match(/\binvoice\s*(?:no\.?|number|#)?\s*0*(\d+)\b/i);
  if (num) {
    const no = `INV-${pad(parseInt(num[1], 10))}`;
    const d = l.docs.find((x) => x.no === no);
    if (!d) return { text: `I do not have ${no}. Say *who owes me* to see your invoices.` };
    if (d.paid) return { text: `${no} is already marked paid.` };
    d.paid = true; return { changed: true, text: `✅ ${no} (${d.customer}, ${fmt(d.total)}) marked as paid. Say *who owes me* to see what is left.` };
  }
  const cust = norm(t.replace(/\b(has|have|just|now|paid|me|their|his|her|invoice|marked|mark|as|is|the|they|pay|payment|received|got)\b/gi, ''));
  const open = unpaid(l).filter((d) => cust && (norm(d.customer).includes(cust) || cust.includes(norm(d.customer))));
  if (open.length === 1) { open[0].paid = true; return { changed: true, text: `✅ ${open[0].no} (${open[0].customer}, ${fmt(open[0].total)}) marked as paid.` }; }
  if (open.length > 1) return { text: `${open[0].customer} has ${open.length} unpaid invoices: ${open.map((d) => d.no).join(', ')}. Which one was paid? For example *${open[0].no} paid*.` };
  return { nomatch: true };
}

export const SEND_COMMAND = /^\s*send\s+(?:the\s+)?(?:(inv|quo)\s*-?\s*|(invoice|quote|quotation)\s*(?:no\.?|number|#)?\s*)0*(\d+)\s+to\s+(.+?)\s*$/i;
export function parseSend(text) {
  const m = String(text).match(SEND_COMMAND); if (!m) return null;
  const kind = /^(inv|invoice)/i.test(m[1] || m[2]) ? 'INVOICE' : 'QUOTE';
  return { kind, no: `${kind === 'INVOICE' ? 'INV' : 'QUO'}-${pad(parseInt(m[3], 10))}`, to: m[4] };
}
export function customerMessage(doc) { return `Message from ${doc.business} (sent on their behalf by mrAI):\n\n${doc.text}`; }

export const LEDGER_COMMANDS = {
  owed: /\b(who owes me|who still owes|payments? owed|money owed|unpaid invoices?|outstanding invoices?|what am i owed|who hasn'?t paid|who has not paid)\b/i,
  paid: /^\s*(?:(?:invoice\s*)?(?:inv\s*-?\s*\d+|(?:no\.?\s*)?\d+)\s+(?:is\s+|was\s+|has been\s+)?paid|(?:mark|tick)\s+(?:invoice\s+)?(?:inv\s*-?\s*)?\d+\s+(?:as\s+)?paid|[a-z][\w\s'&.-]{1,40}\s+(?:has\s+)?(?:just\s+)?paid(?:\s+me)?|mark\s+[\w\s'&.-]{1,40}\s+(?:as\s+)?paid)\s*[.!]?\s*$/i,
  quotes: /^\s*(my|show( me)?( my)?|list( my)?)\s+quotes?\s*[.!]?\s*$/i,
  invoices: /^\s*(my|show( me)?( my)?|list( my)?)\s+invoices?\s*[.!]?\s*$/i,
  customers: /^\s*(my|show( me)?( my)?|list( my)?)\s+customers?\s*[.!]?\s*$/i
};
