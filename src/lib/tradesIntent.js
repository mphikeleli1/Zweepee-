/**
 * Deterministically extracts clearly stated fields from a tradesperson's
 * natural-language quote request. Only explicit wording and amounts are used.
 * Unknown or ambiguous fields are left for the guided flow to ask.
 */
const MONEY = 'R\\s*([\\d,]+(?:\\.\\d{1,2})?)';
const moneyValue = (value) => value.replace(/,/g, '');
const actionLabel = (value) => {
  const action = value.toLowerCase();
  if (/^replac/.test(action) || action === 'replacement') return 'Replace';
  if (/^install/.test(action) || action === 'installation') return 'Install';
  if (/^repair/.test(action)) return 'Repair';
  if (/^fit/.test(action) || action === 'fitting') return 'Fit';
  if (/^service/.test(action)) return 'Service';
  if (/^fix/.test(action)) return 'Fix';
  return null;
};

export function extractTradesQuotePrefill(value) {
  const text = String(value || '').replace(/\\s+/g, ' ').trim();
  const prefill = {};
  const found = [];
  if (!text) return { prefill, found };

  const site = "([A-Za-z0-9][A-Za-z0-9#'/-]*(?:\\s+[A-Za-z0-9][A-Za-z0-9#'/-]*){0,7})";
  const stopSite = "(?=[.,;!?]|\\s+(?:geyser\\s+(?:costs?|is|price)|labou?r\\b|call[\\s-]?out\\b)|$)";
  const verbScope = text.match(new RegExp(
    "\\bfor\\s+((?:replac\\w*|install\\w*|repair\\w*|fit\\w*|service\\w*|fix\\w*)\\s+.+?)\\s+at\\s+" + site + stopSite,
    'i'
  ));

  if (verbScope) {
    const action = actionLabel(verbScope[1].match(/^[A-Za-z]+/)[0]);
    if (action) {
      prefill.job = verbScope[1].replace(/^[A-Za-z]+/, action);
      prefill.location = verbScope[2].trim();
    }
  } else {
    const nounScope = text.match(new RegExp(
      "\\bfor\\s+(?:a\\s+|an\\s+|the\\s+)?(.+?)\\s+(replacement|installation|repair|fitting)\\s+at\\s+" + site + stopSite,
      'i'
    ));
    if (nounScope) {
      const action = actionLabel(nounScope[2]);
      if (action) {
        prefill.job = action + ' ' + nounScope[1].trim();
        prefill.location = nounScope[3].trim();
      }
    }
  }
  if (prefill.job) found.push('job description', 'job location');

  const lines = [];
  const amount = MONEY;
  const geyserPatterns = [
    new RegExp('\\bgeyser\\s+(?:costs?|is\\s+priced\\s+at|price\\s+is|is)\\s*' + amount, 'i'),
    new RegExp('\\bgeyser\\s+' + amount, 'i'),
    new RegExp(amount + '\\s+(?:for\\s+)?(?:the\\s+)?geyser\\b', 'i')
  ];
  let geyser = null;
  for (const pattern of geyserPatterns) {
    geyser = text.match(pattern);
    if (geyser) break;
  }
  if (geyser) {
    const price = geyser[1];
    lines.push('Geyser 1 x R' + moneyValue(price));
  }

  const labourPatterns = [
    new RegExp('\\blabou?r\\s*(?:is\\s*)?(\\d+(?:\\.\\d+)?)\\s*(?:hours?|hrs?|h)\\s*(?:at|@|x|×)\\s*' + amount + '(?:\\s*(?:per|/)\\s*(?:hour|hr|h))?', 'i'),
    new RegExp('\\b(\\d+(?:\\.\\d+)?)\\s*(?:hours?|hrs?|h)\\s+of\\s+labou?r\\s*(?:at|@|x|×)\\s*' + amount, 'i'),
    new RegExp('\\blabou?r\\s*(?:at|@)\\s*' + amount + '\\s*(?:per|/)\\s*(?:hour|hr|h)\\s*(?:for\\s*)?(\\d+(?:\\.\\d+)?)\\s*(?:hours?|hrs?|h)', 'i')
  ];
  let labour = null;
  let labourReverse = false;
  for (let i = 0; i < labourPatterns.length; i++) {
    labour = text.match(labourPatterns[i]);
    if (labour) { labourReverse = i === 2; break; }
  }
  if (labour) {
    const quantity = labourReverse ? labour[2] : labour[1];
    const price = labourReverse ? labour[1] : labour[2];
    lines.push('Labour ' + quantity + ' x R' + moneyValue(price));
  }

  const callout = text.match(new RegExp(
    '\\bcall[\\s-]?out(?:\\s+fee)?\\s*(?:(?:is|costs?|:)\\s*)?' + amount,
    'i'
  ));
  if (callout) lines.push('Callout fee 1 x R' + moneyValue(callout[1]));

  if (lines.length) {
    prefill.items = lines.join('\\n');
    found.push(lines.length + ' priced line item' + (lines.length === 1 ? '' : 's'));
  }
  return { prefill, found };
}

/**
 * Distinguishes a tradesperson preparing a quote for their own customer
 * from a customer looking to hire a tradesperson.
 *
 * Deterministic routing only: explicit customer/client ownership language
 * is required, and clear provider-search language takes precedence.
 */
export function isTradesCustomerQuoteRequest(value) {
  const text = String(value || '').toLowerCase().replace(/\\s+/g, ' ').trim();
  if (!text) return false;

  const seeksProvider = /\\b(find|hire|book|source|recommend|get me|match me with|look for)\\b.{0,45}\\b(plumber|plumbing|electrician|electrical|builder|handyman|tradesperson|artisan)\\b/i.test(text);
  if (seeksProvider) return false;

  const quoteIntent = /\\b(quote|quotation|estimate)\\b/i.test(text);
  const customerOwnership = /\\b(?:my|our|the)\\s+(?:customer|client)\\b/i.test(text);
  return quoteIntent && customerOwnership;
}
