import { adminHeaders, api, isAdmin, prepareImage } from './site.js';
import { drawRadar, exportStudio, watchHandwriting } from './studio-export.js';
import { watchSpeakerGroups } from './studio-cast.js';
import { animeQueryKey, currentWatchYear, emptyStudio, favoriteLabels, genres, modes, palettes, rankLimit, studioCover, tiers, watchComment, watchLimit, watchStats, watchStatuses, workspaceSignature } from './studio-model.js';

const $ = id => document.getElementById('studio-' + id);
const paper = $('paper');
const workbench = document.querySelector('.studio-workbench');
const library = $('library');
const inspector = $('inspector');
const leaveDialog = $('leave');
const properties = $('properties');
const modesBar = document.querySelector('.studio-modes');
const selected = { rank: null, favorites: 0, watch: null };
const animeResults = new Map();

let mode = 'rank';
let workspace = emptyStudio();
let savedWorkspace = structuredClone(workspace);
let savedSignature = workspaceSignature(workspace);
let revision = '';
let ready = false;
let loadVersion = 0;
let dirty = false;
let saving = false;
let exporting = false;
let draggedId = '';
let rankSource;
let pendingRoute;

function el(tag, cls, content) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (content != null) node.textContent = content;
  return node;
}

function button(label, cls, handler) {
  const node = el('button', cls, label);
  node.type = 'button';
  node.addEventListener('click', handler);
  return node;
}

function notice(message, error = false) {
  const status = $('status');
  status.textContent = message;
  status.classList.toggle('studio-error', error);
}

function updateActions() {
  $('save').disabled = !ready || !dirty || saving;
  $('leave-save').disabled = !ready || saving;
  $('leave-cancel').disabled = saving;
  $('export').disabled = !ready || exporting;
  $('add').hidden = !ready || mode !== 'watch';
}

function rememberSaved(data) {
  savedWorkspace = data;
  savedSignature = workspaceSignature(data);
  dirty = workspaceSignature(workspace) !== savedSignature;
}

function edited() {
  dirty = workspaceSignature(workspace) !== savedSignature;
  notice(dirty ? '有未保存的改动。' : '工作台与上次保存一致。');
  updateActions();
}

function choose(id, showInspector = false) {
  selected[mode] = id;
  redraw();
  if (showInspector && ready && matchMedia('(max-width: 43rem)').matches) {
    inspector.parentElement.scrollIntoView({ block: 'start' });
  }
}

function poster(card, className, onClick, size) {
  const frame = button(undefined, className, onClick);
  frame.disabled = !ready;
  if (card?.image) {
    const img = el('img');
    img.src = studioCover(card.image, size);
    img.alt = '';
    img.loading = 'lazy';
    img.draggable = false;
    img.addEventListener('error', () => { img.hidden = true; });
    frame.append(img);
  }
  frame.append(el('span', 'studio-poster-name', card?.title ?? '＋'));
  return frame;
}

function rankPoster(card) {
  const tile = poster(card, 'studio-poster', () => choose(card.id, true));
  tile.setAttribute('aria-pressed', String(selected.rank === card.id));
  tile.dataset.rankId = card.id;
  tile.draggable = ready;
  tile.addEventListener('dragstart', event => {
    draggedId = card.id;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', card.title);
  });
  tile.addEventListener('dragend', () => {
    draggedId = '';
    document.querySelectorAll('.studio-drop').forEach(zone => zone.classList.remove('studio-drop'));
  });
  return tile;
}

function dropZone(zone, tier) {
  zone.addEventListener('dragover', event => {
    if (!ready || !draggedId) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    zone.classList.add('studio-drop');
  });
  zone.addEventListener('dragleave', event => {
    if (!zone.contains(event.relatedTarget)) zone.classList.remove('studio-drop');
  });
  zone.addEventListener('drop', event => {
    if (!ready || !draggedId) return;
    event.preventDefault();
    zone.classList.remove('studio-drop');
    const before = event.target.closest('[data-rank-id]')?.dataset.rankId;
    const index = workspace.rank.findIndex(card => card.id === draggedId);
    const id = draggedId;
    draggedId = '';
    if (before === id || index < 0) return;
    const [card] = workspace.rank.splice(index, 1);
    card.tier = tier;
    const destination = workspace.rank.findIndex(item => item.id === before);
    workspace.rank.splice(destination < 0 ? workspace.rank.length : destination, 0, card);
    edited();
    choose(id);
  });
}

