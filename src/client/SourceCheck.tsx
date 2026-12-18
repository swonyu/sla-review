import { useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react';
import { Download, FileJson, FileMinus2, RotateCcw } from 'lucide-react';
import raw from '../../examples/july.json';
import complete from '../../examples/july-report.json';
import shorter from '../../examples/july-missing-midnight.json';
import { MAX_BYTES } from '../../scripts/audit.mjs';
import { inspectBytes, ComparisonError } from '../../scripts/compare.mjs';
import { Mismatch, type Failure } from './EvidenceIssue';
import { downloadJson } from './evidence';
import { SourceResult } from './SourceResult';
import { useCopy } from './locale';
import './sourceCheck.css';

type Side = 'source' | 'evidence';
type Input =
  | { state: 'reading' }
  | { state: 'error'; code: 'size' | 'read' }
  | { state: 'ready'; bytes: Uint8Array };
type Pair = Partial<Record<Side, Input>>;
type Result = { value: ReturnType<typeof inspectBytes> } | { side: Side; error: Failure };

const encoded = (value: unknown) => new TextEncoder().encode(JSON.stringify(value));

function compare(pair: Pair | null, omitted: boolean): Result | null {
  if (!pair) {
    return { value: inspectBytes(encoded(raw), encoded(omitted ? shorter : complete)) };
  }
  for (const side of ['source', 'evidence'] as const) {
    const file = pair[side];
    if (file?.state === 'error') return { side, error: { code: file.code } };
  }
  if (pair.source?.state !== 'ready' || pair.evidence?.state !== 'ready') return null;
  try {
    return { value: inspectBytes(pair.source.bytes, pair.evidence.bytes) };
  } catch (error) {
    if (!(error instanceof ComparisonError)) throw error;
    return { side: error.side, error };
  }
}

function PickFile({
  side,
  input,
  choose,
  buttonRef,
}: {
  buttonRef?: Ref<HTMLButtonElement>;
  side: Side;
  input?: Input;
  choose: (file: File) => void;
}) {
  const { t } = useCopy();
  const field = useRef<HTMLInputElement>(null);
  const source = side === 'source';
  return (
    <div>
      <input
        ref={field}
        id={side + '-file'}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) choose(file);
        }}
      />
      <button
        type="button"
        className="secondary"
        ref={buttonRef}
        aria-describedby={side + '-status'}
        onClick={() => field.current?.click()}
      >
        <FileJson />
        {source ? t('Choose source', 'اختر السجل الأصلي') : t('Choose export', 'اختر الملف المصدّر')}
      </button>
      <p className="muted" id={side + '-status'} role="status">
        {input?.state === 'reading'
          ? t('Reading…', 'جارٍ القراءة…')
          : input?.state === 'error'
            ? t('Select another copy', 'اختر نسخة أخرى')
            : input?.state === 'ready'
              ? t('File selected', 'اختير الملف')
              : source
                ? t('Original ticket array', 'مصفوفة التذاكر الأصلية')
                : t('SLA Review evidence file', 'ملف الأدلة من التطبيق')}
      </p>
    </div>
  );
}

