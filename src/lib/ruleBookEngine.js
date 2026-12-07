/**
 * Generic, data-driven rule-book flow engine.
 * Rule Books own the domain rules; this engine handles deterministic question/answer progression.
 */
const clean = (v) => String(v || '').replace(/\\s+/g, ' ').trim();

export function classifyProblem(rb, text) {
  const t = clean(text).toLowerCase();
  for (const p of rb.problems) if (p.match && p.match.test(t)) return p.id;
  return null;
}

export function startFlow(rb, text, name = 'there') {
  const problem = classifyProblem(rb, text);
  const state = { rb: rb.id, problem, i: 0, answers: {}, askedClarify: false, ctx: {} };
  if (typeof rb.initialize === 'function') rb.initialize(state, text);
  if (!problem) {
    return { state, text: `${rb.intro(name)}\\n\\n${rb.clarifyQuestion}` };
  }
  return nextPrompt(rb, state, `${rb.intro(name)}\\n\\n`);
}

function problemOf(rb, state) { return rb.problems.find((p) => p.id === state.problem); }

function nextPrompt(rb, state, prefix = '') {
  const p = problemOf(rb, state);
  const q = p.questions[state.i];
  const prompt = typeof q.prompt === 'function' ? q.prompt(state) : q.prompt;
  return { state, text: `${prefix}${q.optional ? '(optional, say *skip* to skip) ' : ''}${prompt}\\n\\n_Question ${state.i + 1} of ${p.questions.length}. Say *cancel* to stop._` };
}

export function stepFlow(rb, state, input) {
  const text = clean(input);
  if (!state.problem) {
    const problem = classifyProblem(rb, text) || (state.askedClarify ? rb.fallbackProblem : null);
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
    const value = q.raw ? String(input || '').replace(/[ \\t]+/g, ' ').trim() : text;
    if (value.length < (q.minLength || 2)) {
      const prompt = typeof q.prompt === 'function' ? q.prompt(state) : q.prompt;
      return { state, text: `I need a bit more than that. ${prompt}` };
    }
    if (q.validate) {
      const err = q.validate(value, state);
      if (err) return { state, text: err };
    }
    state.answers[q.key] = value.slice(0, q.maxLength || 600);
  }
  state.i += 1;
  if (state.i < p.questions.length) return nextPrompt(rb, state);
  return { state: null, done: true, problem: state.problem, answers: state.answers, text: p.finish(state.answers, rb, state.ctx || {}) };
}