function renderLibrary() {
  library.replaceChildren();
  $('library-title').textContent = { rank: '海报素材', favorites: '喜好分类', watch: '看番记录' }[mode];
  if (mode === 'rank') {
    if (ready) library.append(rankLibrarySource());
    library.append(el('h3', 'studio-bin-title', '待排名'));
    const bin = el('div', 'studio-bin');
    const unranked = workspace.rank.filter(card => !card.tier);
    if (!unranked.length) bin.append(el('p', 'studio-hint', '选中搜番结果或上传封面，再拖进对应等级。'));
    else bin.append(...unranked.map(rankPoster));
    dropZone(bin, '');
    library.append(bin);
  } else if (mode === 'favorites') {
    favoriteLabels.forEach((label, index) => {
      const tile = button(label, 'studio-layer', () => choose(index, true));
      tile.setAttribute('aria-pressed', String(selected.favorites === index));
      if (workspace.favorites[index]) tile.append(el('small', '', '已填'));
      library.append(tile);
    });
  } else {
    if (!workspace.watch.length) library.append(el('p', 'studio-hint', '还没有看番记录。'));
    [...workspace.watch].reverse().forEach(card => {
      const row = button(card.title, 'studio-layer', () => choose(card.id, true));
      row.setAttribute('aria-pressed', String(selected.watch === card.id));
      row.append(el('small', '', card.year ? card.status + ' · ' + card.year : card.status));
      library.append(row);
    });
  }
}

function renderPaper() {
  paper.dataset.palette = workspace.palette;
  paper.replaceChildren();
  if (mode === 'rank') {
    const board = el('div', 'studio-rank');
    tiers.forEach(tier => {
      const row = el('div', 'studio-tier');
      row.dataset.tier = tier.id;
      const label = el('h3', 'studio-tier-name', tier.name);
      const slot = el('div', 'studio-tier-items');
      const cards = workspace.rank.filter(card => card.tier === tier.id);
      if (cards.length) slot.append(...cards.map(rankPoster));
      else slot.append(el('span', 'studio-drop-hint', '拖入海报'));
      dropZone(slot, tier.id);
      row.append(label, slot);
      board.append(row);
    });
    paper.append(board);
  } else if (mode === 'favorites') {
    const grid = el('div', 'studio-grid');
    favoriteLabels.forEach((label, index) => {
      const slot = el('div', 'studio-favorite');
      const tile = poster(workspace.favorites[index], 'studio-poster', () => choose(index, true));
      tile.setAttribute('aria-label', label + ' ' + (workspace.favorites[index]?.title ?? '未填写'));
      tile.setAttribute('aria-pressed', String(index === selected.favorites));
      slot.append(el('h3', '', label), tile);
      grid.append(slot);
    });
    paper.append(grid);
  } else {
    const stats = watchStats(workspace.watch);
    const overview = el('div', 'studio-overview');
    const total = el('div', 'studio-total');
    total.append(el('strong', '', stats.cards[0][1]), el('span', '', '部作品'));
    const radar = el('canvas', 'studio-radar');
    radar.width = 420;
    radar.height = 258;
    radar.setAttribute('role', 'img');
    radar.setAttribute('aria-label', genres.map((genre, i) => genre + ' ' + stats.counts[i] + ' 部').join('，'));
    drawRadar(radar.getContext('2d'), stats.counts, palettes[workspace.palette].ink, 0, 0, 420, 258);
    overview.append(total, radar);
    const boxes = el('div', 'studio-stats');
    stats.cards.forEach(([label, value]) => {
      const box = el('div');
      box.append(el('strong', '', value), el('span', '', label));
      boxes.append(box);
    });
    const comment = watchComment(workspace.watch, stats, workspace.watchNote);
    const remark = el('section', 'studio-watch-remark');
    remark.setAttribute('aria-label', comment.name + '的留言');
    const review = el('blockquote', 'studio-watch-comment');
    review.style.fontFamily = watchHandwriting(comment);
    const reroll = properties.querySelector('.studio-watch-reroll');
    if (reroll) {
      reroll.disabled = !comment.canReroll;
      reroll.title = comment.fixed ? comment.name + '的固定留言' : comment.canReroll ? '' : '添加追番记录后可换一句';
    }
    review.append(el('p', '', comment.text), el('cite', '', '—— ' + comment.name));
    remark.append(review);
    if (comment.image) {
      const credit = el('a', 'studio-watch-avatar');
      credit.href = comment.source;
      credit.target = '_blank';
      credit.rel = 'noopener noreferrer';
      credit.title = comment.name + '原图 · ' + comment.credit;
      const avatar = new Image();
      avatar.src = comment.image;
      avatar.alt = comment.name;
      credit.append(avatar);
      remark.append(credit);
    }
    paper.append(overview, boxes, remark, el('p', 'studio-paper-note', '时长按已看集数与单集分钟数估算'));
  }
}

