import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const oauth = read('.github/workflows/capture-google-oauth-logs.yml');
const cloudflare = read('.github/workflows/capture-cloudflare-logs.yml');

test('diagnostic workflows are manual only and never run on push or pull requests', () => {
  for (const [name, source] of [['OAuth', oauth], ['Cloudflare', cloudflare]]) {
    assert.match(source, /^  workflow_dispatch:/m, name);
    assert.doesNotMatch(source, /^  (?:push|pull_request|pull_request_target|workflow_run):/m, name);
  }
});

test('OAuth diagnostics require production reviewer protection and emit only aggregate safe fields', () => {
  assert.match(oauth, /environment:\s*production/);
  assert.match(oauth, /if:\s*github\.ref == 'refs\/heads\/main'/);
  assert.match(oauth, /Verify production environment requires reviewers/);
  assert.match(oauth, /required_reviewers/);
  assert.match(oauth, /CLOUDFLARE_API_TOKEN/);
  assert.match(oauth, /timeout 180s/);
  assert.match(oauth, /--config wrangler\.json 2>&1 \|/);
  assert.match(oauth, /parsed_events/);
  assert.match(oauth, /google_oauth_events/);
  assert.match(oauth, /exception_count/);
  assert.match(oauth, /outcomes/);
  assert.match(oauth, /exception_types/);
  assert.match(oauth, /error_codes/);
  assert.equal((oauth.match(/console\.log\(/g) || []).length, 1);
  assert.match(oauth, /console\.log\(JSON\.stringify\(\{\s*capture_summary: true/);
  assert.doesNotMatch(oauth, /webViewLink|fileId|submission_json|evidence_json|EXECUTION_DATA_ENCRYPTION_KEY/i);
  assert.doesNotMatch(oauth, /upload-artifact|console\.log\(line\)|console\.log\(JSON\.stringify\(event\)\)/);
  assert.doesNotMatch(oauth, /decrypt\s*\(/i);
});

test('no GitHub Actions workflow performs application-data decryption', () => {
  const workflowDir = path.join(root, '.github', 'workflows');
  for (const file of fs.readdirSync(workflowDir).filter(name => /\.ya?ml$/i.test(name))) {
    const source = fs.readFileSync(path.join(workflowDir, file), 'utf8');
    assert.doesNotMatch(source, /decrypt\s*\(|decrypt(?:Execution|Submission|GoogleToken)/i,
      `${file} must not decrypt application data in CI`);
  }
});

test('diagnostic workflows do not decrypt or preserve raw Worker logs as artifacts', () => {
  for (const source of [oauth, cloudflare]) {
    assert.doesNotMatch(source, /EXECUTION_DATA_ENCRYPTION_KEY|GOOGLE_TOKEN_ENCRYPTION_KEY/);
    assert.doesNotMatch(source, /decrypt\s*\(/i);
    assert.doesNotMatch(source, /upload-artifact/);
  }
  assert.doesNotMatch(cloudflare, /wrangler tail|worker-tail\.jsonl/);
});
