import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rm, rename, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const mappingUrl = 'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json';
const datasetOrigin = 'https://datasets.imdbws.com/';
const datasetDir = resolve(import.meta.dirname, '..', 'data', 'ratings-cache');
const imdbId = /^tt[0-9]{7,12}$/;
const day = 86_400_000;
const downloads = new Map();
const episodeFormats = new Set(['TV', 'ONA', 'TV_SHORT']);
// Broadcast numbering differs from IMDb for these entries.
const checkedSeasons = new Map([
  [195604, { parent: 'tt7441658', season: 5, offset: 0 }],
  [210482, { parent: 'tt38268282', season: 1, offset: 1 }]
]);
let mapping;
let mappingRequest;

function loadMapping() {
  if (mapping && mapping.expires > Date.now()) return mapping;
  mappingRequest ??= refreshMapping().finally(() => { mappingRequest = undefined; });
  return mappingRequest;
}

async function refreshMapping() {
  try {
    const response = await fetch(mappingUrl, { signal: AbortSignal.timeout(18_000) });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error('IMDb mapping HTTP ' + response.status);
    }

    const byAniList = new Map();
    const byMal = new Map();
    const seasonMap = new Map();
    const seasonOwners = new Map();
    function add(index, key, id) {
      if (!Number.isSafeInteger(key)) return;
      if (!index.has(key)) index.set(key, id);
      else if (index.get(key) !== id) index.set(key, null);
    }
    for (const item of await response.json()) {
      if (item.imdb_id?.length !== 1 || !imdbId.test(item.imdb_id[0])) continue;
      const parent = item.imdb_id[0];
      add(byAniList, item.anilist_id, parent);
      add(byMal, item.mal_id, parent);
      const season = item.season?.tvdb;
      if (!Number.isSafeInteger(item.anilist_id) || !episodeFormats.has(item.type) ||
          !Number.isSafeInteger(season) || season < 1 || (item.season.tmdb && item.season.tmdb !== season)) continue;
      const key = parent + ':' + season;
      add(seasonOwners, item.anilist_id, key);
      if (!seasonMap.has(key)) seasonMap.set(key, item.anilist_id);
      else if (seasonMap.get(key) !== item.anilist_id) seasonMap.set(key, null);
    }
    if (!byAniList.size) throw new Error('IMDb mapping has no usable entries');
    const episodes = new Map();
    for (const [key, id] of seasonMap) {
      if (!id || seasonOwners.get(id) !== key) continue;
      const [parent, season] = key.split(':');
      episodes.set(id, { parent, season: Number(season), offset: 0 });
    }
    mapping = { byAniList, byMal, episodes, expires: Date.now() + day };
  } catch (error) {
    if (!mapping) throw error;
    mapping.expires = Date.now() + 15 * 60_000;
  }
  return mapping;
}

async function datasetFile(name, lifetime) {
  const path = resolve(datasetDir, name);
  const existing = await stat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error;
  });
  if (existing?.size && Date.now() - existing.mtimeMs < lifetime) return path;
  if (!downloads.has(name)) {
    const request = (async () => {
      await mkdir(datasetDir, { recursive: true });
      const temporary = path + '.' + process.pid + '.part';
      try {
        const response = await fetch(datasetOrigin + name, { signal: AbortSignal.timeout(180_000) });
        if (!response.ok || !response.body) {
          await response.body?.cancel();
          throw new Error('IMDb dataset HTTP ' + response.status);
        }
        await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
        await rename(temporary, path);
        return path;
      } finally {
        await rm(temporary, { force: true });
      }
    })().finally(() => downloads.delete(name));
    downloads.set(name, request);
  }
  return downloads.get(name);
}

