import { bangumiTitle, ratingTitle } from './rating-titles.mjs';
import { bangumi } from './bangumi.mjs';
import { imdbEpisodeRatings, imdbRatings } from './imdb-ratings.mjs';

const anilist = 'https://graphql.anilist.co';
const imageHost = 'https://s4.anilist.co';
const imagePrefix = '/file/anilistcdn/media/anime/';
const imagePattern = /^(?:banner|cover\/(?:large|medium))\/[A-Za-z0-9_-]+\.(?:jpe?g|png|webp)$/i;
const bangumiImageHost = 'https://lain.bgm.tv';
const bangumiImagePattern = /^\/pic\/cover\/[lms]\/[a-z0-9]{2}\/[a-z0-9]{2}\/[a-z0-9_-]+\.(?:jpe?g|png|webp)$/i;
const formats = ['TV', 'TV_SHORT', 'MOVIE', 'ONA', 'OVA', 'SPECIAL'];
const periods = new Set(['year', 'month', 'week', 'day']);
const sources = new Set(['anilist', 'imdb', 'bangumi']);
const pageSize = 50;
const maxRank = 30;
const hour = 3_600_000;
const day = 24 * hour;
const shanghaiOffset = 8 * hour;
const recent = new Map();
const pending = new Map();
const catalogFields = `id idMal countryOfOrigin title { native english romaji } bannerImage coverImage { extraLarge large }`;
const mediaFields = `${catalogFields} averageScore popularity format isAdult stats { scoreDistribution { amount } }`;
const premieresQuery = `query ($after: FuzzyDateInt!, $before: FuzzyDateInt!, $formats: [MediaFormat]) {
  Page(perPage: 30) {
    media(type: ANIME, isAdult: false, format_in: $formats, status_not: NOT_YET_RELEASED, averageScore_greater: 0,
      startDate_greater: $after, startDate_lesser: $before, sort: [SCORE_DESC, POPULARITY_DESC, ID]) { ${mediaFields} }
  }
}`;
const scheduleQuery = `query ($page: Int!, $size: Int!, $from: Int!, $to: Int!) {
  Page(page: $page, perPage: $size) {
    pageInfo { hasNextPage }
    airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: [TIME, ID]) {
      media { ${mediaFields} }
    }
  }
}`;
const latestQuery = `query ($page: Int!, $after: FuzzyDateInt!, $before: FuzzyDateInt!, $formats: [MediaFormat]) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    media(type: ANIME, isAdult: false, format_in: $formats, status_not: NOT_YET_RELEASED,
      startDate_greater: $after, startDate_lesser: $before, sort: [START_DATE_DESC, POPULARITY_DESC, ID]) {
      ${catalogFields} startDate { year month day }
    }
  }
}`;
const episodeScheduleQuery = `query ($page: Int!, $from: Int!, $to: Int!) {
  Page(page: $page, perPage: 50) {
    pageInfo { hasNextPage }
    airingSchedules(airingAt_greater: $from, airingAt_lesser: $to, sort: [TIME_DESC, ID]) {
      episode airingAt media { ${catalogFields} isAdult format }
    }
  }
}`;

function dateString(epoch) {
  return new Date(epoch).toISOString().slice(0, 10);
}

function fuzzyDate(epoch) {
  return Number(dateString(epoch).replaceAll('-', ''));
}

function dateRange(period, timestamp) {
  const date = new Date(timestamp + shanghaiOffset);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const monthDay = date.getUTCDate();
  const today = Date.UTC(year, month, monthDay);
  const starts = {
    year: Date.UTC(year, 0, 1),
    month: Date.UTC(year, month, 1),
    week: today - (date.getUTCDay() + 6) % 7 * day,
    day: today
  };
  return { start: starts[period], today };
}

export async function queryAniList(query, variables, { fullResult = false } = {}) {
  const response = await fetch(anilist, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables }),
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('AniList HTTP ' + response.status);
  }
  const result = await response.json();
  if (result.errors?.length || !result.data?.Page) throw new Error(result.errors?.[0]?.message || 'AniList response is incomplete');
  return fullResult ? result.data : result.data.Page;
}

async function scheduledWorks(start, today) {
  const from = (start - shanghaiOffset) / 1000 - 1;
  const to = (today + day - shanghaiOffset) / 1000;
  const result = new Map();
  let hasNextPage = true;
  for (let page = 1; hasNextPage; page++) {
    const data = await queryAniList(scheduleQuery, { page, size: pageSize, from, to });
    for (const { media } of data.airingSchedules) if (media) result.set(media.id, media);
    hasNextPage = data.pageInfo.hasNextPage;
  }
  return result;
}

export function imagePath(value) {
  if (!value) return null;
  const url = URL.parse(value);
  if (!url) return null;
  const file = url.pathname.slice(imagePrefix.length);
  if (url.origin !== imageHost || !url.pathname.startsWith(imagePrefix) || !imagePattern.test(file)) return null;
  return '/api/anime-rankings/image/' + file;
}

