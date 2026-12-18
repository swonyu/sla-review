import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { reconcile } from '../../scripts/reconcile.js';

const ticket = {
  id: 'T-2607-001',
  openedAt: '2026-06-30T20:00:00.000Z',
  closedAt: '2026-06-30T21:00:00.000Z',
  limitMinutes: 60,
  cancelled: false,
};

function run(input: string, dataDir: string) {
  return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/reconcile.ts', input], {
    encoding: 'utf8',
    env: { ...process.env, SLA_DATA_DIR: dataDir },
  });
}

test('July reconciles to an independently verifiable export without opening a persistent database', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'reconcile-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, 'unused-db');
  const result = run('examples/july.json', dbPath);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, '');
  assert.equal(existsSync(dbPath), false);

  const exported = JSON.parse(result.stdout);
  assert.deepEqual(exported, JSON.parse(readFileSync('examples/july-report.json', 'utf8')));
  assert.deepEqual(exported.summary, {
    period: '2026-07',
    total: 11,
    onTime: 9,
    late: 1,
    cancelled: 1,
    eligible: 10,
    targetPct: 90,
    reportedPct: 81.8,
    adjustedPct: 90,
    meetsTarget: true,
  });
  assert.deepEqual(exported.tickets[0], { ...ticket, outcome: 'on_time' });
  assert.equal(exported.tickets[2].outcome, 'late');

  const output = join(dir, 'evidence.json');
  writeFileSync(output, result.stdout);
  const check = spawnSync(process.execPath, ['scripts/verify.mjs', output], { encoding: 'utf8' });
  assert.equal(check.status, 0, check.stderr);
  assert.match(check.stdout, /Verified 2026-07/);
});

test('the second July export is computed from the same batch minus the Riyadh midnight ticket', async () => {
  const rows = JSON.parse(readFileSync('examples/july.json', 'utf8')) as (typeof ticket)[];
  assert.deepEqual(rows[0], ticket);
  const shorter = await reconcile(rows.slice(1));
  assert.deepEqual(
    shorter,
    JSON.parse(readFileSync('examples/july-missing-midnight.json', 'utf8')),
  );
  assert.equal(shorter.summary.adjustedPct, 88.9);
  assert.equal(shorter.summary.meetsTarget, false);
});

test('a full batch can replace the June fixture and have no eligible tickets', async () => {
  const rows = Array.from({ length: 1000 }, (_, n) => ({
    ...ticket,
    id: 'T-2606-' + String(n).padStart(3, '0'),
    closedAt: '2026-06-30T20:59:59.999Z',
    limitMinutes: 1440,
    cancelled: true,
  }));
  const { tickets, summary } = await reconcile(rows);
  assert.equal(tickets.length, 1000);
  assert.equal(summary.cancelled, 1000);
  assert.equal(summary.adjustedPct, null);
  assert.equal(summary.meetsTarget, null);
});

test('the SQL closure month governs both the batch and its ticket identifiers', async () => {
  const june = { ...ticket, id: 'T-2606-001', closedAt: '2026-06-30T20:59:59.999Z' };
  await assert.rejects(reconcile([june, ticket]), /one Riyadh month/);
  await assert.rejects(reconcile([{ ...ticket, id: june.id }]), /identifiers must match/);
});

test('two-digit years are unambiguous in both UTC and the Riyadh reporting calendar', async () => {
  function at(id: string, time: string) {
    return reconcile([{ ...ticket, id, openedAt: time, closedAt: time }]);
  }
  const start = await at('T-0001-001', '2000-01-01T00:00:00.000Z');
  const end = await at('T-9912-001', '2099-12-31T20:59:59.999Z');
  assert.equal(start.summary.period, '2000-01');
  assert.equal(end.summary.period, '2099-12');
  await assert.rejects(at('T-0001-001', '1999-12-31T23:59:59.999Z'), /UTC timestamps/);
  await assert.rejects(at('T-0001-001', '2100-01-01T00:00:00.000Z'), /UTC timestamps/);
  await assert.rejects(at('T-0001-001', '2099-12-31T21:00:00.000Z'), /Riyadh closure month/);
});

test('malformed rows, duplicate IDs, extra fields and invalid limits are rejected', async () => {
  for (const invalid of [null, {}, [], [ticket, ticket], Array(1001).fill(ticket), [null]]) {
    await assert.rejects(reconcile(invalid), /Ticket|array/);
  }
  for (const change of [
    { id: 'T-2607-01' },
    { id: 'T-2607-AAA' },
    { note: 'extra text' },
    { outcome: 'on_time' },
    { openedAt: '2026-02-30T12:00:00.000Z' },
    { openedAt: '2026-06-30T20:00:00Z' },
    { openedAt: '2026-06-30T23:00:00.000+03:00' },
    { closedAt: '2026-06-30T19:59:59.999Z' },
    { limitMinutes: 0 },
    { limitMinutes: 1.5 },
    { limitMinutes: 1441 },
    { limitMinutes: '60' },
    { cancelled: 0 },
    { cancelled: undefined },
  ]) {
    await assert.rejects(reconcile([{ ...ticket, ...change }]), /Ticket 1/);
  }
});

test('the CLI accepts equivalent decimal and exponent spellings of whole-minute limits', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'exact-input-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const input = join(dir, 'input.json');
  const source = JSON.stringify([ticket, { ...ticket, id: 'T-2607-002' }])
    .replace('"limitMinutes":60', '"limitMinutes":60.0')
    .replace('"limitMinutes":60,', '"limitMinutes":6e1,');
  writeFileSync(input, source);
  const result = run(input, join(dir, 'unused-db'));
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).summary.onTime, 2);
});

test('failed CLI input leaves stdout empty and never echoes unapproved values', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'bad-input-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = join(dir, 'unused-db');
  const input = join(dir, 'input.json');
  const rejected = (path: string) => {
    const result = run(path, dbPath);
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.ok(result.stderr.trim());
    assert.doesNotMatch(result.stderr, /private-marker/);
  };
  rejected(dir);
  const raw = JSON.stringify([ticket]);
  for (const contents of [
    '[',
    Buffer.alloc(1_000_001, 32),
    raw.replace('"limitMinutes":60', '"limitMinutes":60.000000000000001'),
    raw.replace('"limitMinutes":60', '"limitMinutes":1,"limitMinutes":60'),
    raw.replace('"id":', '"\\u0069d":"private-marker","id":'),
    JSON.stringify([ticket, { ...ticket, note: 'private-marker' }]),
  ]) {
    writeFileSync(input, contents);
    rejected(input);
  }
  assert.equal(existsSync(dbPath), false);
});

test('mixed precision stays ordered at midnight and rejects ambiguous input', async () => {
  const closedAt = '2026-06-30T21:00:00.000001Z';
  const exact = { ...ticket, openedAt: ticket.closedAt, closedAt };
  const result = await reconcile([exact]);
  assert.equal(result.tickets[0].closedAt, closedAt);
  assert.equal(result.summary.period, '2026-07');
  await assert.rejects(reconcile([{ ...ticket, openedAt: closedAt }]), /UTC timestamps/);
  for (const fraction of ['000000', '0001', '00001', '0000001', '00x123']) {
    await assert.rejects(
      reconcile([{ ...ticket, closedAt: '2026-07-01T01:00:00.' + fraction + 'Z' }]),
      /UTC timestamps/,
    );
  }
});
