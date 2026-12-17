import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChartNoAxesCombined,
  ChevronDown,
  Download,
  Globe2,
  LoaderCircle,
  PencilLine,
} from 'lucide-react';
import '@fontsource-variable/dm-sans';
import '@fontsource-variable/noto-sans-arabic';
import './style.css';
import mark from './mark.svg';
import type { Report, Summary } from '../shared/contract';
import { isReadOnly, subscribeStorage } from './storage';
import { browserOnly, loadReport } from './api';
import { downloadEvidence } from './evidence';
import { initialLanguage, LanguageContext, useCopy } from './locale';
import { ComparePanel } from './ComparePanel';
import { Investigation } from './Investigation';
import { ReviewPanel, type Draft } from './ReviewPanel';

function App() {
  const [language, setLanguage] = useState(initialLanguage);
  const ar = language === 'ar';
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = ar ? 'rtl' : 'ltr';
    document.title = ar ? 'مراجعة مستوى الخدمة' : 'SLA Review';
    try {
      localStorage.setItem('sla-language', language);
    } catch {
      /* Keep the in-memory preference for this session. */
    }
  }, [language, ar]);

  return (
    <LanguageContext.Provider value={language}>
      <Workspace toggleLanguage={() => setLanguage(ar ? 'en' : 'ar')} />
    </LanguageContext.Provider>
  );
}

function Workspace({ toggleLanguage }: { toggleLanguage: () => void }) {
  const { ar, t, month, decision } = useCopy();
  const readOnly = useSyncExternalStore(subscribeStorage, isReadOnly);
  const [period, setPeriod] = useState('2026-06');
  const [periods, setPeriods] = useState<Summary[]>([]);
  const [report, setReport] = useState<Report>();
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [comparing, setComparing] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft | undefined>>({});

  useEffect(() => {
    let active = true;
    setFailed(false);
    setReport(undefined);
    loadReport(period)
      .then((result) => {
        if (!active) return;
        setPeriods(result.periods);
        setReport(result.report);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [period, retry]);

  const latest = report?.reviews[0];
  const draft = drafts[period];
  return (
    <>
      <header className="masthead">
        <div className="wrap mast-content">
          <div className="brand-group">
            <div className="brand">
              <img alt="" src={mark} width="34" height="34" />
              {t('SLA Review', 'مراجعة مستوى الخدمة')}
            </div>
            <span className="sample">
              {readOnly
                ? t('Read-only demo', 'نسخة للعرض فقط')
                : t('Sample data', 'بيانات تجريبية')}
            </span>
          </div>
          <div className="utilities">
            {periods.length > 0 && (
              <button
                id="compare"
                type="button"
                className="language"
                aria-haspopup="dialog"
                aria-label={t('Compare months', 'مقارنة الأشهر')}
                title={t('Compare months', 'مقارنة الأشهر')}
                onClick={() => setComparing(true)}
              >
                <ChartNoAxesCombined />
                <span>{t('Compare months', 'مقارنة الأشهر')}</span>
              </button>
            )}
            <button
              id="language"
              lang={ar ? 'en' : 'ar'}
              type="button"
              className="language"
              onClick={toggleLanguage}
            >
              <Globe2 />
              {ar ? 'English' : 'العربية'}
            </button>
          </div>
        </div>
      </header>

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
                  onChange={(event) => setPeriod(event.target.value)}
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
                  {decision(latest.decision)} · {latest.revision}
                </span>
              )}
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
        {comparing && (
          <ComparePanel
            periods={periods}
            current={period}
            close={() => setComparing(false)}
            choose={(value) => {
              setPeriod(value);
              setComparing(false);
            }}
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
        {browserOnly && (
          <a href="https://github.com/swonyu/sla-review" rel="noreferrer">
            {t('Source code', 'الكود المصدري')}
          </a>
        )}
        <a href="./assets/notices.txt">{t('Third-party notices', 'تراخيص المكوّنات')}</a>
      </footer>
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
      <button
        id="export"
        className="secondary"
        title={t(
          'Download the full month as JSON, excluding review notes',
          'تنزيل بيانات الشهر كاملة بصيغة JSON دون ملاحظات المراجعة',
        )}
        type="button"
        disabled={state === 'pending'}
        onClick={download}
      >
        {state === 'done' ? <Check /> : <Download />}
        {t('Export evidence', 'تصدير الأدلة')}
      </button>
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

createRoot(document.getElementById('root')!).render(<App />);
