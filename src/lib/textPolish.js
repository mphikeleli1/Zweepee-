/**
 * Deterministic text tidy-up for DRAFTS. Fixed lists only: it never guesses or rewrites meaning.
 * Unknown words are left exactly as the user typed them.
 */
const INSTITUTIONS = {
  uj: 'University of Johannesburg', uct: 'University of Cape Town', wits: 'University of the Witwatersrand',
  up: 'University of Pretoria', ukzn: 'University of KwaZulu-Natal', tut: 'Tshwane University of Technology',
  cput: 'Cape Peninsula University of Technology', dut: 'Durban University of Technology',
  nmu: 'Nelson Mandela University', unisa: 'University of South Africa', vut: 'Vaal University of Technology',
  wsu: 'Walter Sisulu University', ufs: 'University of the Free State', nwu: 'North-West University',
  ul: 'University of Limpopo', univen: 'University of Venda', unizulu: 'University of Zululand',
  smu: 'Sefako Makgatho Health Sciences University', cut: 'Central University of Technology',
  mut: 'Mangosuthu University of Technology', uwc: 'University of the Western Cape',
  su: 'Stellenbosch University', stellenbosch: 'Stellenbosch University', ufh: 'University of Fort Hare',
  rhodes: 'Rhodes University', ump: 'University of Mpumalanga', spu: 'Sol Plaatje University'
};
const MONTHS = { jan: 'January', feb: 'February', mar: 'March', apr: 'April', jun: 'June', jul: 'July', aug: 'August', sep: 'September', sept: 'September', oct: 'October', nov: 'November', dec: 'December' };
const INFORMAL = {
  u: 'you', ur: 'your', pls: 'please', plz: 'please', thx: 'thanks', cos: 'because', coz: 'because', bcos: 'because',
  wont: "won't", dont: "don't", cant: "can't", didnt: "didn't", doesnt: "doesn't", isnt: "isn't", havent: "haven't",
  hasnt: "hasn't", wasnt: "wasn't", couldnt: "couldn't", im: "I'm", ive: "I've", i: 'I', ppl: 'people', msg: 'message', hav: 'have', hve: 'have', abt: 'about', tmrw: 'tomorrow', tmr: 'tomorrow', gonna: 'going to', wanna: 'want to'
};

const key = (s) => String(s || '').trim().toLowerCase().replace(/[^a-z]/g, '');

export function polishInstitution(text) {
  const t = String(text || '').trim();
  return INSTITUTIONS[key(t)] || capitalise(t);
}

function capitalise(s) { const t = String(s || '').trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : t; }

/** Short fields (no full stop added): fix slang, month abbreviations, capital letter. */
export function polishPhrase(text) {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  if (!t) return t;
  const words = t.replace(/\b([A-Za-z]+)\b/g, (w) => {
    const k = w.toLowerCase();
    if (MONTHS[k]) return MONTHS[k];
    if (Object.prototype.hasOwnProperty.call(INFORMAL, k)) return INFORMAL[k];
    return w;
  });
  return capitalise(words).replace(/([!?.,])\1+/g, '$1');
}

/** Longer text: same as a phrase, plus a closing full stop when none is present. */
export function polishSentence(text) {
  const t = polishPhrase(text);
  return t && !/[.!?]$/.test(t) ? `${t}.` : t;
}

/** "I said I hav a BCom degree" -> "BCom degree". Strips only the lead-in words; never changes the qualification itself. */
export function tidyQualification(text) {
  let t = String(text || '').trim();
  t = t.replace(/^(i said|i told you|as i said|like i said)[,:\s]+(that\s+)?/i, '')
    .replace(/^my (highest )?(qualification|degree|education) is\s+(a|an)?\s*/i, '')
    .replace(/^i\s+(have|hav|hve|got|completed|finished|did|studied|hold|obtained|graduated with)\s+(a|an|the)?\s*/i, '')
    .replace(/^(have|hav|got)\s+(a|an)?\s*/i, '');
  return polishPhrase(t.trim() || text);
}
