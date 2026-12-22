import { brandWhatsAppText } from './branding.js';
import { enforceUserFacingLanguage } from '../core/communication/userFacingLanguagePolicy.js';

const MAX_PROVIDER_RESPONSE_BYTES = 16 * 1024;
const GREEN_API_SEND_TIMEOUT_MS = 7000;

async function readProviderJsonLimited(response, maxBytes = MAX_PROVIDER_RESPONSE_BYTES) {
  const declared = response?.headers?.get?.('content-length');
  if (declared !== null && declared !== undefined &&
      (!/^\d+$/.test(declared) || Number(declared) > maxBytes)) {
    try { await response.body?.cancel?.(); } catch {}
    throw new Error('Green-API response exceeded the permitted size.');
  }
  if (!response?.body?.getReader) {
    let text;
    try { text = await response.text(); } catch {
      throw new Error('Green-API returned an unreadable response.');
    }
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw new Error('Green-API response exceeded the permitted size.');
    }
    try {
      const value = JSON.parse(text);
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
      return value;
    } catch {
      throw new Error('Green-API returned invalid JSON.');
    }
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error('Green-API response exceeded the permitted size.');
      }
      chunks.push(value);
    }
  } catch (error) {
    try { await reader.cancel(); } catch {}
    throw error;
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try {
    const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new Error('Green-API returned invalid JSON.');
  }
}