function control(parent, label, node) {
  const field = el('label', 'studio-field', label);
  field.append(node);
  parent.append(field);
  return node;
}

function input(type, value = '') {
  const node = el('input');
  node.type = type;
  node.value = value;
  return node;
}

function select(options, value) {
  const node = el('select');
  for (const [key, label] of options) {
    const option = el('option', '', label);
    option.value = key;
    node.append(option);
  }
  node.value = value;
  return node;
}

function watchSpeakerSelect(value) {
  const node = select([['auto', '按记录自动选择']], value);
  for (const [name, characters] of watchSpeakerGroups) {
    const group = el('optgroup');
    group.label = name;
    group.append(...select(characters).options);
    node.append(group);
  }
  node.value = value;
  return node;
}

function renderProperties() {
  properties.replaceChildren();
  if (!ready) return;
  const palette = control(properties, '成图配色', select(Object.entries(palettes).map(([key, value]) => [key, value.name]), workspace.palette));
  palette.addEventListener('change', () => {
    workspace.palette = palette.value;
    edited();
    renderPaper();
  });
  if (mode !== 'watch') return;
  const speaker = control(properties, '留言角色', watchSpeakerSelect(workspace.watchNote.speaker));
  speaker.addEventListener('change', () => {
    workspace.watchNote = { speaker: speaker.value, variant: 0 };
    edited();
    renderPaper();
  });
  properties.append(button('换一句', 'outline studio-watch-reroll', () => {
    workspace.watchNote.variant = (workspace.watchNote.variant + 1) % 1_000_000;
    edited();
    renderPaper();
  }));
}


function animeSearch(onPick) {
  const block = el('div', 'studio-anime-search');
  const form = el('form', 'studio-search');
  const keyword = input('search');
  keyword.placeholder = '番剧名';
  keyword.maxLength = 100;
  keyword.required = true;
  keyword.setAttribute('aria-label', '在番组计划搜索动画');
  const search = el('button', 'outline', '搜番');
  search.type = 'submit';
  form.append(keyword, search);

  const status = el('p', 'studio-hint');
  status.hidden = true;
  status.setAttribute('role', 'status');
  const results = el('div', 'studio-search-results');
  block.append(form, status, results);
  let timer;
  let active;
  let showing = '';

  function message(value) {
    status.textContent = value;
    status.hidden = !value;
  }

  function render(key, matches) {
    showing = key;
    message(matches.length ? '' : '没有找到匹配的番剧。');
    results.replaceChildren(...matches.map(match => {
      const item = poster(match, 'studio-search-item', () => onPick(match), 'small');
      item.append(el('small', '', String(match.date ?? '').slice(0, 4)));
      return item;
    }));
  }

  async function run() {
    clearTimeout(timer);
    const query = keyword.value.trim();
    const key = animeQueryKey(query);
    if (!ready || !block.isConnected || !key || active?.key === key || showing === key) return;
    active?.controller.abort();
    active = undefined;
    const cached = animeResults.get(key);
    if (cached && cached.until > Date.now()) {
      render(key, cached.matches);
      return;
    }
    const request = { key, controller: new AbortController() };
    active = request;
    showing = '';
    results.replaceChildren();
    message('正在搜番…');
    try {
      const { results: matches } = await api('studio/search?q=' + encodeURIComponent(query), { signal: request.controller.signal });
      if (active !== request) return;
      animeResults.delete(key);
      animeResults.set(key, { matches, until: Date.now() + (matches.length ? 600_000 : 60_000) });
      if (animeResults.size > 32) animeResults.delete(animeResults.keys().next().value);
      render(key, matches);
    } catch (error) {
      if (active === request && error.name !== 'AbortError') message(error.message);
    } finally {
      if (active === request) active = undefined;
    }
  }

  function queue(composing) {
    clearTimeout(timer);
    const key = animeQueryKey(keyword.value);
    if (active && active.key !== key) {
      active.controller.abort();
      active = undefined;
    }
    if (key !== showing) {
      showing = '';
      results.replaceChildren();
      message('');
    }
    if (!composing && [...key].length >= 2) timer = setTimeout(run, 240);
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    run();
  });
  keyword.addEventListener('input', event => queue(event.isComposing));
  keyword.addEventListener('compositionend', () => queue(false));
  return block;
}

