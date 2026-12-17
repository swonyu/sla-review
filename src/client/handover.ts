import type { VerifiedSummary } from '../../scripts/audit.mjs';
import type { Cutoff, CutoffResult, Incident } from './incident';

export const windows = {
  after: { en: 'Exclude midnight in Riyadh', ar: 'استبعد منتصف الليل في الرياض' },
  utc: { en: 'July in UTC', ar: 'يوليو بالتوقيت العالمي' },
  riyadh: { en: 'Include midnight in Riyadh', ar: 'اشمل منتصف الليل في الرياض' },
} satisfies Record<Cutoff, { en: string; ar: string }>;

export function predicate({ includeStart, from, until }: CutoffResult) {
  return `closedAt ${includeStart ? '>=' : '>'} ${from} AND closedAt < ${until}`;
}

export function fraction({ onTime, eligible, adjustedPct }: VerifiedSummary) {
  return `${onTime}/${eligible} (${adjustedPct?.toFixed(1)}%)`;
}

// Both the screen and the downloaded note describe the selected sample. A
// successful experiment never changes the evidence or authorizes publication.
export function handover({ original, ticket }: Incident, trial: CutoffResult) {
  const { evidence, source } = original;
  const { total, status, summary, cutoff, missing, extra } = trial;
  const name = windows[cutoff];
  const condition = predicate(trial);
  const rate = summary && fraction(summary);
  const english = [
    'SLA Review · July 2026 · Sample incident',
    `Hold the original export. It shows ${fraction(evidence)} against a ${source.targetPct}% target. The source shows ${fraction(source)}. One cancellation is excluded from both rates.`,
    `The export lacks ${ticket.id}. It closed on its deadline at ${ticket.source.closedAt} (1 July, 00:00 in Riyadh). The other ${original.unchanged} records agree.`,
    'A query starting strictly after midnight reproduces the gap. The files alone cannot prove which query ran.',
    '',
    `Test · ${name.en} · ${total} rows`,
    condition,
    ...missing.map((id) => `Missing from test: ${id}`),
    ...extra.map((id) => `Outside July in Riyadh: ${id}`),
    status === 'mixed'
      ? 'Reject this result. The rows span two Riyadh months. No rate calculated.'
      : status === 'held'
        ? `Still incomplete at ${rate}. Keep the test result on hold.`
        : `The replacement matches the source for all ${trial.replacement.unchanged} IDs and fields. The target is met at ${rate}.`,
    '',
    'Reporting team · Check the original query. Include the start of 1 July and exclude the start of 1 August in Riyadh. Compare every replacement row with the source before release.',
  ];
  const arabic = [
    'مراجعة مستوى الخدمة · يوليو 2026 · بلاغ تجريبي',
    `أوقف نشر الملف الأصلي. النتيجة فيه ${fraction(evidence)} مقابل مستهدف ${source.targetPct}%. النتيجة في السجل الأصلي ${fraction(source)}. تُستبعد تذكرة ملغاة واحدة من الحسابين.`,
    `التذكرة ${ticket.id} مفقودة من الملف. أُغلقت عند نهاية المهلة في منتصف ليل 1 يوليو بتوقيت الرياض (UTC ${ticket.source.closedAt}). تطابقت بيانات التذاكر العشر الأخرى.`,
    'عند بدء الاستعلام بعد منتصف الليل نحصل على النقص نفسه. لا يمكن الجزم بالسبب من الملفين وحدهما.',
    '',
    `التجربة · ${name.ar} · عدد السجلات ${total}`,
    condition,
    ...missing.map((id) => `تذكرة مفقودة في التجربة: ${id}`),
    ...extra.map((id) => `تذكرة من خارج يوليو بتوقيت الرياض: ${id}`),
    status === 'mixed'
      ? 'تُرفض النتيجة لأن التذاكر تمتد على شهرين بتوقيت الرياض. لم تُحسب النسبة.'
      : status === 'held'
        ? `النتيجة ${rate}. لا تنشرها لأن الملف ما زال ناقصًا.`
        : `طابقت معرّفات التذاكر وحقولها في الملف البديل السجل الأصلي بالكامل. تحقق المستهدف بنسبة ${rate}.`,
    '',
    'فريق التقارير · راجعوا الاستعلام الأصلي. أدخلوا بداية 1 يوليو واستبعدوا بداية 1 أغسطس بتوقيت الرياض. طابقوا كل تذكرة في الملف البديل مع السجل الأصلي قبل النشر.',
  ];
  return [...english, '', '', ...arabic, ''].join('\n');
}
