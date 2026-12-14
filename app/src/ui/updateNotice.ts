// 新しいバージョンのお知らせ。起動時に GitHub の最新リリースを調べ、今より新しければ上のバーに出す。
// 押すとリリースのページを開く（更新はインストーラーで行う）。「×」でそのバージョンは知らせない。
// アプリ内で自動更新する（tauri-plugin-updater）ときは、checkForUpdate の確認と show のボタンの動きを updater に置き換える。

import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { isDesktop } from '../desktop';
import { M } from '../i18n/messages';

const LATEST_URL = 'https://api.github.com/repos/AzisabaNetwork/VisualPaper/releases/latest';
const SKIP_KEY = 'visualpaper.skipVersion';

/** "v1.2.3" / "1.2.3" を数の並びにする。形が違えば null。 */
export function parseVersion(v: string): number[] | null {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(v.trim());
  return m ? m.slice(1).map(Number) : null;
}

/** a が b より新しいか。 */
export function isNewer(a: string, b: string): boolean {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) return false;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
}

interface Release {
  tag_name: string;
  html_url: string;
  draft?: boolean;
  prerelease?: boolean;
}

/** 最新リリースを調べて、新しければお知らせを出す。失敗（オフラインなど）は何もしない。 */
export async function checkForUpdate(before: HTMLElement): Promise<void> {
  if (!isDesktop()) return;
  try {
    const current = await getVersion();
    const res = await fetch(LATEST_URL, { headers: { Accept: 'application/vnd.github+json' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) return;
    const latest = (await res.json()) as Release;
    if (latest.draft || latest.prerelease || !isNewer(latest.tag_name, current)) return;
    if (localStorage.getItem(SKIP_KEY) === latest.tag_name) return;
    show(before, latest);
  } catch (e) {
    console.warn('update check failed', e);
  }
}

function show(before: HTMLElement, latest: Release) {
  const chip = document.createElement('span');
  chip.className = 'update-chip';
  const open = document.createElement('button');
  open.className = 'update-open';
  open.textContent = M.update.available(latest.tag_name);
  open.title = M.update.openTitle(latest.tag_name);
  open.addEventListener('click', () => void openUrl(latest.html_url));
  const dismiss = document.createElement('button');
  dismiss.className = 'update-dismiss';
  dismiss.textContent = '×';
  dismiss.title = M.update.dismiss;
  dismiss.addEventListener('click', () => {
    localStorage.setItem(SKIP_KEY, latest.tag_name);
    chip.remove();
  });
  chip.append(open, dismiss);
  before.before(chip);
}
