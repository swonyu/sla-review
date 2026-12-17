import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { Ticket } from '../shared/contract';
import { Panel } from './Panel';
import { useCopy } from './locale';

interface Props {
  rows: Ticket[];
  index: number;
  close: () => void;
  select: (index: number) => void;
}

export function TicketPanel({ rows, index, select, close }: Props) {
  const { t, day, time, outcomes, minutes } = useCopy();
  const ticket = rows[index];
  const { limitMinutes, elapsedMinutes, outcome, openedAt, closedAt } = ticket;
  const reason = {
    on_time: t(
      'Closed within the limit. Counts toward both the on-time total and the eligible total.',
      'أُغلقت ضمن المهلة. تُحتسب ضمن التذاكر المشمولة والتذاكر التي حُلّت في الوقت المحدد.',
    ),
    late: t(
      'Closed after the limit. Counts toward the eligible total only.',
      'أُغلقت بعد انتهاء المهلة. تُحتسب ضمن التذاكر المشمولة فقط.',
    ),
    cancelled: t(
      'Cancelled tickets count in the reported total. The SLA excludes them regardless of elapsed time.',
      'تدخل التذاكر الملغاة في إجمالي التقرير وتستثنيها الاتفاقية مهما بلغت المدة.',
    ),
  };

  return (
    <Panel title={ticket.id} subtitle={t('Ticket details', 'تفاصيل التذكرة')} close={close}>
      <div className="panel-content" tabIndex={0} role="region" aria-labelledby="panel-title">
        <div role="status">
          <h3 className={'outcome ' + outcome}>
            <i aria-hidden="true" className={outcome} />
            {outcomes[outcome]}
          </h3>
          <p className="reason">{reason[outcome]}</p>
          <div className="duration">
            <span>
              {t('Elapsed', 'المدة')}
              <strong>{minutes(elapsedMinutes)}</strong>
            </span>
            <span>
              {t('Time limit', 'المهلة')}
              <strong>{minutes(limitMinutes)}</strong>
            </span>
          </div>
        </div>
        <h3>{t('Source timestamps', 'الأوقات المسجّلة')}</h3>
        <p className="help">
          {t(
            'The closing month in Riyadh determines the report.',
            'يعتمد شهر التقرير على وقت الإغلاق بتوقيت الرياض.',
          )}
        </p>
        <dl className="timestamps">
          {[openedAt, closedAt].map((value, i) => (
            <div key={i}>
              <dt>{i ? t('Closed', 'الإغلاق') : t('Opened', 'الفتح')}</dt>
              <dd>
                <time dateTime={value}>
                  {day(value)} · <bdi dir="ltr">{time(value)}</bdi> {t('Riyadh', 'بتوقيت الرياض')}
                </time>
                <code dir="ltr">{value}</code>
              </dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="panel-nav">
        <button
          type="button"
          className="secondary"
          disabled={!index}
          onClick={() => select(index - 1)}
        >
          <ChevronLeft className="direction" />
          {t('Previous', 'السابقة')}
        </button>
        <bdi dir="ltr" aria-live="polite">
          {index + 1} / {rows.length}
        </bdi>
        <button
          type="button"
          className="secondary"
          disabled={index === rows.length - 1}
          onClick={() => select(index + 1)}
        >
          {t('Next', 'التالية')}
          <ChevronRight className="direction" />
        </button>
      </div>
    </Panel>
  );
}
