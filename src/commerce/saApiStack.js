/**
 * South African provider adapter registry.
 *
 * IMPORTANT: a provider is not connected merely because it is named here.
 * Until credentials, a real adapter and verified provider responses exist,
 * every operation fails closed with DECLARED_NOT_CONNECTED.
 */
const PROVIDERS = [
  ['flash', 'Flash API', 'PREPAID_BILLS'],
  ['payat', 'PayAt / 3PE / SwitchPay API', 'GOVERNMENT_MUNICIPAL_BILLS'],
  ['travelpayouts', 'Travelpayouts API', 'BUS_TRAVEL_AFFILIATE'],
  ['airalo', 'Airalo API', 'ESIM_DATA'],
  ['quicket', 'Quicket API', 'TICKETING'],
  ['amadeus', 'Amadeus API', 'FLIGHTS_HOTELS'],
  ['awin', 'Awin API', 'RETAIL_AFFILIATE'],
  ['comparisure', 'Comparisure / Root API', 'FINANCIAL_REFERRALS'],
  ['courierguy', 'Courier Guy / PUDO API', 'COURIER_LOCKERS'],
  ['stitch', 'Stitch API', 'DIRECT_BANK_PAYMENTS'],
  ['bluelabel', 'Blue Label Telecoms API', 'VOUCHERS_OTT_1VOUCHER'],
  ['axxess', 'Axxess Fibre API', 'FIBRE_INTERNET_COMMISSION'],
  ['takealot', 'Takealot Marketplace & Fresh API', 'GROCERY_RETAIL_AFFILIATE'],
  ['payjustnow', 'PayJustNow / Mobicred BNPL API', 'BNPL_PAYMENTS'],
  ['mukuru', 'Mukuru / Mama Money Remittance API', 'MONEY_REMITTANCE'],
  ['payprop', 'PayProp Rent API', 'PROPERTY_RENT_COLLECTION'],
  ['dha', 'Department of Home Affairs', 'CIVIC_SERVICES_AND_IMMIGRATION'],
  ['sassa', 'South African Social Security Agency', 'SOCIAL_GRANTS'],
  ['sars', 'South African Revenue Service', 'TAX_AND_CUSTOMS'],
  ['cipc', 'Companies and Intellectual Property Commission', 'COMPANY_REGISTRATION_AND_FILINGS'],
  ['rht', 'Rental Housing Tribunal', 'RENTAL_DISPUTES'],
  ['municipal', 'Municipal billing and service providers', 'MUNICIPAL_ACCOUNTS_AND_SERVICES'],
  ['etenders', 'National Treasury eTenders', 'PUBLIC_TENDERS']
];

export class SAApiStackManager {
  constructor({ adapters = {} } = {}) {
    this.adapters = adapters;
    this.apiIntegrations = new Map(PROVIDERS.map(([id, name, type]) => [
      id,
      { id, name, type, active: false, status: adapters[id] ? 'CONFIGURED_UNVERIFIED' : 'DECLARED_NOT_CONNECTED' }
    ]));
  }

  getIntegrationStatus(id) {
    const item = this.apiIntegrations.get(id);
    return item ? { ...item } : null;
  }

  listIntegrationStatuses() {
    return [...this.apiIntegrations.values()].map((item) => ({ ...item }));
  }

  async invoke(id, operation, input = {}) {
    const integration = this.apiIntegrations.get(id);
    if (!integration) return { status: 'UNKNOWN_PROVIDER', executed: false, operation };
    const adapter = this.adapters[id];
    if (!adapter || typeof adapter[operation] !== 'function') {
      return {
        status: 'DECLARED_NOT_CONNECTED',
        executed: false,
        provider: integration.name,
        operation,
        message: `${integration.name} is listed but no verified live adapter is connected. Nothing was quoted, booked, paid, issued, submitted or changed.`
      };
    }
    try {
      const result = await adapter[operation](input);
      const proof = result?.verification;
      const hasEvidence = Boolean(
        proof &&
        typeof proof.providerRequestId === 'string' && proof.providerRequestId.trim() &&
        typeof proof.checkedAt === 'string' && Number.isFinite(Date.parse(proof.checkedAt)) &&
        typeof proof.sourceUrl === 'string' && /^https:\/\//i.test(proof.sourceUrl)
      );
      if (!result || result.verified !== true || result.status === 'DECLARED_NOT_CONNECTED' || !hasEvidence) {
        return { status: 'UNVERIFIED_PROVIDER_RESPONSE', executed: false, provider: integration.name, operation };
      }
      integration.active = true;
      integration.status = 'LIVE_VERIFIED';
      integration.lastVerifiedAt = proof.checkedAt;
      return { ...result, provider: integration.name, executed: true };
    } catch (error) {
      return { status: 'PROVIDER_ERROR', executed: false, provider: integration.name, operation, message: 'The provider could not confirm this request.' };
    }
  }

