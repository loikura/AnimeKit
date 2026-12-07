import { api } from './site.js';
import { rankingImageBlob } from './ratings-export.js?v=20261206.2';

const $ = id => document.getElementById(id);
const feed = $('ratings-feed');
const template = $('rating-card');
const pager = $('ratings-pages');
const refresh = $('ratings-refresh');
const status = $('ratings-status');
const range = $('ratings-range');
const empty = $('ratings-empty');
const exportButton = $('ratings-export');
const dialog = $('ratings-export-dialog');
const exportForm = $('ratings-export-form');
const limit = $('ratings-export-limit');
const exportMessage = $('ratings-export-message');
const exportLink = $('ratings-export-link');
const sourcePicker = $('ratings-source');
const sourceDetails = {
  anilist: { name: 'AniList', url: 'https://anilist.co/search/anime' },
  imdb: { name: 'IMDb', url: 'https://data.imdb.com/non-commercial-datasets/' },
  bangumi: { name: 'Bangumi', url: 'https://bgm.tv/anime/browser' }
};
const periodNav = $('ratings-periods');
const imdbNav = $('ratings-imdb-tabs');
const periodLinks = new Map([...periodNav.querySelectorAll('[data-period]')].map(link => [link.dataset.period, link]));
const imdbLinks = new Map([...imdbNav.querySelectorAll('[data-period]')].map(link => [link.dataset.period, link]));
const formatVotes = new Intl.NumberFormat('zh-CN');
const formatTime = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Shanghai'
});
const perPage = 10;
const checkInterval = 15 * 60_000;
let period;
let source;
let imdbView = 'latest';
let page = 1;
let ranking;
let request;
let poll;
let exporting;
let lastCheck = 0;
const boardCache = new Map();

function dateLabel({ from, to }) {
  return from === to ? to : from + ' — ' + to;
}

function chartSelection() {
  const params = new URL(location.href).searchParams;
  const pick = params.get('source');
  const time = params.get('period');
  const view = params.get('view');
  return [Object.hasOwn(sourceDetails, pick) ? pick : 'anilist',
    periodLinks.has(time) ? time : 'year', imdbLinks.has(view) ? view : 'latest'];
}

function activeBoard() {
  return source === 'imdb' ? imdbView : source === 'bangumi' ? 'latest' : period;
}

function boardLabel() {
  const label = source === 'anilist' ? periodLinks.get(period).textContent
    : source === 'imdb' ? imdbLinks.get(imdbView).textContent : '最新评分';
  return sourceDetails[source].name + ' · ' + label;
}

function rankingCard(entry, index) {
  const item = template.content.firstElementChild.cloneNode(true);
  const link = item.firstElementChild;
  link.href = entry.url ?? 'https://anilist.co/anime/' + entry.id + '/';
  item.value = entry.rank;
  const title = link.querySelector('h2');
  title.textContent = entry.title;
  title.title = entry.title;
  if (entry.aired) {
    const meta = link.querySelector('.rating-meta');
    const date = link.querySelector('.rating-date');
    const episode = link.querySelector('.rating-episode');
    if (entry.episode) {
      episode.textContent = '第 ' + entry.episode + ' 集';
      episode.hidden = false;
    }
    meta.hidden = false;
    date.dateTime = entry.aired;
    date.textContent = entry.aired + (entry.episode ? ' 播出' : ' 首播');
  }
  link.querySelector('.rating-place').textContent = String(entry.rank).padStart(2, '0');
  link.querySelector('strong').textContent = entry.score.toFixed(1);

  const votes = link.querySelector('.rating-votes');
  if (entry.votes > 0) votes.textContent = formatVotes.format(entry.votes) + ' 人评分';
  else votes.hidden = true;

  const art = link.querySelector('img');
  art.loading = index < 3 ? 'eager' : 'lazy';
  function showCover() {
    link.classList.add('rating-card-cover');
    if (entry.cover) art.src = entry.cover;
    else art.hidden = true;
  }
  if (entry.banner) {
    art.src = entry.banner;
  } else showCover();
  art.addEventListener('error', () => {
    if (link.classList.contains('rating-card-cover')) art.hidden = true;
    else showCover();
  });
  return item;
}

function paginationButton(text, target, { disabled = false, current = false } = {}) {
  const button = document.createElement('button');
  button.className = 'outline';
  button.type = 'button';
  button.textContent = text;
  button.dataset.page = target;
  button.disabled = disabled;
  if (current) button.setAttribute('aria-current', 'page');
  return button;
}

