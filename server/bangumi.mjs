const bangumiHeaders = { 'User-Agent': 'loikura/yorunote (personal anime workspace)' };

export function bangumi(path, options = {}, timeout = 7500) {
  return fetch('https://api.bgm.tv' + path, {
    ...options, headers: { ...bangumiHeaders, ...options.headers }, signal: AbortSignal.timeout(timeout)
  });
}
