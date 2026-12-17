/**
 * Convert provider-native WhatsApp interactions into a bounded natural-language
 * description for Core interpretation. This does not authorize or execute them.
 * Plain text is returned byte-for-byte (after trimming) so existing evidence
 * spans remain grounded. Captions are combined with typed metadata, never lost.
 */
export function buildCoreInterpretationInput({
  messageText = '',
  buttonPayload = null,
  location = null,
  storedSelection = null
} = {}) {
  const text = typeof messageText === 'string' ? messageText.trim() : '';
  const button = buttonPayload ? String(buttonPayload).trim().slice(0, 500) : '';
  const latitude = location && typeof location === 'object' ? Number(location.latitude) : NaN;
  const longitude = location && typeof location === 'object' ? Number(location.longitude) : NaN;
  const hasLocation = Number.isFinite(latitude) && Number.isFinite(longitude);
  const index = Number(storedSelection?.index);
  const source = storedSelection?.source === 'GMAIL' ? 'Gmail inbox' :
    storedSelection?.source === 'DRIVE' ? 'Google Drive' : '';
  const hasSelection = Number.isInteger(index) && index >= 1 && !!source;

  // Keep normal text and numbered choices exact; selection context is supplied
  // separately to the interpreter so evidence remains grounded in the user's "1".
  if (!button && !hasLocation && !hasSelection) return text;
  if (hasSelection && !button && !hasLocation) return text;

  const parts = [];
  if (text) parts.push('User message: ' + text);
  if (button) {
    parts.push('The user selected the interactive WhatsApp option "' + button +
      '" in response to the current mrAI question. Interpret it using the active journey context; do not treat it as permission for any unrelated action.');
  }
  if (hasLocation) {
    const address = typeof location.address === 'string' ? location.address.trim().slice(0, 500) : '';
    parts.push('The user shared a WhatsApp location pin' +
      (address ? ' with the displayed address "' + address + '"' : '') +
      ' (latitude ' + latitude + ', longitude ' + longitude +
      '). Interpret it only in the context of the active request; it is not approval for an action.');
  }
  if (hasSelection) {
    parts.push('The user selected result number ' + index + ' from the previously displayed saved ' +
      source + ' results. Treat this as a state-bound selection in the existing task, not a new request.');
  }
  return parts.join('\n');
}
