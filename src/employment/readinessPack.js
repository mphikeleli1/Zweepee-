/**
 * Employment readiness documents.
 *
 * All applicant details must come from the candidate. This module produces
 * text drafts only; it never fabricates qualifications, work history, PDF URLs,
 * Z83 answers, vacancy submissions or employer broadcasts.
 */
const clean = (value) => typeof value === 'string' ? value.trim() : '';
const list = (value) => Array.isArray(value) ? value.map((item) => clean(String(item))).filter(Boolean) : [];

export class EmploymentReadinessEngine {
  constructor() {
    this.packPriceCents = 0;
  }

  generateATSCV({ fullName, phone, email, address, matricYear, tertiary, skills = [], experience = [], languages = [] } = {}) {
    const lines = [
      'CURRICULUM VITAE',
      '================================',
      '',
      'PERSONAL DETAILS'
    ];
    if (clean(fullName)) lines.push(`Full Name: ${clean(fullName)}`);
    if (clean(phone)) lines.push(`Contact Number: ${clean(phone)}`);
    if (clean(email)) lines.push(`Email Address: ${clean(email)}`);
    if (clean(address)) lines.push(`Location: ${clean(address)}`);
    lines.push('');
    const education = [];
    if (matricYear) education.push(`Matric / National Senior Certificate: ${String(matricYear)}`);
    if (clean(tertiary)) education.push(`Further Education: ${clean(tertiary)}`);
    if (education.length) lines.push('EDUCATION & QUALIFICATIONS', ...education, '');
    const skillList = list(skills);
    if (skillList.length) lines.push('SKILLS', skillList.map((item) => `• ${item}`).join('\n'), '');
    const languageList = list(languages);
    if (languageList.length) lines.push('LANGUAGES', languageList.map((item) => `• ${item}`).join('\n'), '');
    if (experience.length) {
      lines.push('WORK EXPERIENCE');
      for (const item of experience) {
        if (typeof item === 'string' && item.trim()) lines.push(`• ${item.trim()}`);
        else if (item && typeof item === 'object') {
          const role = clean(item.role);
          const company = clean(item.company);
          const period = clean(item.period);
          const detail = [role, company ? `at ${company}` : '', period ? `(${period})` : ''].filter(Boolean).join(' ');
          if (detail) lines.push(`• ${detail}`);
        }
      }
      lines.push('');
    }
    lines.push('REFERENCES', 'Available on request (only if the applicant confirms this).');
    return {
      cvText: lines.join('\n'),
      pdfDownloadUrl: null,
      isATSCompliant: false,
      status: 'TEXT_DRAFT_ONLY',
      note: 'This is a structured text draft. PDF generation and formal ATS validation are not connected.'
    };
  }

  fillZ83GovernmentForm() {
    return {
      success: false,
      status: 'DECLARED_GAP',
      z83Text: null,
      pdfDownloadUrl: null,
      message: 'The official current Z83 form and its complete field mapping are not connected. No Z83 form has been completed or submitted.'
    };
  }

  assembleReadinessPack(candidateData = {}) {
    const atsCv = this.generateATSCV(candidateData);
    const position = clean(candidateData.positionAppliedFor);
    const fullName = clean(candidateData.fullName);
    const qualifications = clean(candidateData.qualifications || candidateData.tertiary);
    const experience = list(candidateData.skills);
    const coverLetter = [
      'COVER LETTER — DRAFT',
      '',
      'Dear Hiring Manager,',
      '',
      position ? `I wish to apply for the position of ${position}.` : 'I wish to be considered for a suitable opportunity at your organisation.',
      qualifications ? `My education and qualifications include: ${qualifications}.` : '',
      experience.length ? `My stated skills include: ${experience.join(', ')}.` : '',
      '',
      'I would welcome the opportunity to discuss how my background may meet your requirements.',
      '',
      'Kind regards,',
      fullName || '[Applicant name to be added]'
    ].filter(Boolean).join('\n');
    const interviewGuide = [
      'INTERVIEW PREPARATION',
      '1. Prepare a short, truthful introduction about yourself.',
      '2. Be ready to explain the experience and skills listed on your CV.',
      '3. Read about the employer and understand the advertised role.',
      '4. Prepare examples that show reliability, teamwork and problem-solving.',
      '5. Ask about duties, working hours, location, pay and the next steps.'
    ].join('\n');
    const z83Form = this.fillZ83GovernmentForm();
    return {
      packageName: 'mrAI Employment Readiness Pack',
      priceCents: this.packPriceCents,
      atsCv,
      z83Form,
      coverLetter,
      interviewGuide,
      bundleSummary: 'Your CV and cover-letter drafts and interview preparation guide are ready. Vacancy matching, employer outreach and applications are handled by the employment journey when credible sources and submission services are connected.'
    };
  }
}
