import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/story-contract.mjs', import.meta.url));
const index = (stories, docs = []) => ({ v: 5, entries: Object.fromEntries([
  ...stories.map(id => [id, { type: 'story', id }]),
  ...docs.map(id => [id, { type: 'docs', id }])
]) });
const contract = (ids, extras = {}) => ({ version: 1, required: ids.map(id => ({ id })), ...extras });
function run(t, files, args) {
  const dir = mkdtempSync(join(tmpdir(), 'story-contract-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [file, value] of Object.entries(files)) {
    const content = typeof value === 'string' || Buffer.isBuffer(value) ? value : JSON.stringify(value);
    writeFileSync(join(dir, file), content);
  }
  return spawnSync(process.execPath, [cli, ...args], { cwd: dir, encoding: 'utf8', timeout: 5000 });
}

const check = ['--index','new.json','--contract','contract.json'];
const diff = ['--index','new.json','--baseline','old.json'];
const checkout = 'checkout--payment-failed';
const loading = 'checkout--loading';

test('required states pass with a human summary', t => {
  const result = run(t, { 'new.json': index([checkout, loading]), 'contract.json': contract([checkout, loading]) }, check);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /PASS: 2\/2/);
});

test('a page-level story or docs entry does not satisfy a required state', t => {
  const result = run(t, { 'new.json': index(['checkout--page'], [checkout]), 'contract.json': contract([checkout]) }, [...check, '--json']);
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout).missing, [{ id: checkout, label: checkout }]);
});

test('a rename yields a removal and an addition; docs changes are ignored', t => {
  const result = run(t, { 'new.json': index([loading, 'checkout--retry'], ['new--docs']),
    'old.json': index([checkout, loading], ['old--docs']) }, [...diff, '--json']);
  assert.equal(result.status, 1);
  const report = JSON.parse(result.stdout);
  assert.deepEqual(report.removed, [{ id: checkout }]);
  assert.deepEqual(report.additions, ['checkout--retry']);
});

test('same ID with changed name/title is not a broken link', t => {
  const candidate = index([checkout]);
  Object.assign(candidate.entries[checkout], { title: 'Other title', name: 'New name' });
  const result = run(t, { 'new.json': candidate, 'old.json': index([checkout]) }, diff);
  assert.equal(result.status, 0);
});

test('an intentional removal needs a reason and remains visible', t => {
  const result = run(t, { 'new.json': index([loading]), 'old.json': index([checkout, loading]),
    'contract.json': contract([loading], { allowRemoved: [{ id: checkout, reason: 'Old provider retired' }] }) },
    [...diff, '--contract','contract.json','--json']);
  assert.equal(result.status, 0);
  assert.deepEqual(JSON.parse(result.stdout).allowedRemoved, [{ id: checkout, reason: 'Old provider retired' }]);
});

test('a required story cannot also be allowed to disappear', t => {
  const result = run(t, { 'new.json': index([loading]),
    'contract.json': contract([checkout], { allowRemoved: [{ id: checkout, reason: 'Gone' }] }) }, check);
  assert.equal(result.status, 2);
  assert.match(result.stderr, /cannot also be allowed/);
});

test('duplicate required IDs and undocumented suppressions are invalid', async t => {
  for (const [value, pattern] of [
    [contract([checkout, checkout]), /duplicate required/],
    [contract([loading], { allowRemoved: [{ id: checkout }] }), /id and reason/],
    [{ ...contract([checkout]), allowRemove: [] }, /unknown field/]
  ]) {
    await t.test(String(pattern), t => {
      const result = run(t, { 'new.json': index([checkout]), 'contract.json': value }, check);
      assert.equal(result.status, 2);
      assert.match(result.stderr, pattern);
    });
  }
});

test('malformed, legacy, and mismatched indexes fail as input errors', async t => {
  for (const [value, pattern] of [
    ['not json', /invalid JSON/],
    [{ stories: {} }, /entries object/],
    [{ entries: { item: { type:'story', id:'different' } } }, /matching id/]
  ]) {
    await t.test(String(pattern), t => {
      const result = run(t, { 'new.json': value, 'contract.json': contract([checkout]) }, check);
      assert.equal(result.status, 2);
      assert.match(result.stderr, pattern);
    });
  }
});

test('invalid UTF-8 is rejected in every input file', async t => {
  const candidate = index([loading]);
  candidate.entries[loading].name = 'Loading \uFFFD';
  const rules = { version: 1, required: [{ id: loading, label: 'Loading \uFFFD' }] };
  const files = { 'new.json': candidate, 'old.json': candidate, 'contract.json': rules };
  const args = [...diff, '--contract', 'contract.json', '--json'];
  assert.equal(run(t, files, args).status, 0);
  for (const file of Object.keys(files)) {
    await t.test(file, t => {
      const damaged = Buffer.from(JSON.stringify(files[file]).replace('\uFFFD', '\u00FF'), 'latin1');
      const result = run(t, { ...files, [file]: damaged }, args);
      assert.equal(result.status, 2);
      assert.match(result.stderr, /invalid UTF-8/);
      assert.equal(result.stdout, '');
    });
  }
});

test('missing file or missing check mode gets exit 2', t => {
  assert.equal(run(t, {}, check).status, 2);
  assert.equal(run(t, {}, ['--index','new.json']).status, 2);
});

test('UTF-8 BOM is accepted and control characters are escaped', t => {
  const candidate = '\uFEFF' + JSON.stringify(index([]));
  const result = run(t, { 'new.json': candidate, 'contract.json': {
    version: 1, required: [{ id: checkout, label: 'Failure\n\x1b[2J' }]
  } }, check);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Failure\\n\\u001b/);
  assert.ok(!result.stdout.includes('\x1b'));
});

test('help works without inputs', t => {
  const result = run(t, {}, ['--help']);
  assert.equal(result.status, 0);
  assert.match(result.stdout, /--baseline/);
});
