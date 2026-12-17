import { ArrowRight, Check, CircleMinus, CircleX } from 'lucide-react';
import type { Quarter, Summary } from '../shared/contract';
import { useCopy } from './locale';
import { QuarterBreakdown } from './Quarter';
import { Panel } from './Panel';

interface Props {
  periods: Summary[];
  current: string;
  quarter?: Quarter;
  linked: boolean;
  choose: (period: string) => void;
  close: () => void;
}

export function ComparePanel({ periods, current, quarter, linked, choose, close }: Props) {
  const { t, month } = useCopy();
  return (
    <Panel
      title={t('Compare months', 'مقارنة الأشهر')}
      subtitle={t('On-time resolution', 'حل التذاكر ضمن المهلة')}
      close={close}
    >
      <div
        className="panel-content monthly"
        role="region"
        aria-labelledby="panel-title"
        tabIndex={0}
        data-linked={linked || undefined}
      >
        {quarter && <QuarterBreakdown value={quarter} />}
        {periods.map((item) => {
          const { period, meetsTarget, targetPct, reportedPct, adjustedPct } = item;
          return (
            <section key={period} className="month-detail">
              <div className="month-heading">
                <h3>{month(period)}</h3>
                {period === current ? (
                  <span className="muted">{t('Current view', 'الشهر المعروض')}</span>
                ) : (
                  <button
                    type="button"
                    className="view-month"
                    data-period={period}
                    aria-label={t('View ', 'عرض ') + month(period)}
                    onClick={() => choose(period)}
                  >
                    {t('View', 'عرض')} <ArrowRight className="direction" />
                  </button>
                )}
              </div>
              {meetsTarget === null || reportedPct === null || adjustedPct === null ? (
                <p className="no-rate">
                  <CircleMinus />
                  {t(
                    `No eligible tickets. All ${item.cancelled} were cancelled.`,
                    `لا توجد تذاكر مشمولة. أُلغيت التذاكر كلها وعددها ${item.cancelled}.`,
                  )}
                </p>
              ) : (
                <>
                  <div className="target-line">
                    <span className={meetsTarget ? 'acknowledged' : 'flagged'}>
                      {meetsTarget ? <Check /> : <CircleX />}
                      {meetsTarget
                        ? t('Target met', 'تحقق المستهدف')
                        : t('Target missed', 'لم يتحقق المستهدف')}
                    </span>
                    <span>
                      <i aria-hidden="true" />
                      {t('Target', 'المستهدف')} <bdi dir="ltr">{targetPct}%</bdi>
                    </span>
                  </div>
                  <Rate
                    label={t('Reported', 'حسب التقرير')}
                    rate={reportedPct}
                    target={targetPct}
                    onTime={item.onTime}
                    total={item.total}
                  />
                  <Rate
                    label={t('Per SLA', 'حسب الاتفاقية')}
                    rate={adjustedPct}
                    target={targetPct}
                    onTime={item.onTime}
                    total={item.eligible}
                    adjusted
                  />
                </>
              )}
            </section>
          );
        })}
      </div>
    </Panel>
  );
}

// The bar spans 0–100%. Values and the target verdict come from the report.
function Rate({
  label,
  rate,
  target,
  onTime,
  total,
  adjusted,
}: {
  label: string;
  rate: number;
  target: number;
  onTime: number;
  total: number;
  adjusted?: boolean;
}) {
  const { t } = useCopy();
  return (
    <div className="month-rate">
      <div>
        <span>
          {label}{' '}
          <span className="muted">
            {onTime} {t('of', 'من')} {total}
          </span>
        </span>
        <bdi dir="ltr">{rate.toFixed(1)}%</bdi>
      </div>
      <svg className="direction" aria-hidden="true" viewBox="0 0 100 14" preserveAspectRatio="none">
        <rect y="3" width="100" height="8" fill="var(--track)" />
        <rect
          y="3"
          width={rate}
          height="8"
          fill={adjusted ? 'var(--on-time)' : 'var(--original)'}
        />
        <line
          x1={target}
          x2={target}
          y2="14"
          stroke="var(--body)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
    </div>
  );
}