function renderPage() {
  const entries = ranking?.entries ?? [];
  const totalPages = Math.ceil(entries.length / perPage);
  page = Math.min(page, totalPages || 1);
  const offset = (page - 1) * perPage;
  feed.start = offset + 1;
  feed.replaceChildren(...entries.slice(offset, offset + perPage).map(rankingCard));
  if (totalPages > 1) {
    pager.replaceChildren(paginationButton('上一页', page - 1, { disabled: page === 1 }),
      ...Array.from({ length: totalPages }, (_, index) => {
        const number = index + 1;
        return paginationButton(number, number, { current: number === page });
      }), paginationButton('下一页', page + 1, { disabled: page === totalPages }));
  }
  pager.hidden = totalPages <= 1;
  exportButton.disabled = !entries.length;
}

function showRanking() {
  const eligible = ranking.status !== 'unavailable' && ranking.status !== 'loading';
  const count = ranking.entries.length;
  const latest = ranking.period === 'latest';
  const episodes = ranking.period === 'episodes';
  const scope = episodes ? '近期播出 · 按单集评分从高到低' : latest ? '近期首播 · 按评分从高到低'
    : ranking.period === 'year' ? '本年首播' : '时段内播出或首映';
  const notes = [latest || episodes ? scope : dateLabel(ranking) + ' · ' + scope];
  if (eligible) notes.push(count + (episodes ? '\u00a0集' : '\u00a0部'));
  if (source === 'imdb' && !episodes) notes.push('连续剧显示 IMDb 全剧评分');
  range.textContent = notes.join(' · ');
  empty.textContent = episodes ? '暂无可匹配且已有评分的单集。' : '这个时段暂无已评分作品。';
  empty.hidden = !eligible || count > 0;
  if (ranking.status === 'loading') status.textContent = episodes
    ? '正在同步 IMDb 单集数据…' : '正在同步 ' + sourceDetails[source].name + '…';
  else if (!ranking.checkedAt) status.textContent = '暂时无法读取 ' + sourceDetails[source].name + '，请稍后重试。';
  else {
    const checked = formatTime.format(ranking.checkedAt);
    const prefix = ranking.status === 'stale' ? '更新暂不可用 · '
      : ranking.status === 'refreshing' ? '正在后台更新 · ' : '';
    status.textContent = prefix + '上次同步 ' + checked;
  }
}

async function loadRankings(manual = false) {
  request?.abort();
  clearTimeout(poll);
  const controller = new AbortController();
  request = controller;
  let syncing = false;
  refresh.disabled = true;
  feed.setAttribute('aria-busy', String(!ranking?.entries.length));
  if (manual || !ranking) status.textContent = manual ? '正在检查更新…' : '正在读取排行榜…';

  try {
    const params = new URLSearchParams({ period: activeBoard(), source });
    if (manual) params.set('refresh', '1');
    const snapshot = await api('anime-rankings?' + params, { signal: controller.signal });
    if (request !== controller) return;
    const changed = JSON.stringify(ranking?.entries) !== JSON.stringify(snapshot.entries);
    ranking = snapshot;
    syncing = ranking.status === 'loading' || ranking.status === 'refreshing';
    if (ranking.checkedAt) boardCache.set(source + ':' + activeBoard(), ranking);
    showRanking();
    if (changed) renderPage();
  } catch {
    if (request === controller) status.textContent = ranking ? '更新暂不可用，正在显示上次读取的榜单。' : '排行榜读取失败，请稍后重试。';
  } finally {
    if (request === controller) {
      request = undefined;
      lastCheck = Date.now();
      refresh.disabled = syncing;
      feed.setAttribute('aria-busy', String(syncing && !ranking.entries.length));
      if (syncing) poll = setTimeout(loadRankings, 2000);
    }
  }
}

