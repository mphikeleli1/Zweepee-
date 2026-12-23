/**
 * Deterministic intake contracts for universal WorkLife requests.
 * These are task requirements, not phrase routes. Natural language is
 * interpreted by the universal Core intent gate before this catalogue is used.
 */
const steps = (...items) => Object.freeze(items.map((item) => Object.freeze(item)));

export const WORKLIFE_INTENT_STEPS = Object.freeze({
  EMPLOYMENT_RECORD_REQUEST: steps(
    { key: 'employer', question: 'Which organisation did you work for? If you have already told me, I will use that.' },
    { key: 'record_needed', question: 'Which employment record do you need?' }
  ),
  PAY_OR_DEDUCTION_QUERY: steps(
    { key: 'employer', question: 'Who is your employer?' },
    { key: 'pay_period', question: 'Which pay period or payslip is this about?' },
    { key: 'pay_issue', question: 'What looks wrong or needs checking?' }
  ),
  LEAVE_REQUEST: steps(
    { key: 'employer', question: 'Who do you work for?' },
    { key: 'leave_type', question: 'What type of leave do you need?' },
    { key: 'leave_dates', question: 'What dates do you need off?' }
  ),
  WORKPLACE_GRIEVANCE: steps(
    { key: 'employer', question: 'Which organisation is involved?' },
    { key: 'workplace_issue', question: 'Tell me briefly what happened.' },
    { key: 'key_date', question: 'When did this happen, or when did you first become aware of it?' }
  ),
  DISCIPLINARY_RESPONSE: steps(
    { key: 'employer', question: 'Which employer or organisation sent the notice?' },
    { key: 'notice_details', question: 'What does the notice say you need to respond to?' },
    { key: 'response_deadline', question: 'Does the notice give a response or hearing date?' }
  ),
  EMPLOYMENT_CONTRACT_REVIEW: steps(
    { key: 'employer', question: 'Who issued the contract or employment offer?' },
    { key: 'contract_type', question: 'Is this a new contract, a renewal, or a change to your current terms?' }
  ),
  CAREER_OR_TRAINING_REQUEST: steps(
    { key: 'current_role', question: 'What work or role are you doing now?' },
    { key: 'career_goal', question: 'What would you like to achieve or learn next?' }
  ),
  WORKPLACE_TRANSFER_REQUEST: steps(
    { key: 'employer', question: 'Which organisation do you currently work for?' },
    { key: 'current_role', question: 'What is your current role and location?' },
    { key: 'target_role_or_location', question: 'Where or into which role would you like to move?' }
  ),
  EMPLOYMENT_EXIT_REQUEST: steps(
    { key: 'employer', question: 'Which employer is this about?' },
    { key: 'intended_last_day', question: 'What last working day are you considering?' },
    { key: 'exit_context', question: 'Is this a resignation, retrenchment, dismissal, contract ending or something else?' }
  ),
  RETIREMENT_OR_PENSION_REQUEST: steps(
    { key: 'fund_or_scheme', question: 'Which pension or retirement fund are you with, if you know?' },
    { key: 'benefit_needed', question: 'What do you need help with: retirement, withdrawal, a statement, a claim or beneficiary support?' }
  ),
  EMPLOYMENT_BENEFIT_QUERY: steps(
    { key: 'employer', question: 'Who is your employer?' },
    { key: 'benefit_needed', question: 'Which benefit or deduction do you want checked?' }
  ),
  GIG_OR_PLATFORM_WORK_REQUEST: steps(
    { key: 'platform_or_client', question: 'Which platform, client or company is this work connected to?' },
    { key: 'work_details', question: 'What job, date or payment do you need help with?' }
  ),
  INDEPENDENT_WORK_ADMIN_REQUEST: steps(
    { key: 'work_type', question: 'What kind of independent work or service do you provide?' },
    { key: 'client_or_project', question: 'Which client or project is this about?' },
    { key: 'admin_needed', question: 'What would you like handled: a contract, invoice, payment record, tax document or something else?' }
  )
});

export function isWorkLifeIntent(intent) {
  return Object.prototype.hasOwnProperty.call(WORKLIFE_INTENT_STEPS, intent);
}
