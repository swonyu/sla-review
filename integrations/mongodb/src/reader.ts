import type { Collection, FindOptions } from 'mongodb';
import { isRecord } from '../../../src/server/submission.js';
import type { Ticket } from '../../../src/shared/contract.js';

export type SourceTicket = Pick<
  Ticket,
  'id' | 'openedAt' | 'closedAt' | 'limitMinutes' | 'cancelled'
>;

const maximum = 1000;

function isInstant(value: unknown): value is Date {
  return value instanceof Date && Number.isFinite(value.getTime());
}

// Use the same query for reading and inspecting the MongoDB execution plan.
export function closureQuery(start: Date, end: Date) {
  if (!isInstant(start) || !isInstant(end) || start >= end) {
    throw new Error('Expected an increasing closure date range.');
  }
  return {
    filter: { 'times.closedAt': { $gte: new Date(start), $lt: new Date(end) } },
    options: {
      projection: {
        _id: 0,
        ticketId: 1,
        'times.openedAt': 1,
        'times.closedAt': 1,
        'policy.limitMinutes': 1,
        status: 1,
      },
      sort: { 'times.closedAt': 1, ticketId: 1 },
      // One extra row distinguishes a full month from a truncated result.
      limit: maximum + 1,
    } satisfies FindOptions,
  };
}

export async function readClosures(
  collection: Collection,
  start: Date,
  end: Date,
): Promise<SourceTicket[]> {
  const { filter, options } = closureQuery(start, end);
  let documents: unknown[];
  try {
    documents = await collection.find(filter, options).toArray();
  } catch {
    throw new Error('Could not read closures from MongoDB.');
  }
  if (documents.length < 1 || documents.length > maximum) {
    throw new Error(`Expected 1 to ${maximum} MongoDB closures.`);
  }

  const { $gte: from, $lt: until } = filter['times.closedAt'];
  const seen = new Set<string>();
  return documents.map((document) => {
    const invalid = 'MongoDB returned an invalid or duplicate closure.';
    if (!isRecord(document) || !isRecord(document.times) || !isRecord(document.policy)) {
      throw new Error(invalid);
    }
    const { ticketId: id, status } = document;
    const { openedAt, closedAt } = document.times;
    const { limitMinutes } = document.policy;
    if (
      typeof id !== 'string' ||
      !/^T-\d{4}-\d{3}$/.test(id) ||
      seen.has(id) ||
      (status !== 'resolved' && status !== 'cancelled') ||
      typeof limitMinutes !== 'number' ||
      !Number.isInteger(limitMinutes) ||
      limitMinutes < 1 ||
      limitMinutes > 1440 ||
      !isInstant(openedAt) ||
      !isInstant(closedAt) ||
      openedAt > closedAt ||
      closedAt < from ||
      closedAt >= until
    ) {
      throw new Error(invalid);
    }
    seen.add(id);
    return {
      id,
      openedAt: openedAt.toISOString(),
      closedAt: closedAt.toISOString(),
      limitMinutes,
      cancelled: status === 'cancelled',
    };
  });
}
