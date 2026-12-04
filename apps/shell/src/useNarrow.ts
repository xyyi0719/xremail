import { useEffect, useState } from "react";

/** 窄屏断点，与 `mail.css` 里的 `@media (max-width: 760px)` 保持一致。 */
const NARROW_QUERY = "(max-width: 760px)";

/**
 * 当前是不是窄屏（手机）。
 *
 * ## 为什么用 JS 判断，而不是「DOM 里都渲染、靠 CSS 隐藏一个」
 *
 * 移动端的底部标签栏和悬浮写信按钮，在桌面端**不该存在于 DOM 里**：
 * 两套「写邮件」按钮同时存在时，无障碍树里出现两个同名控件
 * （单元测试直接报 "Found multiple elements with the role button and name 写邮件"），
 * 屏幕阅读器也会读两遍。条件渲染从根上避免这件事。
 *
 * ## jsdom 兜底
 *
 * jsdom 没有 `matchMedia`。单元测试环境按**桌面**处理（返回 false），
 * 这样测试里只有一套控件；窄屏行为由 Playwright E2E 在 390 宽下验证。
 */
export function useNarrow(): boolean {
  const [narrow, setNarrow] = useState(false);

  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(NARROW_QUERY);
    setNarrow(query.matches);
    const onChange = (event: MediaQueryListEvent) => setNarrow(event.matches);
    // Safari < 14 只有 addListener；现代浏览器两者都有。
    if (typeof query.addEventListener === "function") {
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    }
    query.addListener(onChange);
    return () => query.removeListener(onChange);
  }, []);

  return narrow;
}
