export const MRAI_BRAND = Object.freeze({
  name: 'mrAI™',
  tagline: 'Ask • Get It • Done',
  descriptor: 'Your personal AI assistant on WhatsApp'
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
    'Welcome. Your personal AI assistant on WhatsApp.',
    '',
    'Tell me what you need. I can help you find opportunities, make bookings, shop, handle paperwork and much more.',
    '',
    'No complicated apps. Just WhatsApp.',
    '',
    'First, what should I call you?'
  ].join('\n');
}
