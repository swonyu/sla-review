// Recompute a v1 export without importing the dashboard, SQL or Node APIs.
export const MAX_BYTES = 1_000_000;
const rule = {
  timeZone: 'Asia/Riyadh',
  periodBy: 'closedAt',
  exclude: 'cancelled',
  onTimeIf: 'closedAt - openedAt <= limitMinutes * 60000',
};
const sourceFields = ['id', 'openedAt', 'closedAt', 'limitMinutes', 'cancelled'];
const ticketFields = [...sourceFields, 'outcome'];
const localMonth = new Intl.DateTimeFormat('en', {
  timeZone: rule.timeZone,
  year: 'numeric',
  month: '2-digit',
});

const messages = {
  size: 'Expected a file up to 1 MB',
  json: 'Expected UTF-8 JSON with unique fields, whole-minute limits and rates to one decimal place',
  format: 'Expected sla-review/v1 with only format, rule, summary and tickets',
  rule: 'Check the rule fields and eligibility policy',
  period: 'Check the reporting month, ticket IDs and Riyadh closure dates',
  count: 'Expected 1 to 1000 tickets',
  ticket: 'Check the ticket fields, ID and cancellation flag',
  duplicate: 'Duplicate ticket ID',
  time: 'Expected ordered UTC timestamps with three or six fractional digits in years 2000 to 2099',
  limit: 'Expected a whole-minute limit from 1 to 1440',
  outcome: 'Incorrect ticket outcome',
  summary: 'Summary fields, totals or target status disagree with the supplied records',
};

function validId(id) {
  return typeof id === 'string' && /^T-\d{2}(0[1-9]|1[0-2])-\d{3}$/.test(id);
}

export class EvidenceError extends Error {
  constructor(code, ticketId) {
    super(messages[code]);
    this.name = 'EvidenceError';
    this.code = code;
    if (validId(ticketId)) this.ticketId = ticketId;
  }
}

function isRecord(value) {
  return (
    value !== null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype
  );
}

function hasFields(value, fields) {
  return (
    isRecord(value) &&
    Reflect.ownKeys(value).length === fields.length &&
    fields.every((key) => Object.hasOwn(value, key))
  );
}

function matches(value, expected) {
  const keys = Object.keys(expected);
  return hasFields(value, keys) && keys.every((key) => Object.is(value[key], expected[key]));
}

// Require a single spelling for each UTC instant so byte comparisons remain
// meaningful. Keep Date's three digits unless the source needs six.
export function instantMicros(value) {
  if (typeof value !== 'string') return null;
  const extra = /\.\d{3}(\d{3})Z$/.exec(value);
  if (extra?.[1] === '000') return null;
  const iso = extra ? value.slice(0, -4) + 'Z' : value;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== iso) return null;
  return BigInt(ms) * 1000n + BigInt(extra?.[1] ?? 0);
}

function instant(value, id) {
  const micros = instantMicros(value);
  if (micros === null || !value.startsWith('20')) throw new EvidenceError('time', id);
  return micros;
}

export function periodOf(ms) {
  const parts = Object.fromEntries(
    localMonth.formatToParts(ms).map(({ type, value }) => [type, value]),
  );
  return `${parts.year.padStart(4, '0')}-${parts.month}`;
}

export function percent(n, d) {
  // Round positive rational numbers like PostgreSQL numeric, including half-ties.
  return Math.floor((2000 * n + d) / (2 * d)) / 10;
}

// Share the exact deadline calculation between validation and the detail view.
export function ticketTiming(openedUs, closedUs, limitMinutes, cancelled) {
  const elapsed = closedUs - openedUs;
  const margin = BigInt(limitMinutes) * 60_000_000n - elapsed;
  const outcome = cancelled ? 'cancelled' : margin >= 0n ? 'on_time' : 'late';
  return { elapsedMs: Number(elapsed) / 1000, marginMs: Number(margin) / 1000, outcome };
}

export function verify(bundle) {
  if (
    !hasFields(bundle, ['format', 'rule', 'summary', 'tickets']) ||
    bundle.format !== 'sla-review/v1'
  ) {
    throw new EvidenceError('format');
  }
  if (!matches(bundle.rule, rule)) throw new EvidenceError('rule');
  const { summary, tickets } = bundle;
  if (!isRecord(summary)) throw new EvidenceError('summary');
  const { period } = summary;
  if (typeof period !== 'string' || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(period)) {
    throw new EvidenceError('period');
  }
  const computed = calculate(tickets, period);
  if (!matches(summary, computed)) throw new EvidenceError('summary');
  return computed;
}

