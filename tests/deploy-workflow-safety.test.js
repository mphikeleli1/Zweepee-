import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const deploy = read('.github/workflows/deploy-cloudflare.yml');

function jobBlock(name) {
  const start = deploy.indexOf(`  ${name}:`);
  assert.notEqual(start, -1, `missing workflow job: ${name}`);
  const nextName = { validate: 'production-deploy', 'production-deploy': 'secret-sync', 'secret-sync': null }[name];
  const next = nextName ? deploy.indexOf(`${nextName}:`, start + 1) : -1;
  return deploy.slice(start, next < 0 ? deploy.length : next);
}

test('production deploy workflow cannot run from pull_request', () => {
  assert.doesNotMatch(deploy, /^\s*pull_request:/m);
  assert.match(deploy, /actions:\s*read/);
  const validate = jobBlock('validate');
  assert.match(validate, /npm test/);
  assert.match(validate, /deploy --dry-run/);
  assert.doesNotMatch(validate, /CLOUDFLARE_API_TOKEN/);
  const prTests = read('.github/workflows/tests.yml');
  const prBuild = read('.github/workflows/worker-dry-run.yml');
  assert.match(prTests, /pull_request:/);
  assert.match(prTests, /npm test/);
  assert.match(prBuild, /pull_request:/);
  assert.match(prBuild, /deploy --dry-run/);
  assert.doesNotMatch(prTests, /CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(prBuild, /CLOUDFLARE_API_TOKEN/);
  const workflowDir = path.join(root, '.github', 'workflows');
  for (const file of fs.readdirSync(workflowDir).filter(name => /\.ya?ml$/i.test(name))) {
    const source = fs.readFileSync(path.join(workflowDir, file), 'utf8');
    if (/CLOUDFLARE_API_TOKEN/.test(source)) {
      assert.doesNotMatch(source, /^\s*pull_request(?:_target)?:/m,
        `${file} must never expose a Cloudflare token to pull_request events`);
    }
  }
});

test('production migrate/deploy and secret-sync jobs require the protected production environment', () => {
  for (const name of ['production-deploy', 'secret-sync']) {
    const block = jobBlock(name);
    assert.match(block, /environment:\s*production/);
    assert.match(block, /Verify production environment requires reviewers/);
    assert.match(block, /required_reviewers/);
    assert.match(block, /CLOUDFLARE_API_TOKEN/);
    assert.match(block, /if:\s*github\.event_name/);
  }
  assert.doesNotMatch(jobBlock('validate'), /CLOUDFLARE_API_TOKEN/);
  assert.equal((deploy.match(/CLOUDFLARE_API_TOKEN/g) || []).length, 10);
});

test('production migrations cannot run before an encrypted, verified D1 export is stored', () => {
  const backup = deploy.indexOf('Export and encrypt D1 backup before migrations');
  const upload = deploy.indexOf('Store encrypted D1 backup artifact');
  const migrate = deploy.indexOf('Apply D1 migrations');
  const deployWorker = deploy.indexOf('Deploy Worker');
  assert.ok(backup >= 0 && backup < upload && upload < migrate && migrate < deployWorker);
  assert.match(deploy, /d1 export myai-v25-db --remote/);
  assert.match(deploy, /test -s "\$backup_sql"/);
  assert.match(deploy, /test -s "\$backup_encrypted"/);
  assert.match(deploy, /D1_BACKUP_ENCRYPTION_KEY/);
  assert.match(deploy, /aes-256-gcm/);
  assert.match(deploy, /if-no-files-found: error/);
});

test('encryption keys are preserved unless rotate_keys is explicitly true', () => {
  assert.match(deploy, /rotate_keys:[\s\S]*default: false/);
  assert.match(deploy, /secret list --format json/);
  assert.match(deploy, /if \[\[ "\$ROTATE_KEYS" == "true" \]\]/);
  assert.match(deploy, /elif jq -e --arg name "\$name"/);
  assert.match(deploy, /Preserving existing live secret \$name/);
  assert.match(deploy, /GOOGLE_TOKEN_ENCRYPTION_KEY EXECUTION_DATA_ENCRYPTION_KEY/);
  assert.match(deploy, /Live secret \$name is absent and no GitHub Actions value is configured/);
});
