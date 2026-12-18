import { WhatsAppTransportAdapter } from '../../whatsapp/transport.js';

const GREEN_CHAT = /^\d{7,15}@c\.us$/;

export function createGreenApiProjectReminderSender({ env, fetchImpl } = {}) {
  const transport = new WhatsAppTransportAdapter('GREEN_API', env, fetchImpl);
  return async function sendProjectReminder({
    provider, recipientAddress, message
  } = {}) {
    if (provider !== 'GREEN_API' || typeof recipientAddress !== 'string' ||
        !GREEN_CHAT.test(recipientAddress) || typeof message !== 'string' ||
        !message.trim() || message.length > 2000) {
      throw new Error('PROJECT_REMINDER_PROVIDER_INPUT_INVALID');
    }
    // Green-API does not provide an idempotency-key contract for sendMessage.
    // The caller therefore quarantines every ambiguous provider outcome.
    return transport.sendMessage(recipientAddress, message);
  };
}
