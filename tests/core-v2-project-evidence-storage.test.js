import test from 'node:test';
import assert from 'node:assert/strict';
import { createProjectEvidenceStorage } from '../src/core/projects/projectEvidenceStorage.js';

function bucketMock() {
  const objects = new Map();
  return {
    objects,
    async put(key, value, options) {
      if (options.onlyIf?.etagDoesNotMatch === '*' && objects.has(key)) return null;
      objects.set(key, { value, customMetadata: structuredClone(options.customMetadata) });
      return { key };
    },
    async delete(key) { objects.delete(key); },
    async get(key) {
      const item = objects.get(key);
      if (!item) return null;
      return {
        customMetadata: structuredClone(item.customMetadata),
        async arrayBuffer() { return new TextEncoder().encode(item.value).buffer; }
      };
    }
  };
}
const identity = {
  actorId: 'actor-1', workspaceId: 'workspace-1', projectId: 'project-1',
  evidenceId: 'evidence-1', classification: 'CONFIDENTIAL'
};
const secret = 'test-project-evidence-encryption-key-32';

test('stores encrypted bytes privately and verifies digest on retrieval', async () => {
  const bucket = bucketMock();
  const storage = createProjectEvidenceStorage({
    bucket, encryptionSecret: secret, idFactory: () => '0123456789abcdef'
  });
  const bytes = new TextEncoder().encode('supplier quotation confidential');
  const saved = await storage.put({ ...identity, bytes, contentType: 'text/plain' });
  assert.equal(saved.ok, true);
  assert.equal(saved.evidence.storageRef, 'ev:0123456789abcdef');
  assert.equal(bucket.objects.get(saved.evidence.storageRef).value.includes('supplier quotation'), false);
  const read = await storage.get({
    ...identity, storageRef: saved.evidence.storageRef, expectedSha256: saved.evidence.sha256
  });
  assert.equal(read.ok, true);
  assert.deepEqual(read.bytes, bytes);
});

test('rejects identity swaps, classification swaps and digest mismatches', async () => {
  const bucket = bucketMock();
  const storage = createProjectEvidenceStorage({ bucket, encryptionSecret: secret, idFactory: () => '0123456789abcdef' });
  const saved = await storage.put({ ...identity, bytes: new TextEncoder().encode('proof'), contentType: 'text/plain' });
  const args = { ...identity, storageRef: saved.evidence.storageRef, expectedSha256: saved.evidence.sha256 };
  assert.equal((await storage.get({ ...args, actorId: 'actor-2' })).code, 'PROJECT_EVIDENCE_METADATA_MISMATCH');
  assert.equal((await storage.get({ ...args, classification: 'INTERNAL' })).code, 'PROJECT_EVIDENCE_METADATA_MISMATCH');
  assert.equal((await storage.get({ ...args, expectedSha256: '0'.repeat(64) })).code, 'PROJECT_EVIDENCE_METADATA_MISMATCH');
  bucket.objects.get(saved.evidence.storageRef).customMetadata.contentType = 'image/png';
  assert.equal((await storage.get(args)).code, 'PROJECT_EVIDENCE_DECRYPTION_FAILED');
});

test('rejects unsupported types, empty files and oversized uploads', async () => {
  const storage = createProjectEvidenceStorage({ bucket: bucketMock(), encryptionSecret: secret });
  assert.equal((await storage.put({ ...identity, bytes: new Uint8Array(), contentType: 'text/plain' })).code, 'PROJECT_EVIDENCE_UPLOAD_INVALID');
  assert.equal((await storage.put({ ...identity, bytes: new Uint8Array([1]), contentType: 'text/html' })).code, 'PROJECT_EVIDENCE_UPLOAD_INVALID');
  assert.equal((await storage.put({ ...identity, bytes: new Uint8Array(20 * 1024 * 1024 + 1), contentType: 'text/plain' })).code, 'PROJECT_EVIDENCE_UPLOAD_INVALID');
});

test('create-only writes never overwrite an existing evidence object', async () => {
  const bucket = bucketMock();
  const storage = createProjectEvidenceStorage({ bucket, encryptionSecret: secret, idFactory: () => '0123456789abcdef' });
  const first = await storage.put({ ...identity, bytes: new TextEncoder().encode('first'), contentType: 'text/plain' });
  const second = await storage.put({ ...identity, bytes: new TextEncoder().encode('second'), contentType: 'text/plain' });
  assert.equal(first.ok, true);
  assert.equal(second.code, 'PROJECT_EVIDENCE_OBJECT_ID_COLLISION');
  assert.equal(bucket.objects.size, 1);
});


test('rejects declared MIME types that do not match file bytes', async () => {
  const storage = createProjectEvidenceStorage({ bucket: bucketMock(), encryptionSecret: secret });
  const fakePdf = new TextEncoder().encode('this is not a PDF');
  assert.equal((await storage.put({ ...identity, bytes: fakePdf, contentType: 'application/pdf' })).code, 'PROJECT_EVIDENCE_UPLOAD_INVALID');
  const realPdfHeader = new TextEncoder().encode('%PDF-1.7\\nvalid-looking fixture');
  assert.equal((await storage.put({ ...identity, bytes: realPdfHeader, contentType: 'text/plain' })).code, 'PROJECT_EVIDENCE_UPLOAD_INVALID');
  const csv = new TextEncoder().encode('item,quantity\\nsteel,12');
  assert.equal((await storage.put({ ...identity, evidenceId: 'evidence-csv', bytes: csv, contentType: 'text/csv' })).ok, true);
  const binaryAsText = new Uint8Array([0x00, 0xff, 0x01]);
  assert.equal((await storage.put({ ...identity, bytes: binaryAsText, contentType: 'text/plain' })).code, 'PROJECT_EVIDENCE_UPLOAD_INVALID');
  const zipHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00]);
  assert.equal((await storage.put({ ...identity, bytes: zipHeader, contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })).code, 'PROJECT_EVIDENCE_UPLOAD_INVALID');
});

test('fails closed for missing bucket and weak encryption key', () => {
  assert.throws(() => createProjectEvidenceStorage({ bucket: bucketMock(), encryptionSecret: 'weak' }), /encryption key/);
  assert.throws(() => createProjectEvidenceStorage({ encryptionSecret: secret }), /bucket binding/);
});

test('deletes only objects matching the full actor and project scope, idempotently',async()=>{
 const bucket=bucketMock();
 const storage=createProjectEvidenceStorage({bucket,encryptionSecret:secret,idFactory:()=> '0123456789abcdef'});
 const saved=await storage.put({...identity,bytes:new TextEncoder().encode('private evidence'),contentType:'text/plain'});
 assert.equal((await storage.delete({...identity,storageRef:saved.evidence.storageRef})).deleted,true);
 assert.equal((await storage.delete({...identity,storageRef:saved.evidence.storageRef})).alreadyAbsent,true);
 const other=await storage.put({...identity,bytes:new TextEncoder().encode('private evidence'),contentType:'text/plain'});
 assert.equal((await storage.delete({...identity,actorId:'actor-2',storageRef:other.evidence.storageRef})).code,'PROJECT_EVIDENCE_METADATA_MISMATCH');
 assert.equal(bucket.objects.has(other.evidence.storageRef),true);
});
