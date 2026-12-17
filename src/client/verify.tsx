import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, ArrowRight, CircleCheck, FileJson, RotateCcw, Timer } from 'lucide-react';
import { Header, LocalizedApp } from './Site';
import { useCopy } from './locale';
import {
  EvidenceError,
  isExactRate,
  MAX_BYTES,
  verify,
  verifyBytes,
  type VerifiedSummary,
} from '../../scripts/audit.mjs';
import july from '../../examples/july-report.json';
import './verify.css';
import { Mismatch, type Failure } from './EvidenceIssue';
import { SourceCheck } from './SourceCheck';
import { JulyIncident } from './JulyIncident';

type Result = { summary: VerifiedSummary } | { error: Failure };
type State =
  | { kind: 'sample'; changed: boolean; result: Result }
  | { kind: 'file'; result: Result }
  | { kind: 'reading' };

function checked(calculate: () => VerifiedSummary): Result {
  try {
    return { summary: calculate() };
  } catch (err) {
    if (!(err instanceof EvidenceError)) return { error: { code: 'read' } };
    // Retain only safe diagnostic fields, never user input or an exception stack.
    const { code, ticketId, expectedOutcome, reportedOutcome } = err;
    return { error: { code, ticketId, expectedOutcome, reportedOutcome } };
  }
}

function example(changed: boolean): State {
  const input = structuredClone(july);
  const sample = input.tickets.find((ticket) => ticket.id === 'T-2607-003')!;
  if (changed) sample.closedAt = sample.closedAt.replace('.001Z', '.000Z');
  return { kind: 'sample', changed, result: checked(() => verify(input)) };
}

function SingleCheck() {
  const { t } = useCopy();
  const [state, setState] = useState<State>(() => example(false));
  const request = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const resultNode = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    // Keep the new verdict in view, even if the reset button has disappeared.
    if (!request.current || state.kind === 'reading') return;
    const node = resultNode.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    node.scrollIntoView({ block: node.offsetHeight > window.innerHeight ? 'start' : 'nearest' });
  }, [state]);

  function showExample(changed: boolean) {
    request.current++;
    setState(example(changed));
  }

  async function readFile(file: File) {
    const id = ++request.current;
    if (file.size > MAX_BYTES) {
      setState({ kind: 'file', result: { error: { code: 'size' } } });
      return;
    }
    setState({ kind: 'reading' });
    try {
      const contents = await file.arrayBuffer();
      if (id !== request.current) return;
      setState({ kind: 'file', result: checked(() => verifyBytes(new Uint8Array(contents))) });
    } catch {
      if (id === request.current) setState({ kind: 'file', result: { error: { code: 'read' } } });
    }
  }

  return (
    <>
      <div className="proof-heading">
        <div>
          <h1>
            {t('Verify', 'التحقّق من')} <em>{t('an export', 'ملف التقرير')}</em>
          </h1>
          <p className="muted">
            {t(
              'Recalculate each ticket from its timestamps, time limit and cancellation status.',
              'أعِد حساب نتيجة كل تذكرة من وقت فتحها وإغلاقها والمهلة المحددة لها وحالة الإلغاء.',
            )}
          </p>
        </div>
        <div className="proof-choice">
          <input
            ref={input}
            id="choose-proof"
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void readFile(file);
            }}
          />
          <button
            id="select-proof"
            type="button"
            className="secondary"
            aria-describedby="file-info"
            onClick={() => input.current?.click()}
          >
            <FileJson />
            {t('Choose JSON file', 'اختر ملف JSON')}
          </button>
          <span id="file-info" className="muted">
            {t('Up to 1 MB · Checked on this device', 'حتى ١ ميغابايت · يُفحص على جهازك')}
          </span>
        </div>
      </div>
      <section className="proof-sheet" aria-labelledby="source-label">
        <div className="proof-source">
          <h2 id="source-label">
            {state.kind === 'sample'
              ? t('July example', 'مثال يوليو')
              : t('Selected file', 'الملف المختار')}
          </h2>
          {state.kind === 'sample' && !state.changed && (
            <button
              type="button"
              id="sample-change"
              className="primary"
              onClick={() => showExample(true)}
            >
              <Timer />
              {t('Subtract 1 ms', 'اطرح ملّي ثانية واحدة')}
            </button>
          )}
          {state.kind !== 'sample' && (
            <button
              id="use-sample"
              type="button"
              onClick={() => showExample(false)}
              className="view-month"
            >
              <RotateCcw />
              {t('Use July example', 'اعرض مثال يوليو')}
            </button>
          )}
        </div>
        <div
          role="region"
          aria-label={t('Verification result', 'نتيجة التحقّق')}
          tabIndex={-1}
          ref={resultNode}
          id="proof-result"
        >
          {state.kind === 'reading' ? (
            <p>{t('Checking the file…', 'جارٍ فحص الملف…')}</p>
          ) : 'summary' in state.result ? (
            <Match summary={state.result.summary} />
          ) : (
            <Mismatch error={state.result.error} />
          )}
          {state.kind === 'sample' && state.changed && (
            <button
              type="button"
              id="sample-change"
              className="primary"
              onClick={() => showExample(false)}
            >
              <RotateCcw />
              {t('Restore original', 'استعد المثال الأصلي')}
            </button>
          )}
        </div>
        {state.kind === 'sample' && <Boundary changed={state.changed} />}
      </section>
      <aside className="proof-limit">
        <h2>{t('What this checks', 'نطاق التحقّق')}</h2>
        <p>
          {t(
            'The checker groups tickets by closing date in Riyadh and excludes cancellations from the SLA rate. A match cannot prove who supplied the records or whether any were left out.',
            'يُحدَّد شهر كل تذكرة حسب تاريخ إغلاقها بتوقيت الرياض، وتُستبعَد التذاكر الملغاة من نسبة الالتزام. لا يثبت تطابق النتائج هوية مصدر السجلات أو اكتمالها.',
          )}
        </p>
        <p>
          {t(
            'Use sample data only. The checker reads your file on this device without uploading it or saving a copy.',
            'استخدم بيانات تجريبية فقط. يُفحص الملف في علامة التبويب هذه ولا يُرفع أو يُحفظ.',
          )}
        </p>
      </aside>
    </>
  );
}

