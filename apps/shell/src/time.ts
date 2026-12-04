/**
 * 邮件列表里的时间显示。
 *
 * 列表是用来**分拣**的：一眼要看出"这封是刚到的还是上周的"。所以按远近
 * 换粒度——今天给时刻，昨天给"昨天"，今年给月日，更早给完整日期。
 * 全是本地时区。
 *
 * 单位约定：`dateSent` / `internalDate` 都是 **epoch 毫秒**
 * （见 `crates/xremail-core/src/model.rs` 的字段注释）。
 */

/** 取显示用时间：优先 `Date` 头，缺失时退回 `INTERNALDATE`。 */
export function pickTime(
  dateSent: number | null,
  internalDate: number | null,
): number | null {
  return dateSent ?? internalDate ?? null;
}

const pad = (n: number): string => String(n).padStart(2, "0");

/**
 * 正文页头部用的**完整时间**：`2026-12-04 15:30`。
 * 列表的短时间（"昨天"/"09:05"）在正文里不够——读者要知道确切日期。
 */
export function formatDetailTime(ms: number | null): string {
  if (ms === null) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

/**
 * 把 epoch 毫秒格式化成列表用的短时间。
 *
 * @param ms epoch 毫秒；`null` 返回空串（调用方据此不渲染时间占位）。
 * @param now 当前时间，测试可注入。
 */
export function formatRowTime(ms: number | null, now: Date = new Date()): string {
  if (ms === null) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";

  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return `${pad(d.getHours())}:${pad(d.getMinutes())}`;

  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (
    d.getFullYear() === yesterday.getFullYear() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getDate() === yesterday.getDate()
  ) {
    return "昨天";
  }

  if (d.getFullYear() === now.getFullYear()) {
    return `${d.getMonth() + 1}月${d.getDate()}日`;
  }
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
