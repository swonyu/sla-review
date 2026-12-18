import { createContext, useContext } from 'react';
import { instantMicros } from '../../scripts/audit.mjs';
import type { Decision, Outcome, Ticket } from '../shared/contract';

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

// Use the oblique dual after a preposition or as the object of a verb.
export function arabicTickets(
  n: number,
  adjective: '' | 'مشمولة' | 'مغلقة' | 'ملغاة' = '',
  form: 'subject' | 'oblique' = 'subject',
) {
  const suffix = adjective ? ' ' + adjective : '';
  if (n === 0) return adjective ? `عدد التذاكر ال${adjective} 0` : 'عدد التذاكر 0';
  if (n === 1) return `تذكرة${suffix} واحدة`;
  if (n === 2) {
    const ending = form === 'oblique' ? 'تين' : 'تان';
    return 'تذكر' + ending + (adjective ? suffix.slice(0, -1) + ending : '');
  }
  const last = n % 100;
  return `${n} ${last >= 3 && last <= 10 ? 'تذاكر' : 'تذكرة'}${suffix}`;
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
  const dayUtc = (instant: string) =>
    date(instant, { day: 'numeric', month: 'short', timeZone: 'UTC' });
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
  // Keep the short minute label on whole minutes. Otherwise show a clock
  // duration computed from the source, never the rounded GraphQL Float.
  const elapsed = (ticket: Ticket, compact = false) => {
    const us = instantMicros(ticket.closedAt)! - instantMicros(ticket.openedAt)!;
    if (us % 60_000_000n === 0n) {
      const whole = Number(us / 60_000_000n);
      return compact ? String(whole) : minutes(whole);
    }
    const seconds = us / 1_000_000n;
    const pad = (n: bigint) => String(n).padStart(2, '0');
    const fraction = String(us % 1_000_000n)
      .padStart(6, '0')
      .replace(/0+$/, '');
    const clock = [seconds / 3600n, (seconds / 60n) % 60n, seconds % 60n].map(pad).join(':');
    return fraction ? clock + '.' + fraction : clock;
  };
  const decision = (value: Decision) =>
    value === 'flagged' ? t('Flagged', 'تحتاج إلى متابعة') : t('Acknowledged', 'تمت المراجعة');
  return { t, ar, month, day, dayUtc, dateWithYear, time, outcomes, minutes, elapsed, decision };
}
