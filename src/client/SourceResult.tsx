import { CircleAlert, CircleCheck } from 'lucide-react';
import type { VerifiedSummary } from '../../scripts/audit.mjs';
import type { Comparison, SourceField } from '../../scripts/compare.mjs';
import { useCopy } from './locale';

function Side({ side, value }: { side: 'source' | 'evidence'; value: VerifiedSummary }) {
  const { t, month } = useCopy();
  const { adjustedPct, eligible, meetsTarget, onTime, period, targetPct, total } = value;
  const roundedMiss = meetsTarget === false && adjustedPct === targetPct;
  const target = <bdi dir="ltr">{targetPct}%</bdi>;
  return (
    <div data-side={side}>
      <h3>{side === 'source' ? t('Source', 'السجل الأصلي') : t('Export', 'الملف المصدّر')}</h3>
      <p>
        {month(period)} ·{' '}
        {t(`${total} ${total === 1 ? 'ticket' : 'tickets'}`, `عدد التذاكر ${total}`)}
      </p>
      {adjustedPct === null ? (
        <strong>{t('No eligible tickets', 'لا توجد تذاكر مشمولة')}</strong>
      ) : (
        <>
          <strong className={meetsTarget ? 'acknowledged' : 'flagged'}>
            <bdi dir="ltr">{adjustedPct.toFixed(1)}%</bdi>
          </strong>
          <p>
            {t(
              `${onTime} of ${eligible} eligible on time`,
              `أُغلقت ${onTime} من أصل ${eligible} تذكرة مشمولة ضمن المهلة`,
            )}
          </p>
          <p className={meetsTarget ? 'acknowledged' : 'flagged'}>
            {meetsTarget
              ? t('Met the target of ', 'تحقق المستهدف البالغ ')
              : t('Below the target of ', 'أقل من المستهدف البالغ ')}
            {target}
            {roundedMiss && t(' before rounding', ' قبل التقريب')}
          </p>
        </>
      )}
    </div>
  );
}

type Difference = { id: string; fields?: SourceField[] };

function DifferenceGroup({ title, entries }: { title: string; entries: Difference[] }) {
  const { t } = useCopy();
  if (entries.length === 0) return null;
  const names: Record<SourceField, string> = {
    openedAt: t('Opened', 'وقت الفتح'),
    closedAt: t('Closed', 'وقت الإغلاق'),
    limitMinutes: t('Time limit', 'المهلة'),
    cancelled: t('Cancellation status', 'حالة الإلغاء'),
  };
  const items = (rows: Difference[]) => (
    <ul>
      {rows.map(({ id, fields }) => (
        <li key={id}>
          <bdi dir="ltr">{id}</bdi>
          {fields && <span>{fields.map((field) => names[field]).join(t(', ', '، '))}</span>}
        </li>
      ))}
    </ul>
  );
  return (
    <section className="source-difference">
      <h3>
        {title} <bdi>({entries.length})</bdi>
      </h3>
      {items(entries.slice(0, 5))}
      {entries.length > 5 && (
        <details>
          <summary>
            {t(`Remaining entries (${entries.length - 5})`, `بقية التذاكر (${entries.length - 5})`)}
          </summary>
          {items(entries.slice(5))}
        </details>
      )}
    </section>
  );
}

export function SourceResult({ value }: { value: Comparison }) {
  const { t } = useCopy();
  const { source, evidence, status, missing, extra, changed, unchanged } = value;
  const matches = status === 'match';
  return (
    <>
      <div className={matches ? 'proof-verdict' : 'proof-verdict issue'}>
        {matches ? <CircleCheck aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
        <div>
          <h2>
            {matches
              ? t('Every ticket matches', 'تطابقت جميع التذاكر')
              : missing.length === 1 && !extra.length && !changed.length
                ? t('One ticket is missing from the export', 'تنقص الملف المصدّر تذكرة واحدة')
                : t('The records differ', 'يوجد اختلاف بين الملفين')}
          </h2>
          <p>
            {matches
              ? t(
                  'The IDs, timestamps, limits and cancellation flags agree.',
                  'تطابقت أرقام التذاكر والتوقيتات والمهل وحالات الإلغاء.',
                )
              : t(
                  `The export passes its own checks. Unchanged tickets · ${unchanged}`,
                  `اجتاز الملف المصدّر فحص الحسابات. عدد التذاكر المتطابقة ${unchanged}`,
                )}
          </p>
        </div>
      </div>
      <div className="source-sides">
        <Side side="source" value={source} />
        <Side side="evidence" value={evidence} />
      </div>
      {source.period !== evidence.period && (
        <p className="attention">
          {t(
            'These files cover different reporting months. Choose files for the same month to check omissions.',
            'الملفان لشهرين مختلفين. اختر ملفين للشهر نفسه للتحقق من التذاكر الناقصة.',
          )}
        </p>
      )}
      <DifferenceGroup
        title={t('Missing from export', 'تذاكر لم تظهر في الملف المصدّر')}
        entries={missing.map((id) => ({ id }))}
      />
      <DifferenceGroup
        title={t('Only in export', 'تذاكر وردت في الملف المصدّر فقط')}
        entries={extra.map((id) => ({ id }))}
      />
      <DifferenceGroup title={t('Changed fields', 'حقول مختلفة')} entries={changed} />
    </>
  );
}