export function SourceCheck() {
  const { t } = useCopy();
  const [pair, setPair] = useState<Pair | null>(null);
  const [omitted, setOmitted] = useState(false);
  const reads = useRef({ source: 0, evidence: 0 });
  const result = useMemo(() => compare(pair, omitted), [pair, omitted]);
  const region = useRef<HTMLDivElement>(null);
  const focusOrigin = useRef<Element | null>(null);
  const switchButton = useRef<HTMLButtonElement>(null);
  const moveToFiles = useRef(false);
  const firstPicker = useRef<HTMLButtonElement>(null);
  const sample = pair === null;

  useLayoutEffect(() => {
    if (moveToFiles.current) {
      moveToFiles.current = false;
      firstPicker.current?.focus();
    }
    if (focusOrigin.current && result && region.current) {
      // A read can finish after the user has already moved to another control.
      const origin = focusOrigin.current;
      focusOrigin.current = null;
      if (document.activeElement !== origin) return;
      region.current.focus({ preventScroll: true });
      region.current.scrollIntoView({
        block: region.current.offsetHeight > innerHeight ? 'start' : 'nearest',
      });
    }
  }, [pair, result]);

  function reset(useSample: boolean) {
    reads.current.source++;
    reads.current.evidence++;
    setPair(useSample ? null : {});
    setOmitted(false);
    focusOrigin.current = null;
    moveToFiles.current = !useSample;
    if (useSample) switchButton.current?.focus();
  }

  async function choose(side: Side, file: File) {
    const id = ++reads.current[side];
    const origin = document.activeElement;
    function commit(input: Input) {
      if (id !== reads.current[side]) return;
      focusOrigin.current = input.state === 'reading' ? null : origin;
      setPair((previous) => ({ ...previous, [side]: input }));
    }
    if (file.size > MAX_BYTES) return commit({ state: 'error', code: 'size' });
    commit({ state: 'reading' });
    try {
      commit({ state: 'ready', bytes: new Uint8Array(await file.arrayBuffer()) });
    } catch {
      commit({ state: 'error', code: 'read' });
    }
  }

  return (
    <>
      <div className="proof-heading">
        <div>
          <h1>
            {t('Compare source', 'طابق التقرير')} <em>{t('and export', 'مع السجل الأصلي')}</em>
          </h1>
          <p className="muted">
            {t(
              'A report can add up even when it leaves out a ticket.',
              'قد تكون حسابات التقرير صحيحة رغم غياب تذكرة منه.',
            )}
          </p>
        </div>
        <button
          ref={switchButton}
          type="button"
          className="secondary"
          id={sample ? 'choose-pair' : 'sample-pair'}
          onClick={() => reset(!sample)}
        >
          {sample ? <FileJson /> : <RotateCcw />}
          {sample ? t('Choose files', 'اختر ملفين') : t('Use July example', 'اعرض مثال يوليو')}
        </button>
      </div>
      <section className="proof-sheet" aria-labelledby="pair-title">
        <div className="proof-source">
          <h2 id="pair-title">
            {sample ? t('July example', 'مثال يوليو') : t('Local files', 'ملفان من جهازك')}
          </h2>
          {sample ? (
            <button
              id="omit-midnight"
              type="button"
              className="primary"
              onClick={() => {
                focusOrigin.current = document.activeElement;
                setOmitted(!omitted);
              }}
            >
              {omitted ? <RotateCcw /> : <FileMinus2 />}
              {omitted
                ? t('Restore ticket', 'أعِد التذكرة')
                : t('Omit midnight ticket', 'استبعد تذكرة منتصف الليل')}
            </button>
          ) : (
            <button
              type="button"
              className="view-month"
              id="clear-pair"
              onClick={() => reset(false)}
            >
              {t('Clear files', 'أزل الملفين')}
            </button>
          )}
        </div>
        {pair && (
          <div className="pair-pickers">
            <div className="pair-files">
              {(['source', 'evidence'] as const).map((side) => (
                <PickFile
                  key={side}
                  buttonRef={side === 'source' ? firstPicker : undefined}
                  side={side}
                  input={pair[side]}
                  choose={(file) => void choose(side, file)}
                />
              ))}
            </div>
            <p>
              {t(
                'Sample JSON only · 1 MB per file · Stays on this device',
                'ملفات JSON تجريبية فقط · حتى ١ ميغابايت لكل ملف · لا يغادر الملفان جهازك',
              )}
            </p>
          </div>
        )}
        <div
          ref={region}
          id="source-result"
          role="region"
          aria-label={t('Comparison result', 'نتيجة المطابقة')}
          tabIndex={-1}
          data-status={result && 'value' in result ? result.value.comparison.status : undefined}
          data-problem={result && 'error' in result ? result.error.code : undefined}
        >
          {!result ? (
            <p className="muted">
              {t(
                'Select both files to compare tickets by ID.',
                'اختر الملفين لمطابقة التذاكر حسب أرقامها.',
              )}
            </p>
          ) : 'value' in result ? (
            <SourceResult {...result.value} />
          ) : (
            <Mismatch
              error={result.error}
              heading={
                result.side === 'source'
                  ? t('Check the source file', 'تحقّق من السجل الأصلي')
                  : t('Check the export', 'تحقّق من الملف المصدّر')
              }
            />
          )}
        </div>
        {sample && (
          <div className="midnight">
            <h2>{t('One ticket, two calendar dates', 'تذكرة واحدة وتاريخان مختلفان')}</h2>
            <p>
              {t('Ticket ', 'أُغلقت التذكرة ')}
              <bdi dir="ltr">T-2607-001</bdi>
              {t(
                ' closed at 21:00 UTC on 30 June. In Riyadh that was midnight on 1 July. Grouping by UTC would leave this on-time ticket out of July.',
                ' في ٣٠ يونيو الساعة ٢١:٠٠ بالتوقيت العالمي، أي عند منتصف ليل الأول من يوليو بتوقيت الرياض. لو اعتُمد التوقيت العالمي لغابت التذكرة عن تقرير يوليو رغم إغلاقها ضمن المهلة.',
              )}
            </p>
            <div className="sample-files">
              <button id="save-source" type="button" onClick={() => downloadJson('july.json', raw)}>
                <Download /> {t('Download July source', 'نزّل سجل يوليو الأصلي')}
              </button>
              <button
                id="save-export"
                type="button"
                onClick={() =>
                  omitted
                    ? downloadJson('july-missing-midnight.json', shorter)
                    : downloadJson('july-report.json', complete)
                }
              >
                <Download />{' '}
                {omitted
                  ? t('Download export with missing ticket', 'نزّل الملف الناقص')
                  : t('Download complete export', 'نزّل الملف المصدّر كاملًا')}
              </button>
            </div>
          </div>
        )}
      </section>
      <aside className="proof-limit">
        <h2>{t('What this checks', 'نطاق التحقّق')}</h2>
        <p>
          {t(
            'The checker validates both files and compares tickets by ID, regardless of order. It cannot prove the source itself is complete or authentic.',
            'يُفحص الملفان وتُطابق التذاكر حسب أرقامها بصرف النظر عن ترتيبها. لا يثبت التطابق اكتمال السجل الأصلي أو صحة مصدره.',
          )}
        </p>
        <p>
          {t(
            'No uploads or saved copies. Clear the files or switch checks to discard the selection.',
            'لا تُرفع الملفات ولا تُحفظ نسخ منها. أزل الملفين أو انتقل إلى فحص آخر لإنهاء المطابقة.',
          )}
        </p>
      </aside>
    </>
  );
}
