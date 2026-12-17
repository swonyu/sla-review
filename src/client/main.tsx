import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChartNoAxesCombined,
  ChevronDown,
  Download,
  FileCheck2,
  LoaderCircle,
  PencilLine,
  Printer,
  SlidersHorizontal,
} from 'lucide-react';
import { Header, LocalizedApp } from './Site';
import type { Quarter, Report, Summary } from '../shared/contract';
import { isReadOnly, subscribeStorage } from './storage';
import { browserOnly, loadReport } from './api';
import { downloadEvidence } from './evidence';
import { useCopy } from './locale';
import { PolicyPanel } from './PolicyPanel';
import { readPolicyLink } from './policyLink';
import { ComparePanel } from './ComparePanel';
import { MonthlyBrief } from './MonthlyBrief';
import { Investigation } from './Investigation';
import { OpenAssignment } from './FollowUp';
import { ReviewPanel, type Draft } from './ReviewPanel';

const quarterLink = '#quarter/2026-Q2';

function Workspace({ toggleLanguage }: { toggleLanguage: () => void }) {
  const { t, month, decision } = useCopy();
  const readOnly = useSyncExternalStore(subscribeStorage, isReadOnly);
  const [replay, setReplay] = useState(() => readPolicyLink(window.location.hash));
  const [period, setPeriod] = useState(replay?.period ?? '2026-06');
  const [testing, setTesting] = useState(!!replay);

  const [periods, setPeriods] = useState<Summary[]>([]);
  const [quarters, setQuarters] = useState<Quarter[]>([]);
  const [loaded, setReport] = useState<Report>();
  // The selector updates one render before the loading effect runs.
  // Never let a new month point at an old export or review.
  const report = loaded?.summary.period === period ? loaded : undefined;
  const [retry, setRetry] = useState(0);
  const [failedPeriod, setFailedPeriod] = useState<string>();
  const failed = failedPeriod === period;
  const [comparing, setComparing] = useState<'link' | 'toolbar' | null>(() =>
    location.hash === quarterLink ? 'link' : null,
  );
  const [reviewing, setReviewing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({});

  useEffect(() => {
    // A comparison or rule link can also be pasted into this tab. Let an open review (or
    // another dialog) finish first so a pending save or draft stays intact.
    const lifetime = new AbortController();
    function followLink() {
      // A print preview temporarily closes the modal but leaves it mounted.
      const open = document.querySelector<HTMLDialogElement>('dialog');
      if (open && !open.querySelector('.policy, .monthly[data-linked]')) {
        open.addEventListener('close', followLink, { once: true, signal: lifetime.signal });
        return;
      }
      const next = readPolicyLink(location.hash);
      setReplay(next);
      setTesting(!!next);
      const showQuarter = location.hash === quarterLink;
      setComparing(showQuarter ? 'link' : null);
      if (showQuarter) setPeriod('2026-06');
      else if (next) setPeriod(next.period);
    }
    window.addEventListener('hashchange', followLink, { signal: lifetime.signal });
    return () => lifetime.abort();
  }, []);

  useEffect(() => {
    let active = true;
    setFailedPeriod(undefined);
    setReport(undefined);
    loadReport(period)
      .then((result) => {
        if (!active) return;
        setPeriods(result.periods);
        setQuarters(result.quarters);
        setReport(result.report);
      })
      .catch(() => {
        if (active) setFailedPeriod(period);
      });
    return () => {
      active = false;
    };
  }, [period, retry]);

  function dismissPolicy() {
    setTesting(false);
    if (replay || readPolicyLink(location.hash)) {
      setReplay(null);
      // The link identifies the simulation, never a saved change.
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  }

  function closeComparison() {
    setComparing(null);
    if (comparing === 'link' && location.hash === quarterLink)
      history.replaceState(history.state, '', location.pathname + location.search);
  }

  function choosePeriod(next: string) {
    // An explicit month selection takes precedence over a queued link.
    if (location.hash === quarterLink)
      history.replaceState(history.state, '', location.pathname + location.search);
    setComparing(null);
    dismissPolicy();
    setPeriod(next);
  }

  const latest = report?.reviews[0];
  const draft = drafts[period];
  return (
    <>
      <Header
        toggleLanguage={toggleLanguage}
        label={
          readOnly ? t('Read-only demo', 'نسخة للعرض فقط') : t('Sample data', 'بيانات تجريبية')
        }
      >
        <a
          className="language proof-link"
          href="./verify.html"
          target="_blank"
          rel="noreferrer"
          aria-label={t('Verify export in a new tab', 'تحقّق من ملف في علامة تبويب جديدة')}
          title={t('Verify export in a new tab', 'تحقّق من ملف في علامة تبويب جديدة')}
        >
          <FileCheck2 />
          <span>{t('Verify export', 'تحقّق من ملف')}</span>
        </a>
        {periods.length > 0 && (
          <button
            id="compare"
            type="button"
            className="language"
            aria-haspopup="dialog"
            aria-label={t('Compare months', 'مقارنة الأشهر')}
            title={t('Compare months', 'مقارنة الأشهر')}
            onClick={() => setComparing('toolbar')}
            disabled={!report}
          >
            <ChartNoAxesCombined />
            <span>{t('Compare months', 'مقارنة الأشهر')}</span>
          </button>
        )}
      </Header>

      <main className="wrap">
        <div className="toolbar">
          <div className="page-title">
            <h1>{t('On-time resolution', 'حل التذاكر ضمن المهلة')}</h1>
            {periods.length > 0 && (
              <label className="month">
                <CalendarDays />
                <select
                  id="period"
                  value={period}
                  aria-label={t('Reporting period', 'شهر التقرير')}
                  onChange={(event) => choosePeriod(event.target.value)}
                >
                  {periods.map((item) => (
                    <option key={item.period} value={item.period}>
                      {month(item.period)}
                    </option>
                  ))}
                </select>
                <ChevronDown />
              </label>
            )}
          </div>
          {report && (
            <div className="actions">
              {latest && (
                <span className={'last ' + latest.decision}>
                  {latest.followUp && latest.decision === 'acknowledged'
                    ? t('Follow-up completed', 'اكتملت المتابعة')
                    : decision(latest.decision)}{' '}
                  · {latest.revision}
                </span>
              )}
              <button
                type="button"
                className="secondary"
                id="test-policy"
                aria-haspopup="dialog"
                onClick={() => setTesting(true)}
              >
                <SlidersHorizontal />
                {t('Test a rule', 'جرّب قاعدة')}
              </button>
              <ExportButton key={period} report={report} />
              {!readOnly && report.summary.eligible > 0 && (
                <button
                  id="review"
                  className="primary"
                  type="button"
                  aria-haspopup="dialog"
                  onClick={() => setReviewing(true)}
                >
                  <PencilLine />
                  {draft
                    ? t('Resume review', 'إكمال المراجعة')
                    : latest
                      ? t('Review history', 'سجل المراجعات')
                      : t('Review', 'مراجعة')}
                </button>
              )}
            </div>
          )}
        </div>

        {!readOnly && latest?.decision === 'flagged' && latest.followUp && (
          <OpenAssignment value={latest.followUp} />
        )}
        {failed ? (
          <div className="notice failure" role="alert">
            <AlertCircle />
            <p>
              {t('Couldn’t load the report for ', 'تعذّر تحميل تقرير ')}
              {month(period)}.
            </p>
            <button type="button" className="secondary" onClick={() => setRetry((i) => i + 1)}>
              {t('Try again', 'إعادة المحاولة')}
            </button>
          </div>
        ) : !report ? (
          <p className="notice" role="status">
            <LoaderCircle className="spinner" />
            {t('Loading tickets…', 'جارٍ تحميل التذاكر…')}
          </p>
        ) : (
          <Investigation key={period} report={report} />
        )}
        {report && comparing && (
          <ComparePanel
            periods={periods}
            current={period}
            quarter={quarters.find((entry) => entry.periods.includes(period))}
            linked={comparing === 'link'}
            close={closeComparison}
            choose={choosePeriod}
          />
        )}
        {report && testing && !comparing && !reviewing && (
          <PolicyPanel
            key={'policy:' + (replay?.key ?? period)}
            report={report}
            initial={replay?.policy}
            close={dismissPolicy}
          />
        )}
        {report && reviewing && (
          <ReviewPanel
            report={report}
            update={setReport}
            close={() => setReviewing(false)}
            draft={draft}
            setDraft={(value) => setDrafts((previous) => ({ ...previous, [period]: value }))}
          />
        )}
      </main>
      <footer className="wrap">
        {readOnly
          ? t(
              'Browser storage is unavailable. You can still inspect tickets and export evidence.',
              'مساحة التخزين في المتصفح غير متاحة. لا يزال بإمكانك فحص التذاكر وتصدير الأدلة.',
            )
          : browserOnly
            ? t(
                'Reviews stay in this browser. Use sample notes only.',
                'تُحفظ المراجعات في هذا المتصفح فقط. استخدم ملاحظات تجريبية.',
              )
            : t('Synthetic tickets for local testing.', 'تذاكر تجريبية للاختبار المحلي.')}
        <a href="./verify.html#source" target="_blank" rel="noreferrer">
          {t('Compare with source', 'مطابقة مع السجل الأصلي')}
        </a>
        {browserOnly && (
          <a href="https://github.com/swonyu/sla-review" rel="noreferrer">
            {t('Source code', 'الكود المصدري')}
          </a>
        )}
        <a href="./assets/notices.txt">{t('Third-party notices', 'تراخيص المكوّنات')}</a>
      </footer>
      {report && <MonthlyBrief report={report} />}
    </>
  );
}

function ExportButton({ report }: { report: Report }) {
  const { t } = useCopy();
  const [state, setState] = useState<'idle' | 'pending' | 'done' | 'failed'>('idle');
  useEffect(() => {
    if (state !== 'done' && state !== 'failed') return;
    const timer = setTimeout(() => setState('idle'), 5000);
    return () => clearTimeout(timer);
  }, [state]);
  async function download() {
    setState('pending');
    try {
      await downloadEvidence(report);
      setState('done');
    } catch {
      setState('failed');
    }
  }
  return (
    <span className="export">
      <span className="export-actions">
        <button
          id="export"
          className="secondary"
          title={t(
            'Download the full month as JSON without review notes or assignments',
            'تنزيل بيانات الشهر كاملة بصيغة JSON دون ملاحظات المراجعة أو تفاصيل التكليف',
          )}
          type="button"
          disabled={state === 'pending'}
          onClick={download}
        >
          {state === 'done' ? <Check /> : <Download />}
          {t('Export evidence', 'تصدير الأدلة')}
        </button>
        <button
          id="print-brief"
          className="secondary"
          type="button"
          aria-label={t('Print monthly brief', 'طباعة ملخّص الشهر')}
          title={t('Print monthly brief', 'طباعة ملخّص الشهر')}
          onClick={() => window.print()}
        >
          <Printer />
        </button>
      </span>
      <span role="status">
        {state === 'done'
          ? t('Download started', 'بدأ التنزيل')
          : state === 'failed'
            ? t('Export failed. Try again.', 'تعذّر التصدير. أعد المحاولة.')
            : ''}
      </span>
    </span>
  );
}

createRoot(document.getElementById('root')!).render(
  <LocalizedApp titles={{ en: 'SLA Review', ar: 'مراجعة مستوى الخدمة' }}>
    {(toggleLanguage) => <Workspace toggleLanguage={toggleLanguage} />}
  </LocalizedApp>,
);
