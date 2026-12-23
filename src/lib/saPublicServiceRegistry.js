/**
 * Single source of truth for canonical South African public-service guide routing.
 * Aliases resolve only to an existing source-backed guide; unknown services stay unconfigured.
 */
import { getHeavyweightGuide } from './heavyweightGuides.js';

const ALIASES = Object.freeze({
  HOME_AFFAIRS: 'HOME_AFFAIRS', DHA: 'HOME_AFFAIRS', EHOMEAFFAIRS: 'HOME_AFFAIRS',
  SASSA: 'SASSA', SOCIAL_GRANTS: 'SASSA', SOCIAL_GRANT: 'SASSA',
  NSFAS: 'NSFAS', STUDENT_FUNDING: 'NSFAS',
  SARS: 'SARS', TAX: 'SARS', TAX_SARS: 'SARS',
  CIPC: 'CIPC', COMPANY_REGISTRATION: 'CIPC', BUSINESS_REGISTRATION: 'CIPC',
  MUNICIPAL: 'MUNICIPAL', MUNICIPALITY: 'MUNICIPAL', MUNICIPAL_SERVICES: 'MUNICIPAL',
  CITY_OF_JOHANNESBURG: 'MUNICIPAL', JOHANNESBURG: 'MUNICIPAL', JOBURG: 'MUNICIPAL',
  CITY_OF_TSHWANE: 'MUNICIPAL', TSHWANE: 'MUNICIPAL', PRETORIA: 'MUNICIPAL',
  EKURHULENI: 'MUNICIPAL', CITY_POWER: 'MUNICIPAL', CITY_OF_CAPE_TOWN: 'MUNICIPAL',
  CCMA: 'CCMA', LABOUR_DISPUTE: 'CCMA', LABOUR: 'CCMA',
  LICENSING: 'LICENSING', LICENCE: 'LICENSING', PERMIT: 'LICENSING', PERMITS: 'LICENSING',
  BUSINESS_REGULATORY: 'BUSINESS_REGULATORY', BUSINESS_APPROVAL: 'BUSINESS_REGULATORY',
  BUSINESS_LICENCE: 'BUSINESS_REGULATORY', REGULATORY_APPROVAL: 'BUSINESS_REGULATORY',
  AGRICULTURE: 'AGRICULTURE', FARMING: 'AGRICULTURE', AGRICULTURAL_SUPPORT: 'AGRICULTURE',
  TENDERS: 'TENDERS', PUBLIC_TENDERS: 'TENDERS', PROCUREMENT: 'TENDERS',
  RENTAL_HOUSING: 'RENTAL_HOUSING', RENTAL_DISPUTE: 'RENTAL_HOUSING', TENANCY_DISPUTE: 'RENTAL_HOUSING',
  HEALTH: 'HEALTH', HEALTH_REGULATOR: 'HEALTH', PRACTITIONER_COMPLAINT: 'HEALTH', MEDICAL_SCHEME_COMPLAINT: 'HEALTH',
  LEGAL: 'LEGAL', LEGAL_AID: 'LEGAL', LEGAL_SUPPORT: 'LEGAL'
});

const EXECUTION_POLICIES = Object.freeze({
  HOME_AFFAIRS: Object.freeze({
    portal: Object.freeze({ host: 'myhomeaffairsonline.dha.gov.za', url: 'https://myhomeaffairsonline.dha.gov.za/' }),
    submissionAction: 'SUBMIT_APPLICATION'
  }),
  SASSA: Object.freeze({
    portal: Object.freeze({ host: 'services.sassa.gov.za', url: 'https://services.sassa.gov.za/portal/r/sassa/sassa/home' }),
    submissionAction: 'SUBMIT_APPLICATION'
  }),
  SARS: Object.freeze({
    portal: Object.freeze({ host: 'www.sars.gov.za', url: 'https://www.sars.gov.za/' }),
    submissionAction: 'SUBMIT_TAX_FILING'
  }),
  CIPC: Object.freeze({
    portal: Object.freeze({ host: 'www.cipc.co.za', url: 'https://www.cipc.co.za/' }),
    submissionAction: 'SUBMIT_CIPC_FILING'
  }),
  CCMA: Object.freeze({
    portal: Object.freeze({ host: 'www.ccma.org.za', url: 'https://www.ccma.org.za/' }),
    submissionAction: 'SUBMIT_CCMA_REFERRAL'
  }),
  NSFAS: Object.freeze({ submissionAction: 'SUBMIT_APPLICATION' }),
  MUNICIPAL: Object.freeze({ submissionAction: 'SUBMIT_MUNICIPAL_REQUEST' })
});

const normalize = (value) => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_');

export function resolveSaPublicServiceDestination(value) {
  const canonical = ALIASES[normalize(value)] || null;
  return canonical && getHeavyweightGuide(canonical) ? canonical : null;
}

export function getSaPublicServiceExecutionPolicy(destination) {
  const canonical = resolveSaPublicServiceDestination(destination);
  if (!canonical) return null;
  const policy = EXECUTION_POLICIES[canonical] || {};
  return Object.freeze({
    ...policy,
    directProvider: 'sa-government-direct-' + canonical.toLowerCase().replace(/_/g, '-')
  });
}

export function isSupportedSaPublicServiceAction(destination, action) {
  const policy = getSaPublicServiceExecutionPolicy(destination);
  return Boolean(policy?.submissionAction && policy.submissionAction === String(action || '').trim());
}

export function getSaPublicServiceGuide(destination) {
  const canonical = resolveSaPublicServiceDestination(destination);
  return canonical ? getHeavyweightGuide(canonical) : null;
}

export const SA_PUBLIC_SERVICE_DESTINATIONS = Object.freeze(
  [...new Set(Object.values(ALIASES))].filter((destination) => Boolean(getHeavyweightGuide(destination)))
);