function catalogEntry(item, index) {
  return {
    id: item.id,
    rank: index + 1,
    title: ratingTitle(item),
    banner: imagePath(item.bannerImage),
    cover: imagePath(item.coverImage?.extraLarge) ?? imagePath(item.coverImage?.large)
  };
}

async function fetchRankings(period, start, today) {
  const [premieres, entries] = await Promise.all([
    queryAniList(premieresQuery, { after: fuzzyDate(start - day), before: fuzzyDate(today + day), formats }),
    period === 'year' ? new Map() : scheduledWorks(start, today)
  ]);
  for (const item of premieres.media) entries.set(item.id, item);
  return [...entries.values()]
    .filter(item => item.averageScore > 0 && !item.isAdult && formats.includes(item.format))
    .sort((a, b) => b.averageScore - a.averageScore || b.popularity - a.popularity || a.id - b.id)
    .slice(0, maxRank)
    .map((item, index) => ({
      ...catalogEntry(item, index),
      score: item.averageScore / 10,
      votes: item.stats?.scoreDistribution?.reduce((sum, part) => sum + part.amount, 0) ?? null
    }));
}

function airDate(date) {
  const { year, month, day } = date ?? {};
  return year && month && day ? dateString(Date.UTC(year, month - 1, day)) : '';
}

async function latestImdb(today) {
  const works = [];
  const after = fuzzyDate(today - 366 * day);
  const before = fuzzyDate(today + day);
  for (let page = 1; page <= 6;) {
    const pages = await Promise.all([page, page + 1].map(number =>
      queryAniList(latestQuery, { page: number, after, before, formats })));
    for (const result of pages) works.push(...result.media.filter(item => airDate(item.startDate)));
    if (!pages[1].pageInfo.hasNextPage) break;
    page += 2;
  }

  const ratings = await imdbRatings(works);
  return ratings.slice(0, maxRank).map(({ work, ratingId, score, votes }, index) => ({
    ...catalogEntry(work, index),
    score,
    votes,
    aired: airDate(work.startDate),
    url: 'https://www.imdb.com/title/' + ratingId + '/ratings/'
  }));
}

async function latestImdbEpisodes(now) {
  const schedules = [];
  const to = Math.floor(now / 1000) + 1;
  const from = to - 15 * day / 1000;
  for (let page = 1; page <= 9; page += 3) {
    const pages = await Promise.all([page, page + 1, page + 2].map(number =>
      queryAniList(episodeScheduleQuery, { page: number, from, to })));
    for (const result of pages) {
      schedules.push(...result.airingSchedules.filter(airing =>
        airing.media && !airing.media.isAdult && Number.isSafeInteger(airing.episode) && airing.episode > 0));
    }
    if (!pages[2].pageInfo.hasNextPage) break;
  }
  schedules.sort((a, b) => b.airingAt - a.airingAt || a.media.id - b.media.id);
  const ratings = await imdbEpisodeRatings(schedules);
  return ratings.slice(0, maxRank).map(({ airing, ratingId, score, votes }, index) => ({
    ...catalogEntry(airing.media, index),
    id: ratingId,
    score,
    votes,
    episode: airing.episode,
    aired: dateString(airing.airingAt * 1000 + shanghaiOffset),
    url: 'https://www.imdb.com/title/' + ratingId + '/ratings/'
  }));
}

function bangumiImage(value) {
  const url = value ? URL.parse(value) : null;
  return url?.origin === bangumiImageHost && bangumiImagePattern.test(url.pathname)
    ? '/api/anime-rankings/image/bangumi' + url.pathname : null;
}

async function bangumiMonth(month, offset = 0) {
  const params = new URLSearchParams({
    type: 2, sort: 'date', year: month.getUTCFullYear(), month: month.getUTCMonth() + 1, limit: pageSize
  });
  if (offset) params.set('offset', offset);
  const response = await bangumi('/v0/subjects?' + params, {}, 16_000);
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error('Bangumi subjects HTTP ' + response.status);
  }
  return response.json();
}

async function latestBangumi(today) {
  const cutoff = dateString(today);
  const date = new Date(today);
  const results = new Map();
  for (let lookback = 0; lookback < 12 && results.size < maxRank; lookback += 3) {
    const months = [0, 1, 2].map(i => new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - lookback - i, 1)));
    const pages = await Promise.allSettled(months.map(month => bangumiMonth(month)));
    for (const [index, first] of pages.entries()) {
      if (results.size >= maxRank) break;
      if (first.status === 'rejected') throw first.reason;
      let payload = first.value;
      let offset = 0;
      while (payload.data.length) {
        for (const item of payload.data) {
          if (!Number.isSafeInteger(item.id) || item.nsfw || !/^\d{4}-\d{2}-\d{2}$/.test(item.date) ||
              item.date > cutoff || !(item.rating?.score > 0) || !(item.rating?.total > 0)) continue;
          results.set(item.id, item);
        }
        offset += payload.data.length;
        if (offset >= payload.total || results.size >= maxRank) break;
        payload = await bangumiMonth(months[index], offset);
      }
    }
  }
  return [...results.values()]
    .sort((a, b) => b.date.localeCompare(a.date) || b.rating.total - a.rating.total || a.id - b.id)
    .slice(0, maxRank)
    .map((item, index) => ({
      id: item.id, rank: index + 1, title: bangumiTitle(item), score: item.rating.score,
      votes: item.rating.total, aired: item.date, banner: null,
      cover: bangumiImage(item.images?.large),
      url: 'https://bgm.tv/subject/' + item.id
    }));
}

