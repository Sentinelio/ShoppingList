import { useCallback, useEffect, useState } from "react";
import { pb } from "../../lib/pocketbase";
import { reportAdminError } from "../../lib/adminErrors";

// Admin → Untranslated: products typed with a name the dictionary doesn't
// have (pb_hooks/lib/pending.js). They are translated outside the app, all
// together, and imported as a catalog file; each one leaves this list by
// itself when its entry arrives.

interface Pending { id: string; name: string; lang: string; times: number; ignored: boolean }

// The same as in pb_hooks/lib/pending.js.
const MAX_ROWS = 5000;

export default function PendingWords() {
  const [rows, setRows] = useState<Pending[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState("");

  const load = useCallback(() => pb.collection("pending_products").getFullList<Pending>({ sort: "-times,-updated_at", requestKey: null })
    .then(r => { setRows(r); setFailed(false); })
    .catch(err => { setFailed(true); reportAdminError("Load untranslated products", err); }), []);
  useEffect(() => { void load(); }, [load]);

  const setIgnored = async (row: Pending, ignored: boolean) => {
    setBusy(row.id);
    try {
      await pb.collection("pending_products").update(row.id, { ignored });
      await load();
    } catch (err) {
      reportAdminError(ignored ? "Ignore a product" : "Restore a product", err);
    }
    setBusy("");
  };

  const button = "min-h-[44px] px-4 rounded-lg text-[13px] font-bold cursor-pointer disabled:opacity-40 bg-bg border border-border-light text-text";
  if (failed) return <button type="button" onClick={() => void load()} className={button}>Couldn't load. Try again</button>;
  if (!rows) return <div className="text-[14px] text-text-soft">Loading…</div>;

  const section = (title: string, list: Pending[], action: string, ignored: boolean) => (
    <section className="bg-card rounded-xl border border-border p-4 flex flex-col gap-2">
      <h3 className="text-[15px] font-bold text-text">{title} ({list.length})</h3>
      {list.map(r => (
        <div key={r.id} className="flex items-center gap-3">
          <span className="flex-1 min-w-0 text-[14px] text-text break-words">
            {r.name} <span className="text-text-soft">{r.lang} · {r.times}×</span>
          </span>
          <button type="button" disabled={!!busy} onClick={() => void setIgnored(r, ignored)} className={button}>{action}</button>
        </div>
      ))}
    </section>
  );
  const ignored = rows.filter(r => r.ignored);
  return (
    <div className="max-w-[760px] flex flex-col gap-4">
      <p className="text-[13px] text-text-soft">
        Added as typed because the catalog doesn't have them. Ask Claude Code to translate them, then import the file in Catalog: they
        disappear from here and the lists that have them are translated.
      </p>
      {rows.length >= MAX_ROWS && <p className="text-[13px] font-bold" style={{ color: "var(--color-danger-ink)" }}>The list is full ({MAX_ROWS}): new words push out the oldest ones typed only once.</p>}
      {section("Waiting", rows.filter(r => !r.ignored), "Ignore", true)}
      {ignored.length > 0 && section("Ignored", ignored, "Restore", false)}
    </div>
  );
}
