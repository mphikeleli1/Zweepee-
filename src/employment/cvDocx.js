/**
 * Minimal, dependency-free OOXML DOCX writer for Cloudflare Workers.
 * Produces a real editable Word document with a single-column layout.
 */
const encoder = new TextEncoder();
const xml = value => String(value ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&apos;');

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes) {
  let crc = 0xFFFFFFFF;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}
function u16(view, offset, value) { view.setUint16(offset, value, true); }
function u32(view, offset, value) { view.setUint32(offset, value >>> 0, true); }

function zipStored(files) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;
  for (const [name, source] of files) {
    const nameBytes = encoder.encode(name);
    const data = encoder.encode(source);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    u32(lv, 0, 0x04034B50); u16(lv, 4, 20); u16(lv, 6, 0);
    u16(lv, 8, 0); u16(lv, 10, 0); u16(lv, 12, 0);
    u32(lv, 14, crc); u32(lv, 18, data.length); u32(lv, 22, data.length);
    u16(lv, 26, nameBytes.length); u16(lv, 28, 0);
    local.set(nameBytes, 30); local.set(data, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    u32(cv, 0, 0x02014B50); u16(cv, 4, 20); u16(cv, 6, 20);
    u16(cv, 8, 0); u16(cv, 10, 0); u16(cv, 12, 0); u16(cv, 14, 0);
    u32(cv, 16, crc); u32(cv, 20, data.length); u32(cv, 24, data.length);
    u16(cv, 28, nameBytes.length); u16(cv, 30, 0); u16(cv, 32, 0);
    u16(cv, 34, 0); u16(cv, 36, 0); u32(cv, 38, 0); u32(cv, 42, offset);
    central.set(nameBytes, 46); centralParts.push(central);
    offset += local.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054B50); u16(ev, 4, 0); u16(ev, 6, 0);
  u16(ev, 8, files.length); u16(ev, 10, files.length);
  u32(ev, 12, centralSize); u32(ev, 16, offset); u16(ev, 20, 0);
  const total = offset + centralSize + end.length;
  const out = new Uint8Array(total);
  let cursor = 0;
  for (const part of [...localParts, ...centralParts, end]) { out.set(part, cursor); cursor += part.length; }
  return out;
}

const HEADINGS = new Set([
  'CONTACT DETAILS','PROFESSIONAL SUMMARY','PROFESSIONAL PROFILE','PROFILE',
  'RELEVANT EXPERIENCE','KEY SKILLS','EDUCATION','LANGUAGES',
  'PROFESSIONAL REFERENCES','ACADEMIC REFEREES','ACADEMIC REFEREES & CREDENTIALS',
  'WORK PREFERENCES & AVAILABILITY','DRIVING DETAILS','INTERESTS & ACTIVITIES',
  'RESEARCH EXPERIENCE','RESEARCH INTERESTS & METHODS','PEER-REVIEWED PUBLICATIONS',
  'BOOKS & BOOK CHAPTERS','WORKS IN PROGRESS','FUNDING, SCHOLARSHIPS & AWARDS',
  'CONFERENCE PRESENTATIONS & INVITED TALKS','TEACHING EXPERIENCE',
  'ACADEMIC SERVICE & LEADERSHIP','EDITORIAL & PEER-REVIEW ACTIVITIES',
  'PROFESSIONAL MEMBERSHIPS','PATENTS & INTELLECTUAL PROPERTY',
  'ACADEMIC / TECHNICAL SKILLS','SUPERVISION & MENTORING','PROFESSIONAL TRAINING',
  'THESIS / DISSERTATION','DOCTORAL EDUCATION','CERTIFICATIONS & PROFESSIONAL REGISTRATION'
]);

export function renderCvDocx(cvText) {
  if (typeof cvText !== 'string' || !cvText.trim()) throw new Error('CV text is required.');
  const lines = cvText.replace(/\r/g, '').split('\n');
  const paragraphs = lines.map((line, index) => {
    const value = line.trim();
    if (!value) return '<w:p><w:pPr><w:spacing w:after="80"/></w:pPr></w:p>';
    const upper = value.toUpperCase();
    let pStyle = '';
    let runStyle = '';
    if (index === 0) { pStyle = '<w:pStyle w:val="Title"/>'; }
    else if (index === 1) { pStyle = '<w:pStyle w:val="Subtitle"/>'; }
    else if (HEADINGS.has(upper)) { pStyle = '<w:pStyle w:val="Heading1"/>'; }
    else if (/^[-*•]\s/.test(value)) { pStyle = '<w:ind w:left="360" w:hanging="180"/>'; }
    return '<w:p><w:pPr>' + pStyle + '</w:pPr><w:r>' + runStyle +
      '<w:t xml:space="preserve">' + xml(value) + '</w:t></w:r></w:p>';
  }).join('');
  const documentXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body>' + paragraphs +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/></w:sectPr>' +
    '</w:body></w:document>';
  const stylesXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="21"/></w:rPr></w:rPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:rPr><w:b/><w:color w:val="17324D"/><w:sz w:val="34"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:rPr><w:color w:val="356B78"/><w:sz w:val="24"/></w:rPr></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:keepNext/></w:pPr><w:rPr><w:b/><w:color w:val="17324D"/><w:sz w:val="22"/></w:rPr></w:style>' +
    '</w:styles>';
  const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
    '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
    '</Types>';
  const rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
    '</Relationships>';
  const documentRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '</Relationships>';
  return zipStored([
    ['[Content_Types].xml', contentTypes],
    ['_rels/.rels', rels],
    ['word/document.xml', documentXml],
    ['word/styles.xml', stylesXml],
    ['word/_rels/document.xml.rels', documentRels]
  ]);
}
