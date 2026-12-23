/**
 * Shared policy for choosing the managed Browser Run transport.
 *
 * When all secure dependencies exist, the managed applicant-controlled live
 * view allows the user to authenticate in the official portal while Core
 * retains the same short-lived browser session for permitted continuation.
 * A direct official URL remains the fallback. Operators may explicitly disable
 * managed mode; it is never enabled without every required dependency.
 */
export function shouldUseManagedGovernmentPortalHandoff({
  enabled = true,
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
