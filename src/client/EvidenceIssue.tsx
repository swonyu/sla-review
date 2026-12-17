import { CircleAlert } from 'lucide-react';
import type { EvidenceCode, EvidenceError } from '../../scripts/audit.mjs';
import { useCopy } from './locale';

export type Failure = Pick<EvidenceError, 'ticketId' | 'expectedOutcome' | 'reportedOutcome'> & {
  code: EvidenceCode | 'read';
};

export function Mismatch({ error, heading }: { error: Failure; heading?: string }) {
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
          {heading ?? t('Check failed', 'لم يجتز الملف الفحص')}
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