function rankedSnapshot(snapshot) {
  if (snapshot.source === 'anilist') return snapshot;
  return {
    ...snapshot,
    entries: [...snapshot.entries]
      .sort((a, b) => b.score - a.score || (b.votes ?? 0) - (a.votes ?? 0))
      .map((entry, index) => ({ ...entry, rank: index + 1 }))
  };
}

export async function animeRankings(period, manual = false, source = 'anilist', db) {
  if (!sources.has(source) || (!periods.has(period) && period !== 'latest' && period !== 'episodes')) return null;
  if (source === 'anilist' && !periods.has(period)) period = 'year';
  if (source !== 'anilist') period = source === 'imdb' && period === 'episodes' ? 'episodes' : 'latest';
  const now = Date.now();
  const isDatedList = source !== 'anilist';
  const { start, today } = dateRange(isDatedList ? 'day' : period, now);
  const dates = { from: dateString(start), to: dateString(today) };
  const chart = source + ':' + period;
  const key = chart + ':1:' + dates.to;
  let previous = recent.get(chart);
  if (!previous && db) {
    const readCache = db.prepare('SELECT payload FROM ratings_source_cache WHERE source = ?');
    const cached = await readCache.bind(chart).first() ??
      (period === 'latest' ? await readCache.bind(source).first() : null);
    if (cached) previous = JSON.parse(cached.payload);
  }
  const current = previous?.key === key ? previous : null;
  const interval = manual ? 5 * 60_000 : source === 'imdb' && period === 'latest' ? day : hour;
  if (current?.retryAt > now) return rankedSnapshot(current.payload);
  if (!pending.has(key) && current?.checkedAt && now - current.checkedAt < interval &&
      current.payload.status === 'ready') return rankedSnapshot(current.payload);

  if (!pending.has(key)) {
    const request = (async () => {
      let snapshot;
      try {
        const entries = period === 'episodes' ? await latestImdbEpisodes(now) : source === 'imdb' ? await latestImdb(today)
          : source === 'bangumi' ? await latestBangumi(today) : await fetchRankings(period, start, today);
        const range = isDatedList && entries.length
          ? { from: entries.at(-1).aired, to: entries[0].aired } : dates;
        const checkedAt = Date.now();
        snapshot = { key, checkedAt, payload: { source, period, ...range, checkedAt, status: 'ready', entries } };
        if (db) {
          await db.prepare('INSERT INTO ratings_source_cache (source, payload) VALUES (?, ?) ' +
            'ON CONFLICT(source) DO UPDATE SET payload = excluded.payload').bind(chart, JSON.stringify(snapshot)).run();
        }
      } catch (error) {
        console.warn('Ratings sync failed:', chart, error.message);
        const cached = previous?.payload;
        snapshot = cached
          ? { key, checkedAt: cached.checkedAt, retryAt: Date.now() + 60_000, payload: { ...cached, status: 'stale' } }
          : { key, retryAt: Date.now() + 60_000, payload: { source, period, ...dates, checkedAt: null, status: 'unavailable', entries: [] } };
      }
      if (!recent.get(chart) || recent.get(chart).key <= key) recent.set(chart, snapshot);
    })().finally(() => pending.delete(key));
    pending.set(key, request);
  }
  return previous?.payload?.checkedAt
    ? rankedSnapshot({ ...previous.payload, status: 'refreshing' })
    : { source, period, ...dates, checkedAt: null, status: 'loading', entries: [] };
}

export async function rankingImage(file, headers) {
  const bangumiFile = file.startsWith('bangumi/') ? file.slice('bangumi'.length) : '';
  const url = imagePattern.test(file) ? imageHost + imagePrefix + file
    : bangumiImagePattern.test(bangumiFile) ? bangumiImageHost + bangumiFile : null;
  if (!url) return null;
  try {
    const response = await fetch(url, {
      redirect: 'error', signal: AbortSignal.timeout(9000)
    });
    const type = response.headers.get('Content-Type');
    if (!response.ok || !/^image\/(?:jpeg|png|webp)$/i.test(type || '')) {
      await response.body?.cancel();
      return null;
    }
    const bytes = await response.arrayBuffer();
    if (!bytes.byteLength) return null;
    return new Response(bytes, {
      headers: { ...headers, 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' }
    });
  } catch {
    return null;
  }
}
