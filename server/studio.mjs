import { animeQueryKey, defaultWatchNote, emptyStudio, favoriteLabels, genres, modes, palettes, rankLimit, tiers, watchLimit, watchSpeakerOptions, watchStatuses } from '../public/studio-model.js';
import { bangumi } from './bangumi.mjs';

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const itemId = new RegExp('^' + uuid + '$');
const mediaPath = new RegExp('^/api/studio/media/(' + uuid + ')$');
const coverPath = /^\/api\/studio\/cover\/([1-9]\d{0,9})$/;
const watchSpeakers = watchSpeakerOptions.map(([key]) => key);

function validate(data, fail) {
  const invalid = () => fail('工作台数据无效，请刷新后重试。');
  const label = (value, limit) => {
    if (typeof value !== 'string' || !value.trim() || value.length > limit) invalid();
    return value.trim();
  };
  const choice = (value, options) => {
    if (!options.includes(value)) invalid();
    return value;
  };
  const number = (value, min, max) => {
    if (!Number.isInteger(value) || value < min || value > max) invalid();
    return value;
  };
  function poster(value) {
    if (!value || typeof value.image !== 'string' || (value.image && !mediaPath.test(value.image) && !coverPath.test(value.image))) invalid();
    return { title: label(value.title, 100), image: value.image };
  }
  function records(list, max, fields) {
    if (!Array.isArray(list) || list.length > max) invalid();
    const ids = new Set();
    return list.map(value => {
      const art = poster(value);
      if (typeof value.id !== 'string' || !itemId.test(value.id) || ids.has(value.id)) invalid();
      ids.add(value.id);
      return { ...art, id: value.id, ...fields(value) };
    });
  }
  if (!data?.titles || !Array.isArray(data.favorites) || data.favorites.length !== favoriteLabels.length) invalid();
  const watchNote = data.watchNote === undefined ? defaultWatchNote() : data.watchNote;
  if (!watchNote || typeof watchNote !== 'object') invalid();
  return {
    watchNote: {
      speaker: choice(watchNote.speaker, watchSpeakers),
      variant: number(watchNote.variant, 0, 999_999)
    },
    titles: Object.fromEntries(Object.keys(modes).map(key => [key, label(data.titles[key], 64)])),
    palette: choice(data.palette, Object.keys(palettes)),
    rank: records(data.rank, rankLimit, value => ({ tier: choice(value.tier, ['', ...tiers.map(tier => tier.id)]) })),
    favorites: data.favorites.map(value => value === null ? null : poster(value)),
    watch: records(data.watch, watchLimit, value => ({
      status: choice(value.status, watchStatuses), genre: choice(value.genre, ['', ...genres]),
      episodes: number(value.episodes, 0, 10_000), minutes: number(value.minutes, 1, 600),
      year: value.year === null ? null : number(value.year, 1900, 2200)
    }))
  };
}

const searchCache = new Map();
const pendingSearches = new Map();
const coverHints = new Map();

function setBounded(cache, key, value, limit) {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > limit) cache.delete(cache.keys().next().value);
}

function officialCover(value) {
  try {
    const target = new URL(value);
    return target.origin === 'https://lain.bgm.tv' ? target.href : '';
  } catch {
    return '';
  }
}

async function fetchMatches(keyword) {
  const response = await bangumi('/v0/search/subjects?limit=12', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keyword, sort: 'match', filter: { type: [2] } }) });
  if (!response.ok) throw Error('Bangumi search failed');
  const result = await response.json();
  return result.data.filter(item => Number.isInteger(item.id) && item.id > 0).map(item => {
    const id = String(item.id);
    const small = officialCover(item.images?.small);
    const large = officialCover(item.images?.large);
    setBounded(coverHints, id, { small, large }, 1200);
    return { title: String(item.name_cn || item.name).slice(0, 100), date: item.date ?? '', image: '/api/studio/cover/' + id };
  });
}

function searchAnime(keyword) {
  const key = animeQueryKey(keyword);
  const cached = searchCache.get(key);
  if (cached && cached.until > Date.now()) return cached.results;
  if (!pendingSearches.has(key)) {
    const request = fetchMatches(key).then(results => {
      setBounded(searchCache, key, { results, until: Date.now() + (results.length ? 600_000 : 60_000) }, 128);
      return results;
    }).finally(() => pendingSearches.delete(key));
    pendingSearches.set(key, request);
  }
  return pendingSearches.get(key);
}

