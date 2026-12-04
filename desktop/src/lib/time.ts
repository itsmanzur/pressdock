/** Latin digits in every language, like the rest of the app's numbers. */
const locale = (lang: string) => `${lang}-u-nu-latn`;

export const dateTime = (iso: string, lang: string): string => new Date(iso).toLocaleString(locale(lang), { dateStyle: 'medium', timeStyle: 'short' });

/** "5 minutes ago" in the app language; plain date for anything older than a week. */
export function timeAgo(iso: string, lang: string, now = Date.now()): string {
  const then = new Date(iso).getTime();
  const s = Math.round((then - now) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale(lang), { numeric: 'auto' });
  const abs = Math.abs(s);
  if (abs < 60) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.trunc(s / 60), 'minute');
  if (abs < 86_400) return rtf.format(Math.trunc(s / 3600), 'hour');
  if (abs < 7 * 86_400) return rtf.format(Math.trunc(s / 86_400), 'day');
  return new Date(then).toLocaleDateString(locale(lang), { dateStyle: 'medium' });
}
