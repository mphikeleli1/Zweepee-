/**
 * Professional Work OS, profession 5: Trades (plumber, electrician, builder, handyman).
 * Job quote on the generic flow engine. Every figure comes from the owner; maths is calculator-exact.
 * Interaction adapts to experience; pricing, validation and approval safeguards do not.
 */
import { parseItems, totals, fmt, fmtQty, titleName, saDate, itemsValidate, vatValidate, ITEMS_PROMPT } from './quoteRuleBook.js';
import { polishSentence } from './textPolish.js';

const SRC_CPA = 'Consumer Protection Act regulations, repair and maintenance estimates (acts.co.za summary page; I could not read the full regulation text)';
const SRC_PIRB = 'IOPSA, Certificates of Compliance (iopsa.freshdesk.com)';

const tradeKind = (t) => (/plumb|geyser|drain/i.test(t) ? 'PLUMBER' : /electric|wiring|\\bdb board\\b/i.test(t) ? 'ELECTRICIAN' : /build|brick|paint|tile|roof|handy/i.test(t) ? 'BUILDER' : 'OTHER');

const NOTES = {
  PLUMBER: [
    '🔧 *Plumbing certificate of compliance (COC):* PIRB certificates of compliance can only be issued by PIRB-licensed plumbers, and one is tied to work on the hot water system, such as repairs, maintenance or replacing the cylinder. A plumber cannot issue one for work they have not done on the premises.',
    `_Source: ${SRC_PIRB}. I do not know whether THIS job needs a certificate; confirm with PIRB or the municipality before you start._`
  ],
  ELECTRICIAN: [
    '⚡ *Electrical certificate of compliance:* I have not verified the current rules for who may issue one or when it is required, so I am not stating them. Please check with the Department of Employment and Labour before you quote work that needs a certificate.'
  ],
  BUILDER: ['🧱 *Building work:* I have not verified any building-plan or municipal rules for your area, so I am not stating them. Check with your municipality if the job changes the structure.'],
  OTHER: []
};

const validDays = (v) => (/^\\s*\\d{1,2}\\s*(days?)?\\s*$/.test(v) && parseInt(v, 10) >= 1 && parseInt(v, 10) <= 90 ? null : 'Please send a number of days between 1 and 90, for example *14*.');
const jobValidate = (v) => (/\\b(at|in|near|around|suburb|area|township|industrial park)\\b/i.test(v) ? null : 'Please add the job location — a suburb or area is enough. For example: replace a 150L geyser in Midrand.');

function tradeFrom(text) {
  const t = String(text || '');
  if (/plumb|geyser|drain/i.test(t)) return 'Plumber';
  if (/electric|wiring|\\bdb board\\b/i.test(t)) return 'Electrician';
  if (/build|brick|paint|tile|roof|handyman/i.test(t)) return 'Builder/handyman';
  return '';
}

function experienceFrom(text) {
  return /\\b(boq|bill of quantities|material take.?off|take.?off|specification schedule|technical schedule|load schedule|compliance pack|bulk materials|labour breakdown|as.?built)\\b/i.test(String(text || ''))
    ? 'ADVANCED' : 'TRADE';
}

