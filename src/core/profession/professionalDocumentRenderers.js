/**
 * Dependency-free, Cloudflare-Worker-compatible renderers for saved professional
 * work-product drafts. These renderers format supplied content only; they do
 * not add professional conclusions, signatures, approval or issue status.
 */
import { renderCvPdf } from '../../employment/cvPdf.js';
import { renderCvDocx } from '../../employment/cvDocx.js';

function prepareDocument({ title, content } = {}) {
  if (typeof title !== 'string' || !title.trim() || title.length > 240 ||
      typeof content !== 'string' || !content.trim() || content.length > 20000) {
    throw new TypeError('A valid professional document title and content are required');
  }
  return [
    title.trim(),
    'PROFESSIONAL WORK PRODUCT — DRAFT',
    '',
    content.trim(),
    '',
    'DRAFT ONLY — NOT PROFESSIONALLY APPROVED, SIGNED OR ISSUED'
  ].join('\n');
}

export function renderProfessionalPdf(input) {
  return renderCvPdf(prepareDocument(input));
}

export function renderProfessionalDocx(input) {
  return renderCvDocx(prepareDocument(input));
}
