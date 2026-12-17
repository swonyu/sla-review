import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { EvidenceError, verify, verifyBytes } from '../../scripts/audit.mjs';

const bytes = readFileSync(new URL('../../examples/july-report.json', import.meta.url));
const sample = JSON.parse(bytes.toString('utf8'));
const ticket = sample.tickets.find((row) => row.id === 'T-2607-003');
const json = JSON.stringify(sample);
const onDeadline = json.replace('10:30:00.001Z', '10:30:00.000Z');

test('the exact deadline changes the computed outcome without changing the submitted row', () => {
  const input = JSON.parse(onDeadline);
  for (const check of [() => verify(input), () => verifyBytes(Buffer.from(onDeadline))]) {
    assert.throws(check, {
      name: 'EvidenceError',
      code: 'outcome',
      ticketId: 'T-2607-003',
      expectedOutcome: 'on_time',
      reportedOutcome: 'late',
    });
  }
  assert.equal(JSON.stringify(input), onDeadline);
  assert.deepEqual(verifyBytes(bytes), sample.summary);
});

test('only the documented fields, types and reporting month are accepted', () => {
  for (const [value, code] of [
    [null, 'format'],
    [{ ...sample, reviews: [] }, 'format'],
    [{ ...sample, rule: null }, 'rule'],
    [{ ...sample, rule: { ...sample.rule, note: 'private-marker' } }, 'rule'],
    [{ ...sample, summary: null }, 'summary'],
    [{ ...sample, summary: { ...sample.summary, revision: 1 } }, 'summary'],
    [{ ...sample, summary: { ...sample.summary, eligible: '10' } }, 'summary'],
    [{ ...sample, summary: { ...sample.summary, period: '2100-07' } }, 'period'],
    [{ ...sample, tickets: null }, 'count'],
    [{ ...sample, tickets: [] }, 'count'],
    [{ ...sample, tickets: Array(1001).fill(ticket) }, 'count'],
    [{ ...sample, tickets: [ticket, ticket] }, 'duplicate'],
    [{ ...sample, tickets: [null] }, 'ticket'],
  ]) {
    assert.throws(() => verify(value), { name: 'EvidenceError', code });
  }

  for (const [change, code] of [
    [{ note: 'private-marker' }, 'ticket'],
    [{ id: 'private-marker' }, 'ticket'],
    [{ cancelled: 0 }, 'ticket'],
    [{ id: 'T-2606-003' }, 'period'],
    [{ closedAt: '2026-07-31T21:00:00.000Z' }, 'period'],
    [{ openedAt: '1999-12-31T23:59:59.999Z' }, 'time'],
    [{ openedAt: '2026-02-30T12:00:00.000Z' }, 'time'],
    [{ closedAt: '2026-07-03T10:30:00Z' }, 'time'],
    [{ closedAt: '2026-07-03T09:59:59.999Z' }, 'time'],
    [{ limitMinutes: 1.5 }, 'limit'],
    [{ limitMinutes: 0 }, 'limit'],
    [{ limitMinutes: 1441 }, 'limit'],
    [{ outcome: 'private-marker' }, 'outcome'],
  ]) {
    const invalid = structuredClone(sample);
    Object.assign(
      invalid.tickets.find((row) => row.id === ticket.id),
      change,
    );
    assert.throws(
      () => verify(invalid),
      (error) => {
        assert.ok(error instanceof EvidenceError);
        assert.equal(error.code, code);
        assert.equal(error.reportedOutcome, undefined);
        assert.doesNotMatch(error.message + JSON.stringify(error), /private-marker/);
        return true;
      },
    );
  }
});

test('a full batch of cancelled tickets has neither rates nor a verdict', () => {
  const tickets = Array.from({ length: 1000 }, (_, i) => ({
    ...ticket,
    id: 'T-2607-' + String(i).padStart(3, '0'),
    limitMinutes: 1440,
    cancelled: true,
    outcome: 'cancelled',
  }));
  const summary = {
    ...sample.summary,
    total: 1000,
    eligible: 0,
    cancelled: 1000,
    onTime: 0,
    late: 0,
    reportedPct: null,
    adjustedPct: null,
    meetsTarget: null,
  };
  const value = { ...sample, tickets, summary };
  const raw = JSON.stringify(value);
  assert.deepEqual(verifyBytes(Buffer.from(raw)), summary);
  const underflow = raw.replace('"eligible":0', '"eligible":1e-400');
  assert.throws(() => verifyBytes(Buffer.from(underflow)), { code: 'json' });
  summary.adjustedPct = 0;
  assert.throws(() => verify(value), { code: 'summary' });
});

