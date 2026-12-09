import { watchCast } from './studio-cast.js';

export const modes = { rank: '从夯到拉', watch: '我的追番档案', favorites: '动画生涯喜好表' };
export const tiers = [
  { id: 'hang', name: '夯', ink: '#ad354a', wash: '#fae9e8' },
  { id: 'top', name: '顶级', ink: '#b7562d', wash: '#faeee3' },
  { id: 'above', name: '人上人', ink: '#80641f', wash: '#f6efdc' },
  { id: 'npc', name: 'NPC', ink: '#466a4e', wash: '#e9f1e7' },
  { id: 'bottom', name: '拉完了', ink: '#4a5770', wash: '#eaeef7' }
];
export const favoriteLabels = ['入坑作','最喜欢','看最多次','最想安利','最佳剧情','最佳画面','最佳配乐','最佳配音','最治愈','最感动','最虐心','最被低估','最过誉','最离谱','最讨厌'];
export const genres = ['奇幻','恋爱','战斗','校园','搞笑','日常'];
export const watchStatuses = ['想看','在看','看完','搁置'];
export const palettes = { plum: { name: '暮紫', ink: '#765286', paper: '#faf4ef' }, blue: { name: '冰蓝', ink: '#375c9a', paper: '#f0f4fc' }, red: { name: '朱砂', ink: '#a7474d', paper: '#fff0eb' } };
export const rankLimit = 100;
export const watchLimit = 500;

export function emptyStudio() {
  return { titles: { ...modes }, palette: 'plum', watchNote: defaultWatchNote(), rank: [], favorites: favoriteLabels.map(() => null), watch: [] };
}

export const watchSpeakerOptions = [['auto', '按记录自动选择'], ...Object.entries(watchCast).map(([key, value]) => [key, value.name])];

export function defaultWatchNote() {
  return { speaker: 'auto', variant: 0 };
}

export function currentWatchYear(date = new Date()) {
  return Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Shanghai' }).format(date));
}

export function watchStats(records) {
  const counts = genres.map(() => 0);
  const years = new Map();
  let episodes = 0, minutes = 0;
  for (const record of records) {
    const index = genres.indexOf(record.genre);
    if (index >= 0) counts[index]++;
    const watched = Number(record.episodes);
    if (!Number.isFinite(watched) || watched <= 0) continue;
    episodes += watched;
    const duration = Number(record.minutes);
    if (Number.isFinite(duration) && duration > 0) minutes += watched * duration;
    const year = Number(record.year);
    if (Number.isInteger(year) && year > 0) years.set(year, (years.get(year) ?? 0) + 1);
  }
  const most = [...years].sort(([yearA, countA], [yearB, countB]) => countB - countA || yearB - yearA)[0]?.[0];
  return { counts, cards: [
    ['已记录作品', records.length], ['已看集数', episodes],
    ['估计已看小时', Math.round(minutes / 60 * 10) / 10], ['看番最多年份', most ?? '—']
  ] };
}

function pickWatchSpeaker(data, seed) {
  const { total, episodes, planned, paused, favorite } = data;
  if (!total) return 'relaxed';
  if (!episodes) return planned <= 1 ? 'relaxed' : 'planner';
  if (paused > total / 2) return 'relaxed';
  if (!favorite) return episodes >= 100 ? 'detail' : 'relaxed';
  const candidates = Object.values(watchCast).filter(actor => actor.genre === favorite);
  return candidates.length ? candidates[seed % candidates.length].id : 'detail';
}

function blankLines(speaker) {
  if (speaker === 'relaxed') return [
    '档案空着啊。那先歇会儿，连番都没开，催什么进度。',
    '零部，零集。好一张干净的纸，翻个面还能当午睡垫。',
    '今天的追番记录是零。记账的人可以下班了吧？',
    '一部都没登记。行，先把这页夹好，别让它被拿去抄欠账。'
  ];
  if (speaker === 'detail') return [
    '确认过了，零部作品、零集进度。至少先写一个番名再催我结账吧！',
    '这是追番档案，为什么翻开比我刚领到的工资单还空啊！',
    '目前还没有记录。第一部登记以后，我就能给你算进度了。',
    '作品栏为空，集数也是零。等等，谁在旁边先签了完工？'
  ];
  return [
    '连第一部番都没挑好？那先把零食摆出来，我负责试吃。',
    '进度是零，点心也没有。这页留白到底是给谁加菜的？',
    '一部都没开啊。遥控器给我，你去拿点吃的再回来。',
    '片单空得能晒太阳。先记一部，我还等着看下集预告呢。'
  ];
}

