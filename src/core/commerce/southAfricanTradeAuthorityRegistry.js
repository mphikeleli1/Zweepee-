/**
 * South African trade-authority directory.
 *
 * This is a source/route catalogue, not a live verifier. No scraping, guessed
 * APIs, or uploaded-document-only verification is permitted here.
 */
const entry = (value) => Object.freeze(value);

export const SOUTH_AFRICAN_TRADE_AUTHORITIES = Object.freeze({
  GAS: entry({
    id: 'SAQCC_GAS',
    name: 'SAQCC Gas',
    jurisdiction: 'ZA',
    scopes: ['NATURAL_GAS', 'LPG', 'REFRIGERANT_GAS', 'COMPRESSED_INDUSTRIAL_MEDICAL_GAS'],
    officialRegisterUrl: 'https://saqccgas.co.za/gas-practioners/database/',
    verificationRoute: 'PUBLIC_AUTHORITY_REGISTER',
    automatedApi: false,
    issuerConfirmationAvailable: true,
    registrationExpiryMustBeChecked: true,
    scopeMustMatchWork: true,
    sourceNote: 'SAQCC Gas states it is mandated to register gas practitioners and publishes a searchable register. Practitioner registration is scope-specific.'
  }),
  PLUMBING: entry({
    id: 'PIRB',
    name: 'Plumbing Industry Registration Board',
    jurisdiction: 'ZA',
    scopes: ['PLUMBING'],
    officialRegisterUrl: 'https://www.pirb.co.za/verify-plumber/',
    companyDirectoryUrl: 'https://www.pirb.co.za/find-a-registered-plumber/',
    verificationRoute: 'PUBLIC_AUTHORITY_REGISTER',
    automatedApi: false,
    issuerConfirmationAvailable: true,
    registrationExpiryMustBeChecked: true,
    scopeMustMatchWork: true,
    sourceNote: 'PIRB provides plumber registration and listed-company search. Registration designation matters; only Licensed Plumbers can issue PIRB plumbing CoCs.'
  }),
  ELECTRICAL: entry({
    id: 'ZA_DEPARTMENT_EMPLOYMENT_LABOUR_ELECTRICAL_CONTRACTOR',
    name: 'Department of Employment and Labour',
    jurisdiction: 'ZA',
    scopes: ['ELECTRICAL_INSTALLATION_CONTRACTOR'],
    officialRegisterUrl: null,
    verificationRoute: 'ISSUER_DIRECT_CONFIRMATION',
    automatedApi: false,
    issuerConfirmationAvailable: true,
    contactUrl: 'https://www.gov.za/news/media-statements/employment-and-labour-warns-public-fake-electrical-contractors-26-jul-2021',
    sourceNote: 'The Department states it is mandated to register electrical contractors under Regulation 6. Verify registration directly with the Department; no public API/register is assumed.'
  }),
  CONSTRUCTION_MANAGEMENT: entry({
    id: 'SACPCMP',
    name: 'South African Council for the Project and Construction Management Professions',
    jurisdiction: 'ZA',
    scopes: ['CONSTRUCTION_MANAGER', 'CONSTRUCTION_PROJECT_MANAGER'],
    officialRegisterUrl: 'https://mypcm.sacpcmp.org.za/',
    verificationRoute: 'AUTHORITY_PORTAL_OR_ISSUER_CONFIRMATION',
    automatedApi: false,
    issuerConfirmationAvailable: true,
    sourceNote: 'SACPCMP states statutory registration applies to specified professional construction management categories. Do not apply this requirement to every construction trade.'
  })
});

const TRADE_ALIASES = Object.freeze({
  GAS: 'GAS',
  'GAS INSTALLATION': 'GAS',
  'GAS FITTING': 'GAS',
  PLUMBER: 'PLUMBING',
  PLUMBING: 'PLUMBING',
  'ELECTRICAL CONTRACTOR': 'ELECTRICAL',
  ELECTRICIAN: 'ELECTRICAL',
  ELECTRICAL: 'ELECTRICAL',
  'CONSTRUCTION MANAGER': 'CONSTRUCTION_MANAGEMENT',
  'CONSTRUCTION PROJECT MANAGER': 'CONSTRUCTION_MANAGEMENT'
});

export function resolveSouthAfricanTradeAuthority(trade) {
  const key = String(trade || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const authorityKey = TRADE_ALIASES[key];
  if (!authorityKey) return {
    supported: false,
    code: 'TRADE_AUTHORITY_NOT_MAPPED',
    jurisdiction: 'ZA',
    requiresManualAuthorityMapping: true
  };
  const authority = SOUTH_AFRICAN_TRADE_AUTHORITIES[authorityKey];
  return { supported: true, authorityKey, authority };
}

export function listSouthAfricanTradeAuthorities() {
  return Object.entries(SOUTH_AFRICAN_TRADE_AUTHORITIES).map(([key, authority]) => ({
    key,
    id: authority.id,
    name: authority.name,
    scopes: [...authority.scopes],
    verificationRoute: authority.verificationRoute,
    automatedApi: authority.automatedApi,
    officialRegisterUrl: authority.officialRegisterUrl
  }));
}
