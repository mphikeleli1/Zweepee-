/**
 * NSFAS rule book (data). Facts carry their source. Anything not verified is a declared gap.
 * Output is drafted ONLY from the user's own answers. Nothing is filed or sent by us.
 */
import { polishInstitution, polishPhrase, polishSentence } from './textPolish.js';

// Fixed list: bare one-word answers become the proper payment name. Anything else is kept as typed (lower-cased).
const PAYMENT_NAMES = { book: 'book allowance', books: 'book allowance', living: 'living allowance', allowance: 'allowance', transport: 'transport allowance', travel: 'transport allowance', accommodation: 'accommodation allowance', rent: 'accommodation allowance', learning: 'learning-material allowance' };
function paymentName(t) { const k = String(t || '').trim().toLowerCase().replace(/[^a-z]/g, ''); return PAYMENT_NAMES[k] || polishPhrase(t).toLowerCase(); }

const SRC_STELLENBOSCH = 'Stellenbosch University NSFAS appeals page';
const SRC_NSFAS_NEWS = 'NSFAS statement reported by TimesLive (6 Jan 2026)';
const TOLL_FREE = '08000 67327 (0800 067 327)';
const VERIFY = 'Rules and dates change every year, so please check nsfas.org.za before you submit.';
const footer = `\n\n✅ I used only what you told me. I have *not* submitted, sent or filed anything for you.\n${VERIFY}`;
const val = (v, fallback = 'not provided') => (v && String(v).trim() ? String(v).trim() : fallback);

function appealMotivation(a) {
  const head = `I am appealing the unsuccessful outcome of my NSFAS application for ${polishPhrase(val(a.year, 'the relevant year'))}. The portal gave this reason: "${val(a.portalReason)}". `;
  const tail = ` I respectfully ask NSFAS to reconsider my application.`;
  const room = 1000 - head.length - tail.length;
  let body = `My circumstances: ${polishSentence(val(a.circumstances))}`;
  let trimmed = false;
  if (body.length > room) { body = body.slice(0, Math.max(0, room - 1)).trimEnd() + '…'; trimmed = true; }
  const text = head + body + tail;
  return { text: text.slice(0, 1000), trimmed };
}

