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
        nextStep: 'ONBOARDING_AWAITING_NAME',
        draftProfile: { preferredLanguage: detectedLang },
        screen: {
          text: `*mrAI*\n\n${welcomeHeader}\n\n` +
            `Your personal assistant, ready when you are. I can help you find jobs, make bookings, shop, handle paperwork and much more.\n\n` +
            `First, what should I call you?`
        }
      };
    }

    if (onboardingStep === 'ONBOARDING_AWAITING_NAME') {
      const name = cleanName(text);
      if (name.length < 2 || name.length > 40 || looksLikeNonAnswer(name) || /\\d{3,}/.test(name)) {
        return {
          nextStep: 'ONBOARDING_AWAITING_NAME',
          screen: { text: `What name should I use? Your first name is perfect.` }
        };
      }
      return {
        nextStep: 'ONBOARDING_AWAITING_LOCATION',
        draftProfile: { name },
        screen: {
          text: `Thanks, *${name}*.\\n\\nWhat suburb and city are you in? For example, *Sandton, Johannesburg*. You can also share a WhatsApp location pin.`
        }
      };
    }

    if (onboardingStep === 'ONBOARDING_AWAITING_LOCATION') {
      const address = String(text || '').trim();
      if (address.length < 3 || looksLikeNonAnswer(address)) {
        return {
          nextStep: 'ONBOARDING_AWAITING_LOCATION',
          screen: { text: `Please send your suburb and city, or share a WhatsApp location pin.` }
        };
      }
      return {
        nextStep: 'ONBOARDING_COMPLETED',
        draftProfile: { address },
        completedProfile: { address },
        screen: {
          text: `*You're all set.*\\n\\nYour mrAI personal assistant is ready. What would you like help with today? You can simply type or send a voice note.`
        }
      };
    }

    if (onboardingStep === 'ONBOARDING_OPTIONAL_PREFS') {
      if (text === 'tell_about_yourself' || text === 'prompt_prefs') {
        return {
          nextStep: 'ONBOARDING_AWAITING_PREF_TEXT',
          screen: {
            text: `*A little about you*\\n\\nShare anything that could help me assist you better, such as your work, studies or preferences. This is optional.`,
            buttons: [{ type: 'reply', reply: { id: 'skip_prefs', title: 'Skip for now' } }]
          }
        };
      }
      const prefs = String(text || '').trim();
      const isSkip = prefs.toLowerCase().includes('skip') || prefs.toLowerCase().includes('later') || text === 'skip_prefs';
      return {
        nextStep: 'ONBOARDING_COMPLETED',
        completedProfile: isSkip ? {} : { preferences: prefs },
        screen: { text: `You're all set. What would you like help with today?` }
      };
    }

    if (onboardingStep === 'ONBOARDING_AWAITING_PREF_TEXT') {
      const prefs = String(text || '').trim();
      const isSkip = prefs.toLowerCase().includes('skip') || prefs.toLowerCase().includes('later') || text === 'skip_prefs';
      return {
        nextStep: 'ONBOARDING_COMPLETED',
        completedProfile: isSkip ? {} : { preferences: prefs },
        screen: { text: `Thanks. Your mrAI assistant is ready. What would you like help with today?` }
      };
    }

    return { nextStep: 'ONBOARDING_COMPLETED' };
  }
}
