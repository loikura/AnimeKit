import { favoriteLabels, genres, palettes, studioCover, tiers, watchComment, watchStats } from './studio-model.js';

const registeredHandwriting = new Set();

export function watchHandwriting({ font, fontUrl }) {
  if (fontUrl && !registeredHandwriting.has(font)) {
    document.fonts.add(new FontFace(font, 'url("' + fontUrl + '")'));
    registeredHandwriting.add(font);
  }
  return '"' + font + '", "ZCOOL KuaiLe", "Microsoft YaHei", sans-serif';
}

function text(ctx, value, x, y, width, size, color = '#2b2331', weight = 500, family = '"ZCOOL KuaiLe", "Microsoft YaHei", sans-serif') {
  ctx.fillStyle = color;
  ctx.font = weight + ' ' + size + 'px ' + family;
  let label = String(value);
  if (ctx.measureText(label).width > width) {
    const chars = Array.from(label);
    while (chars.length && ctx.measureText(chars.join('') + '…').width > width) chars.pop();
    label = chars.join('') + '…';
  }
  ctx.fillText(label, x, y);
}

function rect(ctx, x, y, width, height, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, width, height);
}

function panel(ctx, x, y, w, h, color) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 12);
  ctx.fillStyle = color;
  ctx.fill();
}

export function drawRadar(ctx, counts, accent, x, y, width, height) {
  const cx = x + width / 2, cy = y + height / 2;
  const radius = Math.min(width, height) * .33;
  const max = Math.max(1, ...counts);
  const point = (index, factor) => {
    const angle = index * Math.PI / 3 - Math.PI / 2;
    return [cx + Math.cos(angle) * radius * factor, cy + Math.sin(angle) * radius * factor];
  };
  function polygon(values) {
    ctx.beginPath();
    values.forEach((factor, index) => ctx.lineTo(...point(index, factor)));
    ctx.closePath();
  }
  for (const scale of [.33, .66, 1]) {
    polygon(genres.map(() => scale));
    ctx.strokeStyle = '#68718a42';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  if (counts.some(Boolean)) {
    polygon(counts.map(count => count / max));
    ctx.fillStyle = accent + '33';
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  ctx.save();
  ctx.textAlign = 'center';
  genres.forEach((genre, index) => {
    const [left, top] = point(index, 1.38);
    text(ctx, genre + ' ' + counts[index], left, top + 5, 82, 16);
  });
  ctx.restore();
}

function artwork(url) {
  if (!url) return Promise.resolve(null);
  const img = new Image();
  img.src = url;
  return img.decode().then(() => img, () => null);
}

function drawPoster(ctx, card, image, x, y, w, h, accent) {
  panel(ctx, x, y, w, h, '#eae3eb');
  if (image) {
    const scale = Math.max(w / image.width, h / image.height);
    const sw = w / scale, sh = h / scale;
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 10);
    ctx.clip();
    ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, y, w, h);
    rect(ctx, x, y + h - 34, w, 34, '#211c28dd');
    ctx.restore();
  }
  if (card) {
    text(ctx, card.title, x + 8, image ? y + h - 10 : y + h / 2 + 6, w - 16, 18, image ? '#fff9f5' : accent);
  } else {
    text(ctx, '＋', x + w / 2 - 10, y + h / 2 + 9, 26, 23, '#7e7388');
  }
}


