import { useRef, useState, type FormEvent } from 'react';
import {
  Check,
  CheckCircle2,
  CircleAlert,
  Flag,
  History,
  PencilLine,
  RefreshCw,
} from 'lucide-react';
import type { Decision, Report, Review } from '../shared/contract';
import { isReadOnly } from './storage';
import { browserOnly, loadReport, saveReview } from './api';
import { useCopy } from './locale';
import { Panel } from './Panel';

export interface Draft {
  note: string;
  decision?: Decision;
  expectedRevision: number;
}

interface Props {
  report: Report;
  update: (report: Report) => void;
  close: () => void;
  draft?: Draft;
  setDraft: (draft?: Draft) => void;
}

export function ReviewPanel({ report, update, close, draft, setDraft }: Props) {
  const { t, month } = useCopy();
  const { summary, reviews } = report;
  const { period, revision } = summary;
  const input = draft ?? { note: '', expectedRevision: revision };
  const [showHistory, setShowHistory] = useState(false);
  const composing = !revision || (Boolean(draft) && !showHistory);
  const [stage, setStage] = useState<
    'idle' | 'saving' | 'saved' | 'refreshing' | 'refreshed' | 'stale' | 'unknown' | 'offline'
  >('idle');
  const [checked, setChecked] = useState(false);
  const firstOption = useRef<HTMLInputElement>(null);
  const note = useRef<HTMLTextAreaElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const count = Array.from(input.note.trim()).length;
  const unsupported = /(?![\t\n\r])\p{Cc}|\p{Cs}/u.test(input.note);
  const invalid = unsupported || count < 3 || count > 500;
  const busy = stage === 'saving' || stage === 'refreshing';
  const stale = stage === 'stale' || input.expectedRevision !== revision;
  const needsRefresh =
    stale || stage === 'unknown' || stage === 'offline' || stage === 'refreshing';

  function focusTop() {
    content.current?.focus();
    content.current?.scrollTo(0, 0);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isReadOnly() || busy || needsRefresh) return;
    setChecked(true);
    if (!input.decision) return firstOption.current?.focus();
    if (invalid) return note.current?.focus();
    setStage('saving');
    try {
      const review = await saveReview({
        period,
        expectedRevision: input.expectedRevision,
        decision: input.decision,
        note: input.note.trim(),
      });
      update({
        ...report,
        summary: { ...summary, revision: review.revision },
        reviews: [review, ...reviews].slice(0, 20),
      });
      setDraft();
      setChecked(false);
      setStage('saved');
    } catch (error) {
      setStage((error as { status?: number })?.status === 409 ? 'stale' : 'unknown');
    }
    focusTop();
  }

  // Preserve the note, but require an explicit new choice against the latest review.
  async function refresh() {
    setStage('refreshing');
    try {
      const latest = await loadReport(period);
      update(latest.report);
      if (isReadOnly()) {
        setStage('offline');
        return focusTop();
      }
      setDraft({ note: input.note, expectedRevision: latest.report.summary.revision });
      setChecked(false);
      setStage('refreshed');
    } catch {
      setStage('offline');
    }
    focusTop();
  }

  return (
    <Panel
      title={
        composing ? t('Review the result', 'مراجعة النتيجة') : t('Review history', 'سجل المراجعات')
      }
      subtitle={month(period)}
      close={close}
      busy={busy}
    >
      {isReadOnly() ? (
        <div className="panel-content">
          <p role="alert" className="attention">
            {t(
              'Browser storage is unavailable. Copy your note before closing. Reload the page to try again.',
              'تعذّر التخزين في المتصفح. انسخ ملاحظتك قبل الإغلاق، ثم أعد تحميل الصفحة للمحاولة مرة أخرى.',
            )}
          </p>
          <label htmlFor="note">{t('Review note', 'ملاحظة المراجعة')}</label>
          <textarea
            dir="auto"
            id="note"
            readOnly
            value={input.note}
            rows={5}
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : (
        <div className="panel-content" tabIndex={-1} ref={content}>
          <div role="status">
            {stage === 'saved' && (
              <p className="notice success">
                <CheckCircle2 />
                {browserOnly
                  ? t('Review saved in this browser', 'حُفظت المراجعة في هذا المتصفح')
                  : t('Review saved', 'حُفظت المراجعة')}
              </p>
            )}
            {stage === 'refreshed' && (
              <p className="notice success">
                {t(
                  'Latest report loaded. Check the history and choose a decision again.',
                  'حُمّل آخر تقرير. راجع السجل واختر القرار مجددًا.',
                )}
              </p>
            )}
          </div>
          {needsRefresh && (
            <div className="attention" role="alert">
              <CircleAlert />
              <p>
                {stage === 'offline'
                  ? t(
                      'Couldn’t load the latest review. Your draft is still here.',
                      'تعذّر تحميل آخر مراجعة. مسودتك ما زالت هنا.',
                    )
                  : stale
                    ? t(
                        'A newer review exists. Load it before saving your draft.',
                        'توجد مراجعة أحدث. حمّلها قبل حفظ مسودتك.',
                      )
                    : t(
                        'Couldn’t confirm the save. Check the latest review before trying again.',
                        'تعذّر تأكيد الحفظ. تحقّق من آخر مراجعة قبل إعادة المحاولة.',
                      )}
              </p>
              <button
                id="refresh-review"
                type="button"
                className="secondary"
                onClick={refresh}
                disabled={busy}
              >
                <RefreshCw />
                {t('Load latest review', 'تحميل آخر مراجعة')}
              </button>
            </div>
          )}
          <div className="review-result">
            <span>
              {t('Reported', 'حسب التقرير')} <bdi dir="ltr">{summary.reportedPct?.toFixed(1)}%</bdi>
            </span>
            <span>
              {t('Per SLA', 'حسب الاتفاقية')}{' '}
              <bdi dir="ltr">{summary.adjustedPct?.toFixed(1)}%</bdi>
            </span>
          </div>
          {composing && revision > 0 && <HistoryItem review={reviews[0]} />}
          {composing ? (
            <form noValidate onSubmit={submit}>
              <fieldset
                disabled={busy}
                aria-describedby={checked && !input.decision ? 'choice-error' : undefined}
              >
                <legend>{t('Decision', 'القرار')}</legend>
                {(['acknowledged', 'flagged'] as const).map((choice, i) => (
                  <label className="choice" key={choice}>
                    <input
                      ref={!i ? firstOption : undefined}
                      type="radio"
                      name="decision"
                      required
                      value={choice}
                      checked={input.decision === choice}
                      onChange={() => setDraft({ ...input, decision: choice })}
                    />
                    {!i
                      ? t('Acknowledge the result', 'تأكيد الاطّلاع على النتيجة')
                      : t('Flag for follow-up', 'طلب متابعة')}
                  </label>
                ))}
                {checked && !input.decision && (
                  <p role="alert" className="error" id="choice-error">
                    {t('Choose a decision.', 'اختر قرارًا.')}
                  </p>
                )}
              </fieldset>
              <div className="note-label">
                <label htmlFor="note">{t('Review note', 'ملاحظة المراجعة')}</label>
                <span id="length" dir="ltr">
                  {count} / 500
                </span>
              </div>
              <textarea
                ref={note}
                id="note"
                required
                dir="auto"
                rows={4}
                disabled={busy}
                value={input.note}
                onChange={(event) => setDraft({ ...input, note: event.target.value })}
                aria-invalid={checked && invalid}
                aria-describedby={'length help' + (checked && invalid ? ' note-error' : '')}
                placeholder={t(
                  'Explain your decision in 3 to 500 characters',
                  'اشرح سبب القرار في 3 إلى 500 حرف',
                )}
              />
              {checked && invalid && (
                <p role="alert" className="error" id="note-error">
                  {unsupported
                    ? t(
                        'Remove control characters or retype the note.',
                        'احذف محارف التحكّم أو أعد كتابة الملاحظة.',
                      )
                    : t(
                        'Enter 3 to 500 characters, excluding spaces at either end.',
                        'اكتب من 3 إلى 500 حرف دون احتساب المسافات في البداية والنهاية.',
                      )}
                </p>
              )}
              <p className="help" id="help">
                {browserOnly
                  ? t(
                      'Reviews stay in this browser. Don’t enter personal details.',
                      'تُحفظ المراجعات في هذا المتصفح فقط. تجنّب إدخال معلومات شخصية.',
                    )
                  : t(
                      'This adds a local history entry. Tickets and rates stay unchanged.',
                      'يُضاف القرار إلى السجل المحلي دون تغيير التذاكر أو النسب.',
                    )}
              </p>
              <button type="submit" className="primary" disabled={busy || needsRefresh}>
                <Check />
                {stage === 'saving' ? t('Saving…', 'جارٍ الحفظ…') : t('Save review', 'حفظ المراجعة')}
              </button>
              {revision > 0 && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setShowHistory(true);
                    focusTop();
                  }}
                >
                  <History />
                  {t('View history', 'عرض السجل')}
                </button>
              )}
            </form>
          ) : (
            <>
              <button
                className="primary wide"
                type="button"
                onClick={() => {
                  setShowHistory(false);
                  if (!draft) {
                    setDraft({ note: '', expectedRevision: revision });
                    setStage('idle');
                  }
                  focusTop();
                }}
              >
                <PencilLine />
                {draft ? t('Resume review', 'إكمال المراجعة') : t('Add review', 'إضافة مراجعة')}
              </button>
              <div className="history-head">
                <History />
                {t('Latest reviews', 'آخر المراجعات')}
                <bdi dir="ltr">
                  {reviews.length} / {revision}
                </bdi>
              </div>
              {reviews.map((review) => (
                <HistoryItem key={review.revision} review={review} />
              ))}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}

function HistoryItem({ review }: { review: Review }) {
  const { t, dateWithYear, time, decision } = useCopy();
  return (
    <article className="history-item">
      <h3 className={review.decision}>
        {review.decision === 'flagged' ? <Flag /> : <CheckCircle2 />}
        {decision(review.decision)}
        <span>
          {t('Revision', 'المراجعة')} {review.revision}
        </span>
      </h3>
      <p dir="auto">{review.note}</p>
      <time dateTime={review.createdAt}>
        {dateWithYear(review.createdAt)} · {time(review.createdAt)} {t('Riyadh', 'بتوقيت الرياض')}
      </time>
    </article>
  );
}
