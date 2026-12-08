/**
 * Verified official submission-channel directory.
 *
 * These are official destinations and documented access modes, not claims
 * that mrAI has credentials, API access, or permission to submit.
 */
export const SA_SUBMISSION_CHANNELS = Object.freeze({
  HOME_AFFAIRS: {
    provider: 'Department of Home Affairs',
    mode: 'OFFICIAL_PORTAL',
    status: 'USER_SESSION_REQUIRED',
    portalUrls: [
      'https://myhomeaffairsonline.dha.gov.za/',
      'https://ehome.dha.gov.za/eHomeAffairsV3'
    ],
    apiStatus: 'NO_PUBLIC_SUBMISSION_API_VERIFIED',
    note: 'My Home Affairs Online covers selected services and branch appointments; eHomeAffairs supports eligible Smart ID and passport applications. Branch biometrics may still be required.'
  },
  SASSA: {
    provider: 'South African Social Security Agency',
    mode: 'OFFICIAL_PORTAL',
    status: 'USER_SESSION_REQUIRED',
    portalUrls: ['https://services.sassa.gov.za/portal/r/sassa/sassa/home/'],
    apiStatus: 'NO_PUBLIC_SUBMISSION_API_VERIFIED',
    note: 'The official portal supports account registration, grant information and application guidance. Identity checks stay on the official SASSA channel.'
  },
  SARS: {
    provider: 'South African Revenue Service',
    mode: 'EFILING_OR_APPROVED_SPECIALIST_CHANNEL',
    status: 'TAXPAYER_OR_AUTHORISED_REPRESENTATIVE_REQUIRED',
    portalUrls: ['https://www.sarsefiling.co.za/'],
    apiStatus: 'SPECIALISED_THIRD_PARTY_DATA_CHANNELS_ONLY',
    note: 'SARS documents eFiling, HTTPS Secure Web and Connect:Direct for defined third-party data submissions. These are not a general public API for arbitrary personal tax returns or disputes.'
  },
  CIPC: {
    provider: 'Companies and Intellectual Property Commission',
    mode: 'OFFICIAL_PORTAL_AND_APIVERSE',
    status: 'USER_SESSION_REQUIRED',
    portalUrls: ['https://www.bizportal.gov.za/', 'https://eservices.cipc.co.za/'],
    developerUrl: 'https://developer.cipc.co.za/',
    apiStatus: 'COMPANIES_API_READ_ONLY_FILING_API_COMING_SOON',
    note: 'CIPC APIVerse documents OAuth 2.0 and a read-only Companies API; its Filing API is marked Coming Soon. Filing must use an authorised CIPC portal until the filing API is released and approved access is obtained.'
  },
  RENTAL_HOUSING: {
    provider: 'Provincial Rental Housing Tribunals',
    mode: 'PROVINCIAL_OFFICIAL_CHANNEL',
    status: 'PROVINCE_SPECIFIC_ROUTE_REQUIRED',
    portalUrls: ['https://www.gov.za/'],
    apiStatus: 'NO_NATIONAL_SUBMISSION_API_VERIFIED',
    note: 'Complaint forms and filing routes vary by province; identify the responsible provincial department before lodging.'
  },
  TENDERS: {
    provider: 'National Treasury eTenders and procuring entities',
    mode: 'TENDER_SPECIFIC_SUBMISSION_CHANNEL',
    status: 'TENDER_NOTICE_ROUTE_REQUIRED',
    portalUrls: ['https://www.etenders.gov.za/'],
    apiStatus: 'NO_GENERAL_BID_SUBMISSION_API_VERIFIED',
    note: 'The tender notice determines whether bids are submitted through eTenders, an entity portal, or another specified channel.'
  }
});

export function getSubmissionChannel(destinationId) {
  const channel = SA_SUBMISSION_CHANNELS[String(destinationId || '').toUpperCase()];
  return channel ? { ...channel, portalUrls: [...channel.portalUrls] } : null;
}
