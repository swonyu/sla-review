// Independent of the UI, database and npm packages. Run this file with Node.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const timeZone = 'Asia/Riyadh';
const localMonth = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit' });

function instant(value) {
  assert.equal(typeof value, 'string', 'Missing UTC timestamp');
  assert.match(value, /^20[0-9]{2}-/, 'Timestamp must be between 2000 and 2099');
  const ms = Date.parse(value);
  assert.ok(Number.isFinite(ms) && new Date(ms).toISOString() === value, 'Invalid UTC timestamp');
  return ms;
}

function periodOf(ms) {
  const parts = Object.fromEntries(
    localMonth.formatToParts(ms).map(({ type, value }) => [type, value]),
  );
  return `${parts.year}-${parts.month}`;
}

function percent(n, d) {
  // Round positive rational numbers like PostgreSQL numeric, including half-ties.
  return Math.floor((2000 * n + d) / (2 * d)) / 10;
}

export function verify(bundle) {
  assert.equal(bundle?.format, 'sla-review/v1', 'Unknown evidence format');
  assert.deepEqual(
    bundle.rule,
    {
      timeZone,
      periodBy: 'closedAt',
      exclude: 'cancelled',
      onTimeIf: 'closedAt - openedAt <= limitMinutes * 60000',
    },
    'Unexpected eligibility policy',
  );
  const { summary, tickets } = bundle;
  assert.ok(
    Array.isArray(tickets) && tickets.length > 0 && tickets.length <= 1000,
    'Expected 1 to 1000 tickets',
  );
  assert.match(summary?.period, /^20\d{2}-(0[1-9]|1[0-2])$/, 'Invalid reporting month');
  const idPrefix = 'T-' + summary.period.slice(2).replace('-', '') + '-';
  const ids = new Set();
  let onTime = 0;
  let cancelled = 0;
  for (const ticket of tickets) {
    const { id, limitMinutes } = ticket;
    assert.match(id, /^T-\d{4}-\d{3}$/, 'Invalid ticket ID');
    assert.ok(id.startsWith(idPrefix), 'Ticket ID outside reporting month');
    assert.ok(!ids.has(id), 'Duplicate ticket');
    ids.add(id);
    const opened = instant(ticket.openedAt);
    const closed = instant(ticket.closedAt);
    assert.equal(periodOf(closed), summary.period, 'Closure outside the reporting month');
    assert.ok(closed >= opened, 'Ticket closed before opening');
    assert.ok(
      Number.isSafeInteger(limitMinutes) && limitMinutes > 0 && limitMinutes <= 1440,
      'Invalid response limit for this sample',
    );
    assert.equal(typeof ticket.cancelled, 'boolean', 'Cancellation flag missing');
    const within = closed - opened <= limitMinutes * 60000;
    const expected = ticket.cancelled ? 'cancelled' : within ? 'on_time' : 'late';
    assert.equal(ticket.outcome, expected, `Incorrect outcome for ${id}`);
    if (ticket.cancelled) cancelled += 1;
    else if (within) onTime += 1;
  }
  const total = tickets.length;
  const eligible = total - cancelled;
  const targetPct = 90;
  const computed = {
    period: summary.period,
    total,
    onTime,
    cancelled,
    eligible,
    late: eligible - onTime,
    targetPct,
    reportedPct: eligible ? percent(onTime, total) : null,
    adjustedPct: eligible ? percent(onTime, eligible) : null,
    meetsTarget: eligible ? onTime * 100 >= targetPct * eligible : null,
  };
  assert.deepEqual(summary, computed, 'Totals or target status disagree with the supplied records');
  return computed;
}

export function describeRate(result) {
  if (!result.eligible) return 'no eligible tickets';
  const fraction = result.onTime + '/' + result.eligible;
  if (!result.meetsTarget && result.adjustedPct === result.targetPct) {
    return (
      fraction + ' rounds to ' + result.adjustedPct.toFixed(1) + '% · below target before rounding'
    );
  }
  return (
    fraction + ' = ' + result.adjustedPct + '% · target ' + (result.meetsTarget ? 'met' : 'missed')
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const file = process.argv[2];
    if (!file) throw new Error('Usage: node scripts/verify.mjs <export.json>');
    const info = statSync(file);
    if (!info.isFile() || info.size > 1_000_000) throw new Error('Expected a JSON file up to 1 MB');
    const result = verify(JSON.parse(readFileSync(file, 'utf8')));
    const outcome = describeRate(result);
    console.log(`Verified ${result.period} · ${outcome} · ${result.cancelled} cancelled`);
  } catch (error) {
    console.error('Verification failed:', error.message.split('\n')[0]);
    process.exitCode = 1;
  }
}
