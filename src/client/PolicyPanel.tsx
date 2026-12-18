import { useLayoutEffect, useRef, useState } from 'react';
import { Check, Link2, RotateCcw } from 'lucide-react';
import type { Report } from '../shared/contract';
import { evaluatePolicy, validEffectiveOn, type Policy } from '../shared/policy';
import { latinDigits, useCopy } from './locale';
import { Panel } from './Panel';
import { readPolicyLink, ruleFragment } from './policyLink';
import { PolicyResult } from './PolicyResult';
import './policy.css';

interface Props {
  report: Report;
  initial?: Policy;
  close: () => void;
}

function whole(input: string, maximum: number) {
  const text = latinDigits(input.trim());
  const number = Number(text);
  return /^\d+$/.test(text) && number >= 1 && number <= maximum ? number : undefined;
}

export function PolicyPanel({ report, initial, close }: Props) {
  const { t, month, day } = useCopy();
  const { tickets, summary } = report;
  const { period, targetPct } = summary;
  const common = tickets.every((row) => row.limitMinutes === tickets[0].limitMinutes)
    ? tickets[0]?.limitMinutes
    : undefined;
  const normal = String(common ?? '');
  const [target, setTarget] = useState(String(initial?.targetPct ?? targetPct));
  const [limit, setLimit] = useState(String(initial?.limitMinutes ?? normal));
  const [include, setInclude] = useState(initial?.countCancelled ?? false);
  const [effectiveOn, setEffectiveOn] = useState(initial?.effectiveOn ?? '');
  const days = Array.from(
    { length: 31 },
    (_, i) => period + '-' + String(i + 1).padStart(2, '0'),
  ).filter((date) => validEffectiveOn(period, date));
  const targetValue = whole(target, 100);
  const entered = !limit && !common && !effectiveOn ? null : whole(limit, 1440);
  const policy =
    targetValue === undefined || entered === undefined
      ? null
      : {
          targetPct: targetValue,
          limitMinutes: !effectiveOn && entered === common ? null : entered,
          ...(effectiveOn && { effectiveOn }),
          countCancelled: include,
        };
  const content = useRef<HTMLDivElement>(null);
  const fragment = policy && ruleFragment(period, policy);
  const focusResult = useRef(false);
  useLayoutEffect(() => {
    if (!focusResult.current) return;
    focusResult.current = false;
    const score = content.current?.querySelector<HTMLElement>('.rule-score');
    score?.focus({ preventScroll: true });
    score?.scrollIntoView({ block: 'start' });
  }, [limit]);
  function tryLimit(value: number) {
    focusResult.current = true;
    setLimit(String(value));
  }
  function reset() {
    setTarget(String(targetPct));
    setLimit(normal);
    setInclude(false);
    setEffectiveOn('');
    const first = content.current?.querySelector<HTMLInputElement>('#policy-target');
    first?.focus({ preventScroll: true });
    first?.scrollIntoView({ block: 'center' });
  }
  const controls = (
    <div className="rule-nav">
      <button className="view-month" type="button" id="policy-reset" onClick={reset}>
        <RotateCcw />
        {t('Reset', 'إعادة الضبط')}
      </button>
      {fragment && <ScenarioLink key={fragment} fragment={fragment} />}
    </div>
  );
  return (
    <Panel title={t('Test a rule', 'جرّب قاعدة')} subtitle={month(period)} close={close}>
      <div
        className="panel-content policy"
        ref={content}
        tabIndex={0}
        role="region"
        aria-labelledby="panel-title"
      >
        <p className="muted">
          {t(
            'Test a deadline on the tickets closed this month. The target and cancellation setting apply to the whole report.',
            'جرّب مهلة على التذاكر التي أُغلقت هذا الشهر. يسري المستهدف وطريقة احتساب الإلغاءات على التقرير كاملًا.',
          )}
        </p>
        <div className="rule-fields">
          <label>
            {t('Target (%)', 'المستهدف (%)')}
            <input
              id="policy-target"
              value={target}
              onChange={(e) => setTarget(e.currentTarget.value)}
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              aria-invalid={targetValue === undefined}
              aria-describedby={targetValue === undefined ? 'target-error' : undefined}
            />
            {targetValue === undefined && (
              <span id="target-error" className="error">
                {t('Whole number from 1 to 100.', 'عدد صحيح من 1 إلى 100.')}
              </span>
            )}
          </label>
          <label>
            {t('Limit (min)', 'المهلة (دقائق)')}
            <input
              id="policy-limit"
              value={limit}
              onChange={(e) => setLimit(e.currentTarget.value)}
              inputMode="numeric"
              autoComplete="off"
              dir="ltr"
              placeholder={common ? undefined : t('Per ticket', 'حسب التذكرة')}
              aria-invalid={entered === undefined}
              aria-describedby={entered === undefined ? 'limit-error' : undefined}
            />
            {entered === undefined && (
              <span id="limit-error" className="error">
                {t('Whole number from 1 to 1440.', 'عدد صحيح من 1 إلى 1440.')}
              </span>
            )}
          </label>
          <label className="rule-date">
            {t('New limit starts', 'بداية تطبيق المهلة')}
            <select
              id="policy-date"
              value={effectiveOn}
              onChange={(e) => setEffectiveOn(e.currentTarget.value)}
              aria-describedby={effectiveOn ? 'policy-date-help' : undefined}
            >
              <option value="">{t('All tickets', 'كل التذاكر')}</option>
              {days.map((date) => (
                <option key={date} value={date}>
                  {day(date + 'T00:00:00+03:00')}
                </option>
              ))}
            </select>
          </label>
        </div>
        {effectiveOn && (
          <p className="rule-date-help muted" id="policy-date-help">
            {t(
              'Applies to tickets opened from 00:00 Riyadh time on this date. Earlier tickets keep their recorded limits.',
              'تسري المهلة على التذاكر المفتوحة من منتصف ليل هذا التاريخ بتوقيت الرياض. تحتفظ التذاكر المفتوحة قبله بمهلها المسجّلة.',
            )}
          </p>
        )}
        <label className="choice rule-cancelled">
          <input
            type="checkbox"
            id="policy-cancelled"
            checked={include}
            onChange={(e) => setInclude(e.currentTarget.checked)}
          />
          {t('Count cancellations as misses', 'احتسب التذاكر الملغاة ضمن حالات عدم الالتزام')}
        </label>
        {policy ? (
          <PolicyResult
            summary={summary}
            policy={policy}
            impact={evaluatePolicy(tickets, policy, period)}
            tryLimit={tryLimit}
          >
            {controls}
          </PolicyResult>
        ) : (
          <>
            <p className="error" role="status">
              {t('Check the highlighted values to continue.', 'صحّح القيم الموضّحة لمتابعة الحساب.')}
            </p>
            {controls}
          </>
        )}
      </div>
    </Panel>
  );
}

