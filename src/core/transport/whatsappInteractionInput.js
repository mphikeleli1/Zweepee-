/**
 * Convert provider-native WhatsApp interactions into a bounded natural-language
 * description for Core interpretation. This does not authorize or execute them.
 * Text captions and typed metadata are retained together to preserve multi-intent
 * messages rather than allowing a button/location payload to erase user wording.
 */
export function buildCoreInterpretationInput({
  messageText = '',
  buttonPayload = null,
  location = null,
  storedSelection = null
} = {}) {
  const parts = [];
  const text = typeof messageText === 'string' ? messageText.trim() : '';
  if (text) parts.push('User message: ' + text);

  if (buttonPayload) {
    const button = String(buttonPayload).trim().slice(0, 500);
    if (button) {
      parts.push('The user selected the interactive WhatsApp option "' + button +
        '" in response to the current mrAI question. Interpret it using the active journey context; do not treat it as permission for any unrelated action.');
    }
  }

  if (location && typeof location === 'object') {
    const latitude = Number(location.latitude);
    const longitude = Number(location.longitude);
    if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
      const address = typeof location.address === 'string' ? location.address.trim().slice(0, 500) : '';
      parts.push('The user shared a WhatsApp location pin' +
        (address ? ' with the displayed address "' + address + '"' : '') +
        ' (latitude ' + latitude + ', longitude ' + longitude +
        '). Interpret it only in the context of the active request; it is not approval for an action.');
    }
  }

  if (storedSelection && typeof storedSelection === 'object') {
    const index = Number(storedSelection.index);
    const source = storedSelection.source === 'GMAIL' ? 'Gmail inbox' :
      storedSelection.source === 'DRIVE' ? 'Google Drive' : '';
    if (Number.isInteger(index) && index >= 1 && source) {
      parts.push('The user selected result number ' + index + ' from the previously displayed saved ' +
        source + ' results. Treat this as a state-bound selection in the existing task, not a new request.');
    }
  }
  return parts.join('\n');
}
