/**
 * Employment readiness content helpers.
 *
 * This module must never invent candidate details or return fictitious document URLs.
 * PDF generation and WhatsApp delivery are handled by the employment document flow.
 */
const clean = value => typeof value === 'string' ? value.trim() : '';
const list = value => Array.isArray(value) ? value.map(clean).filter(Boolean) : [];

export class EmploymentReadinessEngine {
  constructor() {
    this.packPriceCents = 0;
  }

  generateATSCV({ fullName, phone, email, address, matricYear, tertiary, skills = [], experience = [] } = {}) {
    const sections = ['CURRICULUM VITAE', ''];
    const details = [
      ['Full name', fullName],
      ['Contact number', phone],
      ['Email address', email],
      ['Location', address]
    ].filter(([, value]) => clean(value));
    if (details.length) {
      sections.push('PERSONAL DETAILS', ...details.map(([label, value]) => `• ${label}: ${clean(value)}`), '');
    }

    const education = [];
    if (clean(matricYear)) education.push(`• Matric: ${clean(matricYear)}`);
    if (clean(tertiary)) education.push(`• Tertiary qualification: ${clean(tertiary)}`);
    if (education.length) sections.push('EDUCATION & QUALIFICATIONS', ...education, '');

    const actualSkills = list(skills);
    if (actualSkills.length) sections.push('SKILLS', ...actualSkills.map(item => `• ${item}`), '');

    const actualExperience = Array.isArray(experience) ? experience.filter(item =>
      item && (clean(item.role) || clean(item.company) || clean(item.period) || clean(item.description))
    ) : [];
    if (actualExperience.length) {
      sections.push('WORK EXPERIENCE', ...actualExperience.map(item =>
        `• ${[clean(item.role), clean(item.company), clean(item.period)].filter(Boolean).join(' — ')}${clean(item.description) ? `\\n  ${clean(item.description)}` : ''}`
      ), '');
    }

    sections.push('DECLARATION', 'I confirm that the information in this CV is supplied by me and is accurate.');
    return {
      cvText: sections.join('\\n'),
      pdfDownloadUrl: null,
      isATSCompliant: true,
      pdfGenerated: false,
      requiresCandidateReview: true
    };
  }

  fillZ83GovernmentForm(data = {}) {
    const fields = [
      ['Department', data.departmentName],
      ['Post reference number', data.postReferenceNumber],
      ['Position applied for', data.positionAppliedFor],
      ['Full name', data.fullName],
      ['Identity number', data.idNumber],
      ['Gender', data.gender],
      ['Race', data.race],
      ['Disability', data.disability],
      ['Languages', data.languageProficiency],
      ['Qualifications', data.qualifications]
    ];
    const z83Text = [
      'Z83 APPLICATION INFORMATION — DRAFT ONLY',
      'This is not the official Z83 form. Missing details have not been guessed.',
      '',
      ...fields.map(([label, value]) => `${label}: ${clean(value) || 'Not provided'}`)
    ].join('\\n');
    return {
      z83Text,
      pdfDownloadUrl: null,
      pdfGenerated: false,
      isOfficialZ83: false,
      departmentName: clean(data.departmentName),
      postReferenceNumber: clean(data.postReferenceNumber)
    };
  }

  assembleReadinessPack(candidateData = {}) {
    const atsCv = this.generateATSCV(candidateData);
    const z83Form = this.fillZ83GovernmentForm(candidateData);
    const coverLetter = [
      'COVER LETTER — DRAFT',
      'Dear Hiring Manager,',
      '',
      'I would like to be considered for the advertised position.',
      '',
      'Please refer to my attached CV for the information I have provided.',
      '',
      'Kind regards,',
      clean(candidateData.fullName) || '[Your name]'
    ].join('\\n');
    const interviewGuide = [
      'INTERVIEW PREPARATION',
      '1. Tell us about yourself: describe your actual experience, education and strengths.',
      '2. Why do you want this role? Explain your genuine interest in the position.',
      '3. Describe a challenge: use a real example and explain what you did.'
    ].join('\\n');
    return {
      packageName: 'mrAI Employment Readiness Pack',
      priceCents: this.packPriceCents,
      atsCv,
      z83Form,
      coverLetter,
      interviewGuide,
      bundleSummary: 'Your draft readiness materials are prepared from information you supplied. The CV PDF has not yet been generated or sent. Review and correct every detail before using any document.'
    };
  }
}
