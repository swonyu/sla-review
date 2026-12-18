import { instantMicros } from '../../scripts/audit.mjs';
import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Search,
  SearchX,
} from 'lucide-react';
import type { Ticket } from '../shared/contract';
import type { Filter } from './Investigation';
import { useCopy } from './locale';

interface Props {
  rows: Ticket[];
  page: number;
  setPage: (page: number) => void;
  filter: Filter;
  counts: Record<Filter, number>;
  scale: number;
  search: string;
  setSearch: (value: string) => void;
  setFilter: (filter: Filter) => void;
  open: (rows: Ticket[], index: number) => void;
}

const pageSize = 10;
type Sort = 'elapsedMinutes' | 'closedAt';

export function TicketLog({
  rows,
  page,
  setPage,
  filter,
  counts,
  search,
  setSearch,
  setFilter,
  open,
  scale,
}: Props) {
  const { t, day, time, minutes, elapsed, outcomes } = useCopy();
  const [order, setOrder] = useState<{ field: Sort; descending: boolean }>({
    field: 'closedAt',
    descending: false,
  });
  const labels = { all: t('All', 'الكل'), ...outcomes };
  const ordered = rows.slice().sort((a, b) => {
    const diff =
      order.field === 'elapsedMinutes'
        ? a.elapsedMinutes - b.elapsedMinutes
        : Number(instantMicros(a.closedAt)! - instantMicros(b.closedAt)!);
    return order.descending ? -diff : diff;
  });
  const offset = page * pageSize;
  const slice = ordered.slice(offset, offset + pageSize);

  function sortHeader(label: string, field: Sort) {
    const selected = order.field === field;
    return (
      <th
        scope="col"
        aria-sort={selected ? (order.descending ? 'descending' : 'ascending') : undefined}
      >
        <button
          type="button"
          className="sort"
          onClick={() => {
            setOrder({
              field,
              descending: selected ? !order.descending : field === 'elapsedMinutes',
            });
            setPage(0);
          }}
        >
          {label}
          {!selected ? <ArrowUpDown /> : order.descending ? <ArrowDown /> : <ArrowUp />}
        </button>
      </th>
    );
  }

  return (
    <section tabIndex={-1} id="ticket-log" className="log" aria-labelledby="log-title">
      <div className="log-head">
        <div>
          <h2 id="log-title">{t('Ticket log', 'سجل التذاكر')}</h2>
          <p className="muted">
            {t('Riyadh time', 'توقيت الرياض')} <bdi dir="ltr">(UTC+3)</bdi>
          </p>
        </div>
        <div
          className="filters"
          role="group"
          aria-label={t('Filter by outcome', 'تصفية حسب الحالة')}
        >
          {(Object.keys(labels) as Filter[]).map((value) => (
            <button
              type="button"
              id={value + '-filter'}
              data-filter={value}
              key={value}
              aria-pressed={filter === value}
              onClick={() => {
                setFilter(value);
                setPage(0);
              }}
            >
              {labels[value]} <span>{counts[value]}</span>
            </button>
          ))}
        </div>
        <label className="search">
          <Search />
          <input
            type="search"
            id="search"
            aria-label={t('Search by ticket ID', 'بحث برقم التذكرة')}
            placeholder={t('Find ticket ID', 'ابحث برقم التذكرة')}
            value={search}
            spellCheck={false}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(0);
            }}
          />
        </label>
      </div>
      <p role="status" className="sr">
        {t(`Found ${rows.length} matching tickets`, `عدد التذاكر المطابقة ${rows.length}`)}
      </p>
      {rows.length ? (
        <>
          <table>
            <caption className="sr">
              {t('Tickets by outcome, all times in Riyadh', 'التذاكر حسب الحالة بتوقيت الرياض')}
            </caption>
            <thead>
              <tr>
                <th scope="col">{t('Ticket ID', 'رقم التذكرة')}</th>
                <th scope="col">{t('Opened', 'الفتح')}</th>
                {sortHeader(t('Closed', 'الإغلاق'), 'closedAt')}
                {sortHeader(t('Elapsed / limit', 'المدة / المهلة'), 'elapsedMinutes')}
                <th scope="col">{t('Outcome', 'الحالة')}</th>
              </tr>
            </thead>
            <tbody>
              {slice.map((row, index) => (
                <tr key={row.id} className={row.outcome}>
                  <th scope="row">
                    <button
                      type="button"
                      aria-haspopup="dialog"
                      className="ticket-link"
                      onClick={() => open(ordered, offset + index)}
                    >
                      <bdi dir="ltr">{row.id}</bdi>
                    </button>
                    <time dateTime={row.closedAt} className="compact-date">
                      {day(row.closedAt)} <bdi>{time(row.closedAt)}</bdi>
                    </time>
                  </th>
                  <td>
                    <time dateTime={row.openedAt}>
                      {day(row.openedAt)} <bdi>{time(row.openedAt)}</bdi>
                    </time>
                  </td>
                  <td>
                    <time dateTime={row.closedAt}>
                      {day(row.closedAt)} <bdi>{time(row.closedAt)}</bdi>
                    </time>
                  </td>
                  <td>
                    <div className="elapsed">
                      <span>
                        {elapsed(row, true)}{' '}
                        <span className="muted">/ {minutes(row.limitMinutes)}</span>
                      </span>
                      <span className="meter" aria-hidden="true">
                        <i style={{ width: (100 * row.elapsedMinutes) / scale + '%' }} />
                        <i style={{ insetInlineStart: (100 * row.limitMinutes) / scale + '%' }} />
                      </span>
                    </div>
                  </td>
                  <td>
                    <span className="outcome">
                      <i aria-hidden="true" className={row.outcome} />
                      {outcomes[row.outcome]}
                    </span>
                    <ChevronRight className="direction" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="pagination">
            <span aria-live="polite">
              <bdi dir="ltr">
                {offset + 1}–{offset + slice.length}
              </bdi>{' '}
              {t('of', 'من')} {rows.length}
            </span>
            <button
              className="icon"
              type="button"
              aria-label={t('Previous page', 'الصفحة السابقة')}
              disabled={page === 0}
              onClick={() => setPage(page - 1)}
            >
              <ChevronLeft className="direction" />
            </button>
            <button
              className="icon"
              type="button"
              aria-label={t('Next page', 'الصفحة التالية')}
              disabled={offset + pageSize >= rows.length}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight className="direction" />
            </button>
          </div>
        </>
      ) : (
        <div className="no-match">
          <SearchX />
          <h3>{t('No matching tickets', 'لا توجد تذاكر مطابقة')}</h3>
          <button
            type="button"
            className="secondary"
            onClick={() => {
              setSearch('');
              setFilter('all');
              setPage(0);
            }}
          >
            {t('Clear filters', 'مسح عوامل التصفية')}
          </button>
        </div>
      )}
    </section>
  );
}
