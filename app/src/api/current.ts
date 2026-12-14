// 今エディタで使っている API（Paper のバージョン）を保持する。

import { ApiRegistry } from './registry';
import { M } from '../i18n/messages';

let current: ApiRegistry | null = null;

export function api(): ApiRegistry {
  if (!current) throw new Error(M.api.notLoaded);
  return current;
}

export function setApi(registry: ApiRegistry) {
  current = registry;
}