  queryBlueLabelVouchers(input = {}) { return this.invoke('bluelabel', 'queryVouchers', input); }
  queryAxxessFibreInstall(input = {}) { return this.invoke('axxess', 'queryFibreInstall', input); }
  queryTakealotFreshGrocery(input = {}) { return this.invoke('takealot', 'queryFreshGrocery', input); }
  queryPayJustNowBNPL(input = {}) { return this.invoke('payjustnow', 'queryBNPL', input); }
  queryMukuruRemittance(input = {}) { return this.invoke('mukuru', 'queryRemittance', input); }
  queryPayPropRentCollection(input = {}) { return this.invoke('payprop', 'queryRentCollection', input); }
  queryHomeAffairs(input = {}) { return this.invoke('dha', 'queryService', input); }
  querySassa(input = {}) { return this.invoke('sassa', 'queryGrantStatus', input); }
  querySars(input = {}) { return this.invoke('sars', 'queryTaxOrCustoms', input); }
  queryCipc(input = {}) { return this.invoke('cipc', 'queryCompanyOrFiling', input); }
  queryRentalHousingTribunal(input = {}) { return this.invoke('rht', 'queryComplaintRoute', input); }
  queryMunicipalService(input = {}) { return this.invoke('municipal', 'queryAccountOrService', input); }
  queryGovernmentTenders(input = {}) { return this.invoke('etenders', 'searchTenders', input); }
  async executeBrowserRenderingFallback({ portalName, targetUrl } = {}) {
    return {
      type: 'BROWSER_RENDERING_FALLBACK',
      portalName: portalName || null,
      targetUrl: targetUrl || null,
      status: 'DECLARED_NOT_CONNECTED',
      executed: false,
      surrogateCredentialUsed: false,
      message: 'No portal automation is connected. No account was accessed and no action was taken.'
    };
  }
  getRuleBookFetcherDeclarations() {
    return [
      { domain: 'Health', source: 'HPCSA Register', url: 'https://www.hpcsa.co.za/Search', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'Legal', source: 'LPC Register', url: 'https://lpc.org.za/find-a-legal-practitioner', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'SASSA', source: 'SASSA Grant Portal', url: 'https://srd.sassa.gov.za/sc19/status', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'SARS', source: 'SARS eFiling', url: 'https://www.sarsefiling.co.za/', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'CIPC', source: 'CIPC', url: 'https://www.cipc.co.za/', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'Accommodation', source: 'Rental Housing Tribunals via provincial government portals', url: 'https://www.gov.za/', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'Home Affairs', source: 'DHA eHomeAffairs', url: 'https://ehome.dha.gov.za/eHomeAffairs', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'Municipal', source: 'PayAt Municipal Gateway', url: 'https://api.payat.co.za/v2/municipal', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'Tenders', source: 'National Treasury eTenders', url: 'https://www.etenders.gov.za', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'Agriculture', source: 'DALRRD CASP Portal', url: 'https://www.dalrrd.gov.za', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'Licensing', source: 'Gauteng Liquor Board', url: 'https://www.gauteng.gov.za', status: 'SOURCE_DECLARED_NOT_CONNECTED' },
      { domain: 'Appeals', source: 'CMS Appeals Portal', url: 'https://www.medicalschemes.max.gov.za', status: 'SOURCE_DECLARED_NOT_CONNECTED' }
    ];
  }
  queryFlashPrepaid(input = {}) { return this.invoke('flash', 'queryPrepaid', input); }
  queryPayAtMunicipalBills(input = {}) { return this.invoke('payat', 'queryMunicipalBills', input); }
  queryTravelpayoutsBus(input = {}) { return this.invoke('travelpayouts', 'queryBus', input); }
  queryAiraloESIM(input = {}) { return this.invoke('airalo', 'queryESIM', input); }
  queryQuicketTickets(input = {}) { return this.invoke('quicket', 'queryTickets', input); }
  queryAmadeusTravel(input = {}) { return this.invoke('amadeus', 'queryTravel', input); }
  queryAwinGoods(input = {}) { return this.invoke('awin', 'queryGoods', input); }
  queryComparisureFinancials(input = {}) { return this.invoke('comparisure', 'queryFinancials', input); }
  queryCourierGuyPudo(input = {}) { return this.invoke('courierguy', 'queryPudo', input); }
  queryStitchDirectBankPayment(input = {}) { return this.invoke('stitch', 'createPayment', input); }
}
