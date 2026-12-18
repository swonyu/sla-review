// Static demonstrations use precomputed SQL output. No review goes to a server.
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { disableStorage, isReadOnly } from '../client/storage';
import { isFollowUp, resolveFollowUp } from '../shared/followUp';
import { parseSubmission } from '../server/submission';
import type { Quarter, Report, Review, Submission } from '../shared/contract';

declare const __SAMPLE_REPORTS__: Report[];
declare const __SAMPLE_QUARTERS__: Quarter[];
const sample = __SAMPLE_REPORTS__;
const quarters = __SAMPLE_QUARTERS__;
export const browserOnly = true;

interface ReviewsDB extends DBSchema {
  history: { key: string; value: Review[] };
}

// The sample must remain usable if storage is blocked, full, or taken away after opening.
function inspectionOnly() {
  disableStorage();
  return null;
}

const database = new Promise<IDBPDatabase<ReviewsDB> | null>((resolve, reject) => {
  // Keep the original database name so notes survive the upgrade. The version
  // change closes older writers before a follow-up can be assigned.
  openDB<ReviewsDB>('sla-review.demo.v1', 2, {
    upgrade(db, oldVersion) {
      if (oldVersion === 0) db.createObjectStore('history');
    },
    blocked() {
      resolve(inspectionOnly());
    },
    blocking(_oldVersion, _newVersion, event) {
      (event.target as IDBDatabase).close();
      inspectionOnly();
    },
    terminated() {
      inspectionOnly();
    },
  }).then((db) => {
    if (isReadOnly()) db.close();
    resolve(isReadOnly() ? null : db);
  }, reject);
}).catch(inspectionOnly);

// The oldest visible entry can reference an assignment outside the 20-entry window.
function matchesPriorDecision(current: Review, previous?: Review) {
  if (!previous && current.revision > 1) return true;
  const open = previous?.decision === 'flagged' && previous.followUp;
  const next = current.followUp;
  if (!next) return !open;
  if (current.decision === 'flagged') return true;
  return open && open.team === next.team && open.task === next.task && open.dueOn === next.dueOn;
}

function historyFor(period: string, eligible: number, stored: Review[] | undefined) {
  if (stored === undefined) return [];
  if (
    !Array.isArray(stored) ||
    (stored.length > 0 && (!eligible || stored.length !== Math.min(20, stored[0]?.revision))) ||
    // A sparse array must fail even when its missing entries are at the end.
    Array.from(stored).some((review, index) => {
      if (!review || typeof review !== 'object' || Array.isArray(review)) return true;
      const { revision, decision, note, createdAt, followUp } = review;
      return (
        !Number.isSafeInteger(revision) ||
        revision !== stored[0].revision - index ||
        (followUp !== undefined && !isFollowUp(followUp)) ||
        !matchesPriorDecision(review, stored[index + 1]) ||
        !parseSubmission({
          period,
          expectedRevision: revision - 1,
          decision,
          note,
        }) ||
        typeof createdAt !== 'string' ||
        !Number.isFinite(Date.parse(createdAt))
      );
    })
  )
    throw new Error('Invalid local review history');
  return stored;
}

async function readReports() {
  const db = await database;
  if (!db || isReadOnly()) return sample;
  try {
    return await Promise.all(
      sample.map(async ({ summary, tickets }) => {
        const reviews = historyFor(
          summary.period,
          summary.eligible,
          await db.get('history', summary.period),
        );
        const revision = reviews[0]?.revision ?? 0;
        return { summary: { ...summary, revision }, tickets, reviews };
      }),
    );
  } catch {
    inspectionOnly();
    return sample;
  }
}

export async function loadReport(period: string) {
  const reports = await readReports();
  const report = reports.find((item) => item.summary.period === period);
  if (!report) throw new Error('Unknown reporting period.');
  return { periods: reports.map((item) => item.summary), quarters, report };
}

function fail(status: number): never {
  throw Object.assign(new Error('Could not record a local review.'), { status });
}

export async function saveReview(input: Submission): Promise<Review> {
  const valid = parseSubmission(input);
  if (!valid) fail(400);
  const { period, decision, note, expectedRevision } = valid;
  const report = sample.find((item) => item.summary.period === period);
  if (!report) fail(404);
  const db = await database;
  if (!db || isReadOnly()) fail(503);

  // A single read-write transaction serializes updates from separate tabs.
  try {
    const tx = db.transaction('history', 'readwrite');
    try {
      const history = historyFor(period, report.summary.eligible, await tx.store.get(period));
      if ((history[0]?.revision ?? 0) !== expectedRevision) {
        await tx.done;
        fail(409);
      }
      const followUp = resolveFollowUp(history[0], valid);
      if (!report.summary.eligible || followUp === 'invalid') {
        await tx.done;
        fail(422);
      }
      const review: Review = {
        revision: expectedRevision + 1,
        decision,
        note,
        createdAt: new Date().toISOString(),
        ...(followUp && { followUp }),
      };
      await Promise.all([tx.store.put([review, ...history].slice(0, 20), period), tx.done]);
      return review;
    } catch (error) {
      // If a request aborts the transaction, consume both failures.
      await tx.done.catch(() => undefined);
      throw error;
    }
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 409 || status === 422) throw error;
    inspectionOnly();
    fail(503);
  }
}

// This build has no Node service. The UI offers an explicitly local preview.
export async function checkPolicy(): Promise<void> {
  throw new Error('SQL checks require the local service.');
}