async function fetchCover(id, size) {
  const hint = coverHints.get(id)?.[size];
  if (hint) {
    try {
      const response = await fetch(hint, { redirect: 'error', signal: AbortSignal.timeout(2500) });
      if (response.ok) return response;
      await response.body?.cancel();
    } catch {
      // Older catalog entries can have a stale CDN path.
    }
  }
  const redirect = await bangumi('/v0/subjects/' + id + '/image?type=' + size, { redirect: 'manual' });
  const target = officialCover(redirect.headers.get('location'));
  if (!target) throw Error('Unexpected cover host');
  return fetch(target, { redirect: 'error', signal: AbortSignal.timeout(7500) });
}

export async function studioRequest(request, db, url, { json, fail, headers, readForm, readImageFile }) {
  const { pathname, searchParams } = url;
  const method = request.method;
  if (pathname === '/api/studio' && method === 'GET') {
    const row = db.prepare('SELECT revision, data FROM studio_workspace WHERE id = 1').first();
    if (!row) return json({ revision: '', workspace: emptyStudio() });
    const workspace = JSON.parse(row.data);
    if (!watchSpeakers.includes(workspace.watchNote?.speaker)) workspace.watchNote = defaultWatchNote();
    return json({ revision: row.revision, workspace });
  }
  if (pathname === '/api/studio' && method === 'PUT') {
    const form = await readForm(request, 330_000);
    let value;
    try { value = JSON.parse(form.get('workspace')); } catch { fail('工作台数据无效。'); }
    const workspace = validate(value, fail);
    const revision = crypto.randomUUID();
    const conflict = () => fail('工作台已在另一个页面修改，请刷新后再保存。', 409);
    db.transaction(() => {
      const expected = form.get('revision');
      const current = db.prepare('SELECT revision FROM studio_workspace WHERE id = 1').first();
      if (expected !== (current?.revision ?? '')) conflict();
      db.prepare('INSERT INTO studio_workspace (id, revision, data) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET revision = excluded.revision, data = excluded.data')
        .bind(revision, JSON.stringify(workspace)).run();
    });
    return json({ revision });
  }
  if (pathname === '/api/studio/media' && method === 'POST') {
    const form = await readForm(request);
    const image = await readImageFile(form.get('image'));
    if (!image) fail('请选择封面图片。');
    const id = crypto.randomUUID();
    db.prepare('INSERT INTO studio_media (id, bytes, mime) VALUES (?, ?, ?)').bind(id, image.bytes, image.mime).run();
    return json({ image: '/api/studio/media/' + id }, 201);
  }
  const photo = mediaPath.exec(pathname);
  if (photo && method === 'GET') {
    const row = db.prepare('SELECT bytes, mime FROM studio_media WHERE id = ?').bind(photo[1]).first();
    if (!row) fail('封面图片不存在。', 404);
    return new Response(row.bytes, { headers: { ...headers, 'Content-Type': row.mime, 'Cache-Control': 'private, no-store' } });
  }
  if (pathname === '/api/studio/search' && method === 'GET') {
    const keyword = searchParams.get('q')?.trim();
    if (!keyword || keyword.length > 100) fail('请输入 1 至 100 个字符的作品名。');
    try {
      return json({ results: await searchAnime(keyword) });
    } catch { fail('番组计划暂时无法搜索，可以手填名称或上传封面。', 502); }
  }
  const cover = coverPath.exec(pathname);
  if (cover && method === 'GET') {
    try {
      const requested = searchParams.get('size');
      const size = ['large', 'small'].includes(requested) ? requested : 'common';
      const response = await fetchCover(cover[1], size);
      const mime = response.headers.get('content-type');
      if (!response.ok || !['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw Error('Invalid cover');
      return new Response(response.body, { headers: { ...headers, 'Content-Type': mime, 'Cache-Control': 'private, max-age=3600' } });
    } catch { fail('番组计划的封面暂时无法加载。', 502); }
  }
  return json({ error: '制作站接口不存在。' }, 404);
}
