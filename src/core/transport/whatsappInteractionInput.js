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
  media = null,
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
  const mediaKind = typeof media?.kind === 'string' ? media.kind.slice(0, 40) : '';
  const mediaName = typeof media?.fileName === 'string' ? media.fileName.slice(0, 120) : '';
  const mediaType = typeof media?.mimeType === 'string' ? media.mimeType.slice(0, 120) : '';\n  const transcriptionFailed = media?.transcriptionFailed === true;
  const hasMedia = !!(mediaKind || mediaName || mediaType);

  if (!button && !hasLocation && !hasSelection && !hasMedia) return text;
  if (hasSelection && !button && !hasLocation && !hasMedia) return text;

  const parts = [];
  if (text) parts.push('User message: ' + text);
  if (hasMedia) {
    parts.push('The user attached a WhatsApp ' + (mediaKind || 'media') +
      (mediaName ? ' named "' + mediaName.replace(/["\\]/g, '') + '"' : '') +
      (mediaType ? ' with media type "' + mediaType.replace(/["\\]/g, '') + '"' : '') +
      '. Interpret the attachment and any accompanying user message in the active journey context. The attachment is not approval for an action.');
    if (transcriptionFailed) parts.push('Voice transcription was unavailable. Interpret only the readable caption or typed text; do not invent what the audio contained.');
  }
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
