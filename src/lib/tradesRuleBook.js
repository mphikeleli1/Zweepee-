/**
 * Professional Work OS, profession 5: Trades (plumber, electrician, builder, handyman).
 * Job quote on the generic flow engine. Every figure comes from the owner; maths is calculator-exact.
 * Owner-only notes contain no unverified legal or regulatory claims.
 */
import { parseItems, totals, fmt, fmtQty, titleName, saDate, itemsValidate, vatValidate, customerValidate, ITEMS_PROMPT } from './quoteRuleBook.js';
import { polishSentence } from './textPolish.js';

const tradeKind = (t) => (/plumb|geyser|drain|pipe|tap|toilet/i.test(t) ? 'PLUMBER' : /electric|wiring|\bdb board\b/i.test(t) ? 'ELECTRICIAN' : /build|brick|paint|tile|roof|handy|carpent/i.test(t) ? 'BUILDER' : 'OTHER');

const validTradeNames = {
  plumber: 'plumber', plumbing: 'plumber', electrician: 'electrician', electrical: 'electrician',
  builder: 'builder', building: 'builder', handyman: 'handyman', handyperson: 'handyman'
};
const tradeValidate = (t) => (validTradeNames[String(t || '').trim().toLowerCase()] || /^[A-Za-z][A-Za-z \/-]{2,29}$/.test(t) ? null : 'Please tell me your trade in a word or two, for example *plumber*, *electrician*, *builder* or *handyman*. Say *cancel* to stop.');

