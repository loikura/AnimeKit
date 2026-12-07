const presets = [
  { id: 'relaxed', name: '随和版', group: '评语风格', genre: '日常' },
  { id: 'detail', name: '统计版', group: '评语风格', genre: '校园' },
  { id: 'energetic', name: '活力版', group: '评语风格', genre: '战斗' },
  { id: 'planner', name: '计划版', group: '评语风格', genre: '搞笑',
    empty: '先为片单加上一部作品。', lines: ['已经记录 {total} 部，还有 {planned} 部想看。', '已看 {episodes} 集，接下来可以继续完成手头的作品。'] },
];
export const watchCast = Object.fromEntries(presets.map(preset => [preset.id, preset]));
export const watchSpeakerGroups = [['评语风格', presets.map(({ id, name }) => [id, name])]];
