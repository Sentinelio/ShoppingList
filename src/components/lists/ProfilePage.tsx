import { useState } from "react";
import { t } from "../../data/i18n";
import { LANGS } from "../../data/langs";
import { getCountries } from "../../data/countries";
import { ALWAYS_ON_PREFS, OPTIONAL_PREFS } from "../../lib/notifications";
import { IS_DEMO, IS_SERVER_COPY, SERVER_APP_URL, type User } from "../../lib/pocketbase";
import { closeThenGo } from "../../lib/router";
import { openOnServer } from "../../lib/sessionTransfer";
import { setLook, useLook, type Look } from "../../lib/themeStore";
import TextSizeButton from "../ui/TextSizeButton";
import Sheet from "../ui/Sheet";
import { flushKept } from "../../lib/outbox";
import { CURRENCIES, homeCurrency } from "../../lib/money";
import { tourAgain } from "../../lib/tour";
import { IconBack, IconChevronRight } from "../ui/icons";
import Modal from "../ui/Modal";
import AdminProfileSection from "./AdminProfileSection";

type Updates = Partial<Pick<User, "name" | "lang" | "country" | "notification_prefs" | "admin_edit" | "home_currency">>;

function currencyName(code: string, lang: string): string {
  try { return `${code} · ${new Intl.DisplayNames([lang], { type: "currency" }).of(code)}`; } catch { return code; }
}

