import type { Policy } from '../shared/policy';

// Only the three published examples have stable, shareable ticket sets.
// No free text, ticket data or reviewer content belongs in a rule link.
const sampleCase = /^#policy\/(2026-0[456])(?:\/(\d{1,3})\/(original|\d{1,4})\/(exclude|count))?$/;

export function readPolicyLink(fragment: string) {
  const match = sampleCase.exec(fragment);
  if (!match) return null;
  const [, period, target, minutes, cancelled] = match;
  if (!target) return { period, key: fragment };
  const targetPct = Number(target);
  const limitMinutes = minutes === 'original' ? null : Number(minutes);
  if (targetPct < 1 || targetPct > 100) return null;
  if (limitMinutes !== null && (limitMinutes < 1 || limitMinutes > 1440)) return null;
  return {
    period,
    key: fragment,
    policy: { targetPct, limitMinutes, countCancelled: cancelled === 'count' },
  };
}

export function ruleFragment(period: string, policy: Policy) {
  const { targetPct, limitMinutes, countCancelled } = policy;
  return [
    '#policy',
    period,
    targetPct,
    limitMinutes ?? 'original',
    countCancelled ? 'count' : 'exclude',
  ].join('/');
}
