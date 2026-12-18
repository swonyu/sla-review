import { useState } from 'react';
import {
  ArrowRight,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Download,
  Printer,
} from 'lucide-react';
import type { VerifiedSummary } from '../../scripts/audit.mjs';
import { useCopy } from './locale';
import { checkCutoff, julyIncident, type Cutoff, type CutoffResult } from './incident';
import { fraction, handover, predicate, windows } from './handover';
import { TracePanel } from './TracePanel';
import { useTrace } from './useTrace';
import { downloadFile } from './evidence';
import './incident.css';

function Finding({ title, value }: { title: string; value: VerifiedSummary }) {
  const { t } = useCopy();
  const { adjustedPct, eligible, onTime, meetsTarget } = value;
  return (
    <div className="case-finding" data-target={meetsTarget ? 'met' : 'missed'}>
      <h2>{title}</h2>
      <strong>
        <bdi dir="ltr">{adjustedPct?.toFixed(1)}%</bdi>
        <span>
          {meetsTarget ? <CircleCheck aria-hidden /> : <CircleAlert aria-hidden />}
          {meetsTarget ? t('Met', 'تحقق') : t('Missed', 'لم يتحقق')}
        </span>
      </strong>
      <p>{t(`${onTime} of ${eligible} on time`, `${onTime} من ${eligible} ضمن المهلة`)}</p>
    </div>
  );
}

function Result({ trial }: { trial: CutoffResult }) {
  const { ar, t } = useCopy();
  const ok = trial.status === 'verified';
  return (
    <div id="trial" data-result={trial.status}>
      <div role="status" aria-atomic="true">
        <h2>
          {ok ? <CircleCheck aria-hidden /> : <CircleAlert aria-hidden />}
          {ok
            ? t(`All ${trial.total} tickets match`, 'تطابقت جميع التذاكر')
            : trial.status === 'mixed'
              ? t(
                  `${trial.total} tickets across two months`,
                  `${trial.total} تذكرة من شهرين مختلفين`,
                )
              : t('One ticket missing', 'تذكرة واحدة مفقودة')}
        </h2>
        <p>
          {ok ? (
            t(
              'The start is included. The next month is excluded. Every field matches the source.',
              'تشمل الفترة بداية يوليو وتستبعد بداية أغسطس. تطابقت جميع الحقول مع سجل المصدر.',
            )
          ) : trial.status === 'mixed' ? (
            <>
              {t('July lost ', 'غابت تذكرة يوليو ')}
              <bdi dir="ltr">{trial.missing[0]}</bdi>
              {t(' and gained ', ' وحلت محلها تذكرة أغسطس ')}
              <bdi dir="ltr">{trial.extra[0]}</bdi>
              <span>
                {t(
                  ' from August. Counting rows alone hides the swap.',
                  ' وبقي العدد نفسه رغم تبدل التذكرتين.',
                )}
              </span>
            </>
          ) : (
            t(
              'Excluding midnight drops the first ticket. The result matches the incomplete export.',
              'البداية بعد منتصف الليل تستبعد أول تذكرة من يوليو. هذا يطابق النقص في ملف التصدير.',
            )
          )}
        </p>
        <strong>
          {t(`${trial.total} rows · `, `عدد الصفوف ${trial.total} · `)}
          {trial.summary ? (
            <bdi dir="ltr">
              {ar && 'SLA '}
              {fraction(trial.summary)}
            </bdi>
          ) : (
            <span>{t('No valid rate', 'تعذر حساب النسبة')}</span>
          )}
        </strong>
      </div>
      <details>
        <summary>{t('Exact UTC filter', 'شرط التصفية بالتوقيت العالمي')}</summary>
        <code dir="ltr">{predicate(trial)}</code>
      </details>
      <code className="filter-print" dir="ltr">
        {predicate(trial)}
      </code>
    </div>
  );
}