function setSelection(nextSource, nextPeriod, nextImdbView = imdbView) {
  if (source === nextSource && period === nextPeriod && imdbView === nextImdbView) return;
  if (dialog.open) dialog.close();
  source = nextSource;
  period = nextPeriod;
  imdbView = nextImdbView;
  page = 1;
  ranking = boardCache.get(source + ':' + activeBoard());
  range.textContent = '';
  empty.hidden = true;
  sourcePicker.value = source;
  periodNav.hidden = source !== 'anilist';
  imdbNav.hidden = source !== 'imdb';
  $('ratings-latest').hidden = source !== 'bangumi';
  const credit = $('ratings-score-source');
  credit.href = sourceDetails[source].url;
  credit.textContent = '评分 · ' + sourceDetails[source].name;
  const catalog = $('ratings-catalog-source');
  catalog.href = source === 'bangumi' ? sourceDetails.bangumi.url : sourceDetails.anilist.url;
  catalog.textContent = '播出日程及图源 · ' + (source === 'bangumi' ? 'Bangumi' : 'AniList');
  $('ratings-imdb-mapping').hidden = source !== 'imdb';
  for (const [key, link] of periodLinks) {
    if (key === period) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  for (const [key, link] of imdbLinks) {
    link.href = '?' + new URLSearchParams({ source: 'imdb', view: key, period });
    if (key === imdbView) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  renderPage();
  if (ranking) showRanking();
  loadRankings();
}

sourcePicker.addEventListener('change', () => {
  const params = new URLSearchParams({ period, source: sourcePicker.value });
  if (sourcePicker.value === 'imdb') params.set('view', imdbView);
  history.pushState(null, '', '?' + params);
  setSelection(sourcePicker.value, period);
});
imdbNav.addEventListener('click', event => {
  const link = event.target.closest('[data-period]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (link.dataset.period !== imdbView) {
    history.pushState(null, '', link.href);
    setSelection('imdb', period, link.dataset.period);
  }
});
periodNav.addEventListener('click', event => {
  const link = event.target.closest('[data-period]');
  if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (link.dataset.period !== period) {
    history.pushState(null, '', link.href);
    setSelection('anilist', link.dataset.period);
  }
});
addEventListener('popstate', () => setSelection(...chartSelection()));
pager.addEventListener('click', event => {
  const target = event.target.closest('[data-page]');
  if (!target || Number(target.dataset.page) === page) return;
  page = Number(target.dataset.page);
  renderPage();
  feed.focus({ preventScroll: true });
  feed.scrollIntoView({ block: 'start', behavior: 'instant' });
});
refresh.addEventListener('click', () => loadRankings(true));
function checkIfVisible() {
  if (!request && document.visibilityState === 'visible' && Date.now() - lastCheck >= checkInterval) loadRankings();
}
document.addEventListener('visibilitychange', checkIfVisible);
setInterval(checkIfVisible, checkInterval);

exportButton.addEventListener('click', () => {
  const max = ranking.entries.length;
  limit.max = max;
  limit.value = Math.min(max, perPage);
  $('ratings-export-period').textContent = boardLabel() + ' · ' + dateLabel(ranking);
  exportMessage.textContent = '';
  dialog.showModal();
  limit.select();
});

function clearDownload() {
  if (!exportLink.hidden) URL.revokeObjectURL(exportLink.href);
  exportLink.hidden = true;
  exportLink.removeAttribute('href');
}

dialog.addEventListener('close', () => {
  exporting?.abort();
  clearDownload();
});
limit.addEventListener('input', () => {
  clearDownload();
  exportMessage.textContent = '';
});
exportForm.addEventListener('submit', async event => {
  event.preventDefault();
  if (exporting || !exportForm.reportValidity()) return;
  const controller = new AbortController();
  const submit = event.submitter ?? exportForm.querySelector('[type="submit"]');
  const { from, to, checkedAt, entries: all } = ranking;
  const entries = all.slice(0, limit.valueAsNumber);
  const label = boardLabel();
  const sourceName = sourceDetails[source].name;
  const catalogName = source === 'bangumi' ? 'Bangumi' : 'AniList';
  const latest = source !== 'anilist';
  const episodes = activeBoard() === 'episodes';
  exporting = controller;
  clearDownload();
  submit.disabled = true;
  limit.disabled = true;
  exportMessage.textContent = '正在生成图片…';

  try {
    const { blob, missing } = await rankingImageBlob(entries, {
      label, dates: dateLabel({ from, to }), checked: formatTime.format(checkedAt), sourceName, catalogName, latest, episodes,
      day: document.documentElement.dataset.theme === 'day', signal: controller.signal
    });
    controller.signal.throwIfAborted();
    exportLink.href = URL.createObjectURL(blob);
    exportLink.download = label.replace(' · ', '-') + '-' + to + '-前' + entries.length +
      (episodes ? '集' : latest ? '条' : '名') + '.png';
    exportLink.hidden = false;
    exportLink.click();
    exportMessage.textContent = missing ? '图片已生成，有 ' + missing + ' 张配图暂未加载。' : '图片已生成。';
  } catch {
    if (!controller.signal.aborted) exportMessage.textContent = '导出失败，请重试。';
  } finally {
    exporting = undefined;
    limit.disabled = false;
    submit.disabled = false;
  }
});

setSelection(...chartSelection());
