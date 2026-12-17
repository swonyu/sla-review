import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { evidenceFor } from '../src/client/evidence.js';
import { openDatabase, queries } from '../src/server/database.js';
import { isRecord } from '../src/server/submission.js';
import { hasUnambiguousFields } from './audit.mjs';

class InputError extends Error {}

function readSource(path: string) {
  const file = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(file);
    if (!stat.isFile() || stat.size > 1_000_000) {
      throw new InputError('Expected a regular JSON file up to 1 MB.');
    }
    // Keep the read bounded even if the file grows after the size check.
    const bytes = Buffer.alloc(stat.size + 1);
    if (readSync(file, bytes) !== stat.size)
      throw new InputError('Could not read the complete input.');
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, stat.size));
      return { text, source: JSON.parse(text) as unknown };
    } catch {
      throw new InputError('Expected UTF-8 JSON.');
    }
  } finally {
    closeSync(file);
  }
}

// Ticket IDs encode a two-digit year. Only the 2000 to 2099 century is accepted.
function isInstant(value: unknown): value is string {
  if (typeof value !== 'string' || value.length !== 24 || !value.startsWith('20')) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value;
}

function validate(source: unknown) {
  if (!Array.isArray(source) || source.length < 1 || source.length > 1000) {
    throw new InputError('Expected an array of 1 to 1000 synthetic tickets.');
  }
  const ids = new Set<string>();
  for (const [index, row] of source.entries()) {
    const label = `Ticket ${index + 1}`;
    if (!isRecord(row) || Object.keys(row).length !== 5) {
      throw new InputError(
        `${label} must contain only id, openedAt, closedAt, limitMinutes and cancelled.`,
      );
    }
    const { id, openedAt, closedAt, limitMinutes, cancelled } = row;
    if (typeof id !== 'string' || !/^T-\d{4}-\d{3}$/.test(id) || ids.has(id)) {
      throw new InputError(`${label} needs a unique T-YYMM-NNN identifier.`);
    }
    ids.add(id);
    if (!isInstant(openedAt) || !isInstant(closedAt) || closedAt < openedAt) {
      throw new InputError(
        `${label} needs ordered UTC timestamps with milliseconds in years 2000 to 2099.`,
      );
    }
    if (
      typeof limitMinutes !== 'number' ||
      !Number.isInteger(limitMinutes) ||
      limitMinutes < 1 ||
      limitMinutes > 1440
    ) {
      throw new InputError(`${label} needs a whole-minute limit from 1 to 1440.`);
    }
    if (typeof cancelled !== 'boolean') {
      throw new InputError(`${label} needs a boolean cancelled flag.`);
    }
  }
  return { source, ids };
}

export async function reconcile(source: unknown) {
  return buildReport(validate(source));
}

async function buildReport({ source, ids }: ReturnType<typeof validate>) {
  const db = await openDatabase(undefined, { seed: false });
  try {
    return await db.transaction(async (tx) => {
      await tx.query(
        `INSERT INTO tickets (id, opened_at, closed_at, limit_minutes, cancelled)
         SELECT id, "openedAt", "closedAt", "limitMinutes", cancelled
         FROM json_to_recordset($1::json) AS t(
           id text, "openedAt" timestamptz, "closedAt" timestamptz, "limitMinutes" integer, cancelled boolean
         )`,
        [JSON.stringify(source)],
      );
      const sql = queries(tx);
      const periods = await sql.periods();
      if (periods.length !== 1) throw new InputError('Closures must fall in one Riyadh month.');
      const { period } = periods[0];
      if (!period.startsWith('20')) {
        throw new InputError('The Riyadh closure month must be in years 2000 to 2099.');
      }
      const prefix = 'T-' + period.slice(2).replace('-', '') + '-';
      if ([...ids].some((id) => !id.startsWith(prefix))) {
        throw new InputError('Ticket identifiers must match the Riyadh closure month.');
      }
      const report = await sql.report({ period });
      if (!report || report.tickets.length !== ids.size) throw new Error('Incomplete report.');
      return evidenceFor(report);
    });
  } finally {
    await db.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 3) {
      throw new InputError('Usage: tsx scripts/reconcile.ts <source.json>');
    }
    const { source, text } = readSource(process.argv[2]);
    const validated = validate(source);
    if (!hasUnambiguousFields(text, validated.source)) {
      throw new InputError('Use unique field names and exact whole-minute limits.');
    }
    const evidence = await buildReport(validated);
    console.log(JSON.stringify(evidence, null, 2));
  } catch (error) {
    console.error(
      error instanceof InputError ? error.message : 'Could not read or reconcile the input.',
    );
    process.exitCode = 1;
  }
}