export function JulyIncident() {
  const { ar, t, day, dayUtc, time } = useCopy();
  const [incident] = useState(julyIncident);
  const { ticket, original } = incident;
  const {
    id,
    source: { closedAt },
  } = ticket;
  const { open, close, selected } = useTrace(incident);
  const [trial, setTrial] = useState(() => checkCutoff('after'));
  const target = original.source.targetPct;
  function download() {
    const file = new Blob([handover(incident, trial)], { type: 'text/plain;charset=utf-8' });
    downloadFile(`july-handover-${trial.cutoff}.txt`, file);
  }
  return (
    <article className="incident">
      <div className="case-title">
        <h1>
          {t('Did July meet its ', 'هل تحقق مستهدف ')}
          <em>
            <bdi dir="ltr">{target}%</bdi>
          </em>
          {t(' target?', ' في يوليو؟')}
        </h1>
        <p>{t('Sample incident · July 2026', 'حالة تجريبية · يوليو 2026')}</p>
      </div>
      <div className="proof-sheet">
        <section
          className="case-evidence"
          aria-label={t('Original findings', 'نتيجة المطابقة الأولية')}
        >
          <div className="case-findings">
            <Finding title={t('Export', 'ملف التصدير')} value={original.evidence} />
            <Finding title={t('Source', 'سجل المصدر')} value={original.source} />
          </div>
          <div className="case-gap">
            <h2>{t('A ticket closed at midnight', 'إقفال التذكرة عند منتصف الليل')}</h2>
            <time dateTime={closedAt}>
              <span>
                {dayUtc(closedAt)} · <bdi dir="ltr">{closedAt.slice(11, 16)} UTC</bdi>
              </span>
              <span className="case-local">
                <ArrowRight aria-hidden className="direction" />
                <span>
                  {day(closedAt)} · <bdi dir="ltr">{time(closedAt)}</bdi> {t('Riyadh', 'الرياض')}
                </span>
              </span>
            </time>
            <p>
              {t(
                'The export left out this on-time ticket. Both rates exclude one cancellation.',
                'غابت عن الملف تذكرة كان وقت إقفالها ضمن المهلة. يستثني الحسابان تذكرة ملغاة واحدة.',
              )}
            </p>
            <button
              type="button"
              id="inspect-july"
              aria-haspopup="dialog"
              onClick={(event) => {
                event.currentTarget.focus();
                open(id);
              }}
            >
              {t('Inspect', 'تفاصيل التذكرة')} <bdi dir="ltr">{id}</bdi>
              <ChevronRight aria-hidden className="direction" />
            </button>
          </div>
        </section>
        <section className="case-trial" aria-labelledby="trial-title">
          <fieldset>
            <legend id="trial-title">{t('Test the July cutoff', 'اختبر حدود شهر يوليو')}</legend>
            {(['after', 'utc', 'riyadh'] as const).map((mode: Cutoff) => (
              <label key={mode} className="choice">
                <input
                  type="radio"
                  name="window"
                  value={mode}
                  checked={mode === trial.cutoff}
                  aria-controls="trial"
                  onChange={() => setTrial(checkCutoff(mode))}
                />
                <span>{ar ? windows[mode].ar : windows[mode].en}</span>
              </label>
            ))}
          </fieldset>
          <Result trial={trial} />
        </section>
        <section className="case-handover" aria-labelledby="handover">
          <div>
            <h2 id="handover">{t('Hold the original export', 'أوقف نشر ملف التصدير الناقص')}</h2>
            <p>
              {t(
                'The files can’t prove which query ran. Ask Reporting to verify both month boundaries and compare the new file with the source before release.',
                'يتعذر تحديد سبب النقص من الملفين وحدهما. قبل النشر، على فريق التقارير مراجعة بداية الفترة ونهايتها ومطابقة الملف البديل مع سجل المصدر.',
              )}
            </p>
          </div>
          <div className="case-tools">
            <button
              type="button"
              id="handover-file"
              className="primary"
              onClick={download}
              aria-describedby="handover-format"
            >
              <Download aria-hidden />
              {t('Download handover', 'تنزيل ملخص البلاغ')}
            </button>
            <button
              type="button"
              id="print-case"
              className="secondary"
              onClick={() => window.print()}
            >
              <Printer aria-hidden />
              {t('Print', 'طباعة')}
            </button>
            <small id="handover-format">
              {t('Text file in English and Arabic', 'ملف نصي بالعربية والإنجليزية')}
            </small>
          </div>
        </section>
      </div>
      {selected === id && <TracePanel detail={ticket} close={close} />}
    </article>
  );
}