function filePicker() {
  const file = input('file');
  file.accept = 'image/jpeg,image/png,image/webp';
  return file;
}

async function uploadCover(picture) {
  notice('正在上传封面…');
  const data = new FormData();
  data.set('image', await prepareImage(picture));
  return (await api('studio/media', { method: 'POST', headers: adminHeaders(), body: data })).image;
}

function coverTitle(picture) {
  return picture.name.replace(/\.[^.]+$/u, '').trim().slice(0, 100) || '本地封面';
}

function addRankPoster(card) {
  if (!ready) return;
  if (workspace.rank.length >= rankLimit) {
    notice('已达到海报数量上限。', true);
    return;
  }
  const id = crypto.randomUUID();
  workspace.rank.push({ id, title: card.title, image: card.image, tier: '' });
  selected.rank = id;
  edited();
  redraw();
}

function rankLibrarySource() {
  if (rankSource) return rankSource;
  rankSource = el('div', 'studio-rank-source');
  const file = filePicker();
  rankSource.append(animeSearch(addRankPoster));
  control(rankSource, '上传本地封面', file);
  file.addEventListener('change', async () => {
    const picture = file.files[0];
    const target = workspace;
    if (!picture || !ready) return;
    if (workspace.rank.length >= rankLimit) {
      notice('已达到海报数量上限。', true);
      file.value = '';
      return;
    }
    file.disabled = true;
    try {
      const image = await uploadCover(picture);
      if (ready && workspace === target) addRankPoster({ title: coverTitle(picture), image });
    } catch (error) {
      if (workspace === target) notice(error.message, true);
    } finally {
      file.disabled = false;
      file.value = '';
    }
  });
  return rankSource;
}

function titleField(parent, value, apply) {
  const name = control(parent, '作品名', input('text', value));
  name.maxLength = 100;
  name.addEventListener('change', () => apply(name));
  name.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) {
      event.preventDefault();
      name.blur();
    }
  });
  return name;
}

function refreshArt() {
  edited();
  renderPaper();
  renderLibrary();
}

function renderRankInspector() {
  const card = workspace.rank.find(item => item.id === selected.rank);
  if (!card) {
    inspector.append(el('p', 'studio-hint', '选中一张海报即可调整属性。'));
    return;
  }
  inspector.append(el('h3', '', '海报属性'));
  titleField(inspector, card.title, name => {
    name.value = name.value.trim() || card.title;
    if (name.value === card.title) return;
    card.title = name.value;
    refreshArt();
  });
  const tier = control(inspector, '放置位置', select([['', '待排名素材'], ...tiers.map(item => [item.id, item.name])], card.tier));
  tier.addEventListener('change', () => {
    card.tier = tier.value;
    refreshArt();
  });
  inspector.append(button('删除海报', 'outline studio-remove', () => {
    workspace.rank = workspace.rank.filter(item => item.id !== card.id);
    selected.rank = null;
    edited();
    redraw();
  }));
}

