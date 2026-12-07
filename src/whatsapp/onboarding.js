import { detectLanguage, translate } from '../lib/i18n.js';

export class UniversalPassportEngine {
  static FIXED_PASSPORT_FIELDS = Object.freeze([
    'name',
    'id_number',
    'address',
    'intent',
    'contact'
  ]);

  static DYNAMIC_PASSPORT_FIELDS = Object.freeze([
    'qualifications',
    'work_history',
    'skills',
    'licences',
    'references'
  ]);

  static resolveNextPassportQuestion(profile = {}, requestedService = '') {
    // 1. Check fixed fields first (5 fixed)
    for (const field of UniversalPassportEngine.FIXED_PASSPORT_FIELDS) {
      if (!profile[field]) {
        return {
          field,
          type: 'FIXED',
          prompt: `What is your ${field.replace('_', ' ')}?`
        };
      }
    }

    // 2. Check dynamic fields (lazy build per service)
    const serviceLower = requestedService.toLowerCase();
    if (serviceLower.includes('driver') && !profile.licences) {
      return { field: 'licences', type: 'DYNAMIC', prompt: 'What driver licence code do you have?' };
    }
    if ((serviceLower.includes('job') || serviceLower.includes('hire')) && !profile.qualifications) {
      return { field: 'qualifications', type: 'DYNAMIC', prompt: 'What are your highest qualifications or certificates?' };
    }

    return null; // All required fields known for this step
  }
}

