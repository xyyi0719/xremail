import AccountForm from "./components/AccountForm";
import AccountList from "./components/AccountList";
import FolderNav from "./components/FolderNav";
import MobileTabBar from "./components/MobileTabBar";
import { useNarrow } from "./useNarrow";
import AccountSwitcher from "./components/AccountSwitcher";
import { Settings, Mail, RefreshCw, Columns2, Columns3 } from "lucide-react";
import ComposePanel from "./components/ComposePanel";
import MessageList from "./components/MessageList";
import MessageView from "./components/MessageView";
import HeaderSearch, { type SearchHit } from "./components/HeaderSearch";
import VaultSyncPanel from "./components/VaultSyncPanel";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type {
  Account,
  FlagIntentResult,
  FlagTarget,
  Folder,
  Message,
  Notice,
  SyncResult,
} from "./types";
import { describeFlagIntent, isStarred, isUnread } from "./types";
import { loadAttachmentLimits } from "./attachmentLimits";
import "./tailwind.css";
import { Skeleton } from "./components/ui/skeleton";
import { Sheet, SheetTrigger, SheetContent, SheetHeader, SheetTitle, SheetBody } from "./components/ui/sheet";
import "./tokens.css";
import "./App.css";
import "./mail.css";

/**
 * 账户相关的事件名。
 *
 * 事件是**刷新提示**，不是数据来源（见 ARCHITECTURE §1.6）：
 * 收到后重新查询，漏事件也能靠重查恢复。
 */
const ACCOUNT_EVENTS = [
  "account://added",
  "account://updated",
  "account://removed",
] as const;

/**
 * 后台同步的状态事件。
 *
 * 只对“同步完了”这个状态刷一次：调度器每轮会报两次
 * （`connecting` 开始、`online` 结束），两次都重查等于白拉一倍数据。
 */
const SYNC_EVENT = "sync://state-changed";

/** 后台一轮同步落地后报的状态（见 Rust 侧 `SyncState::Online`）。 */
const SYNC_DONE_STATE = "online";

/** `sync://state-changed` 的载荷形状（对应 Rust 侧 `AppEvent`）。 */
type SyncStateEvent = {
  payload?: { state?: string };
};

