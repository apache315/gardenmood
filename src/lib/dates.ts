const TIME_ZONE = 'Europe/Rome';
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];

const formatter = new Intl.DateTimeFormat('it-IT', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function romeParts(date: Date) {
  const p = Object.fromEntries(formatter.formatToParts(date).map((x) => [x.type, x.value]));
  return {
    year: Number(p.year),
    month: Number(p.month),
    day: Number(p.day),
    time: `${p.hour}:${p.minute}`,
  };
}

const dayKey = (y: number, m: number, d: number) => y * 10000 + m * 100 + d;

export function formatPostDate(iso: string, now: Date): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const p = romeParts(date);
  const n = romeParts(now);
  const postDay = dayKey(p.year, p.month, p.day);

  if (postDay === dayKey(n.year, n.month, n.day)) return `Oggi · ${p.time}`;

  // Step back one calendar day on Rome's calendar (immune to 23h/25h DST days).
  const y = new Date(Date.UTC(n.year, n.month - 1, n.day - 1));
  if (postDay === dayKey(y.getUTCFullYear(), y.getUTCMonth() + 1, y.getUTCDate())) {
    return `Ieri · ${p.time}`;
  }

  const month = MONTHS[p.month - 1];
  return p.year === n.year ? `${p.day} ${month}` : `${p.day} ${month} ${p.year}`;
}