function Rate({ count, base, percent }: { count: number; base: number; percent: number }) {
  const exact = isExactRate(count, base, percent);
  return (
    <bdi dir="ltr">
      {count} / {base} {exact ? '=' : '≈'} {percent.toFixed(1)}%
    </bdi>
  );
}

function Match({ summary: s }: { summary: VerifiedSummary }) {
  const { t, month } = useCopy();
  const target = <bdi dir="ltr">{s.targetPct}%</bdi>;
  const roundedMiss = s.meetsTarget === false && s.adjustedPct === s.targetPct;
  return (
    <>
      <div className="proof-verdict">
        <CircleCheck aria-hidden="true" />
        <div>
          <h2>{t('The figures match', 'النتائج متطابقة')}</h2>
          <p>
            {month(s.period)} ·{' '}
            {t(
              `${s.total} ${s.total === 1 ? 'ticket' : 'tickets'} checked`,
              `عدد التذاكر المفحوصة ${s.total}`,
            )}
          </p>
        </div>
      </div>
      <dl className="proof-numbers">
        <div>
          <dt>{t('On time', 'ضمن المهلة')}</dt>
          <dd>{s.onTime}</dd>
        </div>
        <div>
          <dt>{t('Late', 'متأخرة')}</dt>
          <dd>{s.late}</dd>
        </div>
        <div>
          <dt>{t('Cancelled', 'ملغاة')}</dt>
          <dd>{s.cancelled}</dd>
        </div>
        <div>
          <dt>{t('Eligible', 'مشمولة')}</dt>
          <dd>{s.eligible}</dd>
        </div>
      </dl>
      <div className="proof-equation">
        {s.adjustedPct === null || s.reportedPct === null ? (
          <strong>
            {t(
              'No eligible tickets. No rate or verdict.',
              'لا توجد تذاكر مشمولة. لا تُحتسب نسبة ولا يُحكَم على تحقّق المستهدف.',
            )}
          </strong>
        ) : (
          <>
            <dl>
              <div>
                <dt>{t('All tickets', 'كل التذاكر')}</dt>
                <dd>
                  <Rate count={s.onTime} base={s.total} percent={s.reportedPct} />
                </dd>
              </div>
              <div>
                <dt>{t('Under the SLA', 'حسب اتفاقية مستوى الخدمة')}</dt>
                <dd>
                  <Rate count={s.onTime} base={s.eligible} percent={s.adjustedPct} />
                </dd>
              </div>
            </dl>
            <strong>
              {s.meetsTarget
                ? t('Met the target of ', 'تحقق المستهدف البالغ ')
                : t('Below the target of ', 'أقل من المستهدف البالغ ')}
              {target}
              {roundedMiss && t(' before rounding', ' قبل التقريب')}
            </strong>
          </>
        )}
      </div>
    </>
  );
}