const validityDays = (value) => {
  const v = String(value || '').trim().toLowerCase().replace(/[.!]$/, '');
  const words = { 'one week': 7, 'a week': 7, 'two weeks': 14, 'a fortnight': 14, 'fortnight': 14 };
  if (words[v]) return words[v];
  const m = v.match(/^(\d{1,2})\s*(days?|d|weeks?|wks?|months?)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  const days = /^(week|weeks|wk|wks)$/.test(m[2] || '') ? n * 7 : /^(month|months)$/.test(m[2] || '') ? n * 30 : n;
  return Number.isInteger(days) && days >= 1 && days <= 90 ? days : null;
};
const validDays = (v) => (validityDays(v) ? null : 'Please tell me how long the quote should be valid: a number of days from 1 to 90, *one week*, *two weeks* or *fortnight*. I will not choose a period for you.');

const scopeValidate = (v) => {
  const t = String(v || '').trim().toLowerCase();
  if (/^(fix it|repair it|sort it out|same as discussed|as discussed|the job|plumbing|electrical|maintenance)$/i.test(t)) {
    return 'I need the actual work, not just “fix it”. What is wrong, and which fitting or part needs attention? For example: “the kitchen tap is dripping”.';
  }
  const taskSignal = /\\b(replac\\w*|repair\\w*|fix\\w*|install\\w*|fit\\w*|supply\\w*|service\\w*|clear\\w*|unblock\\w*|maintain\\w*|inspect\\w*|test\\w*|upgrade\\w*|rewir\\w*|paint\\w*|build\\w*|tile\\w*|roof\\w*|leak\\w*|burst\\w*|block\\w*|broken|faulty|renovat\\w*|remove\\w*|connect\\w*|disconnect\\w*|dripp?ing|clogg?ed|tripp?ing|not\\s+heating|no\\s+hot\\s+water|not\\s+working|keeps?\\s+tripping|reinforc\\w*|structural|concrete)\\b/i.test(t);
  const subject = /\\b(geyser|hot water cylinder|tap|toilet|pipe|drain|pump|fence|wall|ceiling|door|window|foundation|excavation|formwork|db\\s*board|distribution board|circuit|light|plug|gate|motor|roof|tile|bath|shower|sink|boiler|concrete)\\b/i.test(t);
  if (!taskSignal || !subject) {
    return 'Please tell me both what is wrong or what work is needed, and which item is involved. For example: “the geyser is not heating”, “the DB board keeps tripping” or “replace a leaking kitchen pipe”.';
  }
  return null;
};

const locationValidate = (v) => {
  const t = String(v || '').trim().toLowerCase();
  if (/^(here|there|my place|my house|home|same address|near me|around here|not sure|tbc)$/i.test(t) || !/[a-z]{2}/i.test(t)) {
    return 'I need a usable job location. Please give the suburb/town and, if available, the street or area — for example *71 Kelvin Road, Midrand*. A suburb alone is okay if you do not want to share the street address yet.';
  }
  return null;
};

const experienceFrom = (text) => /\b(boq|bill of quantities|material take.?off|take.?off|specification schedule|technical schedule|load schedule|compliance pack|bulk materials|labour breakdown|as.?built|professional engineer|quantity surveyor|site engineer|project engineer|civil engineer|electrical engineer|mechanical engineer)\b/i.test(String(text || '')) ? 'ADVANCED' : 'TRADE';

const finish = (a, rb, ctx = {}) => {
  const days = validityDays(a.valid);
  if (!days) return 'I cannot finish this quote yet because the validity period is missing or unclear. Please tell me how many days it should be valid.';
  const { items } = parseItems(a.items);
  const vatNo = /^(no|nope|n|not registered|not vat registered|none)[\s.!]*$/i.test(a.vat) ? '' : a.vat.replace(/\s+/g, '');
  const t = totals(items, !!vatNo);
  const d = saDate();
  const until = new Date(Date.parse(d.iso + 'T00:00:00Z') + days * 86400000).toISOString().slice(0, 10);
  const lines = items.map((it, i) => `${i + 1}. ${it.desc}: ${fmtQty(it.qty)} x ${fmt(it.unit)} = ${fmt(Math.round(it.qty * it.unit))}`);
  const doc = [
    '📄 *QUOTATION (DRAFT, not sent)*',
    `*From:* ${titleName(a.business)}${vatNo ? `  (VAT no. ${vatNo})` : ''}`,
    `*To:* ${titleName(a.customer)}`,
    `*Date:* ${d.iso}   *Ref:* ${(ctx.numbers && ctx.numbers.QUOTE) || `QUO-${d.ref}`}`,
    '',
    `*Work to be done:* ${polishSentence(a.job)}`,
    `*Job location:* ${polishSentence(a.location)}`,
    '',
    lines.join('\n'),
    '',
    vatNo ? `Subtotal (excl. VAT): ${fmt(t.sub)}\nVAT 15%: ${fmt(t.vat)}\n*Total: ${fmt(t.total)}*` : `*Total: ${fmt(t.total)}*  (no VAT charged)`,
    '',
    `*This quote is valid for ${days} day${days === 1 ? '' : 's'}, until ${until}.*`,
    ...(a.extra ? ['', `*Notes:* ${polishSentence(a.extra)}`] : [])
  ].join('\n');
  const owner = [
    '✅ The line items and prices above came from your answers. The totals were calculated exactly.',
    '⚠️ This draft does not determine whether the job needs a certificate, permit, inspection or other compliance step. Check the requirements that apply to this specific job before starting.',
    `I have *not* sent this to anyone. To send it, say *send ${(ctx.numbers && ctx.numbers.QUOTE) || 'QUO-0001'} to 082...* and I will ask for your approval first.`
  ].join('\n\n');
  return `${doc}\n\n${owner}`;
};

export const TRADES = {
  id: 'TRADES',
  intro: (name) => `🔧 *Let's quote the job, ${name}.* I'll ask a few short questions and prepare a clean quote with the maths done properly.`,
  clarifyQuestion: 'Are you quoting as a plumber, electrician, builder, handyman or another trade?',
  fallbackProblem: 'QUOTE',
  contextFrom: (text) => ({ profile: experienceFrom(text) }),
  problems: [
    {
      id: 'QUOTE',
      match: /./,
      questions: [
        { key: 'trade', prompt: 'What trade are you? (plumber, electrician, builder, handyman or other)', minLength: 3, maxLength: 40, validate: tradeValidate },
        { key: 'business', prompt: 'What is your business name (as it should appear on the quote)?', minLength: 2, maxLength: 80 },
        { key: 'vat', prompt: 'Are you VAT-registered? Send your 10-digit VAT number, or say *no*.', minLength: 2, maxLength: 20, validate: vatValidate },
        { key: 'customer', prompt: 'Who is the quote for? (customer name or company)', minLength: 2, maxLength: 80, validate: customerValidate },
        { key: 'job', prompt: (state) => state.ctx?.profile === 'ADVANCED' ? 'Describe the work scope, technical specifications, dimensions/capacities and known constraints.' : 'What exactly needs doing? Describe the repair, replacement or installation. Include the size/model if known.', minLength: 8, maxLength: 500, validate: scopeValidate },
        { key: 'location', prompt: 'Where is the job? Give the suburb/town and, if available, the street or area. A suburb alone is okay for now.', minLength: 2, maxLength: 160, validate: locationValidate },
        { key: 'items', prompt: (state) => state.ctx?.profile === 'ADVANCED' ? 'Provide your itemised BOQ/material schedule, quantities, unit rates and labour separately. One item per line.' : ITEMS_PROMPT.replace('Tiles 20 x R150\nLabour 2 x R450\nCall-out fee R350', 'Geyser 150L 1 x R4500\nLabour 3 x R450\nCall-out fee R350'), minLength: 3, maxLength: 3000, raw: true, validate: itemsValidate },
        { key: 'valid', prompt: 'How long should this quote be valid? Give the number of days, or say *one week*, *two weeks* or *fortnight*.', minLength: 1, maxLength: 20, validate: validDays },
        { key: 'extra', prompt: 'Any note to add, such as deposit terms, exclusions, parts supplied by the customer or when you can start? Only what you type is shown.', optional: true, minLength: 2, maxLength: 500 }
      ],
      finish
    }
  ]
};
