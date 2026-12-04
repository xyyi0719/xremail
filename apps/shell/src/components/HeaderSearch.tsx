import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { Search, X } from "lucide-react";

/**
 * 一条搜索命中（与后端 `SearchHitDto` 一一对应）。
 */
export interface SearchHit {
  messageId: string;
  accountId: string;
  folderId: string;
  uid: number;
  subject: string;
  from: string;
  dateSent: number | null;
  snippet: string;
}

interface Props {
  /** 点开一条命中（由 App 切到对应文件夹并打开那封邮件）。 */
  onOpen: (hit: SearchHit) => void;
  onError: (message: string) => void;
}

/**
 * 顶栏搜索（Gmail 的布局：搜索在顶部居中，不在设置里）。
 *
 * 搜的是**本地缓存**（SQLite FTS5），不查服务器——163 的 `UID SEARCH` 只认
 * `ALL`，其它关键字静默失效（风险 R23）。所以搜不到还没同步下来的邮件，
 * 这一点在空结果里说清楚。
 *
 * 回车或停顿 350ms 后搜；点命中项或按 Esc 收起下拉。
 */
export default function HeaderSearch({ onOpen, onError }: Props) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const run = async (text: string) => {
    const trimmed = text.trim();
    if (trimmed === "") {
      setHits(null);
      setOpen(false);
      return;
    }
    setSearching(true);
    setOpen(true);
    try {
      setHits(await invoke<SearchHit[]>("search_messages", { query: trimmed, limit: 50 }));
    } catch (error) {
      setHits(null);
      onError(String(error));
    } finally {
      setSearching(false);
    }
  };

  // 输入停顿后再搜：不必每敲一个字都打一次后端。
  useEffect(() => {
    if (query.trim() === "") {
      setHits(null);
      setOpen(false);
      return;
    }
    const timer = window.setTimeout(() => void run(query), 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  // 点下拉外面 → 收起。
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    return () => document.removeEventListener("mousedown", onPointerDown);
  }, [open]);

  return (
    <div className="topbar-search" ref={rootRef}>
      <form
        className="topbar-search-form"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          void run(query);
        }}
      >
        <Search size={16} strokeWidth={2} aria-hidden="true" />
        <input
          type="search"
          value={query}
          placeholder="搜索邮件"
          aria-label="搜索邮件"
          onChange={(event) => setQuery(event.target.value)}
          onFocus={() => {
            if (hits !== null) setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape") setOpen(false);
          }}
        />
        {query !== "" && (
          <button
            type="button"
            className="topbar-search-clear"
            aria-label="清空搜索"
            onClick={() => {
              setQuery("");
              setHits(null);
              setOpen(false);
            }}
          >
            <X size={14} strokeWidth={2} />
          </button>
        )}
      </form>

      {open && (
        <div className="search-dropdown" data-testid="search-dropdown">
          {searching && <p className="search-dropdown-hint">搜索中…</p>}
          {!searching && hits !== null && hits.length === 0 && (
            <p className="search-dropdown-hint">没找到（只搜已经同步到本地的邮件）。</p>
          )}
          {!searching && hits !== null && hits.length > 0 && (
            <ul className="search-dropdown-list">
              {hits.map((hit) => (
                <li key={hit.messageId}>
                  <button
                    type="button"
                    className="search-hit"
                    data-testid="search-result"
                    onClick={() => {
                      onOpen(hit);
                      setOpen(false);
                    }}
                  >
                    <span className="search-hit-top">
                      <span className="search-hit-from">{hit.from || "（未知发件人）"}</span>
                      <span className="search-hit-date">{formatHitDate(hit.dateSent)}</span>
                    </span>
                    <span className="search-hit-subject">{hit.subject || "（无主题）"}</span>
                    <Snippet text={hit.snippet} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

/** 命中片段：后端用 `**` 包住命中词，这里奇数段加粗高亮。 */
function Snippet({ text }: { text: string }) {
  const parts = text.split("**");
  return (
    <span className="search-hit-snippet">
      {parts.map((part, index) =>
        index % 2 === 1 ? <mark key={index}>{part}</mark> : <span key={index}>{part}</span>,
      )}
    </span>
  );
}

function formatHitDate(ms: number | null): string {
  if (ms === null) return "";
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}
