// ワークスペースのホイール・タッチパッド操作。
// - 2 本指スクロール（マウスホイール）: 画面を動かす（Shift で横）
// - 2 本指で広げる・つまむ（Ctrl + ホイール）: 拡大・縮小
// タッチパッドのピンチは、ブラウザでは ctrlKey 付きの wheel イベントとして届く。
// Blockly 自身のホイール処理（zoom.wheel / move.wheel）は切って、ここでまとめて扱う。
//
// Windows（WebView2）では、ウィンドウ設定の zoomHotkeysEnabled が false だとピンチ自体が
// ページに届かないため、tauri.conf.json で true にしている。そのままだと画面全体が拡大されるので、
// blockPageZoom でブラウザとしての拡大（Ctrl+ホイール・Ctrl++ など）を止める。

import * as Blockly from 'blockly/core';

/**
 * 拡大の速さ。Chromium はピンチの拡大率 s を deltaY = -100·ln(s) として送るので、
 * 0.01 にすると指の動きどおりに拡大する。
 */
const ZOOM_PER_PIXEL = 0.01;
/** マウスホイール 1 目盛り（deltaY 100〜120）で拡大しすぎないよう、1 回あたりの量を抑える。 */
const MAX_ZOOM_DELTA = 40;

/** wheel イベントの移動量をピクセルにそろえる。 */
function pixels(e: WheelEvent, pageHeight: number): { dx: number; dy: number } {
  const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? pageHeight : 1;
  return { dx: e.deltaX * unit, dy: e.deltaY * unit };
}

export function setupWheel(workspace: Blockly.WorkspaceSvg) {
  const container = workspace.getInjectionDiv();
  container.addEventListener(
    'wheel',
    (e) => {
      // ツールボックスの一覧（フライアウト）の上では、その一覧のスクロールに任せる
      if ((e.target as Element).closest?.('.blocklyFlyout, .blocklyToolbox, .blocklyToolboxDiv')) return;
      e.preventDefault();
      e.stopPropagation();
      // ドラッグ中は動かさない（ブロックがずれる）
      if (workspace.isDragging()) return;
      Blockly.hideChaff(true);
      const { dx, dy } = pixels(e, container.clientHeight);

      if (e.ctrlKey || e.metaKey) {
        const factor = Math.exp(-Math.max(-MAX_ZOOM_DELTA, Math.min(MAX_ZOOM_DELTA, dy)) * ZOOM_PER_PIXEL);
        const speed = workspace.options.zoomOptions.scaleSpeed || 1.2;
        const at = Blockly.browserEvents.mouseToSvg(e, workspace.getParentSvg(), workspace.getInverseScreenCTM());
        workspace.zoom(at.x, at.y, Math.log(factor) / Math.log(speed));
        return;
      }
      // Shift + 縦ホイールは横に動かす（横の移動量が無いマウスのため）
      const [mx, my] = e.shiftKey && dx === 0 ? [dy, 0] : [dx, dy];
      workspace.scroll(workspace.scrollX - mx, workspace.scrollY - my);
    },
    { passive: false, capture: true },
  );
}

/** ブラウザとしての画面全体の拡大（Ctrl+ホイール・ピンチ・Ctrl++ / Ctrl+- / Ctrl+0）を止める。 */
export function blockPageZoom() {
  window.addEventListener(
    'wheel',
    (e) => {
      if (e.ctrlKey || e.metaKey) e.preventDefault();
    },
    { passive: false, capture: true },
  );
  window.addEventListener(
    'keydown',
    (e) => {
      if ((e.ctrlKey || e.metaKey) && ['+', '=', ';', '-', '_', '0'].includes(e.key)) e.preventDefault();
    },
    { capture: true },
  );
}