// #/settings — my profile: public ID, name, language, country, which
// notifications I get, and sign out. A screen of its own (Back returns).
export default function ProfilePage({ lang, user, onBack, onUpdate, onLogout }: {
  lang: string;
  user: User;
  onBack: () => void;
  onUpdate: (updates: Updates) => void;
  onLogout: () => void;
}) {
  const [name, setName] = useState(user.name ?? "");
  const [copied, setCopied] = useState(false);
  const [moving, setMoving] = useState<"idle" | "busy" | "error">("idle");
  const [leaving, setLeaving] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  const look = useLook();
  const money = homeCurrency(user);
  const [showNotif, setShowNotif] = useState(false);
  const row = "w-full min-h-[52px] px-4 rounded-xl bg-card text-text text-[15px] flex items-center gap-3 text-left cursor-pointer active:brightness-90";
  const prefs = user.notification_prefs ?? {};
  const label = "text-[13px] font-bold text-text-muted uppercase tracking-widest mb-1.5 block";
  const field = "w-full py-3 px-4 bg-card border border-border-light rounded-xl text-text text-[16px] outline-none focus:border-accent";

  const togglePref = (types: string[], on: boolean) => {
    const next = { ...prefs };
    for (const ty of types) { if (on) delete next[ty]; else next[ty] = false; }
    onUpdate({ notification_prefs: next });
  };

  return (
    <div className="fixed inset-0 bg-bg flex flex-col" style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <header className="shrink-0 h-14 flex items-center gap-1 px-1.5">
        <button onClick={onBack} aria-label={t(lang, "back")}
          className="w-11 h-11 flex items-center justify-center rounded-full text-text-soft active:bg-text/5 cursor-pointer">
          <IconBack />
        </button>
        <h1 className="flex-1 min-w-0 truncate text-[20px] font-bold text-text">{t(lang, "settings")}</h1>
      </header>
      <main className="flex-1 overflow-y-auto px-4 pb-8 flex flex-col gap-5">
        {user.tag && (
          <section className="p-3 rounded-xl bg-card flex items-center gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-bold text-text-muted uppercase tracking-widest">{t(lang, "yourId")}</div>
              <div className="text-[22px] font-bold text-text tracking-wider font-mono">{user.tag}</div>
              <div className="text-[13px] text-text-muted">{t(lang, "yourIdHint")}</div>
            </div>
            <button type="button"
              onClick={() => { void navigator.clipboard?.writeText(user.tag ?? "").then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }).catch(() => {}); }}
              className="shrink-0 h-11 px-3 rounded-xl text-[13px] font-semibold cursor-pointer"
              style={{ background: "var(--color-accent-soft)", color: "var(--color-accent-ink)" }}>
              <span aria-live="polite">{copied ? t(lang, "copied") : t(lang, "copy")}</span>
            </button>
          </section>
        )}

        <section className="flex flex-col gap-3">
          <div>
            <label className={label} htmlFor="profile-name">{t(lang, "yourName")}</label>
            <input id="profile-name" value={name} onChange={e => setName(e.target.value)}
              onBlur={() => { if (name.trim() && name.trim() !== user.name) onUpdate({ name: name.trim() }); }}
              className={field} />
          </div>
          <div className="flex flex-wrap gap-3">
            <div className="flex-1 min-w-[150px]">
              <label className={label} htmlFor="profile-lang">{t(lang, "language")}</label>
              <select id="profile-lang" value={user.lang ?? "en"} onChange={e => onUpdate({ lang: e.target.value })} className={`${field} cursor-pointer`}>
                {LANGS.map(l => <option key={l.code} value={l.code}>{l.flag} {l.name}</option>)}
              </select>
            </div>
            <div className="flex-1 min-w-[150px]">
              <label className={label} htmlFor="profile-country">{t(lang, "country")}</label>
              <select id="profile-country" value={user.country ?? "PL"} onChange={e => onUpdate({ country: e.target.value })} className={`${field} cursor-pointer`}>
                {getCountries().map(c => <option key={c.code} value={c.code}>{c.flag} {c.name}</option>)}
              </select>
            </div>
          </div>
          <div>
            <label className={label} htmlFor="profile-money">{t(lang, "homeCurrency")}</label>
            <select id="profile-money" value={money} onChange={e => onUpdate({ home_currency: e.target.value })} className={`${field} cursor-pointer`}>
              {[...new Set([money, ...CURRENCIES])].map(c => <option key={c} value={c}>{currencyName(c, lang)}</option>)}
            </select>
            <p className="text-[13px] text-text-muted px-1 mt-1.5">{t(lang, "homeCurrencyHint")}</p>
          </div>
        </section>

        <section>
          <h2 className={label} id="profile-look">{t(lang, "look")}</h2>
          <div role="radiogroup" aria-labelledby="profile-look" className="flex gap-1.5">
            {([["phone", "lookPhone", "📱"], ["light", "lookLight", "☀️"], ["dark", "lookDark", "🌙"]] as [Look, "lookPhone" | "lookLight" | "lookDark", string][]).map(([id, key, icon]) => (
              <button key={id} type="button" role="radio" aria-checked={look === id} onClick={() => setLook(id)}
                className={`flex-1 min-w-0 px-1 min-h-[56px] rounded-xl text-[14px] leading-tight font-semibold cursor-pointer ${look === id ? "" : "bg-card text-text"}`}
                style={look === id ? { background: "var(--color-accent)", color: "var(--color-on-accent)" } : undefined}>
                <span aria-hidden="true">{icon}</span> {t(lang, key)}
              </button>
            ))}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <TextSizeButton lang={lang} />
          <button type="button" aria-haspopup="dialog" onClick={() => setShowNotif(true)} className={row}>
            <span aria-hidden="true">🔔</span>
            <span className="flex-1 min-w-0">{t(lang, "notifications")}</span>
            <IconChevronRight size={18} className="text-text-muted" />
          </button>
          {/* It starts at once, on "My lists". */}
          <button type="button" onClick={() => { tourAgain(); onBack(); }} className={row}>
            <span aria-hidden="true">🎓</span>
            <span className="flex-1 min-w-0">{t(lang, "tourAgain")}</span>
          </button>
        </section>

        <Sheet open={showNotif} onClose={() => setShowNotif(false)} title={t(lang, "notifications")} closeLabel={t(lang, "close")}>
          <p className="text-[14px] text-text-soft mb-2">{t(lang, "notifSettingsHint")}</p>
          <div className="rounded-[14px] bg-bg divide-y divide-border overflow-hidden">
            {OPTIONAL_PREFS.map(p => {
              const on = p.types.every(ty => prefs[ty] !== false);
              return (
                <label key={p.key} className="flex items-center gap-3 px-3 min-h-[52px] cursor-pointer">
                  <span className="flex-1 text-[15px] text-text">{t(lang, p.key)}</span>
                  <input type="checkbox" checked={on} onChange={e => togglePref(p.types, e.target.checked)}
                    className="w-5 h-5 cursor-pointer accent-[var(--color-accent)]" />
                </label>
              );
            })}
            {ALWAYS_ON_PREFS.map(k => (
              <div key={k} className="flex items-center gap-3 px-3 min-h-[52px]">
                <span className="flex-1 text-[15px] text-text-soft">{t(lang, k)}</span>
                <span className="text-[13px] text-text-muted">{t(lang, "alwaysOn")}</span>
              </div>
            ))}
          </div>
        </Sheet>

        {user.is_admin && !IS_DEMO && <AdminProfileSection user={user} onEditChange={on => onUpdate({ admin_edit: on })} />}

        {/* GitHub Pages → the server's own copy, which works with Tailscale on.
            Only administrators have a use for it. */}
        {user.is_admin && !IS_DEMO && !IS_SERVER_COPY && SERVER_APP_URL && (
          <section>
            <h2 className={label}>{t(lang, "openOnServer")}</h2>
            <p className="text-[13px] text-text-muted mb-2">{t(lang, "openOnServerHint")}</p>
            <button type="button" disabled={moving === "busy"}
              onClick={async () => {
                setMoving("busy");
                try { await openOnServer(); } catch (err) { console.error("[openOnServer]", err); setMoving("error"); }
              }}
              className="w-full h-12 rounded-xl text-[14px] font-bold cursor-pointer disabled:opacity-50"
              style={{ background: "var(--color-accent-soft)", color: "var(--color-accent-ink)" }}>
              {moving === "busy" ? "…" : `↗ ${t(lang, "openOnServer")}`}
            </button>
            {moving === "error" && <p className="text-[13px] mt-2" style={{ color: "var(--color-danger)" }}>{t(lang, "openOnServerError")}</p>}
            <p className="text-[13px] text-text-muted mt-2 break-all">{SERVER_APP_URL}</p>
          </section>
        )}

        <section className="p-3 rounded-xl" style={{ background: "color-mix(in srgb, var(--color-danger) 5%, transparent)", border: "1px solid color-mix(in srgb, var(--color-danger) 15%, transparent)" }}>
          <button type="button" onClick={() => setLeaving(true)}
            className="w-full py-3 rounded-xl font-semibold text-sm cursor-pointer"
            style={{ background: "color-mix(in srgb, var(--color-danger) 8%, transparent)", color: "var(--color-danger)", border: "1px solid color-mix(in srgb, var(--color-danger) 20%, transparent)" }}>
            🔄 {t(lang, "logout")}
          </button>
          {logoutFailed && <p role="alert" className="text-[13px] mt-2" style={{ color: "var(--color-danger)" }}>{t(lang, "logoutFailed")}</p>}
        </section>
      </main>

      <Modal label={t(lang, "logoutTitle")} open={leaving} onClose={() => setLeaving(false)}>
        <h2 className="text-text font-bold text-lg mb-2">{t(lang, "logoutTitle")}</h2>
        <p className="text-text-soft text-[15px] mb-5">{t(lang, "logoutHint").replace("{name}", user.name || user.tag || "")}</p>
        <button type="button" onClick={() => setLeaving(false)}
          className="w-full min-h-12 rounded-xl font-semibold text-base cursor-pointer"
          style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>
          {t(lang, "logoutStay")}
        </button>
        <button type="button" onClick={() => closeThenGo(() => setLeaving(false), async () => { try { await Promise.race([flushKept(), new Promise(done => setTimeout(done, 5000))]); onLogout(); } catch (err) { console.error("[logout]", err); setLogoutFailed(true); } })}
          className="w-full min-h-12 mt-3 rounded-xl font-semibold text-base cursor-pointer"
          style={{ background: "var(--color-danger-soft)", color: "var(--color-danger-ink)" }}>
          {t(lang, "logout")}
        </button>
      </Modal>
    </div>
  );
}