test('a half-tie rounds up and a narrow miss still fails at a displayed 90%', () => {
  for (const [total, onTime, rate] of [
    [16, 1, 6.3],
    [209, 188, 90],
  ]) {
    const tickets = Array.from({ length: total }, (_, i) => ({
      ...ticket,
      id: 'T-2607-' + String(i).padStart(3, '0'),
      limitMinutes: i < onTime ? 31 : 30,
      outcome: i < onTime ? 'on_time' : 'late',
    }));
    const summary = {
      ...sample.summary,
      total,
      eligible: total,
      cancelled: 0,
      onTime,
      late: total - onTime,
      reportedPct: rate,
      adjustedPct: rate,
      meetsTarget: false,
    };
    assert.deepEqual(verify({ ...sample, summary, tickets }), summary);
    summary.meetsTarget = true;
    assert.throws(() => verify({ ...sample, summary, tickets }), { code: 'summary' });
  }
});

test('exact decimal and exponent spellings pass but hidden precision changes fail', () => {
  for (const value of ['60.0', '6e1', '600E-1', '0.0600e+3']) {
    const exact = json
      .replace('"limitMinutes":60', '"limitMinutes":' + value)
      .replace('"reportedPct":81.8', '"reportedPct":8180e-2');
    assert.deepEqual(verifyBytes(Buffer.from(exact)), sample.summary);
  }
  for (const rounded of [
    json.replace('"limitMinutes":60', '"limitMinutes":60.000000000000001'),
    json.replace('"reportedPct":81.8', '"reportedPct":81.8000000000000001'),
    json.replace('"total":11', '"total":110000000000000001e-16'),
  ]) {
    assert.deepEqual(JSON.parse(rounded), sample);
    assert.throws(() => verifyBytes(Buffer.from(rounded)), { code: 'json' });
  }
});

test('bounded UTF-8 JSON rejects repeated keys including escaped spellings', () => {
  const exact = Buffer.from(json.padEnd(1_000_000));
  assert.deepEqual(verifyBytes(exact), sample.summary);
  assert.throws(() => verifyBytes(Buffer.alloc(1_000_001)), { code: 'size' });
  const escaped = json.replaceAll('10:30', '10\\u003a30');
  assert.deepEqual(verifyBytes(Buffer.from(escaped)), sample.summary);
  const badEncoding = Buffer.from(json);
  badEncoding[badEncoding.indexOf('sla-review')] = 0xff;
  for (const invalid of [
    badEncoding,
    Buffer.from('{"private-marker":'),
    Buffer.from(json.replace('"format":', '"format":{},"format":')),
    Buffer.from(json.replace('"id":', '"\\u0069d":"private-marker","id":')),
    Buffer.from(json.replace('"total":', '"total":1,"total":')),
  ]) {
    assert.throws(() => verifyBytes(invalid), { code: 'json' });
  }
});

test('the CLI checks a regular file and keeps paths and arbitrary values out of errors', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'audit-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, 'private-marker.json');
  const cli = fileURLToPath(new URL('../../scripts/verify.mjs', import.meta.url));
  const run = (...args) =>
    spawnSync(process.execPath, [cli, ...args], {
      cwd: dir,
      encoding: 'utf8',
      timeout: 5000,
    });
  function rejected(...args) {
    const { status, stdout, stderr } = run(...args);
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.ok(stderr.trim());
    assert.doesNotMatch(stderr, /private-marker/);
    return stderr;
  }
  assert.match(rejected(), /Usage/);
  rejected(dir);
  rejected(path);
  for (const text of [
    'private-marker',
    json.replace('"format":', '"format":null,"format":'),
    json.replace('"limitMinutes":60', '"limitMinutes":60.000000000000001'),
    json.replace(ticket.id, 'private-marker'),
    json.replace('"late":1', '"private-marker":1'),
    json.replace('"outcome":"late"', '"outcome":"private-marker"'),
    Buffer.alloc(1_000_001),
  ]) {
    writeFileSync(path, text);
    rejected(path);
  }
  writeFileSync(path, onDeadline);
  assert.match(rejected(path), /T-2607-003 reports late, expected on_time/);
  writeFileSync(path, json);
  const result = run(path);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(result.stdout.trim(), 'Verified 2026-07 · 9/10 = 90% · target met · 1 cancelled');
});
