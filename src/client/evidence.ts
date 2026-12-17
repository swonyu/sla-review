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
  downloadJson(`sla-review-${report.summary.period}.json`, evidenceFor(report));
}

export function jsonText(value: unknown) {
  return JSON.stringify(value, null, 2) + '\n';
}

export function downloadJson(name: string, value: unknown) {
  const file = new Blob([jsonText(value)], {
    type: 'application/json',
  });
  downloadFile(name, file);
}

export function downloadFile(name: string, file: Blob) {
  const url = URL.createObjectURL(file);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  try {
    anchor.click();
  } finally {
    // A click does not mean the browser has opened the object URL yet.
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
}
