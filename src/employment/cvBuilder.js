/**
 * Deterministic CV builder. Uses ONLY facts the user has told us.
 * Never invents experience, skills, ID numbers, emails or download links.
 */
const clean = (v) => (typeof v === 'string' ? v.trim() : '');

export function hasJobProfile(userProfile) {
  return !!(userProfile && userProfile.jobProfile && Object.keys(userProfile.jobProfile).length);
}

export function buildCv({ name, phone, address, jobProfile = {}, seekerType, extras = {} }) {
  const jp = jobProfile || {};
  const lines = [];
  lines.push('📄 *CURRICULUM VITAE*', '───────────────', '');
  lines.push('👤 *PERSONAL DETAILS*');
  if (clean(name)) lines.push(`• *Name:* ${clean(name)}`);
  if (clean(phone)) lines.push(`• *Contact:* +${String(phone).replace(/\D/g, '')}`);
  if (clean(jp.email)) lines.push(`• *Email:* ${clean(jp.email)}`);
  const where = clean(jp.locationAndTransport) || clean(jp.salaryAndLocation) || clean(address);
  if (where) lines.push(`• *Location / transport:* ${where}`);
  lines.push('');

  const targetRole = clean(jp.targetRole) || clean(jp.intent);
  if (targetRole) { lines.push('🎯 *TARGET ROLE*', `• ${targetRole}`, ''); }
  if (targetRole) lines.push('🧭 *PROFESSIONAL PROFILE*', `• Applicant seeking ${targetRole}.`, '');

  const edu = [];
  if (clean(jp.highestEducation)) edu.push(`• *Highest education:* ${clean(jp.highestEducation)}`);
  if (clean(jp.qualification)) edu.push(`• *Qualification:* ${clean(jp.qualification)}`);
  if (edu.length) lines.push('🎓 *EDUCATION*', ...edu, '');

  if (seekerType === 'DRIVER' || clean(jp.licenseCode)) {
    lines.push('🚚 *DRIVING*');
    if (clean(jp.licenseCode)) lines.push(`• *Licence code:* ${clean(jp.licenseCode)}`);
    if (typeof jp.hasPdp === 'boolean') lines.push(`• *PDP:* ${jp.hasPdp ? 'Yes' : 'No'}`);
    lines.push('');
  }

  const avail = [];
  if (clean(jp.noticePeriod)) avail.push(`• *Available / notice:* ${clean(jp.noticePeriod)}`);
  if (typeof jp.workWeekends === 'boolean') avail.push(`• *Weekends & public holidays:* ${jp.workWeekends ? 'Available' : 'Not available'}`);
  if (avail.length) lines.push('🗓️ *AVAILABILITY*', ...avail, '');

  if (clean(jp.interests)) lines.push('💡 *INTERESTS & ACTIVITIES*', `• ${clean(jp.interests)}`, '');
  if (clean(jp.languages)) lines.push('🗣️ *LANGUAGES*', `• ${clean(jp.languages)}`, '');
  if (clean(jp.workType)) lines.push('💼 *PREFERRED WORK TYPE*', `• ${clean(jp.workType)}`, '');
  if (clean(jp.availability)) lines.push('🗓️ *AVAILABILITY*', `• ${clean(jp.availability)}`, '');
  if (clean(jp.salaryExpectation)) lines.push('💰 *PAY EXPECTATION*', `• ${clean(jp.salaryExpectation)}`, '');
  if (clean(jp.story)) lines.push('📝 *ABOUT ME*', `• ${clean(jp.story)}`, '');
  if (clean(jp.salaryAndLocation) && clean(jp.story)) lines.push(`💰 *Salary / setup:* ${clean(jp.salaryAndLocation)}`, '');

  lines.push('🛠️ *WORK HISTORY & SKILLS*');
  const experience = clean(jp.experienceAndSkills) || clean(extras.experienceAndSkills);
  lines.push(experience || '• Not provided yet');
  return lines.join('\n');
}
