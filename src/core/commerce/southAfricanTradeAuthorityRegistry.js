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
  'GAS PRACTITIONER': 'GAS',
  'GAS INSTALLER': 'GAS',
  'GAS FITTER': 'GAS',
  'LPG INSTALLER': 'GAS',
  'LPG GAS INSTALLER': 'GAS',
  'REFRIGERANT GAS PRACTITIONER': 'GAS',
  PLUMBER: 'PLUMBING',
  PLUMBING: 'PLUMBING',
  'PLUMBING CONTRACTOR': 'PLUMBING',
  'LICENSED PLUMBER': 'PLUMBING',
  'REGISTERED PLUMBER': 'PLUMBING',
  'ELECTRICAL CONTRACTOR': 'ELECTRICAL',
  'ELECTRICAL INSTALLATION CONTRACTOR': 'ELECTRICAL',
  'REGISTERED ELECTRICAL CONTRACTOR': 'ELECTRICAL',
  'ELECTRICAL INSTALLER': 'ELECTRICAL',
  ELECTRICIAN: 'ELECTRICAL',
  ELECTRICAL: 'ELECTRICAL',
  'CONSTRUCTION MANAGER': 'CONSTRUCTION_MANAGEMENT',
  'CONSTRUCTION PROJECT MANAGER': 'CONSTRUCTION_MANAGEMENT'
});

export function resolveSouthAfricanTradeAuthority(trade) {
  const key = String(trade || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const normalized = key.replace(/[^A-Z0-9]+/g, ' ').trim();
  const authorityKey = TRADE_ALIASES[key] || TRADE_ALIASES[normalized];
  if (authorityKey) {
    const authority = SOUTH_AFRICAN_TRADE_AUTHORITIES[authorityKey];
    return { supported: true, authorityKey, authority };
  }

  // Do not let an unrecognised spelling or composite trade description bypass
  // a statutory authority check by falling through to a general partner.
  const statutorySignals = [
    { key: 'GAS', pattern: /\b(GAS PRACTITIONER|GAS INSTALLER|GAS FITTER|GAS INSTALLATION|GAS FITTING|LPG|NATURAL GAS|REFRIGERANT GAS|COMPRESSED GAS|GAS)\b/ },
    { key: 'PLUMBING', pattern: /\b(PLUMBER|PLUMBING|PIRB)\b/ },
    { key: 'ELECTRICAL', pattern: /\b(ELECTRICIAN|ELECTRICAL)\b/ },
    { key: 'CONSTRUCTION_MANAGEMENT', pattern: /\b(CONSTRUCTION (PROJECT )?MANAGER|CONSTRUCTION MANAGEMENT|CONSTRUCTION PROJECT MANAGEMENT|SACPCMP)\b/ }
  ];
  const detected = statutorySignals.filter((signal) => signal.pattern.test(normalized)).map((signal) => signal.key);
  if (detected.length === 1) {
    const mappedAuthority = SOUTH_AFRICAN_TRADE_AUTHORITIES[detected[0]];
    return { supported: true, authorityKey: detected[0], authority: mappedAuthority, matchedBy: 'STATUTORY_SCOPE_SIGNAL' };
  }
  if (detected.length > 1) return {
    supported: false, code: 'TRADE_MULTIPLE_STATUTORY_AUTHORITIES_REQUIRE_MAPPING',
    jurisdiction: 'ZA', requiresStatutoryAuthorityReview: true,
    authorityKeys: detected
  };
  return {
    supported: false, code: 'TRADE_AUTHORITY_NOT_MAPPED',
    jurisdiction: 'ZA', requiresStatutoryAuthorityReview: false
  };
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