// Raw source rows have no outcome or declared month. An export must supply both.
function calculate(tickets, declaredMonth) {
  if (!Array.isArray(tickets) || tickets.length < 1 || tickets.length > 1000) {
    throw new EvidenceError('count');
  }
  const isExport = declaredMonth !== undefined;
  const fields = isExport ? ticketFields : sourceFields;
  let period = declaredMonth;
  const ids = new Set();
  let onTime = 0;
  let cancelled = 0;
  for (const ticket of tickets) {
    if (!hasFields(ticket, fields)) throw new EvidenceError('ticket', ticket?.id);
    const { id, limitMinutes, outcome } = ticket;
    if (!validId(id) || typeof ticket.cancelled !== 'boolean') {
      throw new EvidenceError('ticket', id);
    }
    if (ids.has(id)) throw new EvidenceError('duplicate', id);
    ids.add(id);
    const opened = instant(ticket.openedAt, id);
    const closed = instant(ticket.closedAt, id);
    const month = periodOf(Number(closed / 1000n));
    period ??= month;
    // A UTC closure in late December 2099 can already be January 2100 in Riyadh.
    if (
      month !== period ||
      !month.startsWith('20') ||
      id.slice(2, 6) !== month.slice(2).replace('-', '')
    ) {
      throw new EvidenceError('period', id);
    }
    if (closed < opened) throw new EvidenceError('time', id);
    if (!Number.isInteger(limitMinutes) || limitMinutes < 1 || limitMinutes > 1440) {
      throw new EvidenceError('limit', id);
    }
    const { outcome: expected } = ticketTiming(opened, closed, limitMinutes, ticket.cancelled);
    if (isExport && outcome !== expected) {
      const error = new EvidenceError('outcome', id);
      if (['cancelled', 'on_time', 'late'].includes(outcome)) {
        error.expectedOutcome = expected;
        error.reportedOutcome = outcome;
      }
      throw error;
    }
    if (expected === 'cancelled') cancelled += 1;
    else if (expected === 'on_time') onTime += 1;
  }
  const total = tickets.length;
  const eligible = total - cancelled;
  const targetPct = 90;
  return {
    period,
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
}

// Both formats contain only small integers and rates rounded to tenths. Check
// the last nonzero digit in the source, before rounding can hide it in a Number.
function exactToTenths(token) {
  const [coefficient, exponent = '0'] = token.split(/[eE]/);
  const [whole, fraction = ''] = coefficient.split('.');
  const digits = whole + fraction;
  let end = digits.length;
  while (end > 0 && digits[end - 1] === '0') end -= 1;
  return end === 0 || end <= whole.length + Number(exponent) + 1;
}

// Run after validating the parsed records. A colon outside a string marks one
// field. Extra colons reveal keys discarded by JSON.parse, even escaped keys.
export function hasUnambiguousFields(text, records) {
  const number = /\s*([-+\d.eE]+)/y;
  let count = 0;
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\\') i += 1;
    else if (text[i] === '"') quoted = !quoted;
    else if (!quoted && text[i] === ':') {
      count += 1;
      number.lastIndex = i + 1;
      const match = number.exec(text);
      if (match && !exactToTenths(match[1])) return false;
    }
  }
  return count === records.reduce((n, record) => n + Object.keys(record).length, 0);
}

function parseBytes(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new EvidenceError('json');
  if (bytes.byteLength > MAX_BYTES) throw new EvidenceError('size');
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, value: JSON.parse(text) };
  } catch {
    throw new EvidenceError('json');
  }
}

export function readSource(bytes) {
  const { text, value: tickets } = parseBytes(bytes);
  const summary = calculate(tickets);
  if (!hasUnambiguousFields(text, tickets)) throw new EvidenceError('json');
  return { summary, tickets };
}

export function readEvidence(bytes) {
  const { text, value: bundle } = parseBytes(bytes);
  const summary = verify(bundle);
  const records = [bundle, bundle.rule, bundle.summary, ...bundle.tickets];
  if (!hasUnambiguousFields(text, records)) throw new EvidenceError('json');
  return { summary, tickets: bundle.tickets };
}

export function verifyBytes(bytes) {
  return readEvidence(bytes).summary;
}

export function isExactRate(onTime, total, percent) {
  return onTime * 1000 === Math.round(percent * 10) * total;
}

export function describeRate(result) {
  if (!result.eligible) return 'no eligible tickets';
  const fraction = result.onTime + '/' + result.eligible;
  if (!result.meetsTarget && result.adjustedPct === result.targetPct) {
    return (
      fraction + ' rounds to ' + result.adjustedPct.toFixed(1) + '% · below target before rounding'
    );
  }
  const sign = isExactRate(result.onTime, result.eligible, result.adjustedPct) ? '=' : '≈';
  const verdict = result.meetsTarget ? 'met' : 'missed';
  return `${fraction} ${sign} ${result.adjustedPct}% · target ${verdict}`;
}
