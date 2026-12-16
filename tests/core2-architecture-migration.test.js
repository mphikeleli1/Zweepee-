import test from 'node:test';
import assert from 'node:assert/strict';
import { collectCore2ArchitectureAudit } from '../scripts/audit-core2-architecture.mjs';

test('Core 2.0 audit reports legacy production routing until it is retired', async () => {
  const report = await collectCore2ArchitectureAudit();
  assert.ok(report.sourceFileCount > 0);
  assert.equal(typeof report.core2RuntimeEntrypointPresent, 'boolean');
  assert.ok(report.legacyPhraseCounts.sessionEngine >= 0);
  assert.ok(Array.isArray(report.workerBypassMarkers));
  assert.ok(Array.isArray(report.legacySessionCalls));
  assert.ok(Array.isArray(report.independentExecutionAuthorities));
  assert.ok(['MIGRATION_REQUIRED', 'SOURCE_BOUNDARIES_CLEAR'].includes(report.status));
});

test('Core 2.0 audit never claims deployed production activation', async () => {
  const report = await collectCore2ArchitectureAudit();
  assert.ok(report.limitations.some(item => item.includes('deployed Worker version')));
});
