import { useState, useEffect } from "react";
import { useThemeView } from "../lib/themeStore";
import { useAuth } from "../hooks/useAuth";
import { useShoppers } from "../hooks/useShopping";
import { shoppingText } from "../lib/people";
import { useLists, exitList, useMyPendingRequests, cancelJoinRequest, archiveList } from "../hooks/useList";
import { useListsOverview, usedAgo, type ListOverview } from "../hooks/useListsOverview";
import { t } from "../data/i18n";
import type { Lang } from "../data/i18n";
import { APP_VERSION } from "../data/version";
import NotificationsPage from "../components/notifications/NotificationsPage";
import CalendarPage from "../components/lists/CalendarPage";
import ProfilePage from "../components/lists/ProfilePage";
import { onSentLater } from "../lib/outbox";
import { closeThenGo, go, goBack, type HomeView } from "../lib/router";
import { useNotifications } from "../lib/notifications";
import Avatar from "../components/ui/Avatar";
import Modal from "../components/ui/Modal";
import Tour from "../components/ui/Tour";
import { startTour } from "../lib/tour";
import RemoveListAsk from "../components/list/RemoveListAsk";
import CreateListModal from "../components/lists/CreateListModal";
import { forgetShared, sharedRecipe } from "../lib/sharedRecipe";
import JoinListModal from "../components/lists/JoinListModal";
import IosInstallHint from "../components/ui/IosInstallHint";
import { readJoinHash } from "../lib/joinLink";
import { getCountryFlag } from "../data/countries";
import { IconBack, IconBell, IconChevronRight, IconPlus } from "../components/ui/icons";

interface ListsPageProps {
  /** From the URL (lib/router.ts): Mis listas, or one of its own screens. */
  view: HomeView;
  /** The calendar's month or day, and one shopping trip of it. */
  at?: string;
  trip?: string;
  onNavigate: (page: string, params?: Record<string, string>) => void;
}

