// Starts the page: finds the latest counts, lists the years and opens the stadium.
import { contributions, longDate, monthName, readHistory, shortDate } from './history.js';
import { explore, photograph } from './view.js';

const $ = id => document.getElementById(id), subjects = new URLSearchParams(location.search).get('photograph');

/** The daily run saves the counts in the repository. Read them from there, so the page never waits to be published again. */
async function load() {
  const enclosed = $('data');
  if (enclosed) return JSON.parse(enclosed.textContent);
  for (const file of subjects ? ['contributions.json'] : [document.documentElement.dataset.source, 'contributions.json']) {
    try {
      const reply = await fetch(file, { signal: AbortSignal.timeout(6000) });
      if (reply.ok) return await reply.json();
    } catch { /* try the copy that was published with the page */ }
  }
  throw new Error('The contribution counts could not be loaded');
}

function listYears(history, choose) {
  const entries = [{ year: null, name: 'All years', total: history.total }, ...history.years.toReversed().map(y => ({ year: y.year, name: String(y.year), total: y.total }))];
  $('years').replaceChildren(...entries.map(({ year, name, total }) => {
    const link = Object.assign(document.createElement('a'), { href: `#${year || 'all'}`, className: total ? '' : 'none' }), said = document.createElement('span');
    said.className = 'said'; said.textContent = `, ${contributions(total)}`;
    link.append(name, said);
    if (total) { const b = document.createElement('b'); b.textContent = total.toLocaleString('en-US'); b.setAttribute('aria-hidden', 'true'); link.append(b); }
    link.dataset.year = year ?? '';
    link.addEventListener('click', event => { if (event.ctrlKey || event.metaKey || event.shiftKey) return; event.preventDefault(); choose(year); });
    return link;
  }));
}

function current(year) {
  for (const link of $('years').children) {
    const here = link.dataset.year === String(year ?? '');
    if (here) { link.setAttribute('aria-current', 'true'); link.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else link.removeAttribute('aria-current');
  }
}

/** Without WebGL, the photographs and a list of days still tell the story. */
function flat(history) {
  const show = year => {
    const entry = history.years.find(y => y.year === year), total = entry ? entry.total : history.total, days = (entry ? [entry] : history.years).flatMap(y => y.days).filter(d => d.count).toReversed();
    $('title').textContent = `${contributions(total)} ${entry ? `in ${year}` : `since ${history.since.slice(0, 4)}`}`;
    const picture = Object.assign(document.createElement('img'), { src: `pictures/${year || 'all-years'}.webp`, alt: '' }), list = document.createElement('ul');
    picture.addEventListener('error', () => picture.remove());
    list.append(...days.map(d => Object.assign(document.createElement('li'), { textContent: `${longDate(d.key)}: ${d.count}` })));
    $('flat').replaceChildren(...(total ? [picture] : []), list); current(year);
  };
  for (const id of ['view', 'above', 'hint', 'tip']) $(id).hidden = true;
  $('flat').hidden = false;
  listYears(history, show); show(null);
}

try {
  const history = readHistory(await load());
  if (subjects) { // the daily run asks for pictures, and collects them from here
    for (const subject of subjects.split(',')) {
      await photograph(history, subject, (name, picture) => fetch(`/pictures/${name}?total=${subject === 'all-years' ? history.total : history.years.find(y => y.year === +subject).total}`, { method: 'POST', body: picture }));
    }
    await fetch('/pictures/done', { method: 'POST' });
  } else {
    $('updated').textContent = `Updated ${longDate(history.today)}`;
    try {
      let view; listYears(history, year => view.choose(year));
      view = window.stadium = explore(history, { canvas: $('view'), list: $('years'), tip: $('tip'), above: $('above'), hint: $('hint'), title: $('title'), onYear: current });
      $('above').hidden = false;
    } catch (error) { console.error(error); flat(history); }
  }
} catch (error) {
  console.error(error);
  $('hint').textContent = `${error.message}. Please try again later.`;
  if (subjects) await fetch('/pictures/failed', { method: 'POST', body: String(error.stack || error) });
}
