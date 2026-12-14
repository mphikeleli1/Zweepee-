import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { calculatePricing } from '../src/lib/pricing.js';
import { WhatsAppUIBuilder } from '../src/whatsapp/uiBuilder.js';

test('Phase 1 job matching has no placement or recruitment fee', () => {
  const result = calculatePricing({ intentMode: 'JOB_MATCHING', goodsSubtotalCents: 2500000 });
  assert.equal(result.jobMatchingFeeCents, 0);
  assert.equal(result.platformFeeCents, 0);
  assert.equal(result.totalCustomerPaysCents, 2500250);
});

test('employment pack does not promise automatic employer broadcast or fabricated CV URLs', () => {
  const screen = new WhatsAppUIBuilder().renderEmploymentPackScreen({ candidateName: 'Candidate' });
  assert.match(screen.text, /FREE \(R0\.00\)/);
  assert.match(screen.text, /only after you approve that specific job/i);
  assert.doesNotMatch(screen.text, /auto.?broadcast|verified SA employers|cdn\.myai\.co\.za/i);
});

test('job match screen is candidate-to-vacancy, not employer candidate unlock', () => {
  const screen = new WhatsAppUIBuilder().renderJobsMatchScreen({
    jobTitle: 'Laboratory Technician', location: 'Johannesburg', quantity: 3
  });
  assert.match(screen.text, /Matching vacancies:\*\* 3/i);
  assert.match(screen.text, /approve that specific job/i);
  assert.doesNotMatch(screen.text, /Employer Fee|Placement Commission|Unlock Candidate|Candidates Matched/i);
  assert.deepEqual(screen.buttons, []);
});

test('Phase 1 runtime blocks employer recruitment and contract access routes', async () => {
  const worker = await readFile(new URL('../src/worker.js', import.meta.url), 'utf8');
  assert.match(worker, /path === '\/api\/v25\/employer\/contracts'/);
  assert.match(worker, /path\.startsWith\('\/api\/v25\/employer\/recruitment\/'\)/);
  assert.match(worker, /PHASE_ONE_CANDIDATE_SERVICE_ONLY/);
});