function renderFavoriteInspector() {
  const key = selected.favorites;
  const previous = workspace.favorites[key];
  inspector.append(el('h3', '', favoriteLabels[key]));
  const clear = button('清空格子', 'outline studio-remove', () => {
    workspace.favorites[key] = null;
    edited();
    redraw();
  });
  clear.hidden = !previous;

  function fill(posterData) {
    workspace.favorites[key] = posterData;
    if (mode === 'favorites' && selected.favorites === key) {
      edited();
      redraw();
    } else refreshArt();
  }

  inspector.append(animeSearch(match => fill({ title: match.title, image: match.image })));
  const name = titleField(inspector, previous?.title ?? '', field => {
    const card = workspace.favorites[key];
    const title = field.value.trim();
    if (!title) {
      field.value = card?.title ?? '';
      return;
    }
    if (title === card?.title) return;
    workspace.favorites[key] = { title, image: card?.image ?? '' };
    clear.hidden = false;
    refreshArt();
  });

  const file = control(inspector, '上传本地封面', filePicker());
  file.addEventListener('change', async () => {
    const picture = file.files[0];
    if (!picture || !ready) return;
    const target = workspace;
    const card = workspace.favorites[key];
    file.disabled = true;
    try {
      const image = await uploadCover(picture);
      if (workspace === target && workspace.favorites[key] === card && ready) {
        fill({ title: name.value.trim() || coverTitle(picture), image });
      }
    } catch (error) {
      if (workspace === target) notice(error.message, true);
    } finally {
      file.value = '';
      file.disabled = false;
    }
  });
  inspector.append(clear);
}

function renderWatchInspector() {
  const key = selected.watch;
  const card = workspace.watch.find(item => item.id === key);
  const form = el('form', 'studio-item-form');
  const name = control(form, '作品名', input('text', card?.title ?? ''));
  name.required = true;
  name.maxLength = 100;
  const search = animeSearch(match => {
    name.value = match.title;
    name.focus();
  });
  const status = control(form, '看番状态', select(watchStatuses.map(item => [item, item]), card?.status ?? '想看'));
  const genre = control(form, '主要类型', select([['','未分类'], ...genres.map(item => [item,item])], card?.genre ?? ''));
  const episodes = control(form, '已看集数', input('number', card?.episodes ?? 0));
  episodes.min = 0; episodes.max = 10000; episodes.required = true;
  const minutes = control(form, '每集约几分钟', input('number', card?.minutes ?? 24));
  minutes.min = 1; minutes.max = 600; minutes.required = true;
  const year = control(form, '观看年份', input('number', card ? (card.year ?? '') : currentWatchYear()));
  year.min = 1900; year.max = 2200;
  const apply = el('button', 'primary', card ? '应用更改' : '添加记录');
  apply.type = 'submit';
  const tools = el('div', 'studio-edit-actions');
  tools.append(apply);
  if (card) tools.append(button('移除', 'outline', () => {
    workspace.watch = workspace.watch.filter(item => item.id !== key);
    selected.watch = null;
    edited();
    redraw();
  }));
  form.append(tools);
  form.addEventListener('submit', event => {
    event.preventDefault();
    const title = name.value.trim();
    if (!title || !ready) return;
    if (!card && workspace.watch.length >= watchLimit) {
      notice('这个列表已达到容量上限。', true);
      return;
    }
    const values = { title, image: card?.image ?? '', status: status.value, genre: genre.value,
      episodes: episodes.valueAsNumber, minutes: minutes.valueAsNumber, year: year.value ? year.valueAsNumber : null };
    if (card) Object.assign(card, values);
    else {
      values.id = crypto.randomUUID();
      workspace.watch.push(values);
      selected.watch = values.id;
    }
    edited();
    redraw();
  });
  inspector.append(el('h3', '', card ? '编辑看番' : '新增看番'), search, form);
}

function renderInspector() {
  inspector.replaceChildren();
  if (!ready) {
    inspector.append(el('p', 'studio-hint', '登录后可以填写内容、上传封面和保存进度。'));
    return;
  }
  if (mode === 'rank') renderRankInspector();
  else if (mode === 'favorites') renderFavoriteInspector();
  else renderWatchInspector();
}

function redraw() {
  workbench.dataset.mode = mode;
  renderProperties();
  renderPaper();
  renderLibrary();
  renderInspector();
  updateActions();
}

