import type { Quarter } from '../shared/contract';
import { arabicTickets, useCopy } from './locale';
import './quarter.css';

function Fraction({ count, total }: { count: number; total: number }) {
  return (
    <bdi dir="ltr">
      {count} / {total}
    </bdi>
  );
}

export function QuarterBreakdown({ value }: { value: Quarter }) {
  const { t, month } = useCopy();
  const { quarter, periods, onTime, eligible, adjustedPct, targetPct, meetsTarget } = value;
  const [year, index] = quarter.split('-Q');
  const number = Number(index);
  const ordinal = ['الأول', 'الثاني', 'الثالث', 'الرابع'][number - 1];
  const missing = [1, 2, 3]
    .map((offset) => year + '-' + String((number - 1) * 3 + offset).padStart(2, '0'))
    .filter((period) => !periods.includes(period));
  const status = meetsTarget === null ? '' : meetsTarget ? 'acknowledged' : 'flagged';
  return (
    <section id="quarter" data-quarter={quarter} aria-labelledby="quarter-title">
      <div className="quarter-heading">
        <h3 id="quarter-title">{t(`Q${number} ${year}`, `الربع ${ordinal} ${year}`)}</h3>
        {adjustedPct !== null && (
          <bdi id="quarter-rate" dir="ltr" className={status}>
            {adjustedPct.toFixed(1)}%
          </bdi>
        )}
      </div>
      {missing.length ? (
        <p>
          {t('No quarter result. Missing data for ', 'لا توجد نتيجة للربع. تنقص بيانات ')}
          {missing.map(month).join(t(', ', '، '))}.
        </p>
      ) : adjustedPct === null ? (
        <p>{t('No eligible tickets this quarter.', 'لا توجد تذاكر مشمولة في هذا الربع.')}</p>
      ) : (
        <>
          <p id="quarter-base">
            <Fraction count={onTime} total={eligible} />{' '}
            {t('eligible tickets on time.', 'من التذاكر المشمولة حُلّت ضمن المهلة.')}{' '}
            {t(
              `${value.cancelled} of ${value.total} were cancelled and excluded.`,
              value.cancelled === 0
                ? `عدد التذاكر الملغاة 0 من أصل ${value.total}.`
                : `استُبعدت ${arabicTickets(value.cancelled, 'ملغاة')} من أصل ${value.total}.`,
            )}
          </p>
          {meetsTarget === null || targetPct === null ? (
            <p className="muted">
              {t(
                'The months have no common target to compare against.',
                'لا يوجد مستهدف شهري موحّد للمقارنة.',
              )}
            </p>
          ) : (
            <p className={status}>
              {meetsTarget
                ? t('Met the shared monthly target of ', 'تحقّق المستهدف الشهري الموحّد البالغ ')
                : t('Below the shared monthly target of ', 'أقل من المستهدف الشهري الموحّد البالغ ')}
              <bdi dir="ltr">{targetPct}%</bdi>
              {adjustedPct === targetPct && !meetsTarget && t(' before rounding', ' قبل التقريب')}.
            </p>
          )}
          {meetsTarget === false && <Gap value={value} />}
        </>
      )}
    </section>
  );
}

function Gap({ value }: { value: Quarter }) {
  const { t } = useCopy();
  const {
    onTime,
    eligible,
    recoveredNeeded,
    additionalNeeded,
    recoveredPct,
    oneAddedPct,
    additionalPct,
  } = value;
  if (recoveredNeeded === null || recoveredPct === null || oneAddedPct === null) return null;
  return (
    <details id="quarter-gap">
      <summary>
        {t('What would it take to reach the target?', 'كم تذكرة كانت تكفي لتحقيق المستهدف؟')}
      </summary>
      <p className="muted">
        {t(
          'An earlier resolution keeps the ticket count fixed. Each new ticket also raises the total.',
          'لو حُلّت تذكرة متأخرة ضمن المهلة لبقي الإجمالي ثابتًا. أما التذكرة الجديدة فتزيد الإجمالي أيضًا.',
        )}
      </p>
      <dl>
        <Scenario
          id="recovered"
          label={
            recoveredNeeded === 1
              ? t('Resolve one late ticket in time', 'حلّ تذكرة متأخرة ضمن المهلة')
              : t(
                  `${recoveredNeeded} late tickets on time`,
                  `حل التذاكر المتأخرة في وقتها (العدد ${recoveredNeeded})`,
                )
          }
          count={onTime + recoveredNeeded}
          total={eligible}
          rate={recoveredPct}
          met
        />
        <Scenario
          id="one"
          label={t('Add one on-time ticket', 'إضافة تذكرة ضمن المهلة')}
          count={onTime + 1}
          total={eligible + 1}
          rate={oneAddedPct}
          met={additionalNeeded === 1}
        />
        {additionalNeeded !== null && additionalNeeded > 1 && additionalPct !== null && (
          <Scenario
            id="additional"
            label={t(
              `Add ${additionalNeeded} on-time tickets`,
              additionalNeeded === 2
                ? 'إضافة تذكرتين ضمن المهلة'
                : `تذاكر جديدة ضمن المهلة (العدد ${additionalNeeded})`,
            )}
            count={onTime + additionalNeeded}
            total={eligible + additionalNeeded}
            rate={additionalPct}
            met
          />
        )}
      </dl>
      {additionalNeeded === null && (
        <p>
          {t(
            'New tickets alone can never bring a rate with late closures to 100%.',
            'لا يمكن بلوغ 100% بتذاكر جديدة ما دامت هناك تذاكر متأخرة.',
          )}
        </p>
      )}
      <p className="muted">
        {t('These examples leave the reports unchanged.', 'لا تغيّر هذه الأمثلة بيانات التقارير.')}
      </p>
    </details>
  );
}

function Scenario({
  id,
  label,
  count,
  total,
  rate,
  met,
}: {
  id: string;
  label: string;
  count: number;
  total: number;
  rate: number;
  met: boolean;
}) {
  const { t } = useCopy();
  return (
    <div data-case={id}>
      <dt>{label}</dt>
      <dd>
        <Fraction count={count} total={total} />
        <span className={met ? 'acknowledged' : 'flagged'}>
          <bdi dir="ltr">{rate.toFixed(1)}%</bdi> {met ? t('Met', 'تحقّق') : t('Missed', 'لم يتحقّق')}
        </span>
      </dd>
    </div>
  );
}
