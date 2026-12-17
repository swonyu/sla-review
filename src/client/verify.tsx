import { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft,
  ArrowRight,
  CircleCheck,
  CircleAlert,
  FileJson,
  RotateCcw,
  Timer,
} from 'lucide-react';
import { Header, LocalizedApp } from './Site';
import { useCopy } from './locale';
import {
  EvidenceError,
  MAX_BYTES,
  verify,
  verifyBytes,
  type VerifiedSummary,
  type EvidenceCode,
} from '../../scripts/audit.mjs';
import july from '../../examples/july-report.json';
import './verify.css';

type Failure = Pick<EvidenceError, 'ticketId' | 'expectedOutcome' | 'reportedOutcome'> & {
  code: EvidenceCode | 'read';
};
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

function VerifyPage({ toggleLanguage }: { toggleLanguage: () => void }) {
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
      <Header toggleLanguage={toggleLanguage}>
        <a
          className="language proof-link"
          href="./"
          aria-label={t('Back to report', 'العودة إلى التقرير')}
        >
          <ArrowLeft className="direction" />
          <span>{t('Back to report', 'العودة إلى التقرير')}</span>
        </a>
      </Header>
      <main className="wrap proof">
        <div className="proof-heading">
          <div>
            <h1>{t('Verify an export', 'التحقّق من ملف التقرير')}</h1>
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
              className="primary"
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
          </div>
          {state.kind === 'sample' && (
            <Boundary changed={state.changed} toggle={() => showExample(!state.changed)} />
          )}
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
      </main>
      <footer className="wrap proof-footer">
        <a href="https://github.com/swonyu/sla-review/blob/main/scripts/audit.mjs" rel="noreferrer">
          {t('Verification code', 'كود التحقّق')}
        </a>
        <a
          href="https://github.com/swonyu/sla-review/blob/main/src/server/database.ts#L34-L62"
          rel="noreferrer"
        >
          {t('Original SQL rules', 'قواعد الحساب في SQL')}
        </a>
        <a href="./assets/notices.txt">{t('Third-party notices', 'تراخيص المكوّنات')}</a>
      </footer>
    </>
  );
}

function Rate({ count, base, percent }: { count: number; base: number; percent: number }) {
  const exact = count * 1000 === Math.round(percent * 10) * base;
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

function Mismatch({ error }: { error: Failure }) {
  const { t, outcomes } = useCopy();
  const descriptions: Record<Failure['code'], string> = {
    size: t('Choose a file no larger than 1 MB.', 'اختر ملفًا لا يتجاوز حجمه ميغابايت واحدًا.'),
    json: t(
      'Use UTF-8 JSON with unique fields, whole-minute limits and rates to one decimal place.',
      'استخدم ملف JSON بترميز UTF-8 دون تكرار الحقول. اكتب المهلة بالدقائق الصحيحة والنسب بمنزلة عشرية واحدة.',
    ),
    read: t(
      'Couldn’t read the file. Choose a readable copy.',
      'تعذّرت قراءة الملف. اختر نسخة يمكن قراءتها.',
    ),
    format: t(
      'Choose an unmodified SLA Review export with no extra fields.',
      'اختر ملفًا مصدّرًا من التطبيق من دون إضافة حقول.',
    ),
    summary: t(
      'Check the summary fields, totals and target decision.',
      'تحقّق من حقول الملخص والإجماليات ونتيجة المستهدف.',
    ),
    rule: t(
      'Check the rule fields and eligibility policy.',
      'تحقّق من حقول القاعدة وشروط احتساب التذاكر.',
    ),
    period: t(
      'Check the reporting month, ticket IDs and closing dates in Riyadh.',
      'تحقّق من شهر التقرير وأرقام التذاكر وتواريخ الإغلاق بتوقيت الرياض.',
    ),
    count: t(
      'The file must include 1 to 1,000 tickets.',
      'يجب أن يضم الملف من تذكرة واحدة إلى ١٠٠٠ تذكرة.',
    ),
    ticket: t(
      'A ticket has unexpected or missing fields, an invalid ID or an invalid cancellation flag.',
      'تحقّق من حقول التذكرة ورقمها وحالة الإلغاء.',
    ),
    duplicate: t('The same ticket ID appears more than once.', 'تكرّر رقم إحدى التذاكر.'),
    time: t(
      'Check the UTC timestamps and their order.',
      'تحقّق من التوقيت العالمي لفتح التذكرة وإغلاقها وترتيب الوقتين.',
    ),
    limit: t(
      'The limit must be a whole number of minutes from 1 to 1,440.',
      'يجب أن تكون المهلة عددًا صحيحًا بين دقيقة و١٤٤٠ دقيقة.',
    ),
    outcome: t(
      'The recorded outcome disagrees with the ticket.',
      'النتيجة المسجّلة لا تتطابق مع بيانات التذكرة.',
    ),
  };
  return (
    <div className="proof-verdict issue" data-problem={error.code}>
      <CircleAlert aria-hidden="true" />
      <div>
        <h2>
          {t('Check failed', 'لم يجتز الملف الفحص')}
          {error.ticketId && (
            <>
              {' '}
              · <bdi dir="ltr">{error.ticketId}</bdi>
            </>
          )}
        </h2>
        <p>{descriptions[error.code]}</p>
        {error.reportedOutcome && error.expectedOutcome && (
          <dl className="proof-pair">
            <div>
              <dt>{t('Recorded', 'المسجّل')}</dt>
              <dd>{outcomes[error.reportedOutcome]}</dd>
            </div>
            <div>
              <dt>{t('Recalculated', 'بعد إعادة الحساب')}</dt>
              <dd>{outcomes[error.expectedOutcome]}</dd>
            </div>
          </dl>
        )}
      </div>
    </div>
  );
}

function Boundary({ changed, toggle }: { changed: boolean; toggle: () => void }) {
  const { t } = useCopy();
  return (
    <div className="proof-experiment">
      <div>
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
      <button type="button" id="sample-change" className="secondary" onClick={toggle}>
        {changed ? <RotateCcw /> : <Timer />}
        {changed
          ? t('Restore original', 'استعد المثال الأصلي')
          : t('Subtract 1 ms', 'اطرح ملّي ثانية واحدة')}
      </button>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(
  <LocalizedApp
    titles={{
      en: 'Verify an export · SLA Review',
      ar: 'التحقّق من ملف التقرير · مراجعة مستوى الخدمة',
    }}
  >
    {(toggle) => <VerifyPage toggleLanguage={toggle} />}
  </LocalizedApp>,
);
