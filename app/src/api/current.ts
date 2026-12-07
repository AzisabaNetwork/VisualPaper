// 今エディタで使っている API（Paper のバージョン）を保持する。

import { ApiRegistry } from './registry';

let current: ApiRegistry | null = null;

export function api(): ApiRegistry {
  if (!current) throw new Error('API データがまだ読み込まれていません');
  return current;
}

export function setApi(registry: ApiRegistry) {
  current = registry;
}
