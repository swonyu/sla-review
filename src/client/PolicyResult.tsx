import type { ReactNode } from 'react';
import { ChevronDown, CircleCheck, CircleX } from 'lucide-react';
import type { Summary, Ticket } from '../shared/contract';
import type { Impact, Policy } from '../shared/policy';
import { useCopy } from './locale';
import { PolicyBrief } from './PolicyBrief';
import { ruleFragment } from './policyLink';

interface Props {
  summary: Summary;
  policy: Policy;
  impact: Impact;
  tryLimit: (minutes: number) => void;
  children: ReactNode;
}

function Score({
  label,
  rate,
  onTime,
  eligible,
}: {
  label: string;
  rate: number | null;
  onTime: number;
  eligible: number;
}) {
  const { t } = useCopy();
  return (
    <div>
      <dt>{label}</dt>
      <dd>
        <strong>
          {rate === null ? t('No rate', 'لا توجد نسبة') : <bdi dir="ltr">{rate.toFixed(1)}%</bdi>}
        </strong>
        {rate !== null && (
          <bdi dir="ltr">
            {onTime} / {eligible}
          </bdi>
        )}
      </dd>
    </div>
  );
}

export function PolicyResult({ summary, policy, impact, tryLimit, children }: Props) {
  const { t, outcomes } = useCopy();
  const {
    rate,
    onTime,
    eligible,
    meetsTarget,
    minimumOnTime,
    shortfall,
    changes,
    nearest,
    minimumLimitMinutes,
  } = impact;
  const { targetPct } = policy;
  const stillShort = (shortfall ?? 0) - nearest.length;
  const roundedMiss = !meetsTarget && rate === targetPct;
  const statuses = { ...outcomes, counted_cancelled: t('Counted miss', 'عدم التزام') };
  return (
    <div id="policy-result">
      <div
        className="rule-score"
        data-met={meetsTarget}
        tabIndex={-1}
        role="status"
        aria-atomic="true"
      >
        <dl>
          <Score
            label={t('Current SLA', 'الاتفاقية الحالية')}
            rate={summary.adjustedPct}
            onTime={summary.onTime}
            eligible={summary.eligible}
          />
          <Score
            label={t('Simulation', 'المحاكاة')}
            rate={rate}
            onTime={onTime}
            eligible={eligible}
          />
        </dl>
        {shortfall === null ? (
          <p>
            {t(
              'No eligible tickets. No target decision.',
              'لا توجد تذاكر مشمولة للحكم على تحقّق المستهدف.',
            )}
          </p>
        ) : (
          <div className="rule-verdict">
            {meetsTarget ? <CircleCheck /> : <CircleX />}
            <div>
              <strong>
                {meetsTarget
                  ? t('Met the target of ', 'تحقق المستهدف البالغ ')
                  : t('Below the target of ', 'أقل من المستهدف البالغ ')}
                <bdi dir="ltr">{targetPct}%</bdi>
                {roundedMiss && t(' before rounding', ' قبل التقريب')}
              </strong>
              <p>
                {t(
                  `Needs ${minimumOnTime} of ${eligible} on time`,
                  `المطلوب ضمن المهلة ${minimumOnTime} من ${eligible}`,
                )}
                {shortfall > 0 && t(` · ${shortfall} short`, ` · النقص ${shortfall}`)}
              </p>
            </div>
          </div>
        )}
      </div>
      {minimumLimitMinutes !== null && !meetsTarget && (
        <div className="rule-threshold">
          <p>
            {t(
              policy.effectiveOn
                ? 'Shortest limit for tickets opened from the selected date that would meet the monthly target.'
                : 'Shortest common limit that would meet this target on the same tickets.',
              policy.effectiveOn
                ? 'أقصر مهلة للتذاكر المفتوحة بدءًا من التاريخ المحدد يتحقق بها مستهدف الشهر.'
                : 'أقصر مهلة موحّدة يتحقق بها المستهدف للتذاكر نفسها.',
            )}
          </p>
          <button
            id="policy-try"
            className="secondary"
            type="button"
            onClick={() => tryLimit(minimumLimitMinutes)}
          >
            {t(`Try ${minimumLimitMinutes} min`, `جرّب ${minimumLimitMinutes} د`)}
          </button>
        </div>
      )}
      {policy.effectiveOn && meetsTarget === false && minimumLimitMinutes === null && (
        <p className="rule-bound">
          {t(
            'No limit from 1 to 1440 minutes can meet this target while earlier deadlines and the cancellation rule stay fixed.',
            'لا يتحقق المستهدف بأي مهلة من دقيقة إلى 1440 دقيقة مع إبقاء المهل السابقة وطريقة احتساب الإلغاءات كما هي.',
          )}
        </p>
      )}
      {!policy.effectiveOn && stillShort > 0 && (
        <p className="rule-bound">
          {t(
            `Even if every non-cancelled ticket closed on time, the result would still be ${stillShort} short. A longer limit cannot change a cancellation.`,
            `حتى لو أُغلقت كل التذاكر غير الملغاة ضمن المهلة، فسيبقى النقص ${stillShort}. تمديد المهلة لا يغيّر حالة التذكرة الملغاة.`,
          )}
        </p>
      )}
      {policy.effectiveOn && (
        <p className="rule-scope" id="policy-scope">
          {t(
            `Non-cancelled tickets · ${impact.affected} under the proposed limit · ${impact.preserved} under earlier limits`,
            `التذاكر غير الملغاة · ${impact.affected} بالمهلة المقترحة · ${impact.preserved} بالمهل السابقة`,
          )}
        </p>
      )}
      <PolicyBrief
        key={ruleFragment(summary.period, policy)}
        summary={summary}
        policy={policy}
        impact={impact}
      />
      {children}
      {nearest.length > 0 && (
        <section className="rule-list" id="policy-nearest">
          <h3>{t('Closest missed deadlines', 'أقل التذاكر تأخرًا')}</h3>
          <p>
            {t(
              'How much earlier each ticket would have needed to close under the simulated rule.',
              'لو أُغلقت كل تذكرة أبكر بالمدة الموضحة، لاحتُسبت ضمن المهلة في المحاكاة.',
            )}
          </p>
          <TicketList>
            {nearest.map(({ ticket, overrunMs, limitMinutes }) => (
              <RuleTicket ticket={ticket} key={ticket.id} limit={limitMinutes}>
                <span>
                  {overrunMs % 60_000 === 0
                    ? t(`${overrunMs / 60_000} min earlier`, `أبكر بمقدار ${overrunMs / 60_000} د`)
                    : t(`${overrunMs} ms earlier`, `أبكر بمقدار ${overrunMs} ملّي ثانية`)}
                </span>
              </RuleTicket>
            ))}
          </TicketList>
        </section>
      )}
      {changes.length > 0 ? (
        <section className="rule-list" id="policy-changes">
          <h3>
            {t('Changed outcomes', 'النتائج التي تغيّرت')} · {changes.length}
          </h3>
          <p>
            {t(
              'Only the rule changed. All opening and closing times stayed the same.',
              'تغيّرت القاعدة فقط، وبقيت أوقات الفتح والإغلاق كما هي.',
            )}
          </p>
          <TicketList>
            {changes.map(({ ticket, outcome, limitMinutes }) => (
              <RuleTicket ticket={ticket} key={ticket.id} limit={limitMinutes}>
                <span>
                  {outcomes[ticket.outcome]} {t('to', 'إلى')} <strong>{statuses[outcome]}</strong>
                </span>
              </RuleTicket>
            ))}
          </TicketList>
        </section>
      ) : (
        <p className="rule-same muted">
          {t('No individual ticket changed status.', 'لم يتغيّر تصنيف أيّ تذكرة.')}
        </p>
      )}
    </div>
  );
}