function ScenarioLink({ fragment }: { fragment: string }) {
  const { t } = useCopy();
  const [status, setStatus] = useState<'ready' | 'copied' | 'manual'>('ready');
  const input = useRef<HTMLInputElement>(null);
  const { origin, pathname } = window.location;
  const url = origin + pathname + fragment;

  function selectLink() {
    const field = input.current;
    if (!field) return;
    field.focus({ preventScroll: true });
    field.select();
    field.scrollIntoView({ block: 'center' });
  }
  useLayoutEffect(() => {
    if (status === 'manual') selectLink();
  }, [status]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setStatus('copied');
    } catch {
      if (status === 'manual') selectLink();
      else setStatus('manual');
    }
  }
  if (!readPolicyLink(fragment)) return null;
  return (
    <>
      <button className="secondary" type="button" id="policy-link" onClick={copy}>
        {status === 'copied' ? <Check /> : <Link2 />}
        <span role="status">
          {status === 'copied'
            ? t('Link copied', 'نُسخ الرابط')
            : t('Copy rule link', 'انسخ رابط القاعدة')}
        </span>
      </button>
      {status === 'manual' && (
        <label className="rule-url">
          {t(
            'Copy the link manually. It includes only this month and the rule settings.',
            'انسخ الرابط يدويًا. يتضمن الشهر وإعدادات القاعدة فقط.',
          )}
          <input
            ref={input}
            dir="ltr"
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
          />
        </label>
      )}
    </>
  );
}
