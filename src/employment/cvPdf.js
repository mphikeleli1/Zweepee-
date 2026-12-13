/**
 * Professional, ATS-readable CV PDF renderer.
 * Standard Helvetica fonts, a refined navy-and-teal header, readable section
 * panels, consistent spacing and a single-column ATS-friendly layout.
 */
const ascii = value => String(value ?? '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[–—]/g, '-')
  .replace(/[•]/g, '-')
  .replace(/[^\x20-\x7E\n]/g, '');

const escapePdf = value => ascii(value)
  .replace(/\\/g, '\\\\')
  .replace(/\(/g, '\\(')
  .replace(/\)/g, '\\)');

const SECTION_HEADINGS = new Set([
  'CONTACT DETAILS', 'PROFESSIONAL PROFILE', 'PROFESSIONAL SUMMARY', 'RELEVANT EXPERIENCE', 'KEY SKILLS', 'PROFESSIONAL REFERENCES', 'WORK EXPERIENCE & SKILLS',
  'EDUCATION', 'LANGUAGES', 'WORK PREFERENCES & AVAILABILITY',
  'DRIVING DETAILS', 'INTERESTS & ACTIVITIES', 'PROFILE', 'RESEARCH EXPERIENCE', 'RESEARCH INTERESTS & METHODS', 'TEACHING EXPERIENCE', 'PEER-REVIEWED PUBLICATIONS', 'BOOKS & BOOK CHAPTERS', 'WORKS IN PROGRESS', 'CONFERENCE PRESENTATIONS & INVITED TALKS', 'RESEARCH FUNDING & GRANTS', 'FUNDING, SCHOLARSHIPS & AWARDS', 'HONOURS & AWARDS', 'ACADEMIC SERVICE & LEADERSHIP', 'EDITORIAL & PEER-REVIEW ACTIVITIES', 'PROFESSIONAL MEMBERSHIPS', 'PATENTS & INTELLECTUAL PROPERTY', 'ACADEMIC / TECHNICAL SKILLS', 'SUPERVISION & MENTORING', 'PROFESSIONAL TRAINING', 'THESIS / DISSERTATION', 'DOCTORAL EDUCATION', 'ACADEMIC REFEREES', 'ACADEMIC REFEREES & CREDENTIALS', 'CERTIFICATIONS & PROFESSIONAL REGISTRATION'
]);

function wrapText(value, maxChars = 92) {
  const words = ascii(value).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    if (!line) line = word;
    else if ((line + ' ' + word).length <= maxChars) line += ' ' + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines;
}

export function renderCvPdf(cvText) {
  if (typeof cvText !== 'string' || !cvText.trim()) throw new Error('CV text is required.');
  const input = ascii(cvText).split(/\r?\n/).map(line => line.trim());
  const nonEmpty = input.filter(Boolean);
  if (!nonEmpty.length) throw new Error('CV text is required.');
  const name = nonEmpty[0].slice(0, 100);
  const role = (nonEmpty[1] && !SECTION_HEADINGS.has(nonEmpty[1].toUpperCase()) ? nonEmpty[1] : '').slice(0, 120);
  const secondLine = nonEmpty[1] || nonEmpty[0];
  const rest = input.slice(input.indexOf(secondLine) + 1);
  const academicDocument = rest.some(line => /^(RESEARCH EXPERIENCE|PEER-REVIEWED PUBLICATIONS|TEACHING EXPERIENCE|RESEARCH FUNDING & GRANTS|FUNDING, SCHOLARSHIPS & AWARDS)$/i.test(line));
  const bodyFontSize = academicDocument ? 11 : 10.5;
  const wrapWidth = academicDocument ? 86 : 94;
  const pages = [];
  let page = [];
  let y = 0;

  const newPage = first => {
    page = [];
    pages.push(page);
    if (first) {
      if (academicDocument) {
        page.push('0.08 0.16 0.28 rg');
        page.push('BT /F2 23 Tf 50 800 Td (' + escapePdf(name) + ') Tj ET');
        if (role) page.push('0.25 0.36 0.48 rg BT /F1 11 Tf 52 778 Td (' + escapePdf(role) + ') Tj ET');
        page.push('0.72 0.78 0.84 RG 0.8 w 52 760 m 543 760 l S');
        y = 740;
      } else {
        page.push('0.08 0.16 0.28 rg 0 716 595 126 re f');
        page.push('0.12 0.62 0.58 rg 0 836 595 6 re f');
        page.push('1 1 1 rg');
        page.push('BT /F2 27 Tf 50 790 Td (' + escapePdf(name) + ') Tj ET');
        if (role) page.push('BT /F1 13 Tf 52 765 Td (' + escapePdf(role) + ') Tj ET');
        page.push('0.78 0.85 0.88 RG 0.8 w 52 748 m 543 748 l S');
        y = 696;
      }
    } else if (academicDocument) {
      page.push('0.08 0.16 0.28 rg BT /F2 11 Tf 50 816 Td (' + escapePdf(name) + ') Tj ET');
      page.push('0.72 0.78 0.84 RG 0.6 w 50 802 m 545 802 l S');
      y = 780;
    } else {
      page.push('0.08 0.16 0.28 rg 0 806 595 36 re f');
      page.push('0.12 0.62 0.58 rg 0 836 595 6 re f');
      page.push('1 1 1 rg BT /F2 12 Tf 50 818 Td (' + escapePdf(name) + ') Tj ET');
      y = 780;
    }
  };
  const ensure = height => {
    if (y - height < 58) newPage(false);
  };

  newPage(true);
  for (const raw of rest) {
    if (!raw) { y -= 5; continue; }
    const upper = raw.toUpperCase();
    if (SECTION_HEADINGS.has(upper)) {
      ensure(34);
      y -= 10;
      page.push('0.94 0.96 0.97 rg 50 ' + (y - 5) + ' 495 22 re f');
      page.push('0.08 0.16 0.28 rg BT /F2 10 Tf 58 ' + y + ' Td (' + escapePdf(upper) + ') Tj ET');
      y -= 23;
      continue;
    }
    for (const line of wrapText(raw, wrapWidth)) {
      ensure(15);
      const isBullet = /^[-*]\s/.test(line);
      const bodyLine = isBullet ? line.replace(/^[-*]\s*/, '') : line;
      page.push('0.16 0.19 0.23 rg BT /F1 ' + bodyFontSize + ' Tf ' + (isBullet ? '62' : '54') + ' ' + y + ' Td (' + escapePdf(isBullet ? '- ' + bodyLine : line) + ') Tj ET');
      y -= 15;
    }
  }

  for (let i = 0; i < pages.length; i++) {
    pages[i].push('0.45 0.48 0.52 rg BT /F1 8 Tf 270 28 Td (Page ' + (i + 1) + ' of ' + pages.length + ') Tj ET');
  }

  const objects = [];
  const add = value => { objects.push(value); return objects.length; };
  const catalogId = add('');
  const pagesId = add('');
  const regularFontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldFontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageIds = [];
  for (const commands of pages) {
    const stream = commands.join('\n');
    const streamId = add('<< /Length ' + stream.length + ' >>\nstream\n' + stream + '\nendstream');
    const pageId = add('<< /Type /Page /Parent ' + pagesId + ' 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ' + regularFontId + ' 0 R /F2 ' + boldFontId + ' 0 R >> >> /Contents ' + streamId + ' 0 R >>');
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = '<< /Type /Catalog /Pages ' + pagesId + ' 0 R >>';
  objects[pagesId - 1] = '<< /Type /Pages /Kids [' + pageIds.map(id => id + ' 0 R').join(' ') + '] /Count ' + pageIds.length + ' >>';

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
  });
  const xrefOffset = pdf.length;
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  for (const offset of offsets.slice(1)) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root ' + catalogId + ' 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF';
  return new TextEncoder().encode(pdf);
}