function TicketList({ children }: { children: ReactNode[] }) {
  const { t } = useCopy();
  const visible = 10;
  if (children.length <= visible) return children;
  const remaining = children.length - visible;
  return (
    <>
      {children.slice(0, visible)}
      <details className="rule-rest">
        <summary>
          {t(`Remaining tickets (${remaining})`, `بقية التذاكر (${remaining})`)}
          <ChevronDown />
        </summary>
        {children.slice(visible)}
      </details>
    </>
  );
}

function RuleTicket({
  ticket,
  limit,
  children,
}: {
  ticket: Ticket;
  limit: number;
  children: ReactNode;
}) {
  const { t, minutes, elapsed } = useCopy();
  return (
    <details data-rule-ticket={ticket.id}>
      <summary>
        <bdi dir="ltr">{ticket.id}</bdi>
        {children}
        <ChevronDown />
      </summary>
      <p>
        {t(
          'Times are in UTC. The closing month in Riyadh determines the report.',
          'الأوقات بالتوقيت العالمي المنسق. يعتمد شهر التقرير على وقت الإغلاق بتوقيت الرياض.',
        )}
      </p>
      <dl>
        <div>
          <dt>{t('Opened', 'الفتح')}</dt>
          <dd>
            <time dateTime={ticket.openedAt} dir="ltr">
              {ticket.openedAt}
            </time>
          </dd>
        </div>
        <div>
          <dt>{t('Closed', 'الإغلاق')}</dt>
          <dd>
            <time dateTime={ticket.closedAt} dir="ltr">
              {ticket.closedAt}
            </time>
          </dd>
        </div>
        {ticket.cancelled ? (
          <div>
            <dt>{t('Reason', 'السبب')}</dt>
            <dd>{t('Cancellation counted as a miss', 'احتُسب الإلغاء ضمن حالات عدم الالتزام')}</dd>
          </div>
        ) : (
          <>
            <div>
              <dt>{t('Elapsed', 'المدة')}</dt>
              <dd>{elapsed(ticket)}</dd>
            </div>
            <div>
              <dt>{t('Original limit', 'المهلة الأصلية')}</dt>
              <dd>{minutes(ticket.limitMinutes)}</dd>
            </div>
            <div>
              <dt>{t('Simulated limit', 'المهلة في المحاكاة')}</dt>
              <dd>{minutes(limit)}</dd>
            </div>
          </>
        )}
      </dl>
    </details>
  );
}
