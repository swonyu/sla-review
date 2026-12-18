import type { DetailRow, SourceField, TicketDetail } from '../../scripts/compare.mjs';
import { Panel } from './Panel';
import { useCopy } from './locale';
import './trace.css';

// Hours keep accumulating past midnight. A date formatter would wrap them at 24.
function duration(ms: number) {
  const pad = (n: number) => String(Math.floor(n)).padStart(2, '0');
  const us = Math.round(ms * 1000);
  const seconds = Math.floor(us / 1_000_000);
  const fraction = String(us % 1_000_000).padStart(6, '0');
  return `${pad(seconds / 3600)}:${pad((seconds / 60) % 60)}:${pad(seconds % 60)}.${us % 1000 ? fraction : fraction.slice(0, 3)}`;
}

function Deadline({ row }: { row: DetailRow }) {
  const { t } = useCopy();
  const delta = row.marginMs;
  if (row.cancelled) return t('Excluded from the SLA rate', 'لا تُحتسب ضمن نسبة الالتزام');
  if (delta === 0) return t('Exactly on the deadline', 'عند نهاية المهلة بالضبط');
  if (delta === -1) return t('1 ms late', 'تجاوزت المهلة بجزء من ألف من الثانية');
  if (delta === 1) return t('1 ms early', 'أُغلقت قبل نهاية المهلة بجزء من ألف من الثانية');
  return (
    <>
      {delta < 0
        ? t('Past the deadline by ', 'مدة التأخير ')
        : t('Time remaining ', 'الوقت المتبقي ')}
      <bdi dir="ltr">{duration(Math.abs(delta))}</bdi>
    </>
  );
}

function RecordSide({
  side,
  row,
  other,
}: {
  side: 'source' | 'evidence';
  row: DetailRow | null;
  other: DetailRow | null;
}) {
  const { t, dateWithYear, time, minutes, outcomes } = useCopy();
  const title = side === 'source' ? t('Source', 'السجل الأصلي') : t('Export', 'الملف المصدّر');
  if (!row)
    return (
      <section data-record={side} data-absent="true">
        <h3>{title}</h3>
        <p className="muted">{t('No entry for this ticket', 'لا يوجد سجل لهذه التذكرة')}</p>
      </section>
    );

  function changed(field: SourceField) {
    return other && row?.[field] !== other[field] ? (
      <span className="trace-change">{t('Changed', 'مختلف')}</span>
    ) : null;
  }

  return (
    <section data-record={side}>
      <div className="trace-label">
        <h3>{title}</h3>
        <span className={'outcome ' + row.outcome}>
          <i className={row.outcome} aria-hidden="true" />
          {outcomes[row.outcome]}
        </span>
      </div>
      <p className="trace-deadline">
        <Deadline row={row} />
      </p>
      <dl>
        <div>
          <dt>
            {t('Time limit', 'المهلة')} {changed('limitMinutes')}
          </dt>
          <dd>{minutes(row.limitMinutes)}</dd>
        </div>
        <div>
          <dt>{t('Elapsed', 'المدة الفعلية')}</dt>
          <dd>
            <bdi dir="ltr">{duration(row.elapsedMs)}</bdi>
          </dd>
        </div>
        {other && other.cancelled !== row.cancelled && (
          <div>
            <dt>
              {t('Cancelled', 'ملغاة')} {changed('cancelled')}
            </dt>
            <dd>{row.cancelled ? t('Yes', 'نعم') : t('No', 'لا')}</dd>
          </div>
        )}
        {(['openedAt', 'closedAt'] as const).map((field) => {
          const instant = row[field];
          return (
            <div className="trace-stamp" key={field}>
              <dt>
                {field === 'openedAt' ? t('Opened', 'وقت الفتح') : t('Closed', 'وقت الإغلاق')}{' '}
                {changed(field)}
              </dt>
              <dd>
                <time dateTime={instant}>
                  {dateWithYear(instant)} ·{' '}
                  <bdi dir="ltr">
                    {time(instant)}
                    {instant.slice(16, -1)}
                  </bdi>{' '}
                  {t('Riyadh', 'الرياض')}
                </time>
                <code dir="ltr">{instant}</code>
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}

export function TracePanel({ detail, close }: { detail: TicketDetail; close: () => void }) {
  const { t } = useCopy();
  const { id, source, evidence } = detail;
  return (
    <Panel title={id} subtitle={t('Ticket comparison', 'مطابقة التذكرة')} close={close}>
      <div className="panel-content trace" tabIndex={0} role="region" aria-labelledby="panel-title">
        <RecordSide side="source" row={source} other={evidence} />
        <RecordSide side="evidence" row={evidence} other={source} />
      </div>
    </Panel>
  );
}
