import { useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { CircleCheck, CircleMinus, CircleX, MousePointer2 } from 'lucide-react';
import type { Outcome, Report, Summary, Ticket } from '../shared/contract';
import { arabicTickets, latinDigits, useCopy } from './locale';
import { RateGauge } from './RateGauge';
import { TicketLog } from './TicketLog';
import { TicketPanel } from './TicketPanel';

export type Filter = 'all' | Outcome;
const outcomes = ['on_time', 'late', 'cancelled'] as const;

export function Investigation({ report, children }: { report: Report; children: ReactNode }) {
  const { summary, tickets } = report;
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<{ rows: Ticket[]; index: number }>();
  const query = latinDigits(search.trim().toUpperCase());
  const rows = tickets.filter(
    (row) => (filter === 'all' || row.outcome === filter) && row.id.includes(query),
  );
  const counts = {
    all: summary.total,
    on_time: summary.onTime,
    late: summary.late,
    cancelled: summary.cancelled,
  };

  function showOutcome(next: Filter) {
    setSearch('');
    setFilter(next);
    setPage(0);
    const button = document.getElementById(next + '-filter');
    button?.focus({ preventScroll: true });
    document.getElementById('ticket-log')?.scrollIntoView({ block: 'start' });
  }

  return (
    <>
      <div className="overview">
        <Comparison summary={summary} showCancelled={() => showOutcome('cancelled')} />
        <Matrix
          select={showOutcome}
          tickets={tickets}
          counts={counts}
          matches={new Set(rows.map((row) => row.id))}
          open={(index) => setSelected({ rows: tickets, index })}
        />
        {children}
      </div>
      <TicketLog
        rows={rows}
        page={page}
        setPage={setPage}
        scale={Math.max(
          ...tickets.flatMap((ticket) => [ticket.elapsedMinutes, ticket.limitMinutes]),
        )}
        counts={counts}
        filter={filter}
        setFilter={setFilter}
        search={search}
        setSearch={setSearch}
        open={(ordered, index) => setSelected({ rows: ordered, index })}
      />
      {selected && (
        <TicketPanel
          {...selected}
          close={() => setSelected(undefined)}
          select={(index) => setSelected({ ...selected, index })}
        />
      )}
    </>
  );
}

function Comparison({ summary, showCancelled }: { summary: Summary; showCancelled: () => void }) {
  const { t, ar } = useCopy();
  const { onTime, total, eligible, cancelled, reportedPct, adjustedPct, meetsTarget, targetPct } =
    summary;
  if (meetsTarget === null)
    return (
      <section className="comparison empty">
        <CircleMinus />
        <h2>{t('No eligible tickets', 'لا توجد تذاكر مشمولة')}</h2>
        <p>
          {t(
            `All ${cancelled} tickets were cancelled. There’s no rate to compare with the target and no decision to record.`,
            `أُلغيت التذاكر كلها وعددها ${cancelled}. لا توجد نسبة لمقارنتها بالمستهدف أو نتيجة تستدعي تسجيل قرار.`,
          )}
        </p>
      </section>
    );
  return (
    <section
      className={'comparison ' + (meetsTarget ? 'met' : 'missed')}
      aria-label={t('Rate comparison', 'مقارنة النسب')}
    >
      <div className="score-heading">
        <h2>{t('SLA result', 'حسب الاتفاقية')}</h2>
        <p className="verdict">
          {meetsTarget ? <CircleCheck /> : <CircleX />}
          <span>
            {ar && (meetsTarget ? 'تحقق المستهدف ' : 'لم يتحقق المستهدف ')}
            <bdi dir="ltr">{targetPct}%</bdi>
            {!ar && (meetsTarget ? ' target met' : ' target missed')}
          </span>
        </p>
      </div>
      <div className="instrument">
        <RateGauge onTime={onTime} eligible={eligible} target={targetPct} />
        <bdi className="score" dir="ltr">
          {adjustedPct?.toFixed(1)}
          <span>%</span>
        </bdi>
      </div>
      <p className="fraction">
        {t(
          `${onTime} of ${eligible} eligible tickets on time`,
          `حُلّت ${onTime} من ${arabicTickets(eligible, '', 'oblique')} ضمن المهلة`,
        )}
      </p>
      <div className="score-basis">
        <p>
          {t('Original report', 'التقرير الأصلي')}{' '}
          <strong>
            <bdi dir="ltr">{reportedPct?.toFixed(1)}%</bdi>
          </strong>
          <span aria-hidden="true"> · </span>
          {t(`${onTime} of ${total} closed`, `${onTime} من ${total}`)}
        </p>
        {cancelled > 0 && (
          <p>
            {t('The SLA excludes ', 'تستثني الاتفاقية ')}
            <button
              type="button"
              className="exclusions"
              aria-controls="ticket-log"
              onClick={showCancelled}
            >
              {t(
                `${cancelled} cancelled ${cancelled === 1 ? 'ticket' : 'tickets'}`,
                arabicTickets(cancelled, 'ملغاة', 'oblique'),
              )}
            </button>
            .
          </p>
        )}
      </div>
    </section>
  );
}

interface MatrixProps {
  select: (value: Filter) => void;
  tickets: Ticket[];
  counts: Record<Filter, number>;
  matches: Set<string>;
  open: (index: number) => void;
}

function Matrix({ tickets, counts, matches, open, select }: MatrixProps) {
  const { ar, t, minutes, outcomes: labels } = useCopy();
  const [cursor, setCursor] = useState(0);
  const [preview, setPreview] = useState<Ticket>();
  const matrix = useRef<HTMLDivElement>(null);

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const grid = matrix.current!;
    const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const step: Record<string, number> = {
      ArrowRight: ar ? -1 : 1,
      ArrowLeft: ar ? 1 : -1,
      ArrowDown: columns,
      ArrowUp: -columns,
      Home: -index,
      End: tickets.length - 1 - index,
    };
    if (!(event.key in step)) return;
    event.preventDefault();
    const next = index + step[event.key];
    if (next >= 0 && next < tickets.length) {
      const button = grid.children[next] as HTMLButtonElement;
      button.focus();
    }
  }

  return (
    <section className="matrix-section" aria-labelledby="ticket-map">
      <div className="matrix-caption">
        <h2 id="ticket-map">
          {t(
            `${tickets.length} ${tickets.length === 1 ? 'ticket' : 'tickets'}`,
            arabicTickets(tickets.length),
          )}
        </h2>
        {preview ? (
          <span className="preview">
            <bdi>{preview.id}</bdi>
            <span>
              {' '}
              · {minutes(preview.elapsedMinutes)} · {labels[preview.outcome]}
            </span>
          </span>
        ) : (
          <span className="grid-hint">
            <MousePointer2 />
            {t('Select a ticket', 'اختر تذكرة للتفاصيل')}
          </span>
        )}
      </div>
      <p id="matrix-keys" className="sr">
        {t(
          'One square per ticket in closing order. Use the arrow keys to navigate and Enter to open.',
          'كل مربع يمثّل تذكرة حسب ترتيب الإغلاق. تنقّل بالأسهم واضغط مفتاح الإدخال لعرض التفاصيل.',
        )}
      </p>
      <div
        ref={matrix}
        role="group"
        className="matrix"
        aria-describedby="matrix-keys"
        aria-labelledby="ticket-map"
        onMouseLeave={() => setPreview(undefined)}
      >
        {tickets.map((ticket, index) => (
          <button
            type="button"
            key={ticket.id}
            data-ticket={ticket.id}
            className={ticket.outcome}
            aria-label={`${ticket.id}, ${labels[ticket.outcome]}, ${minutes(ticket.elapsedMinutes)}`}
            aria-haspopup="dialog"
            tabIndex={cursor === index ? 0 : -1}
            data-dimmed={!matches.has(ticket.id)}
            onMouseEnter={() => setPreview(ticket)}
            onFocus={() => {
              setCursor(index);
              setPreview(ticket);
            }}
            onBlur={() => setPreview(undefined)}
            onKeyDown={(event) => move(event, index)}
            onClick={() => open(index)}
          />
        ))}
      </div>
      <ul className="legend">
        {outcomes.map((value) => (
          <li key={value}>
            <button
              type="button"
              aria-controls="ticket-log"
              onClick={() => select(value)}
              disabled={!counts[value]}
            >
              <i className={value} aria-hidden="true" />
              <strong>{counts[value]}</strong>
              {labels[value]}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
