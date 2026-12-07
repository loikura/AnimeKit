const width = 1200;
const rowHeight = 128;
const headerHeight = 142;
const footerHeight = 70;
const sans = '"ZCOOL KuaiLe", "Microsoft YaHei", "Yu Gothic", sans-serif';
const numerals = 'system-ui, sans-serif';
const numberFormat = new Intl.NumberFormat('zh-CN');
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

async function loadArt(url, signal) {
  if (!url) return null;
  try {
    const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(11_000)]) });
    if (response.ok) return await createImageBitmap(await response.blob());
    await response.body?.cancel();
  } catch {
    signal.throwIfAborted();
  }
  return null;
}

function cropImage(ctx, image, x, y, w, h, alignment) {
  const scale = Math.max(w / image.width, h / image.height);
  const cropWidth = w / scale;
  const cropHeight = h / scale;
  ctx.drawImage(image, (image.width - cropWidth) / 2, (image.height - cropHeight) * alignment,
    cropWidth, cropHeight, x, y, w, h);
}

function wrappedTitle(ctx, title, maxWidth) {
  const lines = [''];
  const parts = [...graphemes.segment(title)].map(part => part.segment);
  for (const char of parts) {
    const last = lines.length - 1;
    const next = lines[last] + char;
    if (ctx.measureText(next).width <= maxWidth) lines[last] = next;
    else if (last === 0) lines.push(char.trimStart());
    else {
      while (ctx.measureText(lines[last] + '…').width > maxWidth) lines[last] = lines[last].slice(0, -1);
      lines[last] += '…';
      break;
    }
  }
  return lines;
}

function drawEntry(ctx, entry, art, isBanner, index) {
  const y = headerHeight + index * rowHeight;
  const x = 30;
  const w = width - 2 * x;
  const h = rowHeight - 2;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  ctx.fillStyle = '#1d263a';
  ctx.fillRect(x, y, w, h);
  if (art) {
    if (isBanner) cropImage(ctx, art, x, y, w, h, .5);
    else cropImage(ctx, art, x + w * .34, y, w * .51, h, .32);
  }

  const shade = ctx.createLinearGradient(x, y, x + w, y);
  shade.addColorStop(0, '#090914f5');
  shade.addColorStop(.39, '#090914b8');
  shade.addColorStop(.65, '#09091429');
  shade.addColorStop(1, '#090914eb');
  ctx.fillStyle = shade;
  ctx.fillRect(x, y, w, h);

  ctx.fillStyle = '#ffdb95';
  ctx.font = '700 25px ' + numerals;
  ctx.textAlign = 'left';
  ctx.fillText(String(entry.rank).padStart(2, '0'), x + 22, y + h / 2);

  ctx.fillStyle = '#fff8ec';
  ctx.font = '700 35px ' + sans;
  const lines = wrappedTitle(ctx, entry.title, 740);
  const titleY = y + h / 2 - (entry.aired ? 12 : 0);
  lines.forEach((line, i) => ctx.fillText(line, x + 84, titleY + (i - (lines.length - 1) / 2) * 39));
  if (entry.aired) {
    ctx.fillStyle = '#f0e2cc';
    ctx.font = '20px ' + sans;
    ctx.fillText(entry.episode ? '第 ' + entry.episode + ' 集 · ' + entry.aired + ' 播出' : entry.aired + ' 首播', x + 84, y + 104);
  }

  ctx.textAlign = 'right';
  ctx.fillStyle = '#ffdb95';
  ctx.font = '600 19px ' + numerals;
  ctx.fillText('/10', x + w - 22, y + 66);
  ctx.fillStyle = '#fff8ec';
  ctx.font = '800 61px ' + numerals;
  ctx.fillText(entry.score.toFixed(1), x + w - 56, y + 54);
  if (entry.votes > 0) {
    ctx.font = '22px ' + sans;
    ctx.fillText(numberFormat.format(entry.votes) + ' 人评分', x + w - 22, y + 99);
  }
  ctx.restore();
}

export async function rankingImageBlob(entries, { label, dates, checked, sourceName, catalogName, latest, episodes, day, signal }) {
  await document.fonts.ready;
  signal.throwIfAborted();
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = headerHeight + rowHeight * entries.length + footerHeight;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas unavailable');

  ctx.fillStyle = day ? '#fff0df' : '#151625';
  ctx.fillRect(0, 0, width, canvas.height);
  ctx.textBaseline = 'middle';
  ctx.fillStyle = day ? '#332011' : '#fff6e8';
  ctx.font = '700 54px ' + sans;
  ctx.fillText('番剧评分 · ' + label, 30, 51);
  ctx.fillStyle = day ? '#7b502b' : '#e8bd81';
  ctx.font = '25px ' + sans;
  const order = episodes ? '  ·  按单集评分从高到低  ·  前 ' : latest ? '  ·  按评分从高到低  ·  前 ' : '  ·  前 ';
  ctx.fillText(dates + order + entries.length + (episodes ? ' 集' : latest ? ' 条' : ' 名'), 32, 106);

  let missing = 0;
  for (let start = 0; start < entries.length; start += 6) {
    signal.throwIfAborted();
    await Promise.all(entries.slice(start, start + 6).map(async (entry, index) => {
      const banner = await loadArt(entry.banner, signal);
      const art = banner || await loadArt(entry.cover, signal);
      try {
        signal.throwIfAborted();
        if (!art) missing++;
        drawEntry(ctx, entry, art, Boolean(banner), start + index);
      } finally {
        art?.close();
      }
    }));
  }

  ctx.fillStyle = day ? '#7b502b' : '#e8bd81';
  ctx.font = '23px ' + sans;
  ctx.fillText('评分 ' + sourceName + '  ·  日程及图源 ' + catalogName +
    '  ·  中文片名 bangumi-data  ·  上次同步 ' + checked, 32, canvas.height - 34);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('PNG encoding failed');
  return { blob, missing };
}
