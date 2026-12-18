import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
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
import { isFollowUp } from '../shared/followUp';
import { isReadOnly } from './storage';
import { browserOnly, loadReport, saveReview } from './api';
import { useCopy } from './locale';
import { Panel } from './Panel';
import { FollowUpDetails, FollowUpFields, type AssignmentDraft } from './FollowUp';
import './followUp.css';

type Choice = Decision | 'assign' | 'revise' | 'complete';
type Problem = 'stale' | 'offline' | 'unknown' | 'rejected';

export interface Draft {
  note: string;
  decision?: Choice;
  assignment?: AssignmentDraft;
  // Keep saved details separate from edits. Completion always uses the saved task.
  inherited?: AssignmentDraft;
  problem?: Problem;
  expectedRevision: number;
}

interface Props {
  report: Report;
  onSave: (report: Report) => void;
  onRefresh: (view: Awaited<ReturnType<typeof loadReport>>) => void;
  close: () => void;
  draft?: Draft;
  setDraft: (draft?: Draft) => void;
}

export function ReviewPanel({ report, onSave, onRefresh, close, draft, setDraft }: Props) {
  const { t, month } = useCopy();
  const { summary, reviews } = report;
  const { period, revision } = summary;
  const input = draft ?? { note: '', expectedRevision: revision };
  const latest = reviews[0];
  const open = latest?.decision === 'flagged' ? latest.followUp : undefined;
  const choices: [Choice, string][] = open
    ? [
        ['revise', t('Revise assignment', 'تعديل التكليف')],
        ['complete', t('Mark follow-up complete', 'تسجيل اكتمال المتابعة')],
      ]
    : [
        ['acknowledged', t('Acknowledge the result', 'تأكيد الاطّلاع على النتيجة')],
        ['flagged', t('Flag for follow-up without a team', 'طلب متابعة دون تحديد فريق')],
        ['assign', t('Assign to a team', 'تكليف فريق بالمتابعة')],
      ];
  const assigning = input.decision === 'assign' || input.decision === 'revise';
  const completing = input.decision === 'complete';
  const draftDetails = completing ? input.inherited : (input.assignment ?? input.inherited);
  const assignment = draftDetails ?? open ?? { team: '', task: '', dueOn: '' };
  const [showHistory, setShowHistory] = useState(false);
  const composing = !revision || (Boolean(draft) && !showHistory);
  const [stage, setStage] = useState<
    'idle' | 'saving' | 'saved' | 'refreshing' | 'refreshed' | Problem
  >(input.problem ?? 'idle');
  const [attempts, setAttempts] = useState(0);
  const checked = attempts > 0;
  const content = useRef<HTMLDivElement>(null);
  const count = Array.from(input.note.trim()).length;
  const unsupported = /(?![\t\n\r])\p{Cc}|\p{Cs}/u.test(input.note);
  const invalid = unsupported || count < 3 || count > 500;
  const busy = stage === 'saving' || stage === 'refreshing';
  const stale = stage === 'stale' || input.expectedRevision !== revision;
  const needsRefresh =
    stale ||
    stage === 'unknown' ||
    stage === 'rejected' ||
    stage === 'offline' ||
    stage === 'refreshing';

  // Focus after the field descriptions and error text have been rendered.
  useLayoutEffect(() => {
    if (!attempts) return;
    const field = content.current?.querySelector<HTMLElement>('form [aria-invalid="true"]');
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  }, [attempts]);

  // A translated title can change height between the editor and history.
  // Scroll after that layout change so status messages stay in view.
  const focusTop = useRef(false);
  useLayoutEffect(() => {
    if (!focusTop.current) return;
    focusTop.current = false;
    content.current?.focus({ preventScroll: true });
    content.current?.scrollTo(0, 0);
    content.current?.scrollIntoView({ block: 'start' });
  }, [stage, composing]);

  function retainDraft(problem: Problem) {
    setDraft({ ...input, problem });
    setStage(problem);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isReadOnly() || busy || needsRefresh) return;
    const followUp = completing
      ? 'complete'
      : assigning && isFollowUp(assignment)
        ? assignment
        : undefined;
    if (!input.decision || invalid || (assigning && !followUp)) {
      setAttempts((value) => value + 1);
      return;
    }
    setStage('saving');
    try {
      const review = await saveReview(
        {
          period,
          expectedRevision: input.expectedRevision,
          decision: input.decision === 'acknowledged' || completing ? 'acknowledged' : 'flagged',
          note: input.note.trim(),
          ...(followUp && { followUp }),
        },
        latest,
      );
      onSave({
        ...report,
        summary: { ...summary, revision: review.revision },
        reviews: [review, ...reviews].slice(0, 20),
      });
      setDraft();
      setAttempts(0);
      setStage('saved');
    } catch (error) {
      const status = (error as { status?: number })?.status;
      retainDraft(status === 409 ? 'stale' : status === 422 ? 'rejected' : 'unknown');
    }
    focusTop.current = true;
  }

  // Keep draft text and assignment details, but require a new choice after a conflict.
  async function refresh() {
    setStage('refreshing');
    try {
      const latest = await loadReport(period);
      if (latest.report.summary.revision < revision) throw new Error('Older review history');
      onRefresh(latest);
      if (isReadOnly()) {
        setStage('offline');
        return;
      }
      setDraft({
        note: input.note,
        assignment: input.assignment,
        expectedRevision: latest.report.summary.revision,
      });
      setAttempts(0);
      setStage('refreshed');
    } catch {
      retainDraft('offline');
    }
    focusTop.current = true;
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
        <div className="panel-content review-content">
          <p role="alert" className="attention">
            {t(
              'Browser storage is unavailable. Copy your note and any assignment details before closing. Reload the page to try again.',
              'تعذّر التخزين في المتصفح. انسخ ملاحظتك وأي تفاصيل للتكليف قبل الإغلاق، ثم أعد تحميل الصفحة للمحاولة مرة أخرى.',
            )}
          </p>
          {draftDetails && <FollowUpDetails value={draftDetails} />}
          <label htmlFor="note">
            {completing ? t('Outcome', 'نتيجة المتابعة') : t('Review note', 'ملاحظة المراجعة')}
          </label>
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
        <div
          className="panel-content review-content"
          tabIndex={0}
          role="region"
          aria-labelledby="panel-title"
          ref={content}
        >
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
                  : stage === 'rejected'
                    ? t(
                        'This decision is no longer available. Load the latest review and choose again.',
                        'لم يعد هذا القرار متاحًا. حمّل آخر مراجعة واختر مجددًا.',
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
          {composing && revision > 0 && <HistoryItem review={latest} current />}
          {composing ? (
            <form noValidate onSubmit={submit}>
              <fieldset
                disabled={busy}
                aria-describedby={checked && !input.decision ? 'choice-error' : undefined}
              >
                <legend>{t('Decision', 'القرار')}</legend>
                {choices.map(([choice, label]) => (
                  <label className="choice" key={choice}>
                    <input
                      aria-invalid={checked && !input.decision}
                      type="radio"
                      name="decision"
                      required
                      value={choice}
                      checked={input.decision === choice}
                      onChange={() => {
                        setAttempts(0);
                        setStage((value) => (value === 'refreshed' ? 'idle' : value));
                        setDraft({ ...input, decision: choice, inherited: open ?? undefined });
                      }}
                    />
                    {label}
                  </label>
                ))}
                {checked && !input.decision && (
                  <p role="alert" className="error" id="choice-error">
                    {t('Choose a decision.', 'اختر قرارًا.')}
                  </p>
                )}
              </fieldset>
              {assigning && (
                <FollowUpFields
                  value={assignment}
                  onChange={(value) => setDraft({ ...input, assignment: value })}
                  checked={checked}
                  busy={busy}
                />
              )}
              <div className="note-label">
                <label htmlFor="note">
                  {completing
                    ? t('Outcome', 'نتيجة المتابعة')
                    : t('Review note', 'ملاحظة المراجعة')}
                </label>
                <span id="length" dir="ltr">
                  {count} / 500
                </span>
              </div>
              <textarea
                id="note"
                required
                dir="auto"
                rows={assigning ? 3 : 4}
                disabled={busy}
                value={input.note}
                onChange={(event) => setDraft({ ...input, note: event.target.value })}
                aria-invalid={checked && invalid}
                aria-describedby={'length help' + (checked && invalid ? ' note-error' : '')}
                placeholder={
                  completing
                    ? t(
                        'What did the team find? Use 3 to 500 characters.',
                        'ما الذي توصّل إليه الفريق؟ اكتب من 3 إلى 500 حرف.',
                      )
                    : t(
                        'Explain your decision in 3 to 500 characters',
                        'اشرح سبب القرار في 3 إلى 500 حرف',
                      )
                }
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
                  ? t('Reviews stay in this browser.', 'تُحفظ المراجعات في هذا المتصفح فقط.')
                  : t('Reviews stay on this device.', 'تُحفظ المراجعات على هذا الجهاز فقط.')}{' '}
                {assigning || completing
                  ? t(
                      'Use fictional details only. No one is notified.',
                      'استخدم بيانات وهمية فقط. لن تُرسل أي إشعارات.',
                    )
                  : t(
                      'Use fictional details only. Tickets and rates stay unchanged.',
                      'استخدم بيانات وهمية فقط. لن تتغيّر التذاكر أو النسب.',
                    )}
              </p>
              <button type="submit" className="primary" disabled={busy || needsRefresh}>
                <Check />
                {stage === 'saving'
                  ? t('Saving…', 'جارٍ الحفظ…')
                  : completing
                    ? t('Complete follow-up', 'إتمام المتابعة')
                    : assigning
                      ? t('Save assignment', 'حفظ التكليف')
                      : t('Save review', 'حفظ المراجعة')}
              </button>
              {revision > 0 && (
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={() => {
                    setShowHistory(true);
                    focusTop.current = true;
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
                id="add-review"
                className="primary wide"
                type="button"
                onClick={() => {
                  setShowHistory(false);
                  if (!draft) {
                    setDraft({ note: '', expectedRevision: revision });
                    setStage('idle');
                  }
                  focusTop.current = true;
                }}
              >
                <PencilLine />
                {draft
                  ? t('Resume review', 'إكمال المراجعة')
                  : open
                    ? t('Update follow-up', 'تحديث المتابعة')
                    : t('Add review', 'إضافة مراجعة')}
              </button>
              <div className="history-head">
                <History />
                {t('Latest reviews', 'آخر المراجعات')}
                <bdi dir="ltr">
                  {reviews.length} / {revision}
                </bdi>
              </div>
              {reviews.map((review, index) => (
                <HistoryItem key={review.revision} review={review} current={index === 0} />
              ))}
            </>
          )}
        </div>
      )}
    </Panel>
  );
}

function HistoryItem({ review, current }: { review: Review; current: boolean }) {
  const { t, dateWithYear, time, decision } = useCopy();
  const completed = review.followUp && review.decision === 'acknowledged';
  const title = completed
    ? t('Follow-up completed', 'اكتملت المتابعة')
    : review.followUp
      ? current
        ? t('Open follow-up', 'متابعة مفتوحة')
        : t('Follow-up assigned', 'أُسندت المتابعة إلى فريق')
      : review.decision === 'flagged'
        ? t('Flagged without a team', 'طلب متابعة دون تحديد فريق')
        : decision(review.decision);
  return (
    <article className="history-item">
      <h3 className={review.decision}>
        {review.decision === 'flagged' ? <Flag /> : <CheckCircle2 />}
        {title}
        <span>
          {t('Revision', 'المراجعة')} {review.revision}
        </span>
      </h3>
      {review.followUp && <FollowUpDetails value={review.followUp} />}
      {completed && <strong>{t('Outcome', 'نتيجة المتابعة')}</strong>}
      <p dir="auto">{review.note}</p>
      <time dateTime={review.createdAt}>
        {dateWithYear(review.createdAt)} · {time(review.createdAt)} {t('Riyadh', 'بتوقيت الرياض')}
      </time>
    </article>
  );
}
