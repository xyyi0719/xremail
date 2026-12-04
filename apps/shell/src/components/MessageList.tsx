import { useState } from "react";
import { Paperclip, Star } from "lucide-react";
import { formatRowTime, pickTime } from "../time";
import VirtualList, { ROW_HEIGHT } from "./VirtualList";
import { useNarrow } from "../useNarrow";
import type { Message } from "../types";
import { isStarred, isUnread } from "../types";

interface Props {
  /**
   * **已经排好序**的邮件（新的在上）。排序由调用方负责——
   * 键盘导航和列表渲染要看到同一份顺序，排序放在一处做一次即可。
   */
  ordered: Message[];
  selectedUid: number | null;
  onSelect: (message: Message) => void;
  /**
   * 切换星标。
   *
   * 返回 Promise 是为了让列表知道请求还在路上——连点两次会把
   * 「加星 / 取消星」互相抵消，所以请求没回来之前按钮是禁用的。
   */
  onToggleStar: (message: Message) => void | Promise<void>;
}

/** 移动端卡片行高：两行文字（名字/时间、主题）+ 内边距。与 `mail.css` 一致。 */
const MOBILE_ROW_HEIGHT = 68;

/**
 * 发件人头像的色相档位（1–8）：按地址哈希，同一发件人永远同色。
 * 色板见 tokens.css 的 `--avatar-N`（固定明度+彩度，只转色相）。
 */
/**
 * 发件人的**显示名**：`李维 <liwei@example.com>` → `李维`；
 * 没有显示名时退回邮箱的本地部分（`liwei@example.com` → `liwei`）。
 *
 * 列表只显示名字——完整邮箱地址在点开正文后才有意义，
 * 列表里它只是噪音（用户要求，2026-12-04）。
 */
function displayName(address: string): string {
  const angle = address.indexOf("<");
  if (angle > 0) {
    const name = address.slice(0, angle).trim();
    if (name !== "") return name;
  }
  const at = address.indexOf("@");
  return at > 0 ? address.slice(0, at) : address;
}

function avatarHue(address: string): number {
  let hash = 0;
  for (let i = 0; i < address.length; i += 1) {
    hash = (hash * 31 + address.charCodeAt(i)) >>> 0;
  }
  return (hash % 8) + 1;
}

/**
 * 邮件列表（Gmail 式单行；移动端是三行卡片）。
 *
 * 一行四段：**发件人 | 主题 — 摘要 | 附件 | 时间**，外加行首星标。
 *
 * 为什么是单行而不是两行卡片：分拣邮件时视线是**横向扫**的——
 * 发件人、主题、时间在同一行才能一眼比完。卡片式把每封邮件撑成两块，
 * 一屏少看一半，也更难横向对比。
 */
function MessageList({ ordered, selectedUid, onSelect, onToggleStar }: Props) {
  // 正在提交星标意图的那封邮件（uid）；同一时刻只允许一个。
  const [pendingUid, setPendingUid] = useState<number | null>(null);
  // 移动端是三行卡片（发件人/主题/摘要），行高与桌面单行不同；
  // 虚拟列表的滚动位置按行高算，所以必须传进去。
  const narrow = useNarrow();

  if (ordered.length === 0) {
    return (
      <div className="list-empty">
        <p className="list-empty-title">这个文件夹里没有邮件</p>
      </div>
    );
  }

  const toggleStar = async (message: Message) => {
    setPendingUid(message.uid);
    try {
      await onToggleStar(message);
    } finally {
      setPendingUid(null);
    }
  };

  const renderRow = (message: Message) => {
    const starred = isStarred(message);
    const unread = isUnread(message);
    const sender = message.from[0] || "（未知发件人）";
    const rowTime = formatRowTime(pickTime(message.dateSent, message.internalDate));
    return (
      <div className="message-row" data-unread={unread ? "true" : undefined}>
        <button
          type="button"
          className={
            message.uid === selectedUid ? "message-item message-item-active" : "message-item"
          }
          onClick={() => onSelect(message)}
          data-testid="message-item"
        >
          {/* 发件人头像：按地址哈希取固定色相——同一发件人永远同色，扫一眼认人 */}
          <span className="row-avatar" aria-hidden="true" data-hue={avatarHue(sender)}>
            {sender.trim().charAt(0).toUpperCase() || "?"}
          </span>
          <span className="row-body">
            <span className="row-line1">
              {/* 列表只显示**名字与主题**：邮箱地址和正文摘要点进去再看。
                  （列表是分拣工具，一行越短，一眼能比的花样越多。） */}
              <span className="row-from">{displayName(sender)}</span>
              <span className="row-date">{rowTime}</span>
            </span>
            <span className={unread ? "row-subject row-unread" : "row-subject"}>
              {message.subject || "（无主题）"}
            </span>
          </span>
          {message.hasAttachment && (
            <Paperclip size={13} strokeWidth={2} className="row-clip" aria-label="有附件" />
          )}
        </button>
        <button
          type="button"
          className={
            starred ? "row-star row-star-on" : "row-star"
          }
          onClick={() => void toggleStar(message)}
          disabled={pendingUid === message.uid}
          aria-pressed={starred}
          aria-label={starred ? "取消星标" : "加星标"}
          title={starred ? "取消星标" : "加星标"}
        >
          <Star size={15} strokeWidth={1.9} aria-hidden="true" fill={starred ? "currentColor" : "none"} />
        </button>
      </div>
    );
  };

  return (
    <div className="list-body">
      {/* **虚拟列表**：只渲染视口里那十几行。全渲染时 500 封是 3148 个 DOM 节点、
          首次打开 262ms（2026-11-10 实测）；虚拟化后渲染行数与总数无关。
          代价见 `VirtualList` 的注释：行高必须是常数。 */}
      <VirtualList
        items={ordered}
        renderItem={renderRow}
        className="message-list"
        testId="message-list"
        rowHeight={narrow ? MOBILE_ROW_HEIGHT : ROW_HEIGHT}
      />
    </div>
  );
}

export default MessageList;
