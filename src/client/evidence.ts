import type { Report } from '../shared/contract';

// Only allow-list fields an independent reviewer needs. Notes may contain private text.
export function evidenceFor({ summary, tickets }: Report) {
  const {
    period,
    total,
    onTime,
    late,
    cancelled,
    eligible,
    targetPct,
    reportedPct,
    adjustedPct,
    meetsTarget,
  } = summary;
  return {
    format: 'sla-review/v1',
    rule: {
      timeZone: 'Asia/Riyadh',
      periodBy: 'closedAt',
      exclude: 'cancelled',
      onTimeIf: 'closedAt - openedAt <= limitMinutes * 60000',
    },
    summary: {
      period,
      total,
      onTime,
      late,
      cancelled,
      eligible,
      targetPct,
      reportedPct,
      adjustedPct,
      meetsTarget,
    },
    tickets: tickets.map(({ id, openedAt, closedAt, limitMinutes, cancelled, outcome }) => ({
      id,
      openedAt,
      closedAt,
      limitMinutes,
      cancelled,
      outcome,
    })),
  };
}

export function downloadEvidence(report: Report) {
  const file = new Blob([JSON.stringify(evidenceFor(report), null, 2) + '\n'], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `sla-review-${report.summary.period}.json`;
  try {
    anchor.click();
  } finally {
    // A click does not mean the browser has opened the object URL yet.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