async function sessionChanged() {
  if (ready && isAdmin()) return;
  const version = ++loadVersion;
  if (!isAdmin()) {
    ready = false;
    rankSource = undefined;
    workspace = emptyStudio();
    rememberSaved(structuredClone(workspace));
    selected.rank = selected.watch = null;
    selected.favorites = 0;
    notice('从站长入口登录后开始编辑。');
    redraw();
    return;
  }
  notice('正在打开工作台…');
  try {
    const result = await api('studio');
    if (version !== loadVersion || !isAdmin()) return;
    workspace = { ...emptyStudio(), ...result.workspace };
    rememberSaved(structuredClone(workspace));
    revision = result.revision;
    ready = true;
    notice('工作台已打开。');
    redraw();
  } catch (error) {
    if (version === loadVersion) notice(error.message, true);
  }
}

modesBar.addEventListener('click', event => {
  const control = event.target.closest('[data-mode]');
  if (!control || control.dataset.mode === mode) return;
  mode = control.dataset.mode;
  for (const item of modesBar.querySelectorAll('[data-mode]')) item.setAttribute('aria-pressed', String(item === control));
  redraw();
});

$('add').addEventListener('click', () => {
  choose(null, true);
  inspector.querySelector('.studio-item-form input')?.focus();
});

async function saveWorkspace() {
  if (!ready || saving) return false;
  if (!dirty) return true;
  saving = true;
  const target = workspace;
  const snapshot = structuredClone(workspace);
  const body = new FormData();
  body.set('workspace', JSON.stringify(snapshot));
  body.set('revision', revision);
  updateActions();
  try {
    const result = await api('studio', { method: 'PUT', headers: adminHeaders(), body });
    if (workspace !== target) return false;
    revision = result.revision;
    rememberSaved(snapshot);
    notice(dirty ? '较早的改动已保存，还有新的改动。' : '工作台已保存。');
    return !dirty;
  } catch (error) {
    notice(error.message, true);
    if (leaveDialog.open) $('leave-error').textContent = error.message;
    return false;
  } finally {
    saving = false;
    updateActions();
  }
}

$('save').addEventListener('click', saveWorkspace);

$('export').addEventListener('click', async () => {
  if (!ready || exporting) return;
  exporting = true;
  const tool = mode;
  const target = workspace;
  updateActions();
  notice('正在生成 PNG…');
  try {
    const { blob, missing } = await exportStudio(structuredClone(workspace), tool);
    if (workspace !== target || !ready) return;
    const url = URL.createObjectURL(blob);
    const link = $('download');
    link.href = url;
    link.download = modes[tool] + '.png';
    $('output-image').src = url;
    $('output').showModal();
    notice(missing ? 'PNG 已生成，其中有 ' + missing + ' 张封面使用了文字替代。' :
      dirty ? 'PNG 已生成，工作台还有未保存的改动。' : 'PNG 已生成。');
  } catch (error) {
    notice(error.message, true);
  } finally {
    exporting = false;
    updateActions();
  }
});

$('output').addEventListener('close', () => {
  URL.revokeObjectURL($('download').href);
  $('download').removeAttribute('href');
  $('output-image').removeAttribute('src');
});

document.addEventListener('yorunote:before-route', event => {
  if (!dirty && !saving) return;
  event.preventDefault();
  pendingRoute = event.detail.navigate;
  $('leave-error').textContent = '';
  if (!leaveDialog.open) leaveDialog.showModal();
});
leaveDialog.addEventListener('close', () => {
  if (!leaveDialog.open) pendingRoute = undefined;
});
$('leave-save').addEventListener('click', async () => {
  const navigate = pendingRoute;
  if (!navigate) return;
  $('leave-error').textContent = '';
  if (await saveWorkspace() && leaveDialog.open && navigate === pendingRoute) {
    leaveDialog.close();
    navigate();
  }
});

$('leave-cancel').addEventListener('click', () => {
  const navigate = pendingRoute;
  if (!navigate || saving) return;
  workspace = structuredClone(savedWorkspace);
  dirty = false;
  selected.rank = selected.watch = null;
  notice('工作台已回到上次保存的内容。');
  redraw();
  leaveDialog.close();
  navigate();
});

document.addEventListener('site-admin-change', sessionChanged);
addEventListener('beforeunload', event => {
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = '';
});
redraw();
