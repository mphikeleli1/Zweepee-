/**
 * Small dependency-free PDF renderer for candidate CVs.
 * Text is intentionally plain and ATS-readable; unsupported glyphs are safely
 * transliterated rather than producing a corrupt PDF.
 */
const ascii = value => String(value ?? '')
  .normalize('NFKD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[–—]/g, '-')
  .replace(/[•]/g, '-')
  .replace(/[^\x20-\x7E\n]/g, '');

const escapePdf = value => ascii(value).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

export function renderCvPdf(cvText) {
  if (typeof cvText !== 'string' || !cvText.trim()) throw new Error('CV text is required.');
  const rawLines = ascii(cvText).split(/\r?\n/);
  const lines = [];
  for (const raw of rawLines) {
    const line = raw.trim();
    if (!line) { lines.push(''); continue; }
    for (let i = 0; i < line.length; i += 88) lines.push(line.slice(i, i + 88));
  }
  const pages = [];
  for (let i = 0; i < lines.length; i += 48) pages.push(lines.slice(i, i + 48));
  const objects = [];
  const add = value => { objects.push(value); return objects.length; };
  const catalogId = add('');
  const pagesId = add('');
  const fontId = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  const pageIds = [];
  for (const pageLines of pages) {
    const commands = ['BT', '/F1 10 Tf', '50 790 Td', '14 TL'];
    for (const line of pageLines) {
      commands.push(`(${escapePdf(line)}) Tj`, 'T*');
    }
    commands.push('ET');
    const stream = commands.join('\n');
    const streamId = add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const pageId = add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${streamId} 0 R >>`);
    pageIds.push(pageId);
  }
  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map(id => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new TextEncoder().encode(pdf);
}
