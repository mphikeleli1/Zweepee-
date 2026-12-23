/**
 * Shared policy for choosing the managed Browser Run transport.
 *
 * The default is always an applicant-operated official URL on the user's own
 * device. A managed browser is an explicit opt-in deployment mode only.
 */
export function shouldUseManagedGovernmentPortalHandoff({
  enabled = false,
  officialPortalUrl = null,
  browser = null,
  sessionStore = null,
  responseEncryptionKey = null
} = {}) {
  return enabled === true &&
    typeof officialPortalUrl === 'string' &&
    officialPortalUrl.startsWith('https://') &&
    Boolean(browser) &&
    Boolean(sessionStore) &&
    typeof responseEncryptionKey === 'string' &&
    responseEncryptionKey.length >= 32;
}