const GREETING_RE = /^(hi|hello|hey|hallo|howzit|sawubona|molo|heita|yo|menu|start|help)[\s!.?]*$/i;
const NON_ANSWER_RE = /^(ok|okay|yes|no|test|thanks|thank you)[\s!.?]*$/i;
export function looksLikeGreeting(text) { return GREETING_RE.test(String(text || '').trim()); }
export function looksLikeNonAnswer(text) { const t = String(text || '').trim(); return GREETING_RE.test(t) || NON_ANSWER_RE.test(t); }
export function cleanName(text) {
  const name = String(text || '').trim().replace(/^(my name is|i am|i'm|im|it's|its|call me|name is)\s+/i, '').replace(/[.!]+$/, '').trim();
  // "busani" or "BUSANI" becomes "Busani"; mixed-case names like "McDonald" are left alone.
  return name === name.toLowerCase() || name === name.toUpperCase()
    ? name.toLowerCase().replace(/(^|[\s'-])(\p{L})/gu, (m, sep, ch) => sep + ch.toUpperCase())
    : name;
}

export class UserOnboardingEngine {
  constructor(kvUsers) {
    this.kvUsers = kvUsers;
    this.inMemoryUsers = new Map();
  }

  async getUserProfile(waId) {
    const key = `users:${waId}`;
    if (this.kvUsers) {
      const data = await this.kvUsers.get(key);
      if (data) return JSON.parse(data);
    }
    if (this.inMemoryUsers.has(key)) {
      return this.inMemoryUsers.get(key);
    }
    return null;
  }

  async saveUserProfile(waId, profile) {
    const key = `users:${waId}`;
    const existing = await this.getUserProfile(waId) || {};
    const record = { ...existing, ...profile, updatedAt: Date.now() };
    if (this.kvUsers) {
      await this.kvUsers.put(key, JSON.stringify(record));
    } else {
      this.inMemoryUsers.set(key, record);
    }
    return record;
  }

  async handleOnboarding(waId, text, onboardingStep) {
    const detectedLang = detectLanguage(text);

    if (!onboardingStep || onboardingStep === 'ONBOARDING_START') {
      const welcomeHeader = translate('welcome', detectedLang);
      return {
        nextStep: 'ONBOARDING_AWAITING_LOCATION',
        draftProfile: { preferredLanguage: detectedLang },
        screen: {
          text: `${welcomeHeader}\n\n` +
            `I am your 24/7 personal helper. I can assist you with almost *anything* in South Africa:\n` +
            `• 🍔 Order food & groceries (KFC, Woolies, Pick n Pay, Makro, Dis-Chem, Specsavers) at exact store prices\n` +
            `• 🏷️ Buy or sell used items safely with delivery to your door\n` +
            `• 🚚 Book moving bakkies & trucks\n` +
            `• 💼 Find jobs, hire staff, or discover rental flats & travel deals\n\n` +
            `To get started, where are you located? (Reply with your suburb e.g. *Sandton, Johannesburg* or tap 📎 to send a 📍 Location Pin)`
        }
      };
    }

    if (onboardingStep === 'ONBOARDING_AWAITING_LOCATION') {
      const address = text.trim();
      if (address.length < 3 || looksLikeNonAnswer(address)) {
        return {
          nextStep: 'ONBOARDING_AWAITING_LOCATION',
          screen: { text: `I need your area so I can find stores and services near you. 📍\n\nReply with your suburb and city (e.g. *Sandton, Johannesburg*) or send a 📍 Location Pin.` }
        };
      }
      return {
        nextStep: 'ONBOARDING_AWAITING_NAME',
        draftProfile: { address },
        screen: {
          text: `📍 *Location Saved:* ${address}\n\n` +
            `Awesome! What is your *name* so I can create and activate your personal assistant?`
        }
      };
    }

    if (onboardingStep === 'ONBOARDING_AWAITING_NAME') {
      const name = cleanName(text);
      if (name.length < 2 || name.length > 40 || looksLikeNonAnswer(name) || /\d{3,}/.test(name)) {
        return {
          nextStep: 'ONBOARDING_AWAITING_NAME',
          screen: { text: `What should I call you? Just your first name is fine. 😊` }
        };
      }
      return {
        nextStep: 'ONBOARDING_COMPLETED',
        completedProfile: { name },
        screen: {
          text: `🎉 *Your Personal Helper is Active, ${name}!*\n\n` +
            `🔒 *Your Privacy Guarantee:* Your details are private and safe under South African privacy laws. I never ask for bank PINs.\n\n` +
            `Just tell me what you need, in your own words. For example: *order KFC*, *help me find a job*, *NSFAS appeal*, or *I need a plumber*. You can also send a voice note or a 📍 pin.`
        }
      };
    }

    if (onboardingStep === 'ONBOARDING_OPTIONAL_PREFS') {
      if (text === 'tell_about_yourself' || text === 'prompt_prefs') {
        return {
          nextStep: 'ONBOARDING_AWAITING_PREF_TEXT',
          screen: {
            text: `💬 *Tell Us About Yourself*\n\n` +
              `Feel free to share anything that helps me serve you better—for example:\n` +
              `• 💼 *Your Work / Business:* (helps match relevant job or business opportunities)\n` +
              `• 🎓 *Education / Studies:* (helps match training or study queries)\n` +
              `• 🥗 *Food / Favorite Stores:* (e.g. Halal food, Woolworths shopper)\n\n` +
              `Reply with whatever you'd like to share, or tap *Do This Later* anytime!`,
            buttons: [
              { type: 'reply', reply: { id: 'skip_prefs', title: '⏱️ Do This Later' } }
            ]
          }
        };
      }

      const prefs = text.trim();
      const isSkip = prefs.toLowerCase().includes('skip') || prefs.toLowerCase().includes('later') || text === 'skip_prefs';

      return {
        nextStep: 'ONBOARDING_COMPLETED',
        completedProfile: isSkip ? {} : { preferences: prefs },
        screen: {
          text: `🎉 *You're All Set!*\n\n` +
            `I am ready to help you anytime. What would you like to do today?`,
          buttons: [
            { type: 'reply', reply: { id: 'action_food', title: '🍔 Order Food / Groceries' } },
            { type: 'reply', reply: { id: 'action_sell', title: '🏷️ Buy or Sell Item' } },
            { type: 'reply', reply: { id: 'action_moving', title: '🚚 Moving & Trucks' } }
          ]
        }
      };
    }

    if (onboardingStep === 'ONBOARDING_AWAITING_PREF_TEXT') {
      const prefs = text.trim();
      const isSkip = prefs.toLowerCase().includes('skip') || prefs.toLowerCase().includes('later') || text === 'skip_prefs';

      return {
        nextStep: 'ONBOARDING_COMPLETED',
        completedProfile: isSkip ? {} : { preferences: prefs },
        screen: {
          text: `🎉 *Thanks for sharing! You're All Set!*\n\n` +
            `I am ready to help you anytime. What would you like to do today?`,
          buttons: [
            { type: 'reply', reply: { id: 'action_food', title: '🍔 Order Food / Groceries' } },
            { type: 'reply', reply: { id: 'action_sell', title: '🏷️ Buy or Sell Item' } },
            { type: 'reply', reply: { id: 'action_moving', title: '🚚 Moving & Trucks' } }
          ]
        }
      };
    }

    return { nextStep: 'ONBOARDING_COMPLETED' };
  }
}
