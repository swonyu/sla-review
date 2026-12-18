import { instantMicros, ticketTiming } from '../../scripts/audit.mjs';
import type { Report, Ticket } from '../shared/contract';
import { arabicTickets, useCopy } from './locale';
import mark from './mark.svg';
import './monthlyBrief.css';

function overrun(ticket: Ticket) {
  return -ticketTiming(
    instantMicros(ticket.openedAt)!,
    instantMicros(ticket.closedAt)!,
    ticket.limitMinutes,
    ticket.cancelled,
  ).marginMs;
}

function SourceRows({ tickets, excluded }: { tickets: Ticket[]; excluded: boolean }) {
  const { t, day, time, minutes, elapsed } = useCopy();
  const rows = excluded
    ? tickets.filter((row) => row.cancelled).slice(0, 8)
    : tickets
        .filter((row) => row.outcome === 'late')
        .sort((a, b) => overrun(a) - overrun(b))
        .slice(0, 3);
  if (!rows.length) return null;

  return (
    <table>
      <caption>
        {excluded
          ? t('Excluded cancellations', 'التذاكر الملغاة المستثناة')
          : t('Closest missed deadlines', 'أقل التذاكر تأخرا')}
      </caption>
      <thead>
        <tr>
          <th scope="col">{t('Ticket ID', 'رقم التذكرة')}</th>
          <th scope="col">{t('Closed (Riyadh time)', 'وقت إقفال التذكرة (الرياض)')}</th>
          <th scope="col">{t('Elapsed', 'المدة')}</th>
          <th scope="col">{t('Limit', 'المهلة')}</th>
          {!excluded && <th scope="col">{t('Over by', 'مدة التأخر')}</th>}
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => {
          const extra = overrun(row);
          return (
            <tr key={row.id}>
              <th scope="row">
                <bdi dir="ltr">{row.id}</bdi>
              </th>
              <td>
                <time dateTime={row.closedAt}>
                  {day(row.closedAt)} <bdi dir="ltr">{time(row.closedAt)}</bdi>
                </time>
              </td>
              <td>{elapsed(row)}</td>
              <td>{minutes(row.limitMinutes)}</td>
              {!excluded && (
                <td className="flagged">
                  {extra % 60_000 === 0
                    ? minutes(extra / 60_000)
                    : t(`${extra} ms`, `${extra} ملّي ثانية`)}
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Only the selected month's original summary and tickets belong on paper.
export function MonthlyBrief({ report: { summary, tickets } }: { report: Report }) {
  const { t, ar, month, outcomes } = useCopy();
  const {
    period,
    total,
    eligible,
    onTime,
    late,
    cancelled,
    targetPct,
    meetsTarget,
    adjustedPct,
    reportedPct,
  } = summary;
  const needed = Math.ceil((targetPct * eligible) / 100);
  const counts = { on_time: onTime, late, cancelled };

  return (
    <article className="monthly-brief">
      <header>
        <div className="brand">
          <img alt="" src={mark} width="32" height="32" />
          {t('SLA Review', 'مراجعة مستوى الخدمة')}
        </div>
        {t('Sample data', 'بيانات تجريبية')}
      </header>
      <div className="brief-title">
        <h1>{t('On-time resolution', 'حل التذاكر ضمن المهلة')}</h1>
        <time dateTime={period}>{month(period)}</time>
      </div>
      {meetsTarget === null ? (
        <div>
          <h2>{t('No eligible tickets', 'عدد التذاكر المشمولة صفر')}</h2>
          <p>
            {t(
              `All ${cancelled} tickets were cancelled. With no eligible tickets, there is no rate or target decision.`,
              `بلغ عدد تذاكر الشهر ${total} وكلها ملغاة، فتعذر حساب النسبة وتحديد ما إذا تحقق المستهدف.`,
            )}
          </p>
        </div>
      ) : (
        <div className="brief-rates">
          <div>
            {t('Reported', 'حسب التقرير')}
            <bdi dir="ltr">{reportedPct?.toFixed(1)}%</bdi>
            {t(
              `${onTime} of ${total} closed`,
              `${onTime} من ${arabicTickets(total, 'مغلقة', 'oblique')}`,
            )}
          </div>
          <div className={meetsTarget ? 'acknowledged' : 'flagged'}>
            {t('Per SLA', 'حسب اتفاقية الخدمة')}
            <bdi dir="ltr">{adjustedPct?.toFixed(1)}%</bdi>
            {t(
              `${onTime} of ${eligible} eligible`,
              `${onTime} من ${arabicTickets(eligible, 'مشمولة', 'oblique')}`,
            )}
          </div>
          <div>
            <h2>
              {ar && (meetsTarget ? 'تحقق المستهدف ' : 'لم يتحقق المستهدف ')}
              <bdi dir="ltr">{targetPct}%</bdi>
              {!ar && (meetsTarget ? ' target met' : ' target missed')}
            </h2>
            <p>
              {t(`Needed ${needed} on time`, `المطلوب ضمن المهلة ${needed}`)}
              {!meetsTarget && (
                <span>{t(` · ${needed - onTime} short`, `النقص ${needed - onTime}`)}</span>
              )}
            </p>
          </div>
        </div>
      )}
      <section>
        <h2>{t(`${total} closed tickets`, arabicTickets(total, 'مغلقة'))}</h2>
        <div className="brief-tickets">
          {eligible > 0 && (
            <div className="legend brief-grid" aria-hidden="true">
              {tickets.map((row) => (
                <i key={row.id} className={row.outcome} />
              ))}
            </div>
          )}
          <ul className="legend">
            {(['on_time', 'late', 'cancelled'] as const).map((outcome) => (
              <li key={outcome}>
                <i className={outcome} aria-hidden="true" />
                <strong>{counts[outcome]}</strong> {outcomes[outcome]}
              </li>
            ))}
          </ul>
        </div>
        {eligible > 0 && (
          <p>
            {t(
              'One square per ticket, in order of closure.',
              'لكل تذكرة مربع، وترتيب المربعات حسب وقت إقفال التذاكر.',
            )}
          </p>
        )}
      </section>
      <SourceRows tickets={tickets} excluded={meetsTarget === null} />
      <section>
        <h2>{t('Calculation rules', 'طريقة الحساب')}</h2>
        <p>
          {t(
            'The closing date in Riyadh determines the month. ',
            'يتحدد شهر التقرير بتاريخ إقفال التذكرة بتوقيت الرياض. ',
          )}
          {meetsTarget === null
            ? t(
                'The SLA excludes every cancellation, even when a ticket closes within its deadline.',
                'تستثني اتفاقية الخدمة كل تذكرة ملغاة حتى لو كان وقت إقفالها ضمن المهلة.',
              )
            : t(
                'The report divides on-time resolutions by all closed tickets. The SLA excludes cancellations regardless of duration. Closing exactly at the deadline counts as on time. The target applies before rounding.',
                'يقسم التقرير عدد التذاكر المحلولة ضمن المهلة على كل التذاكر المغلقة. تستثني اتفاقية الخدمة التذاكر الملغاة مهما كانت مدتها. إقفال التذكرة عند انتهاء المهلة بالضبط يحسب ضمنها. تقارن النسبة بالمستهدف قبل التقريب.',
              )}
        </p>
      </section>
      <footer>
        {t('Full evidence file', 'ملف أدلة الشهر الكامل')}
        <bdi dir="ltr">sla-review-{period}.json</bdi>
      </footer>
    </article>
  );
}
