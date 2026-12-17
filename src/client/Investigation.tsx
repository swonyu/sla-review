import { useRef, useState, type KeyboardEvent } from 'react';
import { ArrowRight, CircleCheck, CircleMinus, CircleX, MousePointer2 } from 'lucide-react';
import type { Outcome, Report, Summary, Ticket } from '../shared/contract';
import { useCopy } from './locale';
import { TicketLog } from './TicketLog';
import { TicketPanel } from './TicketPanel';

export type Filter = 'all' | Outcome;
const outcomes = ['on_time', 'late', 'cancelled'] as const;

export function Investigation({ report }: { report: Report }) {
  const { summary, tickets } = report;
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<{ rows: Ticket[]; index: number }>();
  // Both Arabic digit blocks start on a multiple of 16.
  const query = search
    .trim()
    .toUpperCase()
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));
  const rows = tickets.filter(
    (row) => (filter === 'all' || row.outcome === filter) && row.id.includes(query),
  );
  const counts = {
    all: summary.total,
    on_time: summary.onTime,
    late: summary.late,
    cancelled: summary.cancelled,
  };

  return (
    <>
      <div className="overview">
        <Comparison
          summary={summary}
          showCancelled={() => {
            setSearch('');
            setFilter('cancelled');
            setPage(0);
            const filterButton = document.getElementById('cancelled-filter');
            filterButton?.focus({ preventScroll: true });
            filterButton?.scrollIntoView({ block: 'center' });
          }}
        />
        <Matrix
          tickets={tickets}
          counts={counts}
          matches={new Set(rows.map((row) => row.id))}
          open={(index) => setSelected({ rows: tickets, index })}
        />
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
      <div className="rates">
        <div>
          <h2>{t('Reported', 'حسب التقرير')}</h2>
          <bdi dir="ltr">
            {reportedPct?.toFixed(1)}
            <span>%</span>
          </bdi>
          <p>{t(`${onTime} of ${total} closed`, `${onTime} من ${total} تذكرة مغلقة`)}</p>
        </div>
        <ArrowRight className="direction" />
        <div className="adjusted">
          <h2>{t('Per SLA', 'حسب الاتفاقية')}</h2>
          <bdi dir="ltr">
            {adjustedPct?.toFixed(1)}
            <span>%</span>
          </bdi>
          <p>{t(`${onTime} of ${eligible} eligible`, `${onTime} من ${eligible} تذكرة مشمولة`)}</p>
        </div>
      </div>
      <div className="verdict">
        {meetsTarget ? <CircleCheck /> : <CircleX />}
        <div>
          <h3>
            {ar && (meetsTarget ? 'تحقق المستهدف البالغ ' : 'لم يتحقق المستهدف البالغ ')}
            <bdi dir="ltr">{targetPct}%</bdi>
            {!ar && (meetsTarget ? ' target met' : ' target missed')}
          </h3>
          <p>
            {t('The report counts ', 'يشمل التقرير ')}
            <button
              type="button"
              className="exclusions"
              aria-controls="ticket-log"
              onClick={showCancelled}
            >
              {t(`${cancelled} cancelled tickets`, `${cancelled} تذاكر ملغاة`)}
            </button>
            {t(' that the SLA excludes.', ' تستثنيها اتفاقية مستوى الخدمة.')}
          </p>
        </div>
      </div>
    </section>
  );
}

interface MatrixProps {
  tickets: Ticket[];
  counts: Record<Filter, number>;
  matches: Set<string>;
  open: (index: number) => void;
}

function Matrix({ tickets, counts, matches, open }: MatrixProps) {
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
            `${tickets.length} tickets`,
            tickets.length <= 10 ? `${tickets.length} تذاكر` : `${tickets.length} تذكرة`,
          )}
        </h2>
        {preview ? (
          <span className="preview">
            <bdi>{preview.id}</bdi>
            <span> · {minutes(preview.elapsedMinutes)}</span> · {labels[preview.outcome]}
          </span>
        ) : (
          <span>
            <MousePointer2 />
            {t('Select a ticket to inspect', 'اختر تذكرة لعرض تفاصيلها')}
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
            <i className={value} aria-hidden="true" />
            <strong>{counts[value]}</strong>
            {labels[value]}
          </li>
        ))}
      </ul>
    </section>
  );
}
