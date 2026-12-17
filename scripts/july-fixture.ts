// Riyadh midnights, shared by the offline exercise and the MongoDB replay.
export const julyStart = Date.parse('2026-07-01T00:00:00+03:00');
export const augustStart = Date.parse('2026-08-01T00:00:00+03:00');

export function sampleClosure(id: string, when: number) {
  return {
    id,
    openedAt: new Date(when - 60_000).toISOString(),
    closedAt: new Date(when).toISOString(),
    limitMinutes: 60,
    cancelled: false,
  };
}

export function julyControls() {
  return [sampleClosure('T-2606-999', julyStart - 1), sampleClosure('T-2608-001', augustStart)];
}