function Boundary({ changed }: { changed: boolean }) {
  const { t } = useCopy();
  return (
    <div className="proof-experiment">
      <h2>{t('A one-millisecond difference', 'جزء من ألف من الثانية يغيّر النتيجة')}</h2>
      <p>
        {changed
          ? t(
              'The copy of T-2607-003 now closes exactly at the 30-minute limit. That counts as on time. The file still says late.',
              'أصبح وقت إغلاق التذكرة T-2607-003 في النسخة عند نهاية مهلة الثلاثين دقيقة بالضبط. تُحتسب ضمن المهلة، لكن الملف ما زال يسجّلها متأخرة.',
            )
          : t(
              'Ticket T-2607-003 closed one millisecond late. Move its closing time back to the 30-minute limit in a copy and check again.',
              'أُغلقت التذكرة T-2607-003 بعد المهلة بجزء من ألف من الثانية. قدّم وقت الإغلاق في نسخة من المثال إلى نهاية مهلة الثلاثين دقيقة وتحقّق من النتيجة.',
            )}
      </p>
      <div className="proof-clock" dir="ltr">
        <time>10:00:00.000</time>
        <ArrowRight aria-hidden="true" />
        <time>
          10:30:00<mark>{changed ? '.000' : '.001'}</mark>
        </time>{' '}
        UTC
      </div>
    </div>
  );
}

const checks = {
  export: {
    title: {
      en: 'Verify an export · SLA Review',
      ar: 'التحقّق من ملف التقرير · مراجعة مستوى الخدمة',
    },
    component: SingleCheck,
    code: 'scripts/audit.mjs',
  },
  source: {
    title: {
      en: 'Compare with source · SLA Review',
      ar: 'المطابقة مع السجل الأصلي · مراجعة مستوى الخدمة',
    },
    component: SourceCheck,
    code: 'scripts/compare.mjs',
  },
  incident: {
    title: { en: 'July incident · SLA Review', ar: 'بلاغ يوليو · مراجعة مستوى الخدمة' },
    component: JulyIncident,
    code: 'src/client/incident.ts',
  },
};

type Mode = keyof typeof checks;
function fromHash(): Mode {
  if (location.hash === '#source') return 'source';
  if (location.hash === '#incident') return 'incident';
  return 'export';
}

function VerifyPage({ toggleLanguage, mode }: { toggleLanguage: () => void; mode: Mode }) {
  const { t } = useCopy();
  const labels: Record<Mode, string> = {
    export: t('Single export', 'فحص ملف'),
    source: t('Compare files', 'مطابقة ملفين'),
    incident: t('July incident', 'بلاغ يوليو'),
  };
  const method: Record<Mode, string> = {
    export: t('Verification code', 'كود التحقّق'),
    source: t('Comparison code', 'كود المطابقة'),
    incident: t('Cutoff logic', 'كود تحديد الفترة'),
  };
  const { component: Check, code } = checks[mode];
  return (
    <>
      <Header
        toggleLanguage={toggleLanguage}
        navigation={
          <nav className="check-mode" aria-label={t('Verification method', 'طريقة التحقّق')}>
            {(['export', 'source', 'incident'] as const).map((key) => (
              <a
                key={key}
                id={'check-' + key}
                href={'#' + key}
                aria-current={mode === key ? 'page' : undefined}
              >
                {labels[key]}
              </a>
            ))}
          </nav>
        }
      >
        <a
          className="language proof-link"
          href="./"
          aria-label={t('Back to report', 'العودة إلى التقرير')}
        >
          <ArrowLeft className="direction" />
          <span>{t('Back to report', 'العودة إلى التقرير')}</span>
        </a>
      </Header>
      <main className="wrap proof" tabIndex={-1}>
        <Check />
      </main>
      <footer className="wrap proof-footer">
        <a href={'https://github.com/swonyu/sla-review/blob/main/' + code} rel="noreferrer">
          {method[mode]}
        </a>
        <a
          href="https://github.com/swonyu/sla-review/blob/main/src/server/database.ts#L34-L64"
          rel="noreferrer"
        >
          {t('Original SQL rules', 'قواعد الحساب في SQL')}
        </a>
        <a href="./assets/notices.txt">{t('Third-party notices', 'تراخيص المكوّنات')}</a>
      </footer>
    </>
  );
}

function CheckRoute() {
  const [mode, setMode] = useState(fromHash);
  useEffect(() => {
    const readMode = () => setMode(fromHash());
    window.addEventListener('hashchange', readMode);
    return () => window.removeEventListener('hashchange', readMode);
  }, []);
  return (
    <LocalizedApp titles={checks[mode].title}>
      {(toggle) => <VerifyPage toggleLanguage={toggle} mode={mode} />}
    </LocalizedApp>
  );
}
createRoot(document.getElementById('root')!).render(<CheckRoute />);