function App() {
  // 设置区（添加账户 / 搜索 / 账户与 DKIM）默认**收起**。
  //
  // 以前它们是和邮件列表一起纵向堆在同一页里的：登录之后要先滚过大半屏的
  // 设置区才看到邮件——日常收发时那半屏是纯粹的干扰，而且每次滚动都要
  // 重新布局整页。收起之后首屏就是「文件夹 + 列表 + 正文」三栏。
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Ctrl+K 打开抽屉时，`onOpenAutoFocus` 里要把焦点交给**搜索框**而不是默认的第一格。
  const focusSearchOnOpen = useRef(false);
  const narrow = useNarrow();

  // **两栏 / 三栏布局**（仅桌面有意义）：三栏 = 列表与正文并排；
  // 两栏 = 列表占满，点开邮件整页显示正文（同移动端）。
  // 存 localStorage：这是界面偏好，不是账户数据，不值得进数据库。
  const [layout, setLayout] = useState<"3col" | "2col">(() => {
    try {
      return window.localStorage.getItem("xremail.layout") === "2col" ? "2col" : "3col";
    } catch {
      return "3col";
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem("xremail.layout", layout);
    } catch {
      // localStorage 不可用（隐私模式等）就退化为内存态，不影响功能
    }
  }, [layout]);
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 附件（读信侧）的错误单独一条通道，理由见 `handleAttachmentError`。
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  // 「命令成功了，但结果有区别」的反馈走这条通道，跟 `error` 分开：
  // 成功的操作不能显示成错误。
  const [notice, setNotice] = useState<Notice | null>(null);

  // 成功类提示 6 秒后自动消失；error / warn 留着（用户必须看到，且可手动关）。
  // 定时器随 notice 变化重建——连续两条成功提示时，重置计时而不是叠加。
  useEffect(() => {
    if (notice === null || (notice.kind !== "ok" && notice.kind !== "info")) {
      return;
    }
    const timer = window.setTimeout(() => setNotice(null), 6_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  // 当前浏览的账户 / 文件夹 / 邮件。
  const [accountId, setAccountId] = useState<string | null>(null);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [folderId, setFolderId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [message, setMessage] = useState<Message | null>(null);

  // 写信面板：存的是**打开面板时**那个账户的 id——
  // 用户中途换账户的话，面板里的收件人还是按开面板时的身份准备的。
  const [composeAccountId, setComposeAccountId] = useState<string | null>(null);

  // 待打开的搜索命中。
  //
  // 搜索结果点开后要“先切账户 → 再切文件夹 → 再等邮件列表加载完 → 才能打开邮件”，
  // 中间隔着两次异步加载，所以先把目标记在这儿，等列表到了再兑现。
  const [pendingOpen, setPendingOpen] = useState<SearchHit | null>(null);

  const refresh = useCallback(async () => {
    try {
      setAccounts(await invoke<Account[]>("list_accounts"));
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }, []);

  // 账户列表到位后**自动选中第一个**。
  //
  // 打开应用就该看到邮件，而不是一个空壳要你先点一下账户。移动端尤其必要：
  // 窄屏顶栏放不下账户切换器（会横向溢出），那里只能靠设置抽屉切换账户。
  useEffect(() => {
    if (accounts !== null && accounts.length > 0 && accountId === null) {
      setAccountId(accounts[0]!.id);
    }
  }, [accounts, accountId]);

  // 文件夹到位后自动选中收件箱（没有收件箱就选第一个）。
  // 和上面的账户自动选中同理：打开应用就该看到邮件，而不是空壳。
  useEffect(() => {
    if (folders.length > 0 && folderId === null) {
      const inbox = folders.find((f) => f.name.includes("收件") || f.name.toLowerCase() === "inbox");
      setFolderId(inbox?.id ?? folders[0]!.id);
    }
  }, [folders, folderId]);

  useEffect(() => {
    void refresh();
    // 附件上限在后端（`xremail-core::attachment`），启动时问一次并缓存：
    // 写信面板的校验是同步的，拿不到就交给后端拦。
    void loadAttachmentLimits((cmd) => invoke<unknown>(cmd));
  }, [refresh]);

  useEffect(() => {
    let disposed = false;
    const unlisteners: UnlistenFn[] = [];

    for (const name of ACCOUNT_EVENTS) {
      void listen(name, () => {
        void refresh();
      })
        .then((unlisten) => {
          if (disposed) {
            unlisten();
          } else {
            unlisteners.push(unlisten);
          }
        })
        .catch((e) => setError(String(e)));
    }

    return () => {
      disposed = true;
      for (const unlisten of unlisteners) {
        unlisten();
      }
    };
  }, [refresh]);

  // 后台同步（调度器的 actor）跑完一轮 → 重查。
  //
  // 这是“邮箱自己跟上服务器”对用户可见的唯一途径：没有这条订阅，
  // 后台拉到的新邮件要等到下一次手动操作才会出现在列表里。
  useEffect(() => {
    let disposed = false;
    let unlisten: UnlistenFn | null = null;

    void listen<SyncStateEvent>(SYNC_EVENT, (event) => {
      const state = event.payload?.payload?.state;
      // 未知形状也刷新：宁可多查一次，不要让后台同步看不见。
      if (state && state !== SYNC_DONE_STATE) {
        return;
      }
      void refresh();
    })
      .then((disposeListener) => {
        if (disposed) {
          disposeListener();
        } else {
          unlisten = disposeListener;
        }
      })
      .catch((e) => setError(String(e)));

    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [refresh]);

  // 切换账户 → 重新拉文件夹。
  useEffect(() => {
    if (!accountId) {
      setFolders([]);
      setFolderId(null);
      setMessages([]);
      setMessage(null);
      return;
    }
    void invoke<Folder[]>("list_folders", { accountId })
      .then(setFolders)
      .catch((e) => setError(String(e)));
  }, [accountId]);

  // 切换文件夹 → 重新拉邮件。
  useEffect(() => {
    if (!accountId || !folderId) {
      setMessages([]);
      setMessage(null);
      return;
    }
    void invoke<Message[]>("list_messages", { accountId, folderId })
      .then(setMessages)
      .catch((e) => setError(String(e)));
  }, [accountId, folderId]);

  // 点开一条搜索命中：切到对应的账户与文件夹，等列表到了再打开那封邮件。
  const handleOpenHit = useCallback((hit: SearchHit) => {
    setPendingOpen(hit);
    setAccountId(hit.accountId);
    setFolderId(hit.folderId);
  }, []);

  // 邮件列表加载完 → 兑现“待打开的命中”。
  useEffect(() => {
    if (!pendingOpen || folderId !== pendingOpen.folderId || messages.length === 0) {
      return;
    }
    const found = messages.find((item) => item.uid === pendingOpen.uid);
    if (found) {
      setMessage(found);
      setPendingOpen(null);
    }
  }, [pendingOpen, folderId, messages]);

  const handleDelete = useCallback(
    async (id: string) => {
      try {
        await invoke<boolean>("delete_account", { id });
        // 事件会触发刷新；这里也直接刷一次，事件丢了也不影响结果。
        await refresh();
      } catch (e) {
        setError(String(e));
      }
    },
    [refresh],
  );

  const handleSynced = useCallback(
    async (_result: SyncResult) => {
      // 同步完成后刷新文件夹与邮件。
      if (accountId) {
        const next = await invoke<Folder[]>("list_folders", { accountId });
        setFolders(next);
        if (folderId) {
          setMessages(await invoke<Message[]>("list_messages", { accountId, folderId }));
        }
      }
    },
    [accountId, folderId],
  );

  const handleError = useCallback((message: string) => setError(message), []);

  /** 列表工具条上的「刷新」：立刻同步当前账户一次，然后重拉文件夹与邮件。 */
  const [syncing, setSyncing] = useState(false);
  const handleSync = useCallback(async () => {
    if (!accountId) return;
    setSyncing(true);
    try {
      // credential 传 null：后端会自己去系统钥匙串取（见 cmd::sync_account）。
      const result = await invoke<SyncResult>("sync_account", {
        accountId,
        credential: null,
      });
      await handleSynced(result);
    } catch (e) {
      setError(String(e));
    } finally {
      setSyncing(false);
    }
  }, [accountId, handleSynced]);

  /** 当前文件夹的名字（工具条上显示，比"邮件"两个字有信息量）。 */
  const folderName = useMemo(
    () => folders.find((f) => f.id === folderId)?.name ?? null,
    [folders, folderId],
  );

  /**
   * 附件的错误单独记一条。
   *
   * 正文那边传下来的 `handleError` 除了记错误之外，还会清掉当前选中的邮件
   * （那是对的：正文拉不出来，留在这一封也没意义）。但附件列表拉不出来
   * 不该让整封信消失——用户还能读正文、还看得见其他附件。所以附件自己
   * 一条错误通道，显示在主错误下面，换一封邮件时清掉。
   */
  const handleAttachmentError = useCallback(
    (message: string) => setAttachmentError(message),
    [],
  );

  const handleNotice = useCallback((n: Notice) => setNotice(n), []);

  /**
   * 提交一个标记意图（已读 / 星标），然后重新拉一次列表。
   *
   * 为什么不直接在前端把位改了：后端维护着一份「未提交意图」的账本，
   * `list_messages` 会把它叠在服务器快照上返回。重新拉一次拿到的是
   * 后端账本的真实状态，前端不用自己猜，也不用维护乐观更新。
   */
  const handleSetFlag = useCallback(
    async (target: Message, flag: FlagTarget, value: boolean) => {
      try {
        const result = await invoke<FlagIntentResult>("set_message_flag", {
          accountId: target.accountId,
          folderId: target.folderId,
          uid: target.uid,
          flag,
          value,
        });
        // 五种状态有五种说法，成功 / 排队 / 不确定各说各的。
        setNotice(describeFlagIntent(result));
      } catch (e) {
        setError(String(e));
        return;
      }

      try {
        const next = await invoke<Message[]>("list_messages", {
          accountId: target.accountId,
          folderId: target.folderId,
        });
        // 提交期间用户可能已经换文件夹了——那这份列表属于旧文件夹，
        // 写进去会把新文件夹的邮件冲掉。
        if (accountId !== target.accountId || folderId !== target.folderId) {
          return;
        }
        setMessages(next);
        // 顺手把打开着的那封也换成最新的：否则正文面板里的
        // 「标记为已读 / 未读」按钮还按旧位显示。
        setMessage((prev) => {
          if (!prev || prev.uid !== target.uid) {
            return prev;
          }
          return next.find((m) => m.uid === target.uid) ?? prev;
        });
      } catch (e) {
        setError(String(e));
      }
    },
    [accountId, folderId],
  );

  const handleToggleStar = useCallback(
    (target: Message) => handleSetFlag(target, "flagged", !isStarred(target)),
    [handleSetFlag],
  );

  // =========================================================================
  // 键盘导航（UI_DESIGN §2.3）
  //
  // **硬规则：焦点在输入类元素里时必须全部失效**——用户在写收件人时按 `s`
  // 是打字母，不是加星标。判断的是 `event.target`，不是 document.activeElement：
  // 事件从哪发出就从哪拦。
  //
  // 邮件列表的展示顺序：uid 倒序，新的在上。
  //
  // **只在这里排一次**，键盘导航与 <MessageList> 共用这一份结果。
  // （以前两边各排一遍——同样的 O(n log n) 做两次，注释还写着"共享"。）
  // =========================================================================
  const ordered = useMemo(
    () => [...messages].sort((a, b) => b.uid - a.uid),
    [messages],
  );

  // 把列表里第 index 行滚进视野。
  //
  // **必须做 `typeof` 守卫**：jsdom 没有实现 `Element.prototype.scrollIntoView`，
  // 直接调用在 CI 的单元测试里是 TypeError（本地有 polyfill 时发现不了——
  // 2026-11-10 CI 上 Frontend job 因此红过一次）。键盘导航的核心是
  // 「选中会变」，滚动只是锦上添花，环境不支持就安静跳过。
  const scrollToIndex = (index: number) => {
    const row = document.querySelectorAll('[data-testid="message-item"]')[index];
    if (row && typeof row.scrollIntoView === "function") {
      row.scrollIntoView({ block: "nearest" });
    }
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const editable =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      if (editable) {
        return;
      }

      // `Ctrl/⌘+K`：聚焦搜索框。搜索框住在设置抽屉里，先开抽屉再聚焦——
      // 抽屉是非模态的（UI_DESIGN §4.1），聚焦后主界面仍可用。
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        focusSearchOnOpen.current = true;
        setSettingsOpen(true);
        return;
      }

      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }

      // 设置抽屉开着时，单键导航让位（抽屉里有自己的表单快捷键语义）。
      if (settingsOpen) {
        return;
      }

      const currentIndex = message === null ? -1 : ordered.findIndex((m) => m.uid === message.uid);

      switch (event.key) {
        case "j":
        case "ArrowDown": {
          // 从「未选中」按 j：选中第一封（最新的）。
          const next = ordered[currentIndex + 1] ?? ordered[0];
          if (next) {
            event.preventDefault();
            setMessage(next);
            scrollToIndex(ordered.indexOf(next));
          }
          return;
        }
        case "k":
        case "ArrowUp": {
          const prev = currentIndex <= 0 ? null : ordered[currentIndex - 1];
          if (prev) {
            event.preventDefault();
            setMessage(prev);
            scrollToIndex(ordered.indexOf(prev));
          }
          return;
        }
        case "s": {
          if (message !== null) {
            event.preventDefault();
            void handleToggleStar(message);
          }
          return;
        }
        case "c": {
          // 写新邮件：需要先有账户。
          if (accountId !== null) {
            event.preventDefault();
            setComposeAccountId(accountId);
          }
          return;
        }
        case "Escape": {
          // 关最上层：先关写信浮层，再清空正文选择。
          if (composeAccountId !== null) {
            event.preventDefault();
            setComposeAccountId(null);
          } else if (message !== null) {
            event.preventDefault();
            setMessage(null);
          }
          return;
        }
        default:
          return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    ordered,
    message,
    accountId,
    composeAccountId,
    settingsOpen,
    handleToggleStar,
  ]);

  const handleToggleSeen = useCallback(
    // `value = true` 的含义是「加上 IMAP 的 \Seen 位」＝标记已读，
    // 所以当前**未读**时传 true、已读时传 false。
    // （传反了会变成永远不生效的空操作：未读时去清一个本来就没置的位。）
    (target: Message) => handleSetFlag(target, "seen", isUnread(target)),
    [handleSetFlag],
  );

  // 写信面板挂在哪个账户上（账户列表里找它的邮箱，用来显示给用户看）。
  const composeAccount = useMemo(
    () => accounts?.find((account) => account.id === composeAccountId) ?? null,
    [accounts, composeAccountId],
  );

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-brand">
          <span className="topbar-mark" aria-hidden="true">
            <Mail size={16} strokeWidth={2.2} />
          </span>
          <h1 className="topbar-name">Xremail</h1>
        </div>

        <HeaderSearch onOpen={handleOpenHit} onError={handleError} />

        <div className="topbar-right">
          {accounts !== null && (
            <AccountSwitcher
              accounts={accounts}
              selectedId={accountId}
              onSelect={(account) => setAccountId(account.id)}
            />
          )}
          {/* 「账户与设置」收进右侧抽屉：设置是低频动作，不该把邮件推走。 */}
          <Sheet modal={false} open={settingsOpen} onOpenChange={setSettingsOpen}>
            <SheetTrigger asChild>
              <button
                type="button"
                className="topbar-icon-btn"
                data-testid="settings-toggle"
                aria-label="账户与设置"
                title="账户与设置"
              >
                <Settings size={18} strokeWidth={1.9} />
              </button>
            </SheetTrigger>
            <SheetContent
              onOpenAutoFocus={(event) => {
                if (!focusSearchOnOpen.current) {
                  // ⚙ 点开：让 Radix 默认聚焦第一格表单。
                  return;
                }
                // **Ctrl+K 进来：焦点必须落在搜索框上**。
                // 不能用 setTimeout/rAF 去抢——Radix 的默认聚焦会在挂载后
                // 再移一次焦点，比任何定时器都晚（实测输入落空）。
                // 正确姿势是拦下它自己的 onOpenAutoFocus，此刻内容已挂载。
                event.preventDefault();
                focusSearchOnOpen.current = false;
                document.querySelector<HTMLInputElement>('input[type="search"]')?.focus();
              }}
            >
              <SheetHeader>
                <SheetTitle className="text-lg font-semibold">账户与设置</SheetTitle>
              </SheetHeader>
              <SheetBody className="flex flex-col gap-6">
                {/* `accounts` 在首帧是 `null`（还没拉回来）。加载态由下面的
                    「加载中…」负责，这里只在拿到了之后才渲染管理卡。 */}
                {accounts !== null && (
                  <AccountList
                    accounts={accounts}
                    onSelect={(account) => setAccountId(account.id)}
                    onDelete={handleDelete}
                    onSynced={handleSynced}
                    onError={handleError}
                    onNotice={handleNotice}
                    onChanged={refresh}
                  />
                )}
                <AccountForm onCreated={refresh} />
                <VaultSyncPanel onImported={refresh} />
              </SheetBody>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {error && (
        <p className="app-error" data-testid="app-error">
          操作失败：{error}
        </p>
      )}

      {attachmentError && (
        <p className="app-error" data-testid="attachment-error" role="alert">
          附件：{attachmentError}
        </p>
      )}

      {notice && (
        <div
          className={`app-notice app-notice-${notice.kind}`}
          role="status"
          data-testid="app-notice"
        >
          <span>{notice.text}</span>
          <button
            type="button"
            className="app-notice-close"
            aria-label="关闭提示"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      )}

      {/* 骨架屏：占位与真实三栏**同形状**，数据到位后布局不跳。 */}
      {accounts === null ? (
        <div className="workspace" aria-label="加载中">
          <aside className="sidebar">
            <Skeleton className="h-10 w-full rounded-full" />
            <Skeleton className="h-7 w-3/4" />
            <Skeleton className="h-7 w-2/3" />
            <Skeleton className="h-7 w-3/4" />
          </aside>
          <section className="list">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
            <Skeleton className="h-11 w-full" />
          </section>
          <section className="reader-pane">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="m-6 h-8 w-2/3" />
            <Skeleton className="m-6 h-24 w-5/6" />
          </section>
        </div>
      ) : (
        <>
          {/* `data-mobile-view`：窄屏下「列表 ↔ 正文」整页切换（Gmail 手机端）。
              桌面三栏并排时这个属性不起作用。 */}
          <div
            className="workspace"
            data-testid="mail-layout"
            data-mobile-view={message !== null ? "detail" : "list"}
            data-layout={layout}
          >
            {!narrow && (
              <FolderNav
                folders={folders}
                selectedId={folderId}
                onSelect={(folder) => setFolderId(folder.id)}
                onCompose={() => accountId && setComposeAccountId(accountId)}
                composeDisabled={!accountId}
              />
            )}

            <section className="list" aria-label="邮件列表">
              <div className="list-toolbar">
                <span className="list-count">
                  {folderName ?? "邮件"}
                  {messages.length > 0 && <span className="list-count-num">{messages.length}</span>}
                </span>
                <button
                  type="button"
                  className="tool-btn"
                  aria-label="刷新"
                  title="刷新"
                  onClick={() => void handleSync()}
                  disabled={!accountId || syncing}
                >
                  <RefreshCw size={16} strokeWidth={1.9} className={syncing ? "spin" : undefined} />
                </button>
                {/* 两栏 / 三栏切换：三栏 = 列表与正文并排；两栏 = 点开邮件整页显示正文。 */}
                <button
                  type="button"
                  className="tool-btn"
                  data-testid="layout-toggle"
                  aria-label={layout === "3col" ? "切换为两栏" : "切换为三栏"}
                  title={layout === "3col" ? "切换为两栏（点开邮件后整页显示）" : "切换为三栏（列表与正文并排）"}
                  onClick={() => setLayout(layout === "3col" ? "2col" : "3col")}
                >
                  {layout === "3col" ? <Columns2 size={16} strokeWidth={1.9} /> : <Columns3 size={16} strokeWidth={1.9} />}
                </button>
              </div>
              {accountId && folderId && (
                <MessageList
                  ordered={ordered}
                  selectedUid={message?.uid ?? null}
                  onSelect={setMessage}
                  onToggleStar={handleToggleStar}
                />
              )}
              {/* 有账户但还没有文件夹（同步没成功过）：给一句解释，
                  而不是一片空白——用户会以为应用坏了。 */}
              {accountId && !folderId && (
                <div className="list-empty">
                  <p className="list-empty-title">还没有文件夹</p>
                  <p className="list-empty-hint">
                    首次同步成功后，收件箱等文件夹会出现在这里和底部标签栏。
                  </p>
                </div>
              )}
            </section>

            <section className="reader-pane" aria-label="邮件正文">
              {accountId && folderId && message ? (
                <MessageView
                  accountId={accountId}
                  folderId={folderId}
                  message={message}
                  onToggleSeen={handleToggleSeen}
                  onError={handleError}
                  onAttachmentError={handleAttachmentError}
                  onBack={() => setMessage(null)}
                />
              ) : (
                <div className="reader-empty" data-testid="reading-empty">
                  <Mail size={44} strokeWidth={1.1} aria-hidden="true" />
                  <p className="reader-empty-title">选择一封邮件</p>
                  <p className="reader-empty-hint">
                    从列表里选一封查看正文。按 <kbd>⌘K</kbd> 搜索，<kbd>c</kbd> 写邮件。
                  </p>
                </div>
              )}
            </section>
          </div>

          {/* 只在窄屏渲染：桌面端 DOM 里不该有第二套「写邮件」按钮。 */}
          {narrow && (
            <MobileTabBar
              folders={folders}
              selectedId={folderId}
              onSelect={(folder) => setFolderId(folder.id)}
              onCompose={() => accountId && setComposeAccountId(accountId)}
              composeDisabled={!accountId}
            />
          )}

          {composeAccountId && composeAccount && (
            <ComposePanel
              accountId={composeAccount.id}
              accountEmail={composeAccount.email}
              onClose={() => setComposeAccountId(null)}
            />
          )}
        </>
      )}
    </main>
  );
}

export default App;
