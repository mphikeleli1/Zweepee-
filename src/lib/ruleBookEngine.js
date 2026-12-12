/**
 * Generic, data-driven rule-book flow engine.
 * A rule book is DATA: problems, the questions to ask, facts with sources, and a drafter that
 * builds output ONLY from the user's own answers plus cited facts. The engine never invents.
 * Adding a new service or profession = adding a new rule book file; this engine does not change.
 */
const clean = (v) => String(v || '').replace(/\s+/g, ' ').trim();

export const FLOW_IDLE_MS = 30 * 60 * 1000;
/** An unfinished flow that has been idle for 30 minutes is dropped so it can never swallow a new request. */
export const flowExpired = (state, now = Date.now()) => !!state && typeof state.at === 'number' && now - state.at > FLOW_IDLE_MS;

export function classifyProblem(rb, text) {
  const t = clean(text).toLowerCase();
  for (const p of rb.problems) if (p.match && p.match.test(t)) return p.id;
  return null;
}

/** `prefill` = answers already known (saved profile, or read from the person's first message). Those questions are skipped. */
export function startFlow(rb, text, name = 'there', prefill = null, aiProblemId = null) {
  // The AI selects the Rule Book problem. This engine only verifies that the
  // selected ID exists in the registered Rule Book; it never keyword-routes text.
  const problem = rb.problems.some((item) => item.id === String(aiProblemId || '').trim().toUpperCase())
    ? String(aiProblemId).trim().toUpperCase()
    : null;
  const context = typeof rb.contextFrom === 'function' ? rb.contextFrom(text) : {};
  const state = { rb: rb.id, problem, i: 0, stateVersion: 1, answers: { ...(prefill || {}) }, prefilled: Object.keys(prefill || {}), askedClarify: false, at: Date.now(), ctx: { ...(context || {}) } };
  if (!problem) {
    return { state, text: `${rb.intro(name)}\n\n${rb.clarifyQuestion}` };
  }
  return nextPrompt(rb, state, `${rb.intro(name)}\n\n`);
}

function problemOf(rb, state) { return rb.problems.find((p) => p.id === state.problem); }

function skipPrefilled(rb, state) {
  const p = problemOf(rb, state);
  while (state.i < p.questions.length && (state.prefilled || []).includes(p.questions[state.i].key)) state.i += 1;
}

function nextPrompt(rb, state, prefix = '') {
  const p = problemOf(rb, state);
  skipPrefilled(rb, state);
  if (state.i >= p.questions.length) return { state: null, done: true, problem: state.problem, answers: state.answers, text: p.finish(state.answers, rb, state.ctx || {}) };
  const q = p.questions[state.i];
  const prompt = typeof q.prompt === 'function' ? q.prompt(state) : q.prompt;
  return { state, text: `${prefix}${q.optional ? '(optional, say *skip* to skip) ' : ''}${prompt}\n\n_Question ${state.i + 1} of ${p.questions.length}. Say *cancel* to stop._` };
}

export function stepFlow(rb, state, input, aiProblemId = null) {
  state.at = Date.now();
  state.stateVersion = (Number(state.stateVersion) || 1) + 1;
  const text = clean(input);
  if (!state.problem) {
    const problem = rb.problems.find((item) => item.id === String(aiProblemId || '').trim().toUpperCase())?.id || null;
    if (!problem) {
      state.askedClarify = true;
      return { state, text: `I want to point you the right way. ${rb.clarifyQuestion}` };
    }
    state.problem = problem; state.i = 0; state.answers = state.answers || {};
    return nextPrompt(rb, state);
  }
  const p = problemOf(rb, state);
  const q = p.questions[state.i];
  if (/^skip$/i.test(text) && q.optional) {
    state.answers[q.key] = '';
  } else {
    // Optional per-question hooks: raw keeps line breaks; validate returns an error message or null.
    const value = q.raw ? String(input || '').replace(/[ \t]+/g, ' ').trim() : text;
    if (value.length < (q.minLength || 2)) { state.fails = (state.fails || 0) + 1; const prompt = typeof q.prompt === 'function' ? q.prompt(state) : q.prompt; return { state, rejected: true, text: `I need a bit more than that. ${prompt}` }; }
    if (q.validate) { const err = q.validate(value, state); if (err) { state.fails = (state.fails || 0) + 1; return { state, rejected: true, text: err }; } }
    state.fails = 0;
    state.answers[q.key] = value.slice(0, q.maxLength || 600);
  }
  state.i += 1;
  skipPrefilled(rb, state);
  if (state.i < p.questions.length) return nextPrompt(rb, state);
  return { state: null, done: true, problem: state.problem, answers: state.answers, text: p.finish(state.answers, rb, state.ctx || {}) };
}

/** The current question again (used when a paused flow is resumed). */
export function reask(rb, state) { return nextPrompt(rb, state, 'Okay, let\'s carry on.\n\n').text; }

/** True when a message looks like a NEW question or request rather than an answer. */
export const looksLikeNewRequest = (text) => /^\s*(who|what|when|where|why|how|which|menu|help|can you|could you)\b|\?\s*$/i.test(String(text || ''));
