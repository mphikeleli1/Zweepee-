/**
 * Home Affairs guided preparation Rule Book.
 * All outputs are user-specific drafts/checklists only. No DHA or Master filing,
 * identity verification, appointment booking, or outcome is performed.
 *
 * Official sources checked 2026-12-08:
 * - https://myhomeaffairsonline.dha.gov.za/
 * - https://www.dha.gov.za/files/Brochures/NPRhospitals.pdf
 * - https://www.justice.gov.za/master/deceased-how.html
 * - https://www.justice.gov.za/master/forms.html
 */
const value = (v, fallback = 'not provided') => String(v || '').trim() || fallback;
const sourceFooter = '\n\n*Official sources to verify current requirements:*\nhttps://myhomeaffairsonline.dha.gov.za/\nhttps://www.dha.gov.za/\nhttps://www.justice.gov.za/master/deceased-how.html';

export const HOME_AFFAIRS = {
  id: 'HOME_AFFAIRS',
  title: 'Home Affairs preparation',
  fallbackProblem: 'GENERAL',
  intro: (name) => `🏛️ *Home Affairs help, ${name}.* I’ll identify the correct service and prepare a checklist from your answers.`,
  clarifyQuestion: 'What do you need help with: a Smart ID or passport, birth registration, a death certificate or deceased estate, citizenship, or a visa?',
  problems: [
    {
      id: 'ID_PASSPORT',
      match: /\b(passport|smart id|identity document|id card|lost id|stolen id|replace my id|renew my id)\b/i,
      questions: [
        { key: 'service', prompt: 'Which service do you need: first Smart ID, replacement Smart ID, passport, or another identity document?', minLength: 3, maxLength: 120 },
        { key: 'applicant', prompt: 'Is the applicant a South African citizen or a foreign national?', minLength: 3, maxLength: 80 },
        { key: 'location', prompt: 'Which province and town can the applicant visit?', minLength: 2, maxLength: 120 },
        { key: 'documents', prompt: 'Which supporting documents do you already have? Please do not send ID or passport numbers in this chat.', minLength: 2, maxLength: 400 }
      ],
      finish: (a) => [
        '📋 *Your Home Affairs preparation summary*',
        `• Service: ${value(a.service)}`,
        `• Applicant: ${value(a.applicant)}`,
        `• Location: ${value(a.location)}`,
        `• Documents available: ${value(a.documents)}`,
        '',
        '*Next step:* The official My Home Affairs Online portal supports account-based applications and branch appointment bookings. Its current service list also describes Smart ID re-issues and passports at participating partner branches. Check the live portal to confirm that your exact service and branch are supported:',
        'https://myhomeaffairsonline.dha.gov.za/',
        '',
        'I have not accessed your DHA account, booked an appointment, submitted an application, or verified eligibility. Confirm the current document list with DHA before travelling.',
        sourceFooter
      ].join('\n')
    },
    {
      id: 'BIRTH_REGISTRATION',
      match: /\b(birth registration|register (my|a|the) (newborn|baby|child)|birth certificate|late registration of birth|add (the )?father|paternity)\b/i,
      questions: [
        { key: 'when', prompt: 'When was the child born? A date or approximate month and year is enough.', minLength: 3, maxLength: 80 },
        { key: 'parents', prompt: 'Are the parents married to each other, or not married?', minLength: 3, maxLength: 100 },
        { key: 'location', prompt: 'In which province and town was the child born, and where can the parent visit Home Affairs?', minLength: 2, maxLength: 160 },
        { key: 'documents', prompt: 'Do you have the clinic or hospital proof of birth and the parents’ identity documents? If married, do you also have the marriage certificate? Do not send identity numbers.', minLength: 2, maxLength: 400 }
      ],
      finish: (a) => {
        const late = /more than 30|over 30|month|year|last year|years ago/i.test(a.when || '');
        return [
          '👶 *Your birth-registration preparation summary*',
          `• Birth timing: ${value(a.when)}`,
          `• Parents’ marital status: ${value(a.parents)}`,
          `• Location: ${value(a.location)}`,
          `• Documents reported: ${value(a.documents)}`,
          '',
          '*DHA information:* Births should generally be registered within 30 days. The DHA brochure lists stamped proof of birth or a clinic card, parents’ IDs, and—where the parents are married—a marriage certificate. Where parents are not married, the brochure says both parents must attend in person with their IDs to acknowledge paternity.',
          late ? '\nBecause the birth may be outside the 30-day period, ask DHA for the current late-registration procedure. Do not assume the ordinary process applies.' : '',
          '',
          '*Next step:* Confirm the current process and required documents directly with the nearest DHA office. This is a preparation summary, not a completed DHA form.',
          'https://www.dha.gov.za/',
          sourceFooter
        ].join('\n');
      }
    },
    {
      id: 'DEATH_REGISTRATION',
      match: /\b(death certificate|register (a )?death|report (a )?death|death registration|copy of (the )?death certificate|unabridged death certificate|abridged death certificate)\b/i,
      questions: [
        { key: 'status', prompt: 'Has the death already been registered with Home Affairs, or does it still need to be reported?', minLength: 3, maxLength: 100 },
        { key: 'where', prompt: 'Did the death occur in South Africa or another country? If in South Africa, which town/province?', minLength: 3, maxLength: 120 },
        { key: 'request', prompt: 'What do you need: first death registration, the standard death certificate, an additional/certified copy, or an unabridged certificate?', minLength: 3, maxLength: 120 },
        { key: 'undertaker', prompt: 'Has an authorised funeral undertaker or Home Affairs official already assisted? You can say no or unsure.', minLength: 2, maxLength: 100 }
      ],
      finish: (a) => [
        '🕊️ *Your death-registration / certificate preparation summary*',
        `• Registration status: ${value(a.status)}`,
        `• Where death occurred: ${value(a.where)}`,
        `• Certificate or service needed: ${value(a.request)}`,
        `• Official/undertaker assistance: ${value(a.undertaker)}`,
        '',
        '*If the death has not yet been registered:* the South African Government says it must be reported to an authorised Home Affairs official, a recognised funeral undertaker, or SAPS where DHA offices are unavailable. If the death occurred abroad, contact the nearest South African mission/embassy/consulate. The official process uses a death-notification record completed by the relevant informant and authorised professionals.',
        '',
        '*If the death is already registered:* ask DHA for the correct certificate or copy. The official DHA form for an unabridged certificate/certified register copy is BI-132; confirm the current form, fee and supporting documents before visiting.',
        '',
        '*Important:* This is separate from reporting the deceased estate to the Master of the High Court. I have not registered the death, requested a certificate, submitted a form or accessed a DHA record.',
        'Official government guidance: https://www.gov.za/services/services-residents/end-life/death-certificate',
        'DHA online services: https://myhomeaffairsonline.dha.gov.za/'
      ].join('\\n')
    },
    {
      id: 'DECEASED_ESTATE',
      match: /\b(deceased estate|estate of (my|the)|mother'?s death|father'?s death|master of the high court|letters of executorship|letters of authority)\b/i,
      questions: [
        { key: 'date', prompt: 'What was the date of death? If you are unsure, give the approximate date.', minLength: 3, maxLength: 80 },
        { key: 'province', prompt: 'In which province did the deceased ordinarily live during the 12 months before death?', minLength: 2, maxLength: 80 },
        { key: 'will', prompt: 'Did the deceased leave a will: yes, no, or unsure?', minLength: 2, maxLength: 40 },
        { key: 'value', prompt: 'What is the approximate gross value of the estate: under R125,000; R125,000–R250,000; over R250,000; or unknown?', minLength: 2, maxLength: 80 },
        { key: 'deathCertificate', prompt: 'Has a death certificate been issued yet?', minLength: 2, maxLength: 40 },
        { key: 'documents', prompt: 'Which of these do you have: original will, marriage certificate/proof of marriage, list of assets, list of debts, or none yet?', minLength: 2, maxLength: 400 }
      ],
      finish: (a) => {
        const high = /over|above|more than/i.test(a.value || '');
        const noWill = /^no\b/i.test(a.will || '');
        const docs = [
          'Death Notice J294 and an original or certified copy of the death certificate',
          'Marriage certificate or other proof of marriage, if applicable',
          'All original wills and codicils, if any',
          'Inventory J243 showing the deceased’s assets'
        ];
        if (noWill) docs.push('Next-of-Kin Affidavit J192 (where there is no valid will)');
        if (high) docs.push('For an estate above R250,000: executor nomination, Acceptance of Trust J190, executor ID copy and, where required, security undertaking/bond J262');
        else docs.push('For an estate below R250,000: the Master may use the section 18(3) Letter of Authority route; the Master’s checklist includes additional appointment documents such as J155 and the proposed representative’s certified ID');
        return [
          '📜 *Your deceased-estate preparation summary*',
          `• Date of death: ${value(a.date)}`,
          `• Deceased’s province of residence: ${value(a.province)}`,
          `• Will: ${value(a.will)}`,
          `• Estimated gross estate value: ${value(a.value)}`,
          `• Death certificate issued: ${value(a.deathCertificate)}`,
          `• Documents available: ${value(a.documents)}`,
          '',
          '*Important timing:* The Master’s Office says an estate should be reported within 14 days of death to the Master with jurisdiction over the deceased’s ordinary residence.',
          '',
          '*Master’s document checklist (confirm against the current official checklist):*',
          ...docs.map((d) => `• ${d}`),
          '',
          '*Threshold note:* The Master’s published guidance distinguishes estates above and below R250,000. Magistrates’ service-point jurisdiction has separate limits and conditions; ask the relevant Master’s Office to confirm the correct office and appointment route. A Letter of Executorship or Letter of Authority is issued by the Master, not by mrAI.',
          '',
          'If no death certificate has been issued, confirm the DHA death-registration steps first. I have not generated or lodged any official form, reported the estate, appointed an executor, or accessed the Master’s system.',
          'https://www.justice.gov.za/master/deceased-how.html',
          'https://www.justice.gov.za/master/forms.html',
          sourceFooter
        ].join('\n');
      }
    },
    {
      id: 'MARRIAGE_RECORD',
      match: /\b(marriage certificate|register (a )?(civil|customary)? ?marriage|marriage registration|customary marriage|civil union|marriage record)\b/i,
      questions: [
        { key: 'service', prompt: 'What do you need: register a civil/customary marriage, obtain a marriage certificate or copy, or correct an existing marriage record?', minLength: 3, maxLength: 140 },
        { key: 'status', prompt: 'Has the marriage already taken place? If yes, approximately when?', minLength: 2, maxLength: 100 },
        { key: 'place', prompt: 'In which town and province did the marriage take place, or where will it take place?', minLength: 2, maxLength: 120 },
        { key: 'officiant', prompt: 'Was/is the marriage officer or authorised customary-marriage representative involved, and do you have any marriage register or proof?', minLength: 2, maxLength: 200 }
      ],
      finish: (a) => [
        '💍 *Your marriage-record preparation summary*',
        `• Service needed: ${value(a.service)}`,
        `• Marriage timing/status: ${value(a.status)}`,
        `• Location: ${value(a.place)}`,
        `• Marriage officer / proof: ${value(a.officiant)}`,
        '',
        'Civil marriages, customary marriages and civil unions are recorded through Home Affairs, but the steps and evidence depend on the type of marriage and whether you are registering it for the first time, requesting a certificate/copy, or correcting an existing record.',
        'Confirm the correct process and supporting documents with DHA before visiting. Do not send identity numbers or document numbers in this chat.',
        'Official starting point: https://www.dha.gov.za/',
        'DHA online services: https://myhomeaffairsonline.dha.gov.za/',
        '',
        'I have not registered a marriage, changed a record, verified marital status or requested a certificate.'
      ].join('\\n')
    },
    {
      id: 'PERSONAL_DETAILS',
      match: /\\b(change (my )?(name|surname)|surname change|change of surname|amend (my )?(id|identity|personal details|particulars)|correct (my )?(name|date of birth|id details)|wrong (name|date of birth) on (my )?(id|birth certificate)|personal particulars)\\b/i,
      questions: [
        { key: 'change', prompt: 'What needs to be corrected or changed: first name, surname, date/place of birth, gender marker, or another personal detail?', minLength: 3, maxLength: 120 },
        { key: 'record', prompt: 'Which Home Affairs record or document is affected: Smart ID, birth certificate, passport, or National Population Register record?', minLength: 3, maxLength: 120 },
        { key: 'reason', prompt: 'Is this correcting an existing error, a legal name change, or updating a record after a life event?', minLength: 3, maxLength: 160 },
        { key: 'evidence', prompt: 'Which supporting document types do you have (for example birth certificate, marriage certificate, court order or affidavit)? Do not send document numbers or scans here.', minLength: 2, maxLength: 300 },
        { key: 'location', prompt: 'Which town and province can you visit for Home Affairs assistance?', minLength: 2, maxLength: 120 }
      ],
      finish: (a) => [
        '📝 *Your personal-particulars preparation summary*',
        `• Detail to change/correct: ${value(a.change)}`,
        `• Affected record/document: ${value(a.record)}`,
        `• Reason: ${value(a.reason)}`,
        `• Supporting document types: ${value(a.evidence)}`,
        `• Location: ${value(a.location)}`,
        '',
        'Home Affairs handles amendments to personal particulars, but the evidence and process depend on the exact field and reason. A legal name change, correction of a clerical error and amendment to a birth record are not necessarily the same process.',
        'Ask DHA to confirm the exact application, forms and supporting documents before travelling. Do not send identity numbers, document numbers, passwords or OTPs in this chat.',
        'Official starting point: https://www.dha.gov.za/',
        'DHA online services: https://myhomeaffairsonline.dha.gov.za/',
        '',
        'I have not changed a record, assessed legal eligibility, accessed the National Population Register or submitted an application.'
      ].join('\\n')
    },
    {
      id: 'VISA_CITIZENSHIP',
      match: /\b(visa|critical skills|work permit|permanent residence|citizenship|naturalisation|reinstatement)\b/i,
      questions: [
        { key: 'purpose', prompt: 'What is the exact service you need: work visa, critical-skills visa, permanent residence, citizenship, or something else?', minLength: 3, maxLength: 120 },
        { key: 'applicant', prompt: 'Is the applicant currently in South Africa or applying from another country?', minLength: 3, maxLength: 80 },
        { key: 'nationality', prompt: 'What is the applicant’s country of citizenship? Do not send passport numbers.', minLength: 2, maxLength: 80 },
        { key: 'deadline', prompt: 'Is there an expiry date or deadline we need to be aware of?', minLength: 2, maxLength: 80 },
        { key: 'documents', prompt: 'Which supporting documents are already available? List document types only, not document numbers.', minLength: 2, maxLength: 400 }
      ],
      finish: (a) => [
        '🛂 *Your immigration-service preparation summary*',
        `• Service sought: ${value(a.purpose)}`,
        `• Applicant location: ${value(a.applicant)}`,
        `• Citizenship: ${value(a.nationality)}`,
        `• Deadline: ${value(a.deadline)}`,
        `• Documents available: ${value(a.documents)}`,
        '',
        'Visa and citizenship requirements depend on the exact category and current DHA rules. I can organise your information and prepare a document checklist, but I cannot assess eligibility, complete a legal immigration application, book VFS, or submit anything.',
        'Confirm the current route with DHA or the relevant South African mission before paying any third party.',
        'https://www.dha.gov.za/',
        sourceFooter
      ].join('\n')
    }
  ]
};
