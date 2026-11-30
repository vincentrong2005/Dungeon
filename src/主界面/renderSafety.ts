// iOS 渲染安全模式
// iOS 的 WebKit（Safari / WKWebView，含 TauriTavern iOS）对单页的渲染内存预算很紧，超限时网页进程会被系统直接杀掉，
// 表现为白屏后整个酒馆重新加载，且没有任何报错。主界面是 1920×1080 舞台整体缩放显示，
// backdrop-filter 与全屏转场画布会在这种结构下产生大块合成层，因此在 iOS 上统一降级：
// - 关闭所有 backdrop-filter（见 styles.css 中 html.dg-ios-safe 规则）；
// - 跳过墨迹转场，转场层不加载帧图、不分配画布。
// 调试用：localStorage 'dungeon:ios-safe-render' 设为 '1' 强制开启，'0' 强制关闭。

const OVERRIDE_KEY = 'dungeon:ios-safe-render';
export const IOS_SAFE_RENDER_CLASS = 'dg-ios-safe';

function detectIosWebKit(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/i.test(ua)) return true;
  // iPadOS 13+ 默认使用桌面版 Mac UA，只能靠触点数区分
  return /Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1;
}

function readOverride(): boolean | null {
  try {
    const value = localStorage.getItem(OVERRIDE_KEY);
    if (value === '1') return true;
    if (value === '0') return false;
  } catch {
    // 存储不可用时按自动检测处理
  }
  return null;
}

export const IOS_SAFE_RENDER: boolean = readOverride() ?? detectIosWebKit();

export function applyRenderSafetyClass(root: HTMLElement = document.documentElement): void {
  root.classList.toggle(IOS_SAFE_RENDER_CLASS, IOS_SAFE_RENDER);
}
