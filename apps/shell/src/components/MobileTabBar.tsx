import { Inbox, Star, Send, FileText, Archive, Trash2, Folder as FolderIcon, PenLine } from "lucide-react";
import type { Folder } from "../types";

/**
 * 移动端的底部导航 + 写邮件悬浮按钮（Gmail 手机端的布局）。
 *
 * ## 为什么移动端要单独一套
 *
 * 桌面端把文件夹放在左侧栏（232px 宽、纵向列表）。手机上没有横向空间放侧栏，
 * 而**文件夹切换是必须能做的**——所以改成底部标签栏：拇指够得到、一眼看得到。
 *
 * ## 为什么写邮件是右下角悬浮按钮
 *
 * Gmail 手机端就是这么放的：它是最高频的动作，但不该占掉一整行的导航位。
 * 放在右下角，握着手机时右手拇指正好落在那里。
 */
export default function MobileTabBar({
  folders,
  selectedId,
  onSelect,
  onCompose,
  composeDisabled,
}: {
  folders: Folder[];
  selectedId: string | null;
  onSelect: (folder: Folder) => void;
  onCompose: () => void;
  composeDisabled: boolean;
}) {
  return (
    <>
      <nav className="tabbar" aria-label="文件夹">
        {folders.length === 0 && (
          // 没有文件夹（账户刚建好、还没同步成功过）时给一句提示，
          // 别让标签栏看起来像一条坏掉的空白。
          <span className="tabbar-empty">同步后，文件夹会显示在这里</span>
        )}
        {folders.map((folder) => {
          const Icon = iconFor(folder);
          const active = folder.id === selectedId;
          return (
            <button
              key={folder.id}
              type="button"
              className={active ? "tabbar-item tabbar-item-active" : "tabbar-item"}
              onClick={() => onSelect(folder)}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={20} strokeWidth={active ? 2.2 : 1.8} aria-hidden="true" />
              <span className="tabbar-label">{folder.name}</span>
            </button>
          );
        })}
      </nav>

      <button
        type="button"
        className="fab"
        onClick={onCompose}
        disabled={composeDisabled}
        aria-label="写邮件"
        title={composeDisabled ? "先添加一个账户" : "写邮件"}
      >
        <PenLine size={20} strokeWidth={2} />
        <span>写邮件</span>
      </button>
    </>
  );
}

/** 与桌面侧栏同一套图标规则（认得出的用专用图标，自建文件夹统一用通用图标）。 */
function iconFor(folder: Folder) {
  const name = folder.name.toLowerCase();
  if (name.includes("收件") || name === "inbox") return Inbox;
  if (name.includes("星")) return Star;
  if (name.includes("已发送") || name.includes("sent")) return Send;
  if (name.includes("草稿") || name.includes("draft")) return FileText;
  if (name.includes("归档") || name.includes("archive")) return Archive;
  if (name.includes("垃圾") || name.includes("trash") || name.includes("删除")) return Trash2;
  return FolderIcon;
}
