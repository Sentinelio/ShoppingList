import { useCallback, useEffect, useState } from "react";
import { pb, callRoute, toError } from "../../lib/pocketbase";
import { reportAdminError } from "../../lib/adminErrors";

// Admin → Photo review: photos the server refused (pb_hooks/lib/photo_review.js)
// and who can't add photos any more. The pictures themselves are never kept.

interface Person { id: string; name?: string; tag?: string }
interface Incident {
  id: string; user_id: string; user_name: string; user_tag: string; verdict: string; source: string; ip: string;
  lists: { id: string; name: string; members: Person[] }[]; created_at: string;
}
interface Data { incidents: Incident[]; off: Person[]; pending: number }

const VERDICT: Record<string, { label: string; color: string }> = {
  minor: { label: "🚨 Possible minor", color: "var(--color-important)" },
  adult: { label: "Nudity / violence", color: "var(--color-important)" },
  refused: { label: "Reviewer declined", color: "var(--color-accent-ink)" },
  other: { label: "Not shopping", color: "var(--color-text-soft)" },
};

const fetchData = () => pb.send<Data>("/api/babelcart/photo-review", { method: "GET" });

export default function PhotoReview() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [tag, setTag] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => fetchData()
    .then(d => { setData(d); setFailed(false); })
    .catch(err => { setFailed(true); reportAdminError("Load photo review", toError(err)); }), []);
  useEffect(() => { void load(); }, [load]);

  const setOff = async (user: string, off: boolean) => {
    setBusy(true);
    try {
      await callRoute("photo-uploads", { user, off });
      setTag("");
      await load();
    } catch (err) {
      reportAdminError(off ? "Turn photos off" : "Turn photos on", err);
    }
    setBusy(false);
  };

  const button = "min-h-[44px] px-4 rounded-lg text-[13px] font-bold cursor-pointer disabled:opacity-40 bg-bg border border-border-light text-text";
  if (failed) return <button type="button" onClick={() => void load()} className={button}>Couldn't load. Try again</button>;
  if (!data) return <div className="text-[14px] text-text-soft">Loading…</div>;

  return (
    <div className="max-w-[760px] flex flex-col gap-4">
      <section className="bg-card rounded-xl border border-border p-4 flex flex-col gap-3">
        <h3 className="text-[15px] font-bold text-text">Can't add photos ({data.off.length})</h3>
        {data.off.map(u => (
          <div key={u.id} className="flex items-center gap-3">
            <span className="flex-1 min-w-0 truncate text-[14px] text-text">{u.name} <span className="text-text-soft">{u.tag}</span></span>
            <button type="button" disabled={busy} onClick={() => void setOff(u.id, false)} className={button}>Allow again</button>
          </div>
        ))}
        <form className="flex gap-2" onSubmit={e => { e.preventDefault(); void setOff(tag, true); }}>
          <input value={tag} onChange={e => setTag(e.target.value)} placeholder="User ID (K7M-2QX)" aria-label="User ID"
            className="flex-1 min-w-0 px-3 rounded-lg bg-bg border border-border-light text-[16px] text-text outline-none focus:border-accent" />
          <button type="submit" disabled={busy || !tag.trim()} className={button}>Turn off</button>
        </form>
      </section>
      <section className="bg-card rounded-xl border border-border p-4 flex flex-col gap-3">
        <h3 className="text-[15px] font-bold text-text">Refused photos ({data.incidents.length})</h3>
        <p className="text-[13px] text-text-soft">The pictures are never kept.{data.pending > 0 && ` ${data.pending} waiting for review.`}</p>
        {data.incidents.map(i => {
          const v = VERDICT[i.verdict] ?? VERDICT.other;
          return (
            <details key={i.id} className="border-t border-border pt-3">
              <summary className="cursor-pointer text-[14px] text-text">
                <b style={{ color: v.color }}>{v.label}</b> · {i.user_name || "?"} <span className="text-text-soft">{i.user_tag} · {new Date(i.created_at).toLocaleString()}</span>
              </summary>
              <div className="mt-2 text-[13px] text-text-soft flex flex-col gap-1 break-words">
                <span>Came as: {i.source} · IP: {i.ip || "unknown"} · User: {i.user_id}</span>
                {i.lists.map(l => <span key={l.id}>List “{l.name}”: {l.members.map(m => `${m.name ?? m.id} ${m.tag ?? ""}`.trim()).join(", ")}</span>)}
              </div>
            </details>
          );
        })}
      </section>
    </div>
  );
}
