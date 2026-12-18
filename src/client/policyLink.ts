import { isPolicy, type Policy } from '../shared/policy';

// Only the three published examples have stable, shareable ticket sets.
// No free text, ticket data or reviewer content belongs in a rule link.
const sampleCase =
  /^#policy\/(2026-0[456])(?:\/(\d{1,3})\/(original|\d{1,4})\/(exclude|count)(?:\/(\d{4}-\d{2}-\d{2}))?)?$/;

export function readPolicyLink(fragment: string) {
  const match = sampleCase.exec(fragment);
  if (!match) return null;
  const [, period, target, minutes, cancelled, effectiveOn] = match;
  if (!target) return { period, key: fragment };
  const targetPct = Number(target);
  const limitMinutes = minutes === 'original' ? null : Number(minutes);
  const policy = {
    targetPct,
    limitMinutes,
    countCancelled: cancelled === 'count',
    ...(effectiveOn && { effectiveOn }),
  };
  return isPolicy(policy, period) ? { period, key: fragment, policy } : null;
}

export function ruleFragment(period: string, policy: Policy) {
  const { targetPct, limitMinutes, countCancelled } = policy;
  return [
    '#policy',
    period,
    targetPct,
    limitMinutes ?? 'original',
    countCancelled ? 'count' : 'exclude',
    ...(policy.effectiveOn === undefined ? [] : [policy.effectiveOn]),
  ].join('/');
}
