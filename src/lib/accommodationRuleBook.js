/**
 * Residential accommodation and Rental Housing Tribunal preparation Rule Book.
 * Intake, draft summary and evidence checklist only. No complaint is filed and
 * no attorney or tribunal case is matched by this module.
 *
 * Official sources checked 2026-12-08:
 * - https://www.gov.za/sites/default/files/gcis_document/202103/44333gon262.pdf
 * - https://www.westerncape.gov.za/complaint-forms-rental-housing-tribunal
 * - https://cmbinary.gauteng.gov.za/Media?Item=189&Location=%2Fhousing&Type=Documents&path=housing%2FDocuments%2FGauteng+Rental+Tribunal%2FGauteng+Rental+Housing+Tribunal+-+Who+Can+Lodge+a+Complaint.pdf
 * - https://www.westerncape.gov.za/infrastructure/service/dispute-resolution-between-tenants-and-landlords-residential-properties
 */
const value = (v, fallback = 'not provided') => String(v || '').trim() || fallback;
const wcAnnexure = (issue) => {
  const t = String(issue || '').toLowerCase();
  if (/deposit/.test(t)) return 'Western Cape Annexure F(a): failure to refund deposit';
  if (/maintenance|geyser|repair/.test(t)) return 'Western Cape Annexure F(g): failure to do maintenance';
  if (/eviction|lockout/.test(t)) return 'Western Cape Annexure F(h): unlawful eviction / lockout';
  if (/water|electricity|municipal/.test(t)) return 'Western Cape Annexure F(e): failure to provide municipal services';
  return 'Western Cape: use the main complaint form and the relevant annexure';
};

export const ACCOMMODATION = {
  id: 'ACCOMMODATION',
  title: 'Residential rental and housing dispute preparation',
  fallbackProblem: 'GENERAL',
  intro: (name) => `🏠 *Rental and housing help, ${name}.* I’ll gather the facts and prepare a clear summary and evidence checklist.`,
  clarifyQuestion: 'What is the problem: a rental deposit, repairs or a geyser, eviction or lockout, rent increase, missing lease, or another landlord/tenant dispute?',
  problems: [
    {
      id: 'RESIDENTIAL_DISPUTE',
      match: /\b(landlord|tenant|rental deposit|rent deposit|geyser|rental housing tribunal|eviction|lockout|rent increase|lease agreement|maintenance|repairs)\b/i,
      questions: [
        { key: 'province', prompt: 'Which province is the rented property in?', minLength: 2, maxLength: 60 },
        { key: 'role', prompt: 'Are you the tenant, landlord, or acting for a group of tenants/landlords?', minLength: 3, maxLength: 80 },
        { key: 'issue', prompt: 'What is the main issue: deposit not refunded, repairs/maintenance, eviction/lockout, rent increase, municipal services, lease, or something else?', minLength: 3, maxLength: 160 },
        { key: 'property', prompt: 'Which town or municipality is the property in, and is it a house, flat, room, or another residential dwelling?', minLength: 3, maxLength: 160 },
        { key: 'timeline', prompt: 'Briefly explain what happened and when. Include dates of messages, notices, inspections or payments if you know them.', minLength: 10, maxLength: 800 },
        { key: 'lease', prompt: 'Is there a written lease, and do you have a copy?', minLength: 2, maxLength: 80 },
        { key: 'evidence', prompt: 'Which evidence do you have: lease, proof of rent/deposit payments, inspection reports, photos, repair requests, messages, notices or receipts?', minLength: 2, maxLength: 500 },
        { key: 'outcome', prompt: 'What outcome are you asking for: deposit refund, repair, stop an unfair practice, resolve a notice, or something else?', minLength: 3, maxLength: 200 }
      ],
      finish: (a) => {
        const wc = /western cape/i.test(a.province || '');
        const gp = /gauteng/i.test(a.province || '');
        const annexure = wc ? wcAnnexure(a.issue) : null;
        return [
          '🏠 *Your rental-dispute preparation pack*',
          `• Province: ${value(a.province)}`,
          `• Your role: ${value(a.role)}`,
          `• Main issue: ${value(a.issue)}`,
          `• Property area/type: ${value(a.property)}`,
          `• What happened: ${value(a.timeline)}`,
          `• Written lease: ${value(a.lease)}`,
          `• Evidence available: ${value(a.evidence)}`,
          `• Outcome requested: ${value(a.outcome)}`,
          '',
          '*Evidence checklist to organise:*',
          '• Copy of the lease, if one exists',
          '• Proof of deposit and rental payments',
          '• Incoming and outgoing inspection reports and dated photos',
          '• Written repair requests, messages, notices and replies',
          '• Receipts or invoices for repairs and any deposit deductions',
          '• Names and contact details of the parties for the official complaint form',
          '',
          gp ? 'Gauteng’s published Tribunal guidance lists an ID/permit/passport, lease agreement, proof of payment, physical addresses of both parties and contact telephone numbers as supporting documents. Keep identity numbers private in this chat.' : '',
          wc ? `Western Cape form guidance: ${annexure}. The province asks complainants to complete the main form, relevant annexure, property/dispute details and respondent contact details, and to sign the form.` : '',
          '',
          '*Where to go next:* The Rental Housing Tribunal is a provincial service. The correct form, office and submission method depend on the province and the property’s location. The Rental Housing Act regulations provide for a written complaint on the prescribed form; the province’s own current process must be checked.',
          'https://www.gov.za/sites/default/files/gcis_document/202103/44333gon262.pdf',
          wc ? 'https://www.westerncape.gov.za/complaint-forms-rental-housing-tribunal' : '',
          '',
          'If this involves an immediate lockout, threats or an urgent eviction deadline, do not wait for this preparation pack—seek urgent help from the relevant Tribunal or a qualified legal service. The Tribunal may refer eviction matters to a competent court.',
          '',
          'This is a user-provided draft summary and checklist only. No complaint has been filed, no tribunal reference has been created, and no attorney has been matched.'
        ].filter(Boolean).join('\n')
      }
    }
  ]
};
