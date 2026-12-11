/**
 * Professional, ATS-readable CV PDF renderer.
 * Uses standard Helvetica fonts, a restrained navy header, clear section hierarchy,
 * generous whitespace, and a single-column layout that parses cleanly in ATS software.
 */
const ascii = value => String(value ?? '')
  .normalize('NFKD')
  .replace(/[\\u0300-\\u036f]/g, '')
  .replace(/[–—]/g, '-')
  .replace(/[•]/g, '-')
  .replace(/[^\\x20-\\x7E\\n]/g, '');

const escapePdf = value => ascii(value)
  .replace(/\\\\/g, '\\\\\\\\')
  .replace(/\\(/g, '\\\\(')
  .replace(/\\)/g, '\\\\)');

const SECTION_HEADINGS = new Set([
  'CONTACT DETAILS', 'PROFESSIONAL PROFILE', 'WORK EXPERIENCE & SKILLS',
  'EDUCATION', 'LANGUAGES', 'WORK PREFERENCES & AVAILABILITY',
  'DRIVING DETAILS', 'INTERESTS & ACTIVITIES'
]);

function wrapText(value, maxChars = 92) {
  const words = ascii(value).split(/\\s+/).filter(Boolean);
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
  const input = ascii(cvText).split(/\\r?\\n/).map(line => line.trim());
  const nonEmpty = input.filter(Boolean);
  if (!nonEmpty.length) throw new Error('CV text is required.');
  const name = nonEmpty[0].slice(0, 100);
  const role = (nonEmpty[1] && !SECTION_HEADINGS.has(nonEmpty[1].toUpperCase()) ? nonEmpty[1] : '').slice(0, 120);
  const rest = input.slice(input.indexOf(nonEmpty[1] || nonEmpty[0]) + 1);
  const pages = [];
  let page = [];
  let y = 0;
  const newPage = first => {
    page = [];
    pages.push(page);
    if (first) {
      page.push('0.08 0.16 0.28 rg 0 744 595 98 re f');
      page.push('1 1 1 rg');
      page.push(`BT /F2 25 Tf 48 794 Td (${escapePdf(name)}) Tj ET`);
      if (role) page.push(`BT /F1 12 Tf 50 770 Td (${escapePdf(role)}) Tj ET`);
      y = 716;
    } else {
      page.push('0.08 0.16 0.28 rg 0 806 595 36 re f');
      page.push(`BT /F2 12 Tf 48 818 Td (${escapePdf(name)}) Tj ET`);
      y = 780;
    }
  };
  const ensure = height => {
    if (y - height < 58) {
      newPage(false);
      return true;
    }
    return false;
  };
  newPage(true);
  for (const raw of rest) {
    if (!raw) { y -= 5; continue; }
    const upper = raw.toUpperCase();
    if (SECTION_HEADINGS.has(upper)) {
      ensure(34);
      y -= 9;
      page.push(`0.08 0.16 0.28 rg BT /F2 11 Tf 50 ${y} Td (${escapePdf(upper)}) Tj ET`);
      y -= 5;
      page.push(`0.72 0.77 0.83 RG 0.7 w 50 ${y} m 545 ${y} l S`);
      y -= 17;
      continue;
    }
    const bullet = raw.startsWith('- ') ? '- ' : '';
    const text = bullet ? raw.slice(2) : raw;
    for (const line of wrapText(text, bullet ? 88 : 94)) {
      ensure(15);
      page.push(`0.16 0.19 0.23 rg BT /F1 10 Tf 52 ${y} Td (${escapePdf((bullet ? '- ' : '') + line)}) Tj ET`);
      y -= 14;
    }
  }
  for (let i = 0; i < pages.length; i++) {
    const footer = `BT /F1 8 Tf 270 28 Td (Page ${i + 1} of ${pages.length}) Tj ET`;
    pages[i].push('0.45 0.48 0.52 rg ' + footer);
  }

  const objects = [];
  const add = value => { objects.push(value); return objects.length; };
  const catalogId = add('');
  const pagesId = add('');
  const regularFontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const boldFontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>');
  const pageIds = [];
  for (const commands of pages) {
    const stream = commands.join('\\n');
    const streamId = add(`<< /Length ${stream.length} >>\\nstream\\n${stream}\\nendstream`);
    const pageId = add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >> >> /Contents ${streamId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  let pdf = '%PDF-1.4\\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\\n${object}\\nendobj\\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\\n0 ${objects.length + 1}\\n0000000000 65535 f \\n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \\n`;
  pdf += `trailer\\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\\nstartxref\\n${xrefOffset}\\n%%EOF`;
  return new TextEncoder().encode(pdf);
}
