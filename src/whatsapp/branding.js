export const MRAI_BRAND = Object.freeze({
  name: 'mrAI™',
  tagline: 'Ask • Get It • Done',
  descriptor: 'Your Personal AI Assistant on WhatsApp',
  primaryChannel: 'whatsapp',
  customerHome: 'whatsapp'
});

export function brandWhatsAppText(value, { signature = true } = {}) {
  const text = String(value ?? '').trim();
  if (!text) return text;
  if (!signature || /(?:^|\n)[—-]\s*mrAI™\s*$/i.test(text)) return text;
  return `${text}\n\n— mrAI™`;
}

export function renderMrAIWelcome() {
  return [
    '*mrAI™*',
    '*Ask • Get It • Done*',
    '',
    'Your Personal AI Assistant on WhatsApp.',\n    'Welcome. Your personal AI assistant on WhatsApp.',
    '',
    'Tell me what you need. I can help with everyday life, family, work and business.',
    '',
    'Just ask in your own words. I will help you take it forward, explain any steps that need your approval, and keep you updated here on WhatsApp.',
    '',
    'First, what should I call you?'
  ].join('\n');
}
