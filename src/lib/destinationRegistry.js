/**
 * Canonical destination catalogue for mrAI's guided service network.
 *
 * This catalogue makes destinations discoverable; it does NOT claim that
 * external providers are connected or that a transaction can be completed.
 * Executable Rule Books remain governed by ruleBookRegistry.js.
 */
const DESTINATIONS = [
  { id: 'HOME_AFFAIRS', label: 'Home Affairs', category: 'GOVERNMENT', keywords: ['home affairs', 'dha', 'ehomeaffairs', 'birth certificate', 'death certificate', 'smart id', 'passport', 'critical skills visa', 'work visa', 'deceased estate', 'death registration', 'master of high court', 'letters of executorship', 'marriage certificate', 'marriage registration', 'register marriage', 'customary marriage', 'civil union', 'marriage record', 'change surname', 'change my name', 'change of surname', 'amend personal particulars', 'correct name on id', 'wrong date of birth on id'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'RENTAL_HOUSING', label: 'Rental housing disputes', category: 'HOUSING', keywords: ['rental housing tribunal', 'landlord', 'my landlord', 'landlord refuses', 'landlord wont fix', 'landlord won t fix', 'tenant', 'tenant rights', 'rental deposit', 'keep my deposit', 'return my deposit', 'deposit refund', 'eviction', 'geyser repair', 'lease dispute', 'rent increase', 'unlawful eviction'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'ACCOMMODATION', label: 'Residential rental and housing disputes', category: 'HOUSING', keywords: ['residential rental', 'rental accommodation', 'tenant accommodation', 'rent a room', 'housing dispute'], capability: 'EXECUTABLE_RULEBOOK', providerStatus: 'PREPARATION_ONLY' },
  { id: 'PROPERTY_RENTALS', label: 'Property and rent management', category: 'PROPERTY', keywords: ['payprop', 'collect rent', 'rental collection', 'property management', 'tenant screening'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'SUBSCRIPTIONS', label: 'Subscriptions and service cancellations', category: 'CONSUMER_SERVICES', keywords: ['cancel subscription', 'cancel my subscription', 'subscription cancellation', 'cancel fibre', 'cancel my fibre', 'fibre contract', 'cancel cellphone contract', 'cancel gym membership', 'cancel my contract', 'terminate service', 'cancel internet service', 'stop debit order'], capability: 'PREPARATION_ONLY', providerStatus: 'PROVIDER_CONTACT_REQUIRED' },
  { id: 'SASSA', label: 'SASSA and social grants', category: 'GOVERNMENT', keywords: ['sassa', 'social grant', 'old age grant', 'child support grant', 'disability grant', 'srd grant'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'NSFAS', label: 'NSFAS and student funding', category: 'EDUCATION', keywords: ['nsfas', 'student funding', 'nsfas appeal', 'allowance'], capability: 'EXECUTABLE_RULEBOOK', providerStatus: 'NO_EXTERNAL_SUBMISSION' },
  { id: 'SARS', label: 'SARS and tax', category: 'GOVERNMENT', keywords: ['sars', 'efiling', 'tax return', 'tax clearance', 'tax compliance', 'customs', 'customs declaration', 'customs clearance', 'import', 'import goods', 'import from china', 'import phone cases', 'export declaration', 'sad 500', 'vat201', 'vat return', 'paye'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'CIPC', label: 'CIPC and company compliance', category: 'BUSINESS', keywords: ['cipc', 'company registration', 'pty ltd', 'annual return', 'beneficial ownership', 'bizportal', 'voluntary liquidation', 'winding up', 'cor30'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'MUNICIPAL', label: 'Municipal services and bills', category: 'GOVERNMENT', keywords: ['municipal', 'tshwane', 'joburg', 'ekurhuleni', 'rates', 'section 49', 'valuation objection', 'rates dispute', 'rates account', 'water bill', 'electricity bill', 'traffic fine', 'traffic fines', 'aarto', 'indigent', 'building plan', 'net metering', 'city power', 'town planning'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'TENDERS', label: 'Government tenders', category: 'BUSINESS', keywords: ['tender', 'etenders', 'csd registration', 'sbd form', 'bid submission'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'EMPLOYMENT', label: 'Jobs and employment', category: 'EMPLOYMENT', keywords: ['job', 'jobs', 'employment', 'cv', 'resume', 'vacancy', 'learnership', 'apply for work'], capability: 'EXECUTABLE_RULEBOOK', providerStatus: 'LIVE_FEEDS_REQUIRE_VERIFICATION' },
  { id: 'TRAVEL', label: 'Flights and travel', category: 'TRAVEL', keywords: ['flight', 'flights', 'air ticket', 'car hire', 'travel booking', 'check in'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'ACCOMMODATION_BOOKING', label: 'Hotels and short-stay accommodation', category: 'TRAVEL', keywords: ['accommodation', 'find a place to stay', 'hotel', 'guest house', 'guesthouse', 'bnb', 'hotel booking', 'book a hotel', 'guesthouse booking', 'short stay', 'short-term stay'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'HEALTH', label: 'Health services and professional registers', category: 'HEALTH', keywords: ['hpcsa', 'doctor register', 'medical scheme', 'medical aid', 'pmb', 'cms', 'cms appeal', 'second medical opinion', 'health practitioner', 'thpca', 'traditional health practitioner'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'LEGAL', label: 'Legal support and practitioner directory', category: 'LEGAL', keywords: ['attorney', 'lawyer', 'lpc', 'legal practitioner', 'court papers', 'summons', 'high court', 'pie act', 'rescission', 'default judgment', 'antenuptial contract', 'notary public', 'deeds office'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'CCMA', label: 'CCMA and labour disputes', category: 'EMPLOYMENT', keywords: ['ccma', 'unfair dismissal', 'labour dispute', 'retrenchment', 'wage dispute'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'FINANCIAL_REFERRALS', label: 'Insurance and financial referrals', category: 'FINANCE', keywords: ['insurance quote', 'insurance provider', 'insurance complaint', 'financial services provider', 'fsca', 'funeral cover', 'loan', 'credit provider', 'payjustnow', 'mobicred'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'PAYMENTS', label: 'Payments and bill settlement', category: 'PAYMENTS', keywords: ['pay my bill', 'make a payment', 'eft', 'stitch', 'payfast', 'paystack'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'REMITTANCE', label: 'Cross-border money transfers', category: 'FINANCE', keywords: ['mukuru', 'mama money', 'send money to zimbabwe', 'remittance'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'RETAIL', label: 'Retail and product sourcing', category: 'COMMERCE', keywords: ['takealot', 'buy a product', 'find a product', 'retail order', 'used iphone', 'second hand phone', 'pre owned iphone', 'buy used item', 'pre-owned iphone', 'spaza shop', 'fmcg wholesale', 'trade depot'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'GROCERY', label: 'Groceries and food ordering', category: 'COMMERCE', keywords: ['groceries', 'grocery order', 'restaurant order', 'food delivery'], capability: 'PREPARATION_ONLY', providerStatus: 'LIVE_CATALOGUE_REQUIRED' },
  { id: 'COURIER', label: 'Courier and parcel delivery', category: 'LOGISTICS', keywords: ['courier', 'pudo', 'parcel delivery', 'send a parcel'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'TRANSPORT', label: 'Passenger and goods transport', category: 'TRANSPORT', keywords: ['taxi', 'ride', 'transport', 'move furniture', 'bakkie', 'truck'], capability: 'PREPARATION_ONLY', providerStatus: 'LIVE_SUPPLIER_QUOTE_REQUIRED' },
  { id: 'LICENSING', label: 'Vehicle and driver licensing', category: 'TRANSPORT', keywords: ['natis', 'driving licence', 'drivers license', 'vehicle licence', 'aart o', 'dl tc', 'oltt', 'operating licence', 'firearm license', 'firearm licence', 'sacaa', 'drone remote pilot', 'rpl', 'security business registration'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'AGRICULTURE', label: 'Agriculture and farming', category: 'AGRICULTURE', keywords: ['agriculture', 'dalrrd', 'farm grant', 'casp', 'cas p', 'water use licence', 'wula', 'e-wulaas', 'rooibos', 'macadamia', 'phytosanitary', 'eur.1', 'eia', 'livestock identification', 'stock theft'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'BUSINESS_REGULATORY', label: 'Business permits and regulatory registrations', category: 'BUSINESS', keywords: ['cidb', 'psira', 'liquor licence', 'npo registration', 'qcto', 'seta', 'workplace skills plan', 'wsp', 'atr', 'sabs'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'STOKVEL', label: 'Stokvel administration', category: 'FINANCE', keywords: ['stokvel', 'stokvel contributions', 'stokvel payouts'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'WORK_AUTOMATION', label: 'External business tool automation', category: 'BUSINESS', keywords: ['post to slack', 'send email to hr', 'download tax clearance', 'post my product to facebook', '500 suppliers'], capability: 'PREPARATION_ONLY', providerStatus: 'NOT_CONNECTED' },
  { id: 'QUOTE', label: 'Trade and service quotations', category: 'TRADES', keywords: ['quote for my customer', 'prepare a quote', 'plumber quote', 'electrician quote'], capability: 'EXECUTABLE_RULEBOOK', providerStatus: 'NO_EXTERNAL_SUBMISSION' },
  { id: 'TRADES', label: 'Trades and home services', category: 'TRADES', keywords: ['plumber', 'electrician', 'handyman', 'geyser', 'painting job', 'roof repair'], capability: 'EXECUTABLE_RULEBOOK', providerStatus: 'NO_EXTERNAL_SUBMISSION' }
];

export const DESTINATION_REGISTRY = Object.freeze(DESTINATIONS.map((item) => Object.freeze({
  ...item,
  keywords: Object.freeze([...item.keywords])
})));

export function listDestinations() {
  return DESTINATION_REGISTRY.map(({ keywords, ...item }) => ({ ...item }));
}

export function resolveDestination(input) {
  const text = String(input || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!text) return null;
  const paddedText = ` ${text} `;
  const matches = DESTINATION_REGISTRY
    .map((destination) => ({
      destination,
      score: destination.keywords.reduce((score, keyword) => {
        const normalized = keyword.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
        return score + (paddedText.includes(` ${normalized} `) || paddedText.includes(` ${normalized}s `) ? normalized.split(' ').length + 1 : 0);
      }, 0)
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);
  if (!matches.length) return null;
  const topScore = matches[0].score;
  const topMatches = matches.filter((item) => item.score === topScore);
  const { keywords, ...destination } = matches[0].destination;
  return {
    ...destination,
    score: topScore,
    ambiguous: topMatches.length > 1,
    alternatives: topMatches.length > 1
      ? topMatches.map(({ destination: item }) => ({ id: item.id, label: item.label, category: item.category }))
      : []
  };
}

export function getDestination(id) {
  const destination = DESTINATION_REGISTRY.find((item) => item.id === id);
  if (!destination) return null;
  const { keywords, ...publicItem } = destination;
  return { ...publicItem };
}

// AI may select a destination, but the deterministic boundary verifies that
// the selected registered destination belongs to the classified intent family.
const INTENT_DESTINATION_CATEGORIES = Object.freeze({
  GOV_APPLICATION: ['GOVERNMENT', 'EDUCATION', 'BUSINESS', 'HOUSING', 'TRANSPORT', 'AGRICULTURE', 'EMPLOYMENT', 'FINANCE', 'LEGAL'],
  COMPLAINT_DISPUTE: ['CONSUMER_SERVICES', 'HOUSING', 'GOVERNMENT', 'EMPLOYMENT', 'BUSINESS', 'LEGAL', 'HEALTH', 'FINANCE', 'PAYMENTS'],
  LEGAL_HELP: ['LEGAL', 'HOUSING', 'EMPLOYMENT', 'BUSINESS'],
  HEALTH_REFERRAL: ['HEALTH'],
  INSURANCE: ['FINANCE'],
  TAX_SARS: ['GOVERNMENT'],
  BUSINESS_REGISTRATION: ['BUSINESS'],
  TRAVEL_BOOKING: ['TRAVEL'],
  MOVING_TRANSPORT: ['TRANSPORT', 'LOGISTICS'],
  JOB_SEEKING: ['EMPLOYMENT'],
  TRADES_HIRE: ['TRADES'],
  BUSINESS_HELP: ['BUSINESS', 'TRADES', 'PROPERTY', 'FINANCE', 'AGRICULTURE', 'TRANSPORT', 'LOGISTICS', 'GOVERNMENT', 'HOUSING', 'CONSUMER_SERVICES'],
  WORK_ASSISTANT: ['BUSINESS'],
  MONEY_PAYMENTS: ['PAYMENTS', 'FINANCE'],
  SELL_ITEM: ['COMMERCE'],
  BUY_USED_ITEM: ['COMMERCE'],
  FOOD_GROCERY_ORDER: ['COMMERCE'],
  RETAIL_SHOPPING: ['COMMERCE'],
  GIFT_OR_DELIVERY_TO_OTHER: ['COMMERCE', 'LOGISTICS']
});

export function getDestinationForIntent(intent, destinationId) {
  const destination = getDestination(String(destinationId || '').trim().toUpperCase());
  const allowed = INTENT_DESTINATION_CATEGORIES[intent] || [];
  return destination && allowed.includes(destination.category) ? destination : null;
}
