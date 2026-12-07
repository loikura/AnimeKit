import catalog from 'bangumi-data/dist/data.json' with { type: 'json' };
import OpenCC from 'opencc-js/t2cn';

const simplify = OpenCC.Converter({ from: 't', to: 'cn' });
const chineseOrigins = new Set(['CN', 'TW', 'HK', 'MO']);
const preferredTitles = new Map([
  [143103, '魔法使之夜'], // Bangumi subject 362551
  // These AniList entries cover multiple parts that the title catalog lists separately.
  [188034, '少女与战车：Love Love大作战！'],
  [189046, 'Re:从零开始的异世界生活 第4季'],
  [189123, '青春之箱 第2季'], // Netflix
  [195516, '药师少女的独语 第3季'], // Netflix
  [195604, '黑色四叶草第2季'], // Preferred display name. iQIYI uses 黑色四叶草 for the series.
  [199340, '青春猪头少年不会梦到亲爱好朋友'], // Bangumi subject 589284
  [206523, '拜托了偶像公主'], // Bangumi subject 622634
  [215835, '轻松优俊 Full Gate！'] // Bangumi subject 697060
]);
const byAniList = new Map();
const byMal = new Map();
const byName = new Map();
const searchByAniList = new Map();

function titleKey(title) {
  return title?.normalize('NFKC').toLowerCase().replace(/[\p{Z}\p{P}]/gu, '');
}

function indexTitle(index, key, title) {
  const previous = index.get(key);
  index.set(key, previous === undefined || previous === title ? title : null);
}

for (const item of catalog.items) {
  const title = item.titleTranslate['zh-Hans']?.[0] || item.titleTranslate['zh-Hant']?.[0];
  if (!title) continue;

  for (const site of item.sites) {
    if (site.site === 'aniList') {
      const id = Number(site.id);
      indexTitle(byAniList, id, title);
      const names = [item.title, ...Object.values(item.titleTranslate).flat()];
      const keys = names.filter(Boolean).map(name => titleKey(simplify(name)));
      searchByAniList.set(id, new Set([...(searchByAniList.get(id) ?? []), ...keys]));
    }
    else if (site.site === 'mal') indexTitle(byMal, Number(site.id), title);
  }
  indexTitle(byName, titleKey(item.title), title);
}

for (const [id, title] of preferredTitles) {
  searchByAniList.set(id, new Set([...(searchByAniList.get(id) ?? []), titleKey(title)]));
}

export function airingTitleIds(keyword, limit) {
  const query = titleKey(simplify(keyword));
  if (!query) return [];
  const matches = [];
  for (const [id, names] of searchByAniList) {
    let rank = Infinity;
    for (const name of names) {
      const offset = name.indexOf(query);
      if (offset >= 0) rank = Math.min(rank, offset * 2 + name.length - query.length);
    }
    if (Number.isFinite(rank)) matches.push({ id, rank });
  }
  return matches.sort((a, b) => a.rank - b.rank).slice(0, limit).map(match => match.id);
}

export function ratingTitle(item) {
  const original = item.title.native || item.title.english || item.title.romaji;
  const translated = preferredTitles.get(item.id) ?? byAniList.get(item.id) ??
    byMal.get(item.idMal) ?? byName.get(titleKey(item.title.native));

  if (translated) return simplify(translated);
  return chineseOrigins.has(item.countryOfOrigin) ? simplify(original) : original;
}

export function bangumiTitle(item) {
  if (item.id === 567896) return preferredTitles.get(195604);
  return item.name_cn ? simplify(item.name_cn) : ratingTitle({ title: { native: item.name } });
}