const finish = (a, rb, ctx = {}) => {
  const { items } = parseItems(a.items);
  const vatNo = /^(no|nope|n|not registered|not vat registered|none)[\\s.!]*$/i.test(a.vat) ? '' : a.vat.replace(/\\s+/g, '');
  const t = totals(items, !!vatNo);
  const d = saDate(); const days = parseInt(a.valid, 10);
  const until = new Date(Date.parse(d.iso) + days * 86400000).toISOString().slice(0, 10);
  const kind = tradeKind(a.trade);
  const lines = items.map((it, i) => `${i + 1}. ${it.desc}: ${fmtQty(it.qty)} x ${fmt(it.unit)} = ${fmt(Math.round(it.qty * it.unit))}`);
  const doc = [
    '📄 *QUOTATION (DRAFT, not sent)*',
    `*From:* ${titleName(a.business)}${vatNo ? `  (VAT no. ${vatNo})` : ''}`,
    `*To:* ${titleName(a.customer)}`,
    `*Date:* ${d.iso}   *Ref:* ${(ctx.numbers && ctx.numbers.QUOTE) || `QUO-${d.ref}`}`,
    '',
    `*Work to be done:* ${polishSentence(a.job)}`,
    '',
    lines.join('\\n'),
    '',
    vatNo ? `Subtotal (excl. VAT): ${fmt(t.sub)}\\nVAT 15%: ${fmt(t.vat)}\\n*Total: ${fmt(t.total)}*` : `*Total: ${fmt(t.total)}*  (no VAT charged)`,
    '',
    `*This quote is valid for ${days} day${days === 1 ? '' : 's'}, until ${until}.*`,
    ...(a.extra ? ['', `*Notes:* ${polishSentence(a.extra)}`] : [])
  ].join('\\n');
  const owner = [
    '✅ I only used what you told me, and the maths was done by calculator, not guessed.',
    `📋 *For you, not the customer:* under the Consumer Protection Act, an estimate for repair or maintenance work should show a breakdown and total, the nature and extent of the work, and how long the quote is valid. This quote shows all three. _Source: ${SRC_CPA}._`,
    ...NOTES[kind],
    ...(vatNo ? ['Your prices were treated as *excluding* VAT. If they already include VAT, tell me and I will redo it.'] : []),
    `I have *not* sent this to anyone. To send it, say *send ${(ctx.numbers && ctx.numbers.QUOTE) || 'QUO-0001'} to 082...* and I will ask for your approval first.`
  ].join('\\n\\n');
  return `${doc}\\n\\n${owner}`;
};

export const TRADES = {
  id: 'TRADES',
  intro: (name) => `🔧 *Let's quote the job, ${name}.* I'll keep it practical and adjust the technical detail to your needs.`,
  clarifyQuestion: 'Are you quoting as the plumber, electrician, builder, or another tradesperson?',
  fallbackProblem: 'QUOTE',
  initialize(state, text) {
    const trade = tradeFrom(text);
    const experience = experienceFrom(text);
    state.ctx = { ...(state.ctx || {}), profile: experience };
    if (trade) {
      state.answers.trade = trade;
      state.i = 1;
    }
  },
  problems: [
    {
      id: 'QUOTE',
      match: /./,
      questions: [
        { key: 'trade', prompt: 'Which trade are you quoting for? (plumber, electrician, builder, or other)', minLength: 3, maxLength: 40 },
        { key: 'business', prompt: 'What is your business name (as it should appear on the quote)?', minLength: 2, maxLength: 80 },
        { key: 'vat', prompt: 'Are you VAT-registered? Send your 10-digit VAT number, or say *no*.', minLength: 2, maxLength: 20, validate: vatValidate },
        { key: 'customer', prompt: 'Who is the quote for? (customer name)', minLength: 2, maxLength: 80 },
        {
          key: 'job',
          prompt: (_state) => _state.ctx?.profile === 'ADVANCED'
            ? 'Give the work scope and site area, including key technical specifications, dimensions/capacities and any known constraints.'
            : 'Describe the work and give the suburb or area where it will happen. Include the important size or model if known.',
          minLength: 8, maxLength: 500, validate: jobValidate
        },
        {
          key: 'items',
          prompt: (state) => state.ctx?.profile === 'ADVANCED'
            ? 'Provide your itemised BOQ/material schedule, quantities, unit rates and labour separately. One item per line.'
            : ITEMS_PROMPT.replace('Tiles 20 x R150\\nLabour 2 x R450\\nCall-out fee R350', 'Geyser 150L 1 x R4500\\nLabour 3 x R450\\nCall-out fee R350'),
          minLength: 3, maxLength: 3000, raw: true, validate: itemsValidate
        },
        { key: 'valid', prompt: 'How many days should this quote stay valid? (for example *14*)', minLength: 1, maxLength: 10, validate: validDays },
        { key: 'extra', prompt: 'Any note to add, such as deposit terms or expected start date? Only what you type is shown.', optional: true, minLength: 2, maxLength: 500 }
      ],
      finish
    }
  ]
};
