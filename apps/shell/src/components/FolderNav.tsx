import {
  Inbox,
  Star,
  Send,
  FileText,
  Archive,
  Trash2,
  PenLine,
  Folder as FolderIcon,
} from "lucide-react";
import type { Folder } from "../types";

/**
 * 左侧导航栏（Gmail 式：图标 + 文字，宽度固定）。
 *
 * ## 为什么从图标轨改回文字
 *
 * 之前为了省横向空间把文件夹压成 56px 图标轨。实际用下来问题明显：
 * **认图标比认文字慢**，而文件夹是低频切换、名称又各不相同的入口——
 * 恰恰最需要文字。Gmail / QQ Mail 都把这一栏做成文字列表。
 * 省下的宽度由列表列吸收（列表从 ~330px 放宽到 ~440px）。
 */
export default function FolderNav({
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
    <aside className="sidebar">
      <button
        type="button"
        className="compose-button"
        onClick={onCompose}
        disabled={composeDisabled}
        title={composeDisabled ? "先添加一个账户" : "写邮件"}
      >
        <PenLine size={17} strokeWidth={2} />
        <span>写邮件</span>
      </button>

      <nav className="folder-nav" aria-label="文件夹">
        {folders.map((folder) => {
          const Icon = iconFor(folder);
          const active = folder.id === selectedId;
          return (
            <button
              key={folder.id}
              type="button"
              className={active ? "folder-link folder-link-active" : "folder-link"}
              onClick={() => onSelect(folder)}
              aria-current={active ? "page" : undefined}
            >
              <Icon size={17} strokeWidth={1.9} aria-hidden="true" />
              <span className="folder-link-label">{folder.name}</span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}

/**
 * 按文件夹名挑图标。
 *
 * 认得出的用专用图标，用户自建文件夹统一用 `FolderIcon`——**不按名字猜**，
 * 猜错比统一更难理解。
 */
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
