import { createContext, useContext } from 'react';
import type { Decision, Outcome } from '../shared/contract';

export type Language = 'en' | 'ar';
export const LanguageContext = createContext<Language>('en');

export function latinDigits(text: string) {
  // Both Arabic digit blocks start on a multiple of 16.
  return text.replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 15));
}

export function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem('sla-language');
    if (saved === 'en' || saved === 'ar') return saved;
  } catch {
    /* The report still works without browser storage. */
  }
  return navigator.language.startsWith('ar') ? 'ar' : 'en';
}

export function useCopy() {
  const language = useContext(LanguageContext);
  const ar = language === 'ar';
  const t = (en: string, arabic: string) => (ar ? arabic : en);
  // Match the Gregorian reporting periods and Latin digits in the source IDs.
  const locale = t('en-GB', 'ar-SA-u-ca-gregory-nu-latn');
  const date = (value: string, options: Intl.DateTimeFormatOptions) =>
    new Date(value).toLocaleString(locale, { timeZone: 'Asia/Riyadh', ...options });
  const month = (period: string) =>
    date(period + '-01T00:00:00Z', { month: 'long', year: 'numeric' });
  const day = (instant: string) => date(instant, { day: 'numeric', month: 'short' });
  const dateWithYear = (instant: string) =>
    date(instant, { day: 'numeric', month: 'short', year: 'numeric' });
  const time = (instant: string) =>
    date(instant, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const outcomes: Record<Outcome, string> = {
    on_time: t('On time', 'ضمن المهلة'),
    late: t('Late', 'متأخرة'),
    cancelled: t('Cancelled', 'ملغاة'),
  };
  const minutes = (n: number) => t(`${n} min`, `${n} د`);
  const decision = (value: Decision) =>
    value === 'flagged' ? t('Flagged', 'تحتاج إلى متابعة') : t('Acknowledged', 'تمت المراجعة');
  return { t, ar, month, day, dateWithYear, time, outcomes, minutes, decision };
}
