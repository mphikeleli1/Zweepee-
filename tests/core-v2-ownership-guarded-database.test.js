import test from 'node:test';
import assert from 'node:assert/strict';
import { createOwnershipGuardedD1, createOwnershipGuardedKV } from '../src/core/transport/ownershipGuardedDatabase.js';

function fakeD1() {
  const executed = [];
  const db = {
    prepare(sql) {
      const statement = {
        sql,
        params: [],
        bind(...params) { this.params = params; return this; },
        async run() { executed.push({ method: 'run', sql: this.sql, params: this.params }); return { meta: { changes: 1 } }; },
        async first() { executed.push({ method: 'first', sql: this.sql, params: this.params }); return { ok: true }; },
        async all() { executed.push({ method: 'all', sql: this.sql, params: this.params }); return { results: [] }; },
        async raw() { executed.push({ method: 'raw', sql: this.sql, params: this.params }); return []; }
      };
      return statement;
    },
    async batch(statements) {
      executed.push({ method: 'batch', statements });
      return statements.map(() => ({ meta: { changes: 1 } }));
    },
    async exec(sql) { executed.push({ method: 'exec', sql }); return { count: 1 }; }
  };
  return { db, executed };
}

test('sender ownership is checked immediately before every D1 statement execution', async () => {
  const { db, executed } = fakeD1();
  let checks = 0;
  const guarded = createOwnershipGuardedD1(db, async () => { checks += 1; });
  await guarded.prepare('SELECT value FROM state WHERE id = ?').bind('a').first();
  await guarded.prepare('UPDATE state SET value = ? WHERE id = ?').bind('b', 'a').run();
  await guarded.prepare('SELECT value FROM state').all();
  await guarded.prepare('SELECT value FROM state').raw();
  assert.equal(checks, 4);
  assert.equal(executed.length, 4);
});

test('a lost sender fence prevents the D1 statement from executing', async () => {
  const { db, executed } = fakeD1();
  const guarded = createOwnershipGuardedD1(db, async () => { throw new Error('SENDER_FENCE_LOST'); });
  await assert.rejects(
    guarded.prepare('INSERT INTO state(value) VALUES (?)').bind('unsafe').run(),
    /SENDER_FENCE_LOST/
  );
  assert.equal(executed.length, 0);
});

test('atomic D1 batches are fence-checked and receive the original prepared statements', async () => {
  const { db, executed } = fakeD1();
  let checks = 0;
  const guarded = createOwnershipGuardedD1(db, async () => { checks += 1; });
  const first = guarded.prepare('INSERT INTO state(value) VALUES (?)').bind('one');
  const second = guarded.prepare('UPDATE state SET value = ?').bind('two');
  await guarded.batch([first, second]);
  assert.equal(checks, 1);
  assert.equal(executed.length, 1);
  assert.equal(executed[0].method, 'batch');
  assert.equal(executed[0].statements[0].sql, 'INSERT INTO state(value) VALUES (?)');
  assert.equal(executed[0].statements[1].sql, 'UPDATE state SET value = ?');
});

test('D1 exec is fence-checked', async () => {
  const { db, executed } = fakeD1();
  let checks = 0;
  const guarded = createOwnershipGuardedD1(db, async () => { checks += 1; });
  await guarded.exec('DELETE FROM state');
  assert.equal(checks, 1);
  assert.equal(executed[0].method, 'exec');
});

test('guard requires a live sender ownership assertion', () => {
  const { db } = fakeD1();
  assert.throws(() => createOwnershipGuardedD1(db, null), /sender ownership assertion/);
});


test('Core employment KV reads and writes are checked against the sender fence', async () => {
  const executed=[];
  const namespace={
    async get(key){executed.push(['get',key]);return 'saved';},
    async put(key,value,options){executed.push(['put',key,value,options]);},
    async delete(key){executed.push(['delete',key]);},
    async list(options){executed.push(['list',options]);return {keys:[]};}
  };
  let checks=0;
  const guarded=createOwnershipGuardedKV(namespace,async()=>{checks++;});
  assert.equal(await guarded.get('candidate:1'),'saved');
  await guarded.put('candidate:1','updated',{expirationTtl:60});
  await guarded.delete('candidate:1');
  await guarded.list({prefix:'candidate:'});
  assert.equal(checks,4);
  assert.equal(executed.length,4);
});

test('a lost sender fence prevents employment onboarding KV mutation', async () => {
  const executed=[];
  const namespace={
    async get(){return null;},
    async put(...args){executed.push(args);},
    async delete(){executed.push('delete');}
  };
  const guarded=createOwnershipGuardedKV(namespace,async()=>{throw new Error('SENDER_FENCE_LOST');});
  await assert.rejects(guarded.put('candidate:1','unsafe'),/SENDER_FENCE_LOST/);
  assert.equal(executed.length,0);
});
