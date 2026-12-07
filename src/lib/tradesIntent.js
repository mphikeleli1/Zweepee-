/**
 * Deterministically extracts clearly stated fields from a tradesperson's
 * natural-language quote request. Only explicit wording and amounts are used.
 * Unknown or ambiguous fields are left for the guided flow to ask.
 */
export function extractTradesQuotePrefill(value) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  const prefill = {};
  const found = [];
  if (!text) return { prefill, found };

  // Scope and site are separated only when the request explicitly uses "at".
  const scope = text.match(/\bfor\s+((?:replac\w*|install\w*|repair\w*|fit\w*|service\w*|fix\w*)\s+.+?)\s+at\s+([A-Za-z0-9][A-Za-z0-9#'/-]*(?:\s+[A-Za-z0-9][A-Za-z0-9#'/-]*){0,5})(?=[.,;]|\s+(?:geyser\s+costs?|labou?r\s+(?:is\s+)?\d|call[\s-]?out\b)|$)/i);
  if (scope) {
    const action = scope[1].replace(/^(replac\w*)/i, 'Replace').replace(/^(install\w*)/i, 'Install').replace(/^(repair\w*)/i, 'Repair').replace(/^(fit\w*)/i, 'Fit').replace(/^(service\w*)/i, 'Service').replace(/^(fix\w*)/i, 'Fix');
    prefill.job = action;
    prefill.location = scope[2].trim();
    found.push('job description', 'job location');
  }

  const lines = [];
  const geyser = text.match(/\bgeyser\s+(?:costs?|is\s+priced\s+at)\s+R\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (geyser) lines.push('Geyser 1 x R' + geyser[1].replace(/,/g, ''));
  const labour = text.match(/\blabou?r\s+(?:is\s+)?(\d+(?:\.\d+)?)\s+hours?\s+at\s+R\s*([\d,]+(?:\.\d{1,2})?)(?:\s+per\s+hour)?/i);
  if (labour) lines.push('Labour ' + labour[1] + ' x R' + labour[2].replace(/,/g, ''));
  const callout = text.match(/\bcall[\s-]?out(?:\s+fee)?\s+(?:is\s+)?R\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (callout) lines.push('Callout fee 1 x R' + callout[1].replace(/,/g, ''));
  if (lines.length) {
    prefill.items = lines.join('\n');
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
  const text = String(value || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!text) return false;

  const seeksProvider = /\b(find|hire|book|source|recommend|get me|match me with|look for)\b.{0,45}\b(plumber|plumbing|electrician|electrical|builder|handyman|tradesperson|artisan)\b/i.test(text);
  if (seeksProvider) return false;

  const quoteIntent = /\b(quote|quotation|estimate)\b/i.test(text);
  const customerOwnership = /\b(?:my|our|the)\s+(?:customer|client)\b/i.test(text);
  return quoteIntent && customerOwnership;
}
