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
