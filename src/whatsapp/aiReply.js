import { isProfessionalAdviceRequest, PROFESSIONAL_ADVICE_BLOCK_MESSAGE } from '../lib/professionalAdvicePolicy.js';
/**
 * Builds a reply from an AI interpretation, but ONLY from deterministic facts:
 * - store/item entities are looked up in the real catalog (nothing invented),
 * - everything else is reported honestly as "not live yet" plus what is still needed.
 * It never claims anything was ordered, sent, booked or paid.
 */
const LABELS = {
  GIFT_OR_DELIVERY_TO_OTHER: 'sending a gift or delivery to someone', TRADES_HIRE: 'hiring a tradesperson',
  JOB_SEEKING: 'finding work', CV_REQUEST: 'a CV', GOV_APPLICATION: 'a government application', NSFAS: 'NSFAS help',
  SASSA: 'SASSA help', LEGAL_HELP: 'legal help', HEALTH_REFERRAL: 'a health referral', TRAVEL_BOOKING: 'a travel booking',
  MOVING_TRANSPORT: 'moving or transport', SELL_ITEM: 'selling an item', BUY_USED_ITEM: 'buying a used item',
  TAX_SARS: 'tax or SARS help', BUSINESS_HELP: 'help running your business', BUSINESS_REGISTRATION: 'registering a business',
  WORK_ASSISTANT: 'help with your work', INSURANCE: 'insurance', MONEY_PAYMENTS: 'a money or payment matter',
  COMPLAINT_DISPUTE: 'a complaint or dispute', FOOD_GROCERY_ORDER: 'food or groceries', RETAIL_SHOPPING: 'shopping'
};

export async function composeReply({ interpretation, name = 'there', searchCatalog, profile = {} }) {
  if (isProfessionalAdviceRequest(interpretation)) {
    return { kind: 'TEXT', text: PROFESSIONAL_ADVICE_BLOCK_MESSAGE };
  }
  const tasks = interpretation?.tasks || [];
  const real = tasks.filter((t) => t.intent !== 'OTHER' && t.intent !== 'SMALL_TALK_GREETING' && t.confidence >= 0.5);

  if (!real.length) {
    if (tasks.some((t) => t.intent === 'SMALL_TALK_GREETING')) {
      return { kind: 'SMALL_TALK', text: `I'm well, thank you ${name}! 😊 What can I help you with today? Tell me in your own words, or send a voice note or a 📍 pin.` };
    }
    return null; // not sure: let the normal "I don't have that yet" message stand
  }

  const found = [];
  const lines = [];
  for (const t of real) {
    const entities = t.entities || {};
    const target = entities.store || entities.item || '';
    const foodText = `${t.summary || ''} ${t.evidence || ''}`;
    const restaurantDiscovery = t.intent === 'FOOD_GROCERY_ORDER' &&
      (/^(restaurants?|places? to eat|food places|takeaways?)$/i.test(String(target).trim()) ||
       /\b(somewhere|place)\b.*\b(nearby|near me|nice|lekker)\b/i.test(foodText));
    if (restaurantDiscovery) {
      lines.push('• You want somewhere to eat. Live nearby restaurant listings are not connected yet. Send me your WhatsApp location pin so I can use it when local restaurant discovery is switched on.');
      continue;
    }
    if (t.intent === 'FOOD_GROCERY_ORDER' && !target) {
      const saved = profile.foodPreferences || {};
      const childAge = Number(entities.childAge || saved.childAge);
      const childContext = Number.isInteger(childAge) && childAge > 0 && childAge < 18 ? ` for your ${childAge}-year-old` : '';
      const mealText = `${foodText} ${entities.preference || ''}`.toLowerCase();
      const meal = /\b(lunch|lunchtime)\b/.test(mealText) ? 'lunch'
        : /\b(dinner|supper|tonight)\b/.test(mealText) ? 'dinner'
        : /\b(breakfast)\b/.test(mealText) ? 'breakfast' : '';
      const preferenceValue = String(entities.preference || '').trim();
      const preference = preferenceValue && !/^(lunch|lunchtime|dinner|supper|breakfast)$/i.test(preferenceValue)
        ? ` You asked for something ${preferenceValue}.` : '';
      const savedContext = [saved.preference, saved.childAge ? `${saved.childAge}-year-old child` : '', saved.foodType].filter(Boolean).join(', ');
      const memory = savedContext && !preference ? ` I'll keep your usual preferences in mind (${savedContext}).` : '';
      const opener = meal ? `🍽️ *${meal.toUpperCase()} REQUEST*\n\nI can locate available ${meal} listings when a connected catalogue is available.`
        : `🍽️ *FOOD REQUEST*\n\nI can locate available food listings when a connected catalogue is available.`;
      const question = childContext ? 'What kind of food do they enjoy' : 'What kind of food are you in the mood for';
      lines.push(`${opener}${childContext ? ` for your ${childAge}-year-old` : ''}.${preference}${memory}\n\n${question}?\n\n💰 *What's your budget?*\n\nI can show matching catalogue listings and their recorded details. I will not rank them or tell you which one to choose.`);
      continue;
    }
    if ((t.intent === 'FOOD_GROCERY_ORDER' || t.intent === 'RETAIL_SHOPPING') && target) {
      const res = await searchCatalog(target);
      if (res.length) { found.push(...res); continue; }
      lines.push(`• I don't have "${target}" yet.`);
      continue;
    }
    const need = t.missing.length ? ` I would still need: ${t.missing.join('; ')}.` : '';
    lines.push(`• ${t.summary || LABELS[t.intent] || 'that'} (${LABELS[t.intent] || 'this'}): not switched on yet.${need}`);
  }

  const note = lines.length ? `👋 *Here's what I can help with, ${name}:*\n\n${lines.join('\n\n')}\n\n` : '';
  const footer = `ℹ️ Nothing has been ordered, booked, sent or paid yet.`;
  if (found.length) {
    const seen = new Set();
    const items = found.filter((i) => (seen.has(i.id) ? false : seen.add(i.id)));
    return { kind: 'CATALOG', items, noteText: lines.length ? `${note}${footer}\n\nWhat I can do now:\n\n` : '' };
  }
  return { kind: 'TEXT', text: `${note}${footer}` };
}