async function readTable(path, header, readLine) {
  const reader = Readable.toWeb(createReadStream(path)).pipeThrough(new DecompressionStream('gzip'))
    .pipeThrough(new TextDecoderStream()).getReader();
  let pendingLine = '';
  let headerSeen = false;

  function consume(line) {
    if (!headerSeen) {
      if (line.trim() !== header) throw new Error('Unexpected IMDb dataset header');
      headerSeen = true;
      return;
    }
    readLine(line);
  }

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (pendingLine + value).split('\n');
      pendingLine = lines.pop();
      for (const line of lines) consume(line);
    }
    if (pendingLine) consume(pendingLine);
    if (!headerSeen) throw new Error('IMDb dataset is empty');
  } catch (error) {
    await reader.cancel().catch(() => {});
    await rm(path, { force: true }).catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

async function readScores(ids, ratingsFile) {
  const scores = new Map();
  if (!ids.size) return scores;
  await readTable(ratingsFile, 'tconst\taverageRating\tnumVotes', line => {
    const firstTab = line.indexOf('\t');
    const id = line.slice(0, firstTab);
    if (!ids.has(id)) return;
    const [score, votes] = line.slice(firstTab + 1).split('\t').map(Number);
    if (score > 0 && score <= 10 && Number.isSafeInteger(votes) && votes > 0) scores.set(id, { score, votes });
  });
  return scores;
}

function ratingsFile() {
  return datasetFile('title.ratings.tsv.gz', 12 * 60 * 60_000);
}

export async function imdbRatings(works) {
  const [{ byAniList, byMal }, file] = await Promise.all([loadMapping(), ratingsFile()]);
  const matched = new Map();
  for (const work of works) {
    const id = byAniList.has(work.id) ? byAniList.get(work.id) : byMal.get(work.idMal);
    if (id && !matched.has(id)) matched.set(id, work);
  }
  const scores = await readScores(new Set(matched.keys()), file);
  const ratings = [];
  for (const [id, work] of matched) {
    const score = scores.get(id);
    if (score) ratings.push({ work, ratingId: id, ...score });
  }
  return ratings;
}

export async function imdbEpisodeRatings(schedules) {
  const [{ episodes }, episodeFile, scoreFile] = await Promise.all([
    loadMapping(), datasetFile('title.episode.tsv.gz', day), ratingsFile()
  ]);
  const requested = new Map();
  const parents = new Set();
  for (const airing of schedules) {
    const known = checkedSeasons.has(airing.media.id);
    const mapping = checkedSeasons.get(airing.media.id) ?? episodes.get(airing.media.id);
    if (!mapping) continue;
    const { parent, season, offset } = mapping;
    const key = parent + ':' + season + ':' + (airing.episode + offset);
    if (!requested.has(key)) requested.set(key, { ...airing, parent, season, known });
    parents.add(parent);
  }
  const seasonByTitle = new Map();
  const byEpisode = new Map();
  await readTable(episodeFile, 'tconst\tparentTconst\tseasonNumber\tepisodeNumber', line => {
    const firstTab = line.indexOf('\t');
    const secondTab = line.indexOf('\t', firstTab + 1);
    const parent = line.slice(firstTab + 1, secondTab);
    if (!parents.has(parent)) return;
    const [season, episode] = line.slice(secondTab + 1).split('\t').map(Number);
    if (!Number.isSafeInteger(season) || season < 1) return;
    seasonByTitle.set(parent, Math.max(season, seasonByTitle.get(parent) ?? 0));
    const key = parent + ':' + season + ':' + episode;
    if (requested.has(key)) {
      const id = line.slice(0, firstTab);
      byEpisode.set(key, !byEpisode.has(key) || byEpisode.get(key) === id ? id : null);
    }
  });
  const matched = new Map();
  for (const [key, airing] of requested) {
    const id = byEpisode.get(key);
    if (id && (airing.known || seasonByTitle.get(airing.parent) === airing.season)) matched.set(id, airing);
  }
  const scores = await readScores(new Set(matched.keys()), scoreFile);
  return [...matched.entries()].flatMap(([ratingId, airing]) => {
    const score = scores.get(ratingId);
    return score ? [{ airing, ratingId, ...score }] : [];
  });
}
