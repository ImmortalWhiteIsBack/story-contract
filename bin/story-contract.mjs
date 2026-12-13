#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';

const HELP = 'Usage: story-contract --index <index.json> [--contract <contract.json>]\n' +
  '                      [--baseline <index.json>] [--json]\n' +
  'Provide a contract, a baseline, or both. Exit codes: 0 pass, 1 violations, 2 invalid input.';

const record = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const nonempty = (value) => typeof value === 'string' && value.trim().length > 0;
const safe = (value) => JSON.stringify(String(value)).slice(1, -1)
  .replace(/[\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/gu,
    (character) => '\\u' + character.codePointAt(0).toString(16).padStart(4, '0'));
const unexpected = (obj, allowed) => Object.keys(obj).find((key) => !allowed.includes(key));

async function readJSON(path, label) {
  let source;
  try { source = await readFile(path, 'utf8'); }
  catch (error) { throw new Error(label + ' ' + path + ': ' + (error.code ?? 'could not read file')); }
  try { return JSON.parse(source.replace(/^\uFEFF/u, '')); }
  catch { throw new Error(label + ' ' + path + ': invalid JSON'); }
}

async function readIndex(path, label) {
  const index = await readJSON(path, label);
  if (!record(index) || !record(index.entries)) {
    throw new Error(label + ': expected a Storybook index.json with an entries object');
  }
  const stories = new Set();
  for (const [id, entry] of Object.entries(index.entries)) {
    if (!nonempty(id) || !record(entry) || entry.id !== id || !['story', 'docs'].includes(entry.type)) {
      throw new Error(label + ': invalid index entry "' + id + '" (expected matching id and story/docs type)');
    }
    if (entry.type === 'story') stories.add(id);
  }
  return stories;
}

async function readContract(path, hasBaseline) {
  const value = await readJSON(path, 'Contract');
  if (!record(value) || value.version !== 1 || !Array.isArray(value.required)) {
    throw new Error('Contract: expected version 1 and a required array');
  }
  const unknown = unexpected(value, ['version', 'required', 'allowRemoved']);
  if (unknown !== undefined) throw new Error('Contract: unknown field "' + unknown + '"');
  const required = new Map();
  for (const entry of value.required) {
    if (!record(entry) || !nonempty(entry.id) ||
        (entry.label !== undefined && !nonempty(entry.label)) ||
        unexpected(entry, ['id', 'label']) !== undefined) {
      throw new Error('Contract: each required item needs a non-empty id and may have a non-empty label');
    }
    if (required.has(entry.id)) throw new Error('Contract: duplicate required id "' + entry.id + '"');
    required.set(entry.id, entry.label ?? entry.id);
  }
  if (value.allowRemoved !== undefined && !Array.isArray(value.allowRemoved)) {
    throw new Error('Contract: allowRemoved must be an array');
  }
  const allowed = new Map();
  for (const entry of value.allowRemoved ?? []) {
    if (!record(entry) || !nonempty(entry.id) || !nonempty(entry.reason) ||
        unexpected(entry, ['id', 'reason']) !== undefined) {
      throw new Error('Contract: each allowRemoved item needs a non-empty id and reason');
    }
    if (allowed.has(entry.id)) throw new Error('Contract: duplicate allowRemoved id "' + entry.id + '"');
    if (required.has(entry.id)) throw new Error('Contract: a required story cannot also be allowed to disappear: ' + entry.id);
    allowed.set(entry.id, entry.reason);
  }
  if (!required.size && !hasBaseline) throw new Error('Contract: list at least one required story or supply a baseline');
  return { required, allowed };
}

async function main() {
  const { values } = parseArgs({ allowPositionals: false, options: {
    index: { type: 'string' }, contract: { type: 'string' }, baseline: { type: 'string' },
    json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
  }});
  if (values.help) { console.log(HELP); return 0; }
  for (const option of ['index', 'contract', 'baseline']) {
    if (values[option] === '') throw new Error('--' + option + ' requires a non-empty path');
  }
  if (!values.index || (!values.contract && !values.baseline)) throw new Error('provide --index and at least one of --contract or --baseline; see --help');

  const current = await readIndex(values.index, 'Index');
  const baseline = values.baseline ? await readIndex(values.baseline, 'Baseline') : null;
  const { required, allowed } = values.contract
    ? await readContract(values.contract, baseline !== null) : { required: new Map(), allowed: new Map() };

  const missing = [...required].filter(([id]) => !current.has(id)).map(([id, label]) => ({ id, label }));
  const dropped = baseline ? [...baseline].filter((id) => !current.has(id)).sort() : [];
  const removed = dropped.filter((id) => !allowed.has(id)).map((id) => ({ id }));
  const allowedRemoved = dropped.filter((id) => allowed.has(id)).map((id) => ({ id, reason: allowed.get(id) }));
  const additions = baseline ? [...current].filter((id) => !baseline.has(id)).sort() : [];
  const ok = !missing.length && !removed.length;
  const report = { ok, stories: current.size, required: required.size, present: required.size - missing.length,
    comparedBaseline: baseline !== null, missing, removed, allowedRemoved, additions };
  if (values.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    for (const { id, label } of missing) console.log('MISSING  ' + safe(label) + (label === id ? '' : ' (' + safe(id) + ')'));
    for (const { id } of removed) console.log('REMOVED  ' + safe(id) + ' (existing story links may break)');
    for (const { id, reason } of allowedRemoved) console.log('ALLOWED  ' + safe(id) + ': ' + safe(reason));
    for (const id of additions) console.log('ADDED    ' + safe(id));
    console.log((ok ? 'PASS' : 'FAIL') + ': ' + report.present + '/' + report.required + ' required stories present; ' +
      (baseline ? removed.length + ' unexpected removals' : 'no baseline supplied') + '.');
  }
  return ok ? 0 : 1;
}

try { process.exitCode = await main(); }
catch (error) { console.error('story-contract: ' + safe(error.message)); process.exitCode = 2; }
