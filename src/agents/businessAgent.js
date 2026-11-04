export class BusinessAgent {
  constructor(config = {}) {
    this.id = config.id || `ba_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    this.ownerUserId = config.ownerUserId;
    this.name = config.name || 'Business Agent';
    this.category = config.category || 'General';
    this.status = config.status || 'DRAFT';
    this.location = config.location || { lat: -26.2041, lng: 28.0473, address: 'Johannesburg' };
    this.catalog = config.catalog || [];
    this.policies = config.policies || {
      fulfillmentTypes: ['DELIVERY'],
      negotiationRules: { allowNegotiation: false, minMarginPercent: 0 },
      hours: '08:00 - 20:00'
    };
    this.paymentInfo = config.paymentInfo || { paystackSubaccountId: null };
  }

  isOnline() {
    return this.status === 'ACTIVE';
  }

  findItems(query) {
    if (!query) return this.catalog;
    const q = query.toLowerCase();
    return this.catalog.filter(item =>
      item.name.toLowerCase().includes(q) ||
      (item.category && item.category.toLowerCase().includes(q)) ||
      (item.description && item.description.toLowerCase().includes(q))
    );
  }

  // Absorbed from Native: 3 additions to SME Back Office
  // 1. URL onboarding — the business's website seeds the Passport
  seedPassportFromWebsiteURL(websiteUrl, scrapedMetadata = {}) {
    this.website = websiteUrl;
    if (scrapedMetadata.name) this.name = scrapedMetadata.name;
    if (scrapedMetadata.category) this.category = scrapedMetadata.category;
    if (scrapedMetadata.location) this.location = { ...this.location, ...scrapedMetadata.location };
    if (Array.isArray(scrapedMetadata.products)) {
      this.catalog = [...this.catalog, ...scrapedMetadata.products];
    }
    return {
      seeded: true,
      websiteUrl,
      name: this.name,
      catalogItemsIngested: Array.isArray(scrapedMetadata.products) ? scrapedMetadata.products.length : 0
    };
  }

  // 2. Approval-or-autopilot toggle — user chooses. Default approval.
  setExecutionMode(mode = 'APPROVAL') {
    const validModes = ['APPROVAL', 'AUTOPILOT'];
    this.executionMode = validModes.includes(mode) ? mode : 'APPROVAL';
    return { executionMode: this.executionMode, defaultSafe: this.executionMode === 'APPROVAL' };
  }

  // 3. Day-before Pulse line — before any autopilot publish
  generateDayBeforePulseLine(scheduledActionText, scheduledTimestamp = Date.now() + 86400000) {
    const scheduledDate = new Date(scheduledTimestamp).toISOString().split('T')[0];
    return {
      pulseLine: `Action scheduled for tomorrow (${scheduledDate}): "${scheduledActionText}". Tap to pause or review.`,
      scheduledAction: scheduledActionText,
      scheduledTimestamp,
      canCancelBeforePublish: true
    };
  }

  toJSON() {
    return {
      id: this.id,
      ownerUserId: this.ownerUserId,
      name: this.name,
      category: this.category,
      status: this.status,
      location: this.location,
      catalog: this.catalog,
      policies: this.policies,
      paymentInfo: this.paymentInfo,
      website: this.website || null,
      executionMode: this.executionMode || 'APPROVAL'
    };
  }
}
