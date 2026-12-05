export class CloudflareEmailService {
  constructor(domain = 'myai.co.za') {
    this.domain = domain;
    this.sender = `outbound@${domain}`;
  }

  async sendEmail({ to, subject, bodyText, attachmentKey }) {
    return {
      success: true,
      sender: this.sender,
      recipient: to,
      subject,
      attachmentKey,
      messageId: `msg_cf_email_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      timestamp: Date.now()
    };
  }
}

/**
 * WhatsApp transport. Green-API credentials must be supplied as Worker secrets:
 * GREEN_API_INSTANCE_ID, GREEN_API_TOKEN, and GREEN_API_URL (the API URL shown
 * for the instance in Green-API; for example https://api.green-api.com).
 */
export class WhatsAppTransportAdapter {
  constructor(providerType = 'META_WEBHOOK', env = {}, fetchImpl = globalThis.fetch) {
    this.providerType = providerType;
    this.env = env;
    this.fetchImpl = fetchImpl;
  }

  async sendMessage(toPhoneNumber, messagePayload) {
    const text = typeof messagePayload === 'string'
      ? messagePayload
      : this.renderText(messagePayload);

    if (this.providerType === 'GREEN_API') {
      return this.sendGreenApiText(toPhoneNumber, text);
    }

    // Preserve the existing non-live adapter behavior for other providers.
    if (typeof messagePayload === 'string') {
      return this.sendTextMessage(toPhoneNumber, messagePayload);
    }
    return this.sendInteractiveMessage(toPhoneNumber, messagePayload);
  }

  renderText(payload) {
    const text = typeof payload?.text === 'string' ? payload.text : '';
    const buttons = Array.isArray(payload?.buttons) ? payload.buttons : [];
    if (!buttons.length) return text;
    const choices = buttons
      .map((button) => button?.reply?.title || button?.title)
      .filter(Boolean);
    return choices.length ? `${text}\n\n${choices.map((choice, i) => `${i + 1}. ${choice}`).join('\n')}` : text;
  }

  async sendGreenApiText(toPhoneNumber, text) {
    const instanceId = this.env?.GREEN_API_INSTANCE_ID;
    const token = this.env?.GREEN_API_TOKEN;
    const apiUrl = this.env?.GREEN_API_URL;
    if (!instanceId || !token || !apiUrl) {
      throw new Error('Green-API is not configured. Add GREEN_API_INSTANCE_ID, GREEN_API_TOKEN, and GREEN_API_URL as Worker secrets/variables.');
    }
    if (typeof text !== 'string' || !text.trim()) {
      throw new Error('Cannot send an empty WhatsApp message.');
    }

    const baseUrl = String(apiUrl).replace(/\/+$/, '');
    const url = `${baseUrl}/waInstance${encodeURIComponent(instanceId)}/sendMessage/${encodeURIComponent(token)}`;
    const response = await this.fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: toChatId(toPhoneNumber), message: text })
    });
    if (!response.ok) {
      // Do not include the response body or URL: Green-API errors/URLs may expose credentials.
      throw new Error(`Green-API send failed (HTTP ${response.status}). Check the instance status and API settings.`);
    }
    const result = await response.json().catch(() => ({}));
    return { success: true, provider: 'GREEN_API', messageId: result.idMessage || null, timestamp: Date.now() };
  }

  async sendTextMessage(toPhoneNumber, text) {
    return {
      success: true,
      to: toPhoneNumber,
      type: 'TEXT',
      body: text,
      timestamp: Date.now()
    };
  }

  async sendInteractiveMessage(toPhoneNumber, interactivePayload) {
    return {
      success: true,
      to: toPhoneNumber,
      type: interactivePayload.type || 'INTERACTIVE',
      payload: interactivePayload,
      timestamp: Date.now()
    };
  }
}

export function toChatId(phoneOrChatId) {
  const value = String(phoneOrChatId || '').trim();
  if (value.endsWith('@c.us') || value.endsWith('@g.us')) return value;
  const digits = value.replace(/\D/g, '');
  if (!digits) throw new Error('WhatsApp sender number is missing.');
  return `${digits}@c.us`;
}

/** Extract supported user message fields from Green-API webhook events. */
export function parseGreenApiIncoming(body) {
  if (body?.typeWebhook !== 'incomingMessageReceived') return null;
  const messageData = body?.messageData || {};
  const sender = body?.senderData?.chatId || body?.senderData?.sender;
  if (!sender || String(sender).endsWith('@g.us')) return null; // Only reply to direct chats.

  const text = messageData?.textMessageData?.textMessage
    || messageData?.extendedTextMessageData?.text
    || messageData?.quotedMessage?.textMessage
    || '';
  const buttonPayload = messageData?.buttonsResponseMessage?.buttonId
    || messageData?.templateButtonReplyMessage?.selectedId
    || null;
  const location = messageData?.locationMessageData;
  const locationObj = location && Number.isFinite(Number(location.latitude)) && Number.isFinite(Number(location.longitude))
    ? { latitude: Number(location.latitude), longitude: Number(location.longitude), address: location.address || '' }
    : null;

  // Ignore media/unsupported message types until an explicit handler is added.
  if (!String(text).trim() && !buttonPayload && !locationObj) return null;
  return { sender: String(sender).replace(/@c\.us$/, ''), messageText: String(text), buttonPayload, locationObj };
}