export default function ListsPage({ view, at, trip, onNavigate }: ListsPageProps) {
  const { user, updateUser, logout } = useAuth();
  const lang = (user?.lang ?? "en") as Lang;
  useThemeView("lists");
  const { lists, loading, error: listsError, refresh } = useLists(user?.id);
  const { requests: pendingRequests, refresh: refreshPending } = useMyPendingRequests(user?.id);

  const { rows: shoppers } = useShoppers();
  const shoppingIn = (o: ListOverview) => {
    const here = shoppers.filter(s => s.list_id === o.list.id);
    if (here.some(s => s.user_id === user?.id)) return t(lang, "shoppingMe");
    return shoppingText(o.members.filter(m => here.some(s => s.user_id === m.user_id)).map(m => m.name || "?"), lang);
  };

  const [showCreate, setShowCreate] = useState(false);
  const [recipe, setRecipe] = useState(sharedRecipe);
  const dropRecipe = () => { forgetShared(); setRecipe(""); };
  const [showJoin, setShowJoin] = useState(false);
  // Invite links (#join=CODE, from the share QR) open the join dialog.
  // Also when the link is opened with the app already on this screen.
  const [joinCode, setJoinCode] = useState<string | null>(null);
  useEffect(() => {
    const openInvite = () => {
      const code = readJoinHash();
      if (!code) return;
      history.replaceState(history.state, "", window.location.pathname + window.location.search + "#/");
      setJoinCode(code);
      setShowJoin(true);
    };
    openInvite();
    window.addEventListener("hashchange", openInvite);
    return () => window.removeEventListener("hashchange", openInvite);
  }, []);
  const notif = useNotifications(user?.id);
  const since = user?.created_at;
  useEffect(() => { if (since) startTour(since); }, [since]);
  const home = { page: "lists" as const, view: "home" as const };
  const [askRemove, setAskRemove] = useState<ListOverview | null>(null);
  const { overview, ready: overviewReady, failed: overviewFailed, reload, setOverview } = useListsOverview(lists, user?.id);

  // Something kept without a connection that the server didn't want (out of
  // that list, or it is gone).
  const [refused, setRefused] = useState(false);
  useEffect(() => onSentLater((_, no) => { if (no) setRefused(true); void reload(); }), [reload]);
  useEffect(() => {
    if (!refused) return;
    const id = setTimeout(() => setRefused(false), 10_000);
    return () => clearTimeout(id);
  }, [refused]);

  const handleCreated = (listId: string) => {
    refresh();
    onNavigate("list-detail", { listId });
  };

  const handleJoined = (listId?: string) => {
    refresh();
    refreshPending();
    // No approval needed (or already a member): straight to the list.
    if (listId) onNavigate("list-detail", { listId });
  };

  const handleDelete = async (listId: string) => {
    setRefused(false);
    try {
      if (user) await exitList(listId, user.id);
      refresh();
    } catch (err) {
      console.error("[exitList]", err);
      if ((err as { status?: number }).status === 404) void refresh(); // gone already
      else setRefused(true);
    }
  };

  const closeAsk = () => setAskRemove(null);

  const active = overview.filter(o => !o.archived);
  const archived = overview.filter(o => o.archived);

  // Archive is personal: optimistic toggle, then the server.
  const setArchived = async (listId: string, value: boolean) => {
    setRefused(false);
    setOverview(prev => prev.map(o => (o.list.id === listId ? { ...o, archived: value } : o)));
    try { await archiveList(listId, value); } catch (err) { console.error("[archiveList]", err); setRefused(true); }
    reload();
  };

  const owns = (o: ListOverview) => !!user && !!o.list.owners?.includes(user.id);

  // Asked to join: the list appears here as soon as someone lets me in, with
  // the notification or, without one, looking from time to time.
  const waiting = pendingRequests.some(r => r.status === "pending");
  const news = notif.items.filter(n => ["join_approved", "join_rejected", "removed_from_list", "list_deleted"].includes(n.type)).map(n => n.id).join();
  useEffect(() => {
    if (news) { void refresh(); void refreshPending(); }
  }, [news, refresh, refreshPending]);
  useEffect(() => {
    if (!waiting) return;
    const id = setInterval(() => { void refresh(); void refreshPending(); }, 20_000);
    return () => clearInterval(id);
  }, [waiting, refresh, refreshPending]);

  const toBuyLabel = (o: ListOverview) =>
    o.toBuy ? t(lang, "toBuyCount").replace("{n}", String(o.toBuy))
      : o.total ? t(lang, "nothingToBuy")
      : t(lang, "noItems");

  const flagTile = (o: ListOverview) => (
    <span className="shrink-0 w-12 h-12 rounded-[14px] bg-bg flex items-center justify-center text-[26px] leading-none" aria-hidden="true">
      {getCountryFlag(o.list.country || user?.country || "") || "🛒"}
    </span>
  );

  const membersStack = (o: ListOverview) => (
    <span className="flex -space-x-2 shrink-0">
      {o.members.slice(0, 3).map(m => (
        <span key={m.user_id} className="rounded-full ring-2 ring-card">
          <Avatar name={m.name || "?"} index={colorIndex(m.user_id)} size={24} />
        </span>
      ))}
      {o.members.length > 3 && (
        <span className="w-6 h-6 rounded-full ring-2 ring-card bg-bg text-[13px] font-bold text-text-soft flex items-center justify-center">
          +{o.members.length - 3}
        </span>
      )}
    </span>
  );

  const moreRows = (
    <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden mt-5">
      <button type="button" data-open="calendar" onClick={() => go({ page: "lists", view: "calendar" })}
        className="w-full min-h-[52px] flex items-center gap-3 px-4 text-left cursor-pointer active:bg-text/5">
        <span className="text-lg" aria-hidden="true">📅</span>
        <span className="flex-1 text-[15px] text-text">{t(lang, "calTitle")}</span>
        <IconChevronRight size={18} className="text-text-muted" />
      </button>
      <button type="button" onClick={() => go({ page: "lists", view: "archived" })}
        className="w-full min-h-[52px] flex items-center gap-3 px-4 text-left cursor-pointer active:bg-text/5">
        <span className="text-lg" aria-hidden="true">🗄️</span>
        <span className="flex-1 text-[15px] text-text">{t(lang, "archivedLists")}</span>
        <span className="text-[14px] text-text-muted tabular-nums">{archived.length}</span>
        <IconChevronRight size={18} className="text-text-muted" />
      </button>
    </div>
  );

  // Stable per person, so the same member has the same colour everywhere.
  const colorIndex = (id: string) => {
    let h = 2166136261; // FNV-1a
    for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
    return h;
  };

  const section = "text-[13px] font-bold uppercase tracking-wide px-1 mb-2 mt-5";
  const userAvatar = (
    <span className="w-10 h-10 rounded-full flex items-center justify-center font-bold"
      style={{ background: user?.avatar_color || "var(--color-accent)", color: "#1a1206" }}>
      {(user?.name || "?")[0].toUpperCase()}
    </span>
  );

  // ── Screens of their own (Back returns to Mis listas) ──────────────────
  if (view === "notifications") {
    return (
      <NotificationsPage lang={lang} items={notif.items}
        onBack={() => goBack(home)}
        onOpenList={listId => go({ page: "list", listId, tab: "list" })}
        onOpenSettings={() => go({ page: "lists", view: "settings" })}
        onMarkRead={ids => { void notif.markRead(ids); }}
        onRemove={id => { void notif.remove(id); }} />
    );
  }
  if (view === "settings" && user) {
    return (
      <ProfilePage lang={lang} user={user} onBack={() => goBack(home)}
        onUpdate={updates => { void updateUser(updates); }}
        onLogout={logout} />
    );
  }

  if (view === "calendar" && user) {
    return <CalendarPage lang={lang} userId={user.id} at={at} trip={trip} listName={id => overview.find(o => o.list.id === id)?.list.name ?? ""} />;
  }

  // ── 2.5 Archived lists ────────────────────────────────────────────────
  if (view === "archived") {
    return (
      <div className="fixed inset-0 bg-bg flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <header className="shrink-0 h-14 flex items-center gap-1 px-1.5">
          <button onClick={() => goBack(home)} aria-label={t(lang, "back")}
            className="w-11 h-11 flex items-center justify-center rounded-full text-text-soft active:bg-text/5 cursor-pointer">
            <IconBack />
          </button>
          <h1 className="flex-1 min-w-0 truncate text-[20px] font-bold text-text">{t(lang, "archivedTitle")}</h1>
        </header>
        <main className="flex-1 overflow-y-auto px-3 pb-6">
          <p className="text-[13px] text-text-muted px-1 mb-3">{t(lang, "archivedHint")}</p>
          {archived.length === 0 ? (
            <p className="text-center text-text-soft py-16">{t(lang, "noArchived")}</p>
          ) : (
            <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden">
              {archived.map(o => {
                return (
                  <div key={o.list.id} className="px-3 py-3">
                    <div className="flex items-center gap-3">
                    {flagTile(o)}
                    <span className="flex-1 min-w-0">
                      <span className="line-clamp-2 break-words leading-tight text-[15px] font-semibold text-text">{o.list.name}</span>
                      <span className="line-clamp-2 break-words leading-tight text-[13px] text-text-muted">{toBuyLabel(o)}</span>
                    </span>
                    </div>
                    <div className="flex justify-end gap-2 mt-2">
                    <button type="button" onClick={() => setArchived(o.list.id, false)}
                      className="h-11 px-3 rounded-xl text-[13px] font-bold cursor-pointer shrink-0"
                      style={{ background: "var(--color-accent-soft)", color: "var(--color-accent-ink)" }}>
                      {t(lang, "restore")}
                    </button>
                    <button type="button" onClick={() => setAskRemove(o)}
                      className="h-11 px-3 rounded-xl text-[13px] font-semibold cursor-pointer shrink-0"
                      style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
                      {t(lang, owns(o) ? "deleteArchived" : "leaveList")}
                    </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </main>
        <Modal label={t(lang, "deleteThis")} open={!!askRemove} onClose={closeAsk}>
          {askRemove && (
            <RemoveListAsk listId={askRemove.list.id} name={askRemove.list.name} people={askRemove.members.length} isOwner={owns(askRemove)} lang={lang}
              onNo={closeAsk} onYes={() => { void handleDelete(askRemove.list.id); closeAsk(); }} />
          )}
        </Modal>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-bg flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      {/* 2.1 top bar: title, Join, my avatar (opens my settings) */}
      <header className="shrink-0 min-h-14 flex items-center gap-2 pl-4 pr-2">
        <h1 className="flex-1 min-w-0 line-clamp-2 leading-[1.1] text-[22px] font-bold text-text">{t(lang, "myLists")}</h1>
        <button type="button" onClick={() => go({ page: "lists", view: "notifications" })}
          aria-label={notif.unread ? `${t(lang, "notifications")} (${notif.unread})` : t(lang, "notifications")}
          className="relative w-11 h-11 rounded-full flex items-center justify-center text-text-soft cursor-pointer active:bg-text/5">
          <IconBell size={22} />
          {notif.unread > 0 && (
            <span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[13px] font-bold flex items-center justify-center"
              style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
              {notif.unread > 9 ? "9+" : notif.unread}
            </span>
          )}
        </button>
        <button type="button" onClick={() => setShowJoin(true)}
          className="h-11 px-4 rounded-full text-[14px] font-semibold cursor-pointer active:brightness-90"
          style={{ background: "var(--color-accent-soft)", color: "var(--color-accent-ink)" }}>
          {t(lang, "join")}
        </button>
        <button type="button" aria-label={t(lang, "settings")}
          onClick={() => go({ page: "lists", view: "settings" })}
          className="w-11 h-11 rounded-full flex items-center justify-center cursor-pointer">
          {userAvatar}
        </button>
      </header>

      {refused && (
        <p role="alert" className="shrink-0 mx-3 mb-2 rounded-xl px-4 py-3 text-[15px] font-semibold text-white" style={{ background: "var(--color-danger-strong)" }}>
          {t(lang, "saveFailed")}
        </p>
      )}
      <main className="flex-1 overflow-y-auto px-3 pb-28">
        {(listsError && lists.length === 0 && !loading) || (overviewFailed && !overviewReady) ? (
          <div className="flex flex-col items-center justify-center py-20 text-center px-6">
            <div className="text-[44px] opacity-60 mb-3">📡</div>
            <p className="text-text font-semibold text-lg mb-1">{t(lang, "listsLoadFailed")}</p>
            <p className="text-text-muted text-sm max-w-[280px] mb-4">{t(lang, "listsLoadFailedHint")}</p>
            <button type="button" onClick={() => { void refresh(); void reload(); }}
              className="h-11 px-5 rounded-xl text-[14px] font-bold cursor-pointer"
              style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
              {t(lang, "retry")}
            </button>
          </div>
        ) : (loading && lists.length === 0) || !overviewReady ? (
          <div className="flex items-center justify-center py-20">
            <div className="h-8 w-8 rounded-full border-2 border-accent border-t-transparent animate-spin" />
          </div>
        ) : active.length === 0 && pendingRequests.length === 0 ? (
          <div className="flex flex-col gap-3 max-w-[420px] mx-auto pt-8">
            <h2 className="text-text font-bold text-[24px] text-center mb-3">{t(lang, "startTitle")}</h2>
            <button type="button" data-tour="start" onClick={() => setShowCreate(true)}
              className="w-full min-h-[96px] px-5 py-4 rounded-2xl text-left cursor-pointer active:brightness-90"
              style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
              <span className="block text-[20px] font-bold">📝 {t(lang, "startCreate")}</span>
              <span className="block text-[15px] mt-1">{t(lang, "startCreateHint")}</span>
            </button>
            <button type="button" onClick={() => setShowJoin(true)}
              className="w-full min-h-[96px] px-5 py-4 rounded-2xl text-left bg-card border border-border-light text-text cursor-pointer active:brightness-90">
              <span className="block text-[20px] font-bold">🔑 {t(lang, "startCode")}</span>
              <span className="block text-[15px] mt-1 text-text-soft">{t(lang, "startCodeHint")}</span>
            </button>
            {archived.length > 0 && moreRows}
          </div>
        ) : (
          <>
            {active.length > 0 && (
              <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden mt-1">
                {active.map(o => (
                  <button key={o.list.id} type="button" data-tour="start" onClick={() => onNavigate("list-detail", { listId: o.list.id })}
                    className="w-full flex items-center gap-3 px-3 min-h-[72px] py-2 text-left cursor-pointer active:bg-text/5">
                    {flagTile(o)}
                    <span className="flex-1 min-w-0">
                      <span className="line-clamp-2 break-words leading-tight text-[16px] font-semibold text-text">{o.list.name}</span>
                      {shoppingIn(o) && <span className="block text-[14px] leading-tight mt-0.5 font-bold" style={{ color: "var(--color-accent-ink)" }}>🛒 {shoppingIn(o)}</span>}
                      <span className="line-clamp-2 break-words leading-tight text-[13px] mt-0.5">
                        <span style={{ color: o.toBuy ? "var(--color-accent-ink)" : "var(--color-text-soft)" }}>
                          {toBuyLabel(o)}
                        </span>
                        <span className="text-text-muted"> · {o.lastUsed ? usedAgo(o.lastUsed, lang) : t(lang, "neverUsed")}</span>
                      </span>
                    </span>
                    {membersStack(o)}
                  </button>
                ))}
              </div>
            )}

            {pendingRequests.length > 0 && (
              <>
                <h2 className={section} style={{ color: "var(--color-accent-ink)" }}>{t(lang, "requestsSent")}</h2>
                <div className="rounded-[14px] bg-card divide-y divide-border overflow-hidden">
                  {pendingRequests.map(pr => (
                    <div key={pr.list_id} className="flex items-center gap-3 px-3 min-h-[60px] py-2">
                      <span className="flex-1 min-w-0">
                        <span className="line-clamp-2 break-words leading-tight text-[15px] font-semibold text-text">{pr.list_name}</span>
                        <span className="block text-[13px]" style={{ color: pr.status === "rejected" ? "var(--color-danger-ink)" : "var(--color-text-muted)" }}>
                          {pr.status === "rejected" ? t(lang, "statusRejected") : t(lang, "statusPending")}
                        </span>
                      </span>
                      <button type="button"
                        onClick={async () => { await cancelJoinRequest(pr.list_id, user?.id ?? ""); refreshPending(); }}
                        className="h-11 px-3 rounded-xl text-[13px] font-semibold cursor-pointer shrink-0"
                        style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
                        {t(lang, "cancel")}
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )}

            {moreRows}
          </>
        )}
      </main>

      {/* Version badge (bottom-left) */}
      <div
        className="fixed bottom-6 left-6 z-40 text-text-muted"
        style={{
          marginBottom: "env(safe-area-inset-bottom, 0px)",
          fontSize: 10,
          fontFamily: "JetBrains Mono, ui-monospace, monospace",
          opacity: 0.5,
          pointerEvents: "none",
          userSelect: "none",
        }}
      >
        {/* GUS lets its prices be used if it is named somewhere: here, not next to each price. */}
        {APP_VERSION} · Dane: GUS
      </div>

      {/* Safari on iPhone, not installed: once, how to add it to the Home Screen */}
      <IosInstallHint lang={lang} />

      {since && <Tour lang={lang} ready={{ start: overviewReady && !showCreate && !showJoin }} text={active.length ? { start: "tourStartOpen" } : undefined} />}

      {/* FAB: new list (with no lists, the two big buttons do it) */}
      {(active.length > 0 || pendingRequests.length > 0) && <button
        type="button"
        onClick={() => setShowCreate(true)}
        className="fixed bottom-6 right-5 z-40 h-14 w-14 rounded-2xl flex items-center justify-center text-on-accent shadow-lg cursor-pointer active:brightness-90"
        style={{ marginBottom: "env(safe-area-inset-bottom, 0px)", background: "var(--color-accent)" }}
        aria-label={t(lang, "newList")}
      >
        <IconPlus size={28} strokeWidth={2.6} />
      </button>}

      {/* A recipe sent from another app: to which list? */}
      <Modal open={!!recipe && active.length > 0 && !showCreate} onClose={dropRecipe} label={t(lang, "recipeWhere")}>
        <h2 className="text-[19px] font-bold text-text pb-3">🍳 {t(lang, "recipeWhere")}</h2>
        <p className="text-[14px] text-text-soft pb-3 break-words whitespace-pre-line [overflow-wrap:anywhere]">{recipe.slice(0, 200)}</p>
        <div className="flex flex-col gap-2">
          {active.map(o => (
            <button key={o.list.id} type="button" onClick={() => closeThenGo(() => setRecipe(""), () => onNavigate("list-detail", { listId: o.list.id }))}
              className="min-h-[52px] px-4 py-2 rounded-[14px] bg-bg border border-border-light text-left text-[17px] font-semibold text-text break-words cursor-pointer">{o.list.name}</button>
          ))}
          <button type="button" onClick={dropRecipe} className="min-h-[48px] text-[16px] font-bold text-text-soft cursor-pointer">{t(lang, "cancel")}</button>
        </div>
      </Modal>
      {/* Modals */}
      <CreateListModal
        open={showCreate}
        onClose={() => setShowCreate(false)}
        onCreated={handleCreated}
      />
      <JoinListModal
        initialCode={joinCode ?? undefined}
        open={showJoin}
        onClose={() => { setShowJoin(false); setJoinCode(null); }}
        onJoined={handleJoined}
      />


    </div>
  );
}