function recordedLines(speaker, data) {
  const { total, episodes, finished, planned, paused, favorite, favoriteCount, distinct, hours, year } = data;
  const genre = favorite ? '「' + favorite + '」有 ' + favoriteCount + ' 部' : '类型还没归类';
  const workload = episodes ? '已看 ' + episodes + ' 集' : '播放进度还是零';
  if (speaker === 'relaxed') return [
    total + ' 部里，' + genre + '，' + workload + '。这页可以合上了吧？账本也要放假。',
    '账上记了 ' + total + ' 部，想看的还有 ' + planned + ' 部。' + genre + '，先挑一部开播，别光加待办。',
    '看了 ' + episodes + ' 集，约 ' + hours + ' 小时。' + genre + '，挑片真有毅力，分我一点用来交房租。',
    total + ' 部收了 ' + finished + ' 部，' + paused + ' 部搁置。' + genre + '。剩下的慢慢看，遥控器又不会催账。'
  ];
  if (speaker === 'detail') return [
    '我对过了，' + total + ' 部、' + episodes + ' 集，完结 ' + finished + ' 部。' + genre + '。这回总可以别让我重算了吧？',
    '片单里有 ' + planned + ' 部想看、' + paused + ' 部搁置。' + genre + '。总计 ' + total + ' 部，麻烦别把待看算成看完啊！',
    (year ? '看番最多的是 ' + year + ' 年。' : '这页还没记下有观看进度的年份。') +
      '共 ' + total + ' 部，' + genre + '。我已经把账本核对过了！',
    '估算看了 ' + hours + ' 小时，逐集数是 ' + episodes + ' 集。' + genre + '，总计 ' + distinct + ' 种已标类型。眼镜差点数花了！'
  ];
  return [
    '已经看了 ' + episodes + ' 集，片单还记了 ' + total + ' 部。' + genre + '，谁拿遥控器，谁负责续零食！',
    '追完 ' + finished + ' 部啦，整页有 ' + total + ' 部。' + genre + '。庆祝用的甜品先记账，别写我的名字。',
    '还有 ' + planned + ' 部等着开播，' + genre + '。' + total + ' 部的片单够长了，先把我的零食拿来。',
    '番看了 ' + episodes + ' 集，分了 ' + distinct + ' 种已标类型，' + genre + '。我要是挑中一部，你就把遥控器交出来。'
  ];
}

export function watchComment(records, stats = watchStats(records), settings = defaultWatchNote()) {
  const top = stats.counts.indexOf(Math.max(...stats.counts));
  const favoriteCount = stats.counts[top];
  const data = {
    total: records.length,
    episodes: stats.cards[1][1],
    hours: stats.cards[2][1],
    year: typeof stats.cards[3][1] === 'number' ? stats.cards[3][1] : null,
    finished: records.filter(record => record.status === '看完').length,
    planned: records.filter(record => record.status === '想看').length,
    paused: records.filter(record => record.status === '搁置').length,
    favorite: favoriteCount ? genres[top] : '',
    favoriteCount,
    distinct: stats.counts.filter(Boolean).length
  };
  const seed = data.total * 13 + data.episodes * 7 + data.finished * 11 +
    stats.counts.reduce((sum, value, index) => sum + value * (index + 1), 0);
  const speaker = Object.hasOwn(watchCast, settings.speaker) ? settings.speaker : pickWatchSpeaker(data, seed);
  const actor = watchCast[speaker];
  const variant = Number.isInteger(settings.variant) && settings.variant > 0 ? settings.variant : 0;
  let lines;
  if (!actor.lines) {
    lines = data.total ? recordedLines(speaker, data) : blankLines(speaker);
  } else if (actor.fixed || !data.total) {
    lines = [actor.empty];
  } else {
    const formatted = { ...data, genre: favoriteCount ? '「' + data.favorite + '」有 ' + favoriteCount + ' 部' : '还未标记类型' };
    lines = actor.lines.map(line => line.replace(/\{(\w+)\}/gu, (_, field) => formatted[field]));
  }
  return { ...actor, speaker, canReroll: lines.length > 1, text: lines[(seed + variant) % lines.length] };
}

export function studioCover(url, size = 'large') {
  return url.startsWith('/api/studio/cover/') ? url + '?size=' + size : url;
}

export function animeQueryKey(query) {
  return query.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function workspaceSignature(workspace) {
  const rank = [...workspace.rank].sort((left, right) => left.tier.localeCompare(right.tier));
  const keys = [
    'palette', 'watchNote', 'speaker', 'variant', 'rank', 'favorites', 'watch', 'id', 'title', 'image', 'tier',
    'status', 'genre', 'episodes', 'minutes', 'year'
  ];
  return JSON.stringify({ ...workspace, rank }, keys);
}
