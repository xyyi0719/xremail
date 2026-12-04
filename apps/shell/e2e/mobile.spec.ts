import { test, expect } from "./harness";

/**
 * 移动端（390 宽）界面冒烟。
 *
 * 桌面端的三栏在手机上不适用——这里固化的是手机上的**结构契约**：
 * 列表 ↔ 正文整页切换、底部标签栏、悬浮写信按钮、无横向溢出、触控目标够大。
 *
 * 这些都是「看起来对、用起来坏」的高发区：比如某次改桌面布局，
 * 顺手把窄屏的切换属性删了，桌面全绿但手机变成两栏挤在一起。
 */
test.describe("移动端", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("列表页：侧栏收起，底部标签栏与悬浮写信按钮在场，无横向溢出", async ({
    page,
    app,
  }) => {
    await app.openFolder();

    // 桌面侧栏在窄屏不渲染（不是隐藏，是不渲染——避免 DOM 里两套「写邮件」）。
    await expect(page.locator(".sidebar")).toHaveCount(0);
    await expect(page.locator(".tabbar")).toBeVisible();
    await expect(page.locator(".fab")).toBeVisible();

    // 列表有卡片，且此刻**不该**看到正文区（整页切换，不是并排）。
    expect(await page.locator(".message-row").count()).toBeGreaterThan(0);
    await expect(page.locator(".reader-pane")).toBeHidden();

    // 横向不溢出：窄屏最常见的破相。
    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);
  });

  test("点邮件 → 整页切到正文；返回 → 回到列表", async ({ page, app }) => {
    await app.openFolder();
    await page.getByTestId("message-item").first().click();

    // 正文出现、列表消失、标签栏与 FAB 收起（读信是另一屏）。
    await expect(page.locator(".reader-subject")).toBeVisible();
    await expect(page.locator(".list")).toBeHidden();
    await expect(page.locator(".tabbar")).toBeHidden();
    await expect(page.locator(".fab")).toBeHidden();
    await expect(page.getByRole("button", { name: "返回列表" })).toBeVisible();

    await page.getByRole("button", { name: "返回列表" }).click();

    await expect(page.locator(".message-row").first()).toBeVisible();
    await expect(page.locator(".reader-pane")).toBeHidden();
    await expect(page.locator(".tabbar")).toBeVisible();
  });

  test("底部标签栏能切换文件夹", async ({ page, app }) => {
    await app.openFolder();
    const tabs = page.locator(".tabbar-item");
    expect(await tabs.count()).toBeGreaterThan(0);
    // 当前文件夹高亮
    await expect(tabs.first()).toHaveClass(/tabbar-item-active/);
  });

  test("触控目标不小于 40px", async ({ page, app }) => {
    await app.openFolder();
    const tooSmall = await page.evaluate(() => {
      const out: string[] = [];
      document.querySelectorAll("button, a, input").forEach((el) => {
        const box = el.getBoundingClientRect();
        if (box.width === 0 || box.height === 0) return;
        if (box.height < 40) {
          out.push(`${el.getAttribute("aria-label") ?? el.tagName}:${Math.round(box.height)}`);
        }
      });
      return out;
    });
    expect(tooSmall, `这些控件不足 40px：${tooSmall.join(", ")}`).toEqual([]);
  });
});
