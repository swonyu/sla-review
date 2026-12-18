import type { Summary } from '../shared/contract';
import type { Impact, Policy } from '../shared/policy';

const arabicMinutes = new Intl.NumberFormat('ar-SA-u-nu-latn', {
  style: 'unit',
  unit: 'minute',
  unitDisplay: 'long',
});

function score(
  onTime: number,
  eligible: number,
  rate: number | null,
  target: number,
  met: boolean | null,
) {
  if (met === null || rate === null) {
    return {
      en: `0 eligible tickets · target ${target}% · no rate or verdict`,
      ar: `عدد التذاكر المشمولة صفر · المستهدف ${target}% · تعذّر حساب النسبة والحكم على تحقق المستهدف`,
    };
  }
  const value = `${onTime}/${eligible} (${rate.toFixed(1)}%)`;
  const roundedMiss = !met && rate === target;
  const en = met ? 'target met' : roundedMiss ? 'below target before rounding' : 'below target';
  const ar = met
    ? 'تحقق المستهدف'
    : roundedMiss
      ? 'لم يتحقق المستهدف قبل التقريب'
      : 'لم يتحقق المستهدف';
  return {
    en: `${value} on time · target ${target}% · ${en}`,
    ar: `${value} ضمن المهلة · المستهدف ${target}% · ${ar}`,
  };
}

export function policyBrief(
  summary: Summary,
  policy: Policy,
  impact: Impact,
  browserOnly: boolean,
) {
  const current = score(
    summary.onTime,
    summary.eligible,
    summary.adjustedPct,
    summary.targetPct,
    summary.meetsTarget,
  );
  const proposed = score(
    impact.onTime,
    impact.eligible,
    impact.rate,
    policy.targetPct,
    impact.meetsTarget,
  );
  const { limitMinutes, effectiveOn } = policy;
  const { cancelled, total, period } = summary;
  const affectedTickets = `${impact.affected} non-cancelled ${impact.affected === 1 ? 'ticket' : 'tickets'}`;
  const minutesAr = limitMinutes === null ? '' : arabicMinutes.format(limitMinutes);
  const english = [
    `SLA Review · Proposed rule for ${period}`,
    `Simulation using ${total}${browserOnly ? ' synthetic' : ''} ${total === 1 ? 'ticket' : 'tickets'} closed in this Riyadh reporting month.`,
    '',
    `Current SLA · ${current.en}`,
    `Proposed rule · ${proposed.en}`,
    '',
    limitMinutes === null
      ? 'Keep the recorded deadline for each ticket.'
      : effectiveOn
        ? `Apply the ${limitMinutes}-minute limit to ${affectedTickets} opened at or after 00:00 Riyadh time on ${effectiveOn}. Each earlier ticket keeps its recorded deadline, even if it closed after the change. Earlier non-cancelled openings · ${impact.preserved}.`
        : `Apply the ${limitMinutes}-minute limit to ${affectedTickets} regardless of opening date.`,
    `Cancelled tickets · ${cancelled}. The current SLA excludes cancellations. The proposal ${policy.countCancelled ? 'counts cancellations as misses' : 'keeps that exclusion'} for the whole month.`,
    browserOnly
      ? 'Calculated in the browser using the sample report.'
      : 'The local SQL check matched the browser results.',
    '',
    `Changed outcomes · ${impact.changes.length}.`,
    impact.eligible === 0
      ? 'Confirm the cancellation rule and review a month with eligible tickets before adopting a deadline.'
      : effectiveOn
        ? 'Confirm the start date and whether earlier tickets should keep their deadlines before adopting the proposal.'
        : 'Confirm whether the proposed deadline and cancellation rule should apply to every ticket closed in the month.',
    'The official report is unchanged.',
  ];
  const arabic = [
    `مراجعة مستوى الخدمة · القاعدة المقترحة لشهر ${period}`,
    `${browserOnly ? 'محاكاة على بيانات تجريبية.' : 'محاكاة للقاعدة المقترحة.'} بلغ عدد التذاكر التي أُغلقت خلال الشهر بتوقيت الرياض ${total}.`,
    '',
    `الاتفاقية الحالية · ${current.ar}`,
    `القاعدة المقترحة · ${proposed.ar}`,
    '',
    limitMinutes === null
      ? 'تحتفظ كل تذكرة بمهلتها المسجّلة.'
      : effectiveOn
        ? `المهلة المقترحة ${minutesAr}. تسري على كل تذكرة غير ملغاة فُتحت بدءًا من الساعة 00:00 بتوقيت الرياض يوم ${effectiveOn}. تحتفظ كل تذكرة فُتحت قبل ذلك بمهلتها المسجّلة حتى لو أُغلقت بعد بدء تطبيق المهلة. عدد التذاكر غير الملغاة بالمهلة المقترحة ${impact.affected} وبالمهل السابقة ${impact.preserved}.`
        : `المهلة المقترحة ${minutesAr}. تسري على كل تذكرة غير ملغاة مهما كان تاريخ فتحها. بلغ عدد التذاكر المشمولة بهذه المهلة ${impact.affected}.`,
    `بلغ عدد التذاكر الملغاة ${cancelled}. تستثنيها الاتفاقية الحالية. ${policy.countCancelled ? 'يحتسبها المقترح ضمن حالات عدم الالتزام' : 'يستثنيها المقترح'} طوال الشهر.`,
    browserOnly
      ? 'حُسبت النتائج في المتصفح باستخدام التقرير التجريبي.'
      : 'طابقت نتائج استعلام SQL المحلي حساب المتصفح.',
    '',
    `بلغ عدد التذاكر التي تغيّر تصنيفها ${impact.changes.length}.`,
    impact.eligible === 0
      ? 'أكّد طريقة احتساب الإلغاءات وراجع شهرًا فيه تذاكر مشمولة قبل اعتماد المهلة.'
      : effectiveOn
        ? 'أكّد تاريخ السريان وما إذا كانت التذاكر المفتوحة قبله ستحتفظ بمهلها المسجّلة قبل اعتماد المقترح.'
        : 'حدّد ما إذا كان ينبغي تطبيق المهلة المقترحة وطريقة احتساب الإلغاءات على كل التذاكر التي أُغلقت خلال الشهر.',
    'يبقى التقرير الرسمي كما هو.',
  ];
  return [...english, '', '', ...arabic, ''].join('\n');
}