// A successful Green-API HTTP response means the send was accepted. Some
// provider responses include oversized diagnostic payloads; in that case keep
// the acceptance result but omit the optional message ID rather than turning a
// successful send into a webhook failure.
async function readGreenApiSendReceipt(response) {
  try {
    return await readProviderJsonLimited(response);
  } catch (error) {
    if (error?.message === 'Green-API response exceeded the permitted size.') return {};
    throw error;
  }
}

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
    this.fetchImpl = (...args) => fetchImpl(...args);
  }

  // Shows WhatsApp's native typing indicator without sending a placeholder message.
  // Green-API supports a 1–20 second typing notification; other providers are no-ops.
  async sendTyping(toPhoneNumber, typingTime = 20000) {
    if (this.providerType !== 'GREEN_API') return { success: false, unsupported: true };
    const instanceId = this.env?.GREEN_API_INSTANCE_ID;
    const token = this.env?.GREEN_API_TOKEN;
    const apiUrl = this.env?.GREEN_API_URL;
    if (!instanceId || !token || !apiUrl) {
      throw new Error('Green-API typing indicator is not configured.');
    }
    const duration = Math.max(1000, Math.min(20000, Math.round(Number(typingTime) || 20000)));
    const baseUrl = String(apiUrl).replace(/\/+$/, '');
    const url = `${baseUrl}/waInstance${encodeURIComponent(instanceId)}/sendTyping/${encodeURIComponent(token)}`;
    const response = await this.fetchWithDeadline(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: toChatId(toPhoneNumber), typingTime: duration })
    });
    if (!response.ok) {
      throw new Error(`Green-API typing indicator failed (HTTP ${response.status}).`);
    }
    return { success: true, provider: 'GREEN_API', typingTime: duration };
  }

  async sendMessage(toPhoneNumber, messagePayload) {
    const renderedText = typeof messagePayload === 'string'
      ? brandWhatsAppText(messagePayload)
      : this.renderText(messagePayload);
    const text = enforceUserFacingLanguage(renderedText);

    if (this.providerType === 'GREEN_API') {
      if (typeof messagePayload?.imageUrl === 'string' && messagePayload.imageUrl) {
        return this.sendGreenApiFile(toPhoneNumber, messagePayload.imageUrl, 'mrai-logo.jpg', text);
      }
      return this.sendGreenApiText(toPhoneNumber, text);
    }

    // Apply the same mrAI™ signature consistently across every provider.
    // Keep interactive controls intact while replacing only their display text.
    if (typeof messagePayload === 'string') {
      return this.sendTextMessage(toPhoneNumber, text);
    }
    return this.sendInteractiveMessage(toPhoneNumber, {
      ...messagePayload,
      text
    });
  }

  renderText(payload) {
    const text = typeof payload?.text === 'string' ? payload.text : '';
    const buttons = Array.isArray(payload?.buttons) ? payload.buttons : [];
    if (!buttons.length) return brandWhatsAppText(text);
    const choices = buttons
      .map((button) => button?.reply?.fullTitle || button?.reply?.title || button?.title)
      .filter(Boolean);
    return brandWhatsAppText(choices.length ? `${text}\n\n━━━━━━━━━━━━━━━━\n*👇 YOUR OPTIONS*\n\n${choices.map((choice, i) => `${['1️⃣','2️⃣','3️⃣','4️⃣','5️⃣','6️⃣'][i] || `${i + 1}.`} ${choice}`).join('\n\n')}\n\n_Reply with the option you want._` : text);
  }

  async fetchWithDeadline(url, options, timeoutMs = GREEN_API_SEND_TIMEOUT_MS) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const startedAt = Date.now();
    let timeoutId;
    try {
      const request = this.fetchImpl(url, {
        ...options,
        ...(controller ? { signal: controller.signal } : {})
      });
      const timeout = new Promise((_, reject) => {
        timeoutId = setTimeout(() => {
          try { controller?.abort(); } catch {}
          const error = new Error('Green-API request timed out.');
          error.code = 'GREEN_API_TIMEOUT';
          reject(error);
        }, timeoutMs);
      });
      return await Promise.race([request, timeout]);
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
      console.log('[whatsapp-timing] stage=greenapi_http duration_ms=' + (Date.now() - startedAt));
    }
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
    const response = await this.fetchWithDeadline(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: toChatId(toPhoneNumber), message: text })
    });
    if (!response.ok) {
      // Do not include the response body or URL: Green-API errors/URLs may expose credentials.
      throw new Error(`Green-API send failed (HTTP ${response.status}). Check the instance status and API settings.`);
    }
    const result = await readGreenApiSendReceipt(response);
    return { success: true, provider: 'GREEN_API', messageId: typeof result.idMessage === 'string' ? result.idMessage.slice(0, 256) : null, timestamp: Date.now() };
  }


  async sendInteractiveButtonsReply(toPhoneNumber, payload) {
    if (this.providerType !== 'GREEN_API') {
      throw new Error('Interactive reply buttons are currently supported only by Green-API.');
    }
    const bodyText = typeof payload?.text === 'string' ? payload.text.trim() : '';
    const buttons = Array.isArray(payload?.buttons) ? payload.buttons : [];
    if (!bodyText || bodyText.length > 20000 || buttons.length < 1 || buttons.length > 3) {
      throw new TypeError('Interactive approval message must contain text and between one and three buttons.');
    }
    const safeButtons = buttons.map((button) => {
      const buttonId = button?.buttonId;
      const buttonText = button?.buttonText;
      if (typeof buttonId !== 'string' || !/^[A-Za-z0-9:_-]{1,160}$/.test(buttonId) ||
          typeof buttonText !== 'string' || !buttonText.trim() || buttonText.length > 25) {
        throw new TypeError('Interactive reply button is invalid.');
      }
      return { buttonId, buttonText: buttonText.trim() };
    });
    const instanceId = this.env?.GREEN_API_INSTANCE_ID;
    const token = this.env?.GREEN_API_TOKEN;
    const apiUrl = this.env?.GREEN_API_URL;
    if (!instanceId || !token || !apiUrl) {
      throw new Error('Green-API is not configured. Add GREEN_API_INSTANCE_ID, GREEN_API_TOKEN, and GREEN_API_URL as Worker secrets/variables.');
    }
    const baseUrl = String(apiUrl).replace(/\/+$/, '');
    const url = `${baseUrl}/waInstance${encodeURIComponent(instanceId)}/sendInteractiveButtonsReply/${encodeURIComponent(token)}`;
    const response = await this.fetchWithDeadline(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chatId: toChatId(toPhoneNumber),
        body: brandWhatsAppText(bodyText),
        ...(typeof payload.header === 'string' && payload.header.trim() ? { header: payload.header.trim().slice(0, 60) } : {}),
        ...(typeof payload.footer === 'string' && payload.footer.trim() ? { footer: payload.footer.trim().slice(0, 60) } : {}),
        buttons: safeButtons
      })
    });
    if (!response.ok) {
      throw new Error(`Green-API interactive button send failed (HTTP ${response.status}). Check the instance status and API settings.`);
    }
    const result = await readGreenApiSendReceipt(response);
    return {
      success: true, provider: 'GREEN_API',
      messageId: typeof result.idMessage === 'string' ? result.idMessage.slice(0, 256) : null,
      timestamp: Date.now(), interactive: true
    };
  }

  async sendGreenApiFile(toPhoneNumber, urlFile, fileName, caption) {
    const instanceId = this.env?.GREEN_API_INSTANCE_ID;
    const token = this.env?.GREEN_API_TOKEN;
    const apiUrl = this.env?.GREEN_API_URL;
    if (!instanceId || !token || !apiUrl) {
      throw new Error('Green-API is not configured. Add GREEN_API_INSTANCE_ID, GREEN_API_TOKEN, and GREEN_API_URL as Worker secrets/variables.');
    }
    let parsedUrl;
    try { parsedUrl = new URL(urlFile); } catch { throw new Error('The WhatsApp document URL is invalid.'); }
    if (parsedUrl.protocol !== 'https:' || parsedUrl.username || parsedUrl.password) {
      throw new Error('The WhatsApp document must use a public HTTPS URL.');
    }
    const baseUrl = String(apiUrl).replace(/\/+$/, '');
    const url = `${baseUrl}/waInstance${encodeURIComponent(instanceId)}/sendFileByUrl/${encodeURIComponent(token)}`;
    const response = await this.fetchWithDeadline(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId: toChatId(toPhoneNumber), urlFile: parsedUrl.href, fileName, caption: String(caption || '').slice(0, 1024) })
    });
    if (!response.ok) {
      throw new Error(`Green-API file send failed (HTTP ${response.status}). Check the instance status and public asset URL.`);
    }
    const result = await readGreenApiSendReceipt(response);
    return { success: true, provider: 'GREEN_API', messageId: typeof result.idMessage === 'string' ? result.idMessage.slice(0, 256) : null, timestamp: Date.now(), media: /\.(?:png|jpe?g|gif|webp)$/i.test(String(fileName || '')) ? 'IMAGE' : 'FILE' };
  }

  /** Asks Green API whether a number has WhatsApp. Returns true/false, or null when it could not be checked. */
  async checkWhatsapp(toPhoneNumber) {
    try {
      const instanceId = this.env?.GREEN_API_INSTANCE_ID; const token = this.env?.GREEN_API_TOKEN; const apiUrl = this.env?.GREEN_API_URL;
      if (this.providerType !== 'GREEN_API' || !instanceId || !token || !apiUrl) return null;
      const digits = String(toPhoneNumber).replace(/\D/g, '');
      const url = `${String(apiUrl).replace(/\/+$/, '')}/waInstance${encodeURIComponent(instanceId)}/checkWhatsapp/${encodeURIComponent(token)}`;
      const response = await this.fetchWithDeadline(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phoneNumber: Number(digits) }) });
      if (!response.ok) return null;
      const result = await readProviderJsonLimited(response);
      return typeof result.existsWhatsapp === 'boolean' ? result.existsWhatsapp : null;
    } catch { return null; }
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

function asObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

function firstString(...values) {
  return values.find((value) => typeof value === 'string' && value.trim()) || '';
}

/** Safely normalize common Green-API incoming-message envelope variants. */
export function parseGreenApiIncoming(body) {
  const envelope = asObject(body);
  if (envelope.typeWebhook !== 'incomingMessageReceived') return null;

  const senderData = asObject(envelope.senderData);
  const sender = firstString(senderData.chatId, senderData.sender);
  if (!sender || sender.endsWith('@g.us')) return null; // Only reply to direct chats.

  const messageData = asObject(envelope.messageData);
  const textData = asObject(messageData.textMessageData);
  const extendedText = asObject(messageData.extendedTextMessageData);
  const quotedMessage = asObject(messageData.quotedMessage);
  const buttonsResponse = asObject(messageData.buttonsResponseMessage);
  const templateReply = asObject(messageData.templateButtonReplyMessage);
  const interactiveResponse = asObject(messageData.interactiveButtonsResponse);
  const locationData = asObject(messageData.locationMessageData);
  const fileData = asObject(messageData.fileMessageData);
  const typeMessage = String(messageData.typeMessage || '');
  const isAudio = typeMessage === 'audioMessage' || /^audio\//i.test(String(fileData.mimeType || ''));
  const audio = isAudio && typeof fileData.downloadUrl === 'string' && fileData.downloadUrl
    ? { url: fileData.downloadUrl, mimeType: String(fileData.mimeType || 'audio/ogg') }
    : null;
  const mediaKind = ['imageMessage', 'videoMessage', 'documentMessage'].includes(typeMessage) ? typeMessage.replace('Message', '') : null;
  const media = mediaKind && typeof fileData.downloadUrl === 'string' && fileData.downloadUrl
    ? { kind: mediaKind, url: fileData.downloadUrl, mimeType: String(fileData.mimeType || ''), fileName: String(fileData.fileName || '') }
    : null;

  const text = firstString(
    textData.textMessage,
    textData.text,
    extendedText.text,
    extendedText.textMessage,
    quotedMessage.textMessage,
    quotedMessage.text
  );
  const buttonPayload = firstString(
    buttonsResponse.buttonId, buttonsResponse.selectedButtonId,
    templateReply.selectedId, interactiveResponse.selectedId
  ) || null;

  const latitude = Number(locationData.latitude);
  const longitude = Number(locationData.longitude);
  const locationObj = Number.isFinite(latitude) && Number.isFinite(longitude)
    ? { latitude, longitude, address: firstString(locationData.address, locationData.name) }
    : null;

  // Green-API uses distinct *MessageData objects for media. Forward a safe
  // description/caption into the existing chat flow; never retain or log media URLs.
  const mediaTypes = [
    ['imageMessageData', 'image'],
    ['documentMessageData', 'document'],
    ['videoMessageData', 'video'],
    ['audioMessageData', 'audio'],
    ['voiceMessageData', 'voice message'],
    ['stickerMessageData', 'sticker']
  ];
  let normalizedText = text;
  if (!normalizedText) {
    for (const [field, label] of mediaTypes) {
      const media = asObject(messageData[field]);
      if (Object.keys(media).length) {
        const caption = firstString(media.caption, media.text);
        normalizedText = caption ? `${label}: ${caption}` : `The user sent a ${label}.`;
        break;
      }
    }
  }

  // Real Green-API media arrives under fileMessageData (not the *MessageData names above).
  let unsupportedMedia = null;
  if (media && !normalizedText) {
    const caption = firstString(fileData.caption);
    normalizedText = caption ? `${mediaKind}: ${caption}` : `The user sent a ${mediaKind}.`;
  }

  if (!normalizedText && !audio && mediaKind && !media) {
    const caption = firstString(fileData.caption);
    if (caption) normalizedText = `${mediaKind}: ${caption}`;
    else unsupportedMedia = mediaKind;
  }
  if (!normalizedText.trim() && !buttonPayload && !locationObj && !audio && !unsupportedMedia && !media) return null;
  const parsed = {
    sender: sender.replace(/@c\.us$/, ''),
    messageText: normalizedText,
    buttonPayload,
    locationObj
  };
  const messageId = firstString(envelope.idMessage, messageData.idMessage);
  if (messageId) parsed.messageId = messageId;
  if (audio) parsed.audio = audio;
  if (unsupportedMedia) parsed.unsupportedMedia = unsupportedMedia;
  if (media) parsed.media = media;
  return parsed;
}