function notebookRules(ctx, width, height) {
  ctx.save();
  ctx.strokeStyle = '#725ee82b';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  for (let y = 34; y < height; y += 32) {
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();
  ctx.strokeStyle = '#af545973';
  ctx.beginPath();
  ctx.moveTo(36, 0);
  ctx.lineTo(36, height);
  ctx.stroke();
  ctx.restore();
}

export async function exportStudio(workspace, mode) {
  const canvas = document.createElement('canvas');
  const palette = palettes[workspace.palette];
  const width = 1200;
  const margin = 36;
  const rowWidth = width - margin * 2;
  const tierWidth = 116;
  const gap = 12;
  const columns = 5;
  const posterWidth = (rowWidth - tierWidth - (columns + 1) * gap) / columns;
  const posterHeight = Math.round(posterWidth * 1.5);
  const rows = tiers.map(tier => {
    const cards = workspace.rank.filter(card => card.tier === tier.id);
    const lines = Math.ceil(cards.length / columns);
    return { ...tier, cards, height: lines ? gap + lines * (posterHeight + gap) : 80 };
  });
  const rankedHeight = margin * 2 + rows.reduce((sum, row) => sum + row.height, 0) + gap * (rows.length - 1);
  const favoriteColumns = 5;
  const favoriteGap = 12;
  const favoriteWidth = (rowWidth - favoriteGap * (favoriteColumns - 1)) / favoriteColumns;
  const favoritePosterHeight = Math.round(favoriteWidth * 11 / 9);
  const favoriteRowHeight = favoritePosterHeight + 36;
  const favoriteRows = Math.ceil(favoriteLabels.length / favoriteColumns);
  const favoriteHeight = 2 * margin + favoriteRows * favoriteRowHeight + (favoriteRows - 1) * favoriteGap;
  const height = mode === 'rank' ? rankedHeight : mode === 'favorites' ? favoriteHeight : 614;
  const scale = Math.min(2, 8192 / Math.max(width, height), Math.sqrt(20_000_000 / (width * height)));
  canvas.width = Math.floor(width * scale);
  canvas.height = Math.floor(height * scale);
  const ctx = canvas.getContext('2d');
  ctx.scale(canvas.width / width, canvas.height / height);

  const items = mode === 'rank' ? rows.flatMap(row => row.cards) :
    mode === 'favorites' ? workspace.favorites.filter(Boolean) : [];
  const urls = [...new Set(items.map(card => card.image).filter(Boolean))];
  await document.fonts.ready;
  const images = new Map(await Promise.all(urls.map(async url => [url, await artwork(studioCover(url))])));
  rect(ctx, 0, 0, width, height, palette.paper);

  if (mode === 'rank') {
    let y = margin;
    for (const row of rows) {
      panel(ctx, margin, y, rowWidth, row.height, row.wash);
      panel(ctx, margin, y, tierWidth, row.height, row.ink);
      ctx.save();
      ctx.textAlign = 'center';
      text(ctx, row.name, margin + tierWidth / 2, y + row.height / 2 + 12, tierWidth - 14, 33, '#fff', 700);
      ctx.restore();
      row.cards.forEach((card, index) => {
        const x = margin + tierWidth + gap + index % columns * (posterWidth + gap);
        const top = y + gap + Math.floor(index / columns) * (posterHeight + gap);
        drawPoster(ctx, card, images.get(card.image), x, top, posterWidth, posterHeight, palette.ink);
      });
      y += row.height + gap;
    }
  } else if (mode === 'favorites') {
    favoriteLabels.forEach((label, index) => {
      const x = margin + index % favoriteColumns * (favoriteWidth + favoriteGap);
      const y = margin + Math.floor(index / favoriteColumns) * (favoriteRowHeight + favoriteGap);
      const card = workspace.favorites[index];
      text(ctx, label, x, y + 25, favoriteWidth, 27, palette.ink, 700);
      drawPoster(ctx, card, images.get(card?.image), x, y + 36, favoriteWidth, favoritePosterHeight, palette.ink);
    });
  } else {
    const stats = watchStats(workspace.watch);
    const comment = watchComment(workspace.watch, stats, workspace.watchNote);
    const handwriting = watchHandwriting(comment);
    const [avatar] = await Promise.all([
      artwork(comment.image),
      document.fonts.load('400 29px ' + handwriting, comment.text + comment.name + '——').catch(() => {})
    ]);
    notebookRules(ctx, width, height);

    ctx.save();
    ctx.translate(241, 170);
    ctx.rotate(-.055);
    ctx.textAlign = 'center';
    text(ctx, stats.cards[0][1], 0, 0, 330, 108, '#2b2331', 700);
    ctx.restore();
    ctx.save();
    ctx.textAlign = 'center';
    text(ctx, '部作品', 241, 215, 260, 28, palette.ink);
    ctx.restore();
    drawRadar(ctx, stats.counts, palette.ink, 530, 30, 570, 242);

    ctx.save();
    ctx.strokeStyle = palette.ink + '60';
    ctx.setLineDash([5, 7]);
    for (const y of [293, 395]) {
      ctx.beginPath();
      ctx.moveTo(61, y);
      ctx.lineTo(1152, y);
      ctx.stroke();
    }
    ctx.restore();
    stats.cards.forEach(([label, value], index) => {
      const x = 72 + index * 272;
      text(ctx, value, x, 341, 250, 37, palette.ink, 700);
      text(ctx, label, x, 372, 250, 21);
    });

    if (avatar) {
      const ratio = Math.min(122 / avatar.naturalWidth, 122 / avatar.naturalHeight);
      ctx.drawImage(avatar, 1027, 412, avatar.naturalWidth * ratio, avatar.naturalHeight * ratio);
    }
    ctx.font = '400 29px ' + handwriting;
    let line = '';
    let y = 447;
    for (const character of comment.text) {
      if (ctx.measureText(line + character).width > 905) {
        text(ctx, line, 70, y, 905, 29, '#2b2331', 400, handwriting);
        line = '';
        y += 31;
      }
      line += character;
    }
    text(ctx, line, 70, y, 905, 29, '#2b2331', 400, handwriting);
    ctx.save();
    ctx.textAlign = 'right';
    text(ctx, '—— ' + comment.name, 972, y + 37, 302, 25, palette.ink, 400, handwriting);
    text(ctx, '头像 ' + comment.credit, 1150, height - 22, 280, 18, palette.ink);
    ctx.restore();
    text(ctx, '时长按已看集数与单集分钟数估算', 65, height - 22, 770, 18, palette.ink);
  }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('无法生成图片，请重试。');
  return { blob, missing: [...images.values()].filter(image => !image).length };
}
