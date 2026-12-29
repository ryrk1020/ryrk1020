// Turns the daily file into years, months and days, and puts their names into words.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const utc = (year, month, date) => new Date(Date.UTC(year, month, date));

/** { since, today, days: { 'YYYY-MM-DD': count } } becomes every day of every year since joining GitHub. */
export function readHistory({ since, today, days }) {
  const counts = Object.values(days).sort((a, b) => a - b);
  const quarters = [1, 2, 3].map(q => counts[Math.floor(counts.length * q / 4)]);
  const years = [];
  for (let year = +since.slice(0, 4); year <= +today.slice(0, 4); year++) {
    const list = [], months = Array(12).fill(0);
    for (let month = 0; month < 12; month++) {
      const length = utc(year, month + 1, 0).getUTCDate();
      for (let date = 1; date <= length; date++) {
        const key = utc(year, month, date).toISOString().slice(0, 10), count = days[key] || 0;
        const state = key < since ? 'before' : key > today ? 'ahead' : 'open';
        // a tower's colour shows which quarter of all active days its day is in
        list.push({ key, year, month, date, length, count, state, level: quarters.filter(q => count > q).length });
        months[month] += count;
      }
    }
    const latest = months.findLastIndex(count => count > 0); // the month to face when you go inside
    years.push({ year, days: list, months, total: months.reduce((a, b) => a + b), focus: latest < 0 ? 6 : latest });
  }
  return { since, today, years, total: counts.reduce((a, b) => a + b, 0), peak: counts.at(-1) || 0 };
}

export const contributions = count => `${count ? count.toLocaleString('en-US') : 'No'} open-source contribution${count === 1 ? '' : 's'}`;
export const monthName = month => MONTHS[month];
export const shortMonth = month => MONTHS[month].slice(0, 3);
export const shortDate = key => `${+key.slice(8)} ${shortMonth(+key.slice(5, 7) - 1)}`;
export const longDate = key => `${shortDate(key)} ${key.slice(0, 4)}`;
export const fullDate = key => `${WEEKDAYS[new Date(key).getUTCDay()]}, ${longDate(key)}`;