export const NSFAS = {
  id: 'NSFAS',
  title: 'NSFAS help',
  fallbackProblem: 'GENERAL',
  intro: (name) => `🎓 *NSFAS help, ${name}.* I'll ask a few short questions and then prepare a draft for you.`,
  clarifyQuestion: `What is happening with your NSFAS? For example: *my application was rejected*, *my allowance never came*, *my landlord is not paid*, or just explain in your own words.`,
  problems: [
    {
      id: 'APPEAL',
      match: /\b(reject|rejected|unsuccessful|declined|not funded|appeal|didn'?t get (nsfas|funding)|application (was )?(un)?successful)\b/,
      questions: [
        { key: 'year', prompt: 'Which academic year was the application for? (for example 2026)', minLength: 4, maxLength: 20 },
        { key: 'portalReason', prompt: 'On the myNSFAS portal, the *Submit Appeal* tab shows the reason your application was unsuccessful. What does it say? Copy it as it appears.', minLength: 4 },
        { key: 'circumstances', prompt: 'In your own words, why should NSFAS reconsider? Stick to facts: household income, who you live with, dependants, anything the reason got wrong. Keep it short.', minLength: 10, maxLength: 800 },
        { key: 'docs', prompt: 'Which supporting documents do you have ready? You can upload up to 5 certified copies. List them, or say *skip*.', optional: true, maxLength: 300 }
      ],
      finish: (a) => {
        const m = appealMotivation(a);
        return [
          '📝 *Your NSFAS appeal draft*', '',
          `*Motivation (${m.text.length}/1000 characters):*`, m.text, '',
          m.trimmed ? '⚠️ I had to shorten your circumstances to fit the 1000-character limit. Check it still says what matters most.\n' : '',
          `📎 *Documents:* ${polishPhrase(val(a.docs, 'none listed yet'))}. Upload up to 5 certified copies that back up your motivation.`, '',
          '*How to submit (do it yourself in the portal):*',
          '1. Log in to your myNSFAS account on nsfas.org.za',
          '2. Choose *Track Funding Progress*',
          '3. If the status is unsuccessful, open the *Submit Appeal* tab',
          '4. Paste the motivation above (maximum 1000 characters)',
          '5. Upload your certified supporting documents',
          '6. Click *Submit Appeal*', '',
          `⏰ *Deadline:* NSFAS says you have 30 days from receiving your outcome, and late or incomplete appeals are not processed.`,
          `📞 NSFAS toll-free: ${TOLL_FREE}`, '',
          `_Sources: ${SRC_STELLENBOSCH}; ${SRC_NSFAS_NEWS}._`
        ].filter((l) => l !== '').join('\n').replace(/\n(\*Motivation|📎|\*How|⏰|📞|_Sources)/g, '\n\n$1') + footer;
      }
    },
    {
      id: 'ALLOWANCE',
      match: /\b(allowance|allowances|not paid|never came|didn'?t come|no payment|haven'?t (been )?paid|landlord|accommodation|rent|residence)\b/,
      questions: [
        { key: 'institution', prompt: 'Which university or college are you at?', minLength: 2, maxLength: 80 },
        { key: 'which', prompt: 'Which payment is missing? (for example living allowance, accommodation, book or learning-material allowance, transport)', minLength: 3, maxLength: 120 },
        { key: 'since', prompt: 'Which months or since when has it been missing?', minLength: 2, maxLength: 120 },
        { key: 'contacted', prompt: 'Have you already contacted your institution\'s financial aid office? When, and what did they say?', optional: true, maxLength: 300 }
      ],
      finish: (a) => {
        const inst = polishInstitution(val(a.institution)); const which = paymentName(val(a.which)); const since = polishPhrase(val(a.since));
        const msg = `Good day. I am a student at ${inst}. I have not received my NSFAS payment for ${which} for the following period: ${since}. ${a.contacted ? `I have already contacted you: ${polishSentence(a.contacted)} ` : ''}Please confirm the status of this payment and when I can expect it. Kind regards.`;
        return [
          '📨 *Message to your institution\'s financial aid office (copy and send):*', msg,
          `📞 *If they cannot help, call NSFAS:* ${TOLL_FREE}. Say: "My NSFAS payment for ${which} is missing for ${since}. Please give me a reference number for this query."`,
          '*Available contact routes:* your institution\'s financial aid office and NSFAS. You decide which route to use. If you contact NSFAS, you can ask for a reference number. This pack does not tell you which route to choose.',
          '_Sources: NSFAS toll-free number as published on its contact pages. The best-known WhatsApp number and USSD code are conflicting in public sources, so I have left them out._'
        ].join('\n\n') + footer;
      }
    },
    {
      id: 'GENERAL',
      match: null,
      questions: [
        { key: 'what', prompt: 'Describe what is happening in one or two sentences.', minLength: 6, maxLength: 400 },
        { key: 'institution', prompt: 'Which university or college are you at?', minLength: 2, maxLength: 80 },
        { key: 'want', prompt: 'What outcome do you want? (for example: funding reinstated, a payment made, a decision explained)', minLength: 4, maxLength: 200 }
      ],
      finish: (a) => [
        '📝 *Your NSFAS query, ready to use:*',
        `At ${polishInstitution(val(a.institution))}: ${polishSentence(val(a.what))} What I need: ${polishSentence(val(a.want))}`,
        `📞 *Call NSFAS:* ${TOLL_FREE} and ask for a reference number.`,
        'You can also take this to your institution\'s financial aid office.',
        '_Source: NSFAS toll-free number as published on its contact pages._'
      ].join('\n\n') + footer
    }
  ]
};
