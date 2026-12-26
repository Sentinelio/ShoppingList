import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { t } from "../../data/i18n";
import { useDialog } from "../../hooks/useDialog";
import { readInvite } from "../../lib/joinLink";
import { useBackToClose } from "../../lib/router";

interface Props {
  lang: string;
  /** The code of the list whose QR was seen. */
  onCode: (code: string) => void;
  onClose: () => void;
}

/** The phone's camera, looking for the QR of a list. Nothing leaves the phone. */
export default function QrScanner({ lang, onCode, onClose }: Props) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "looking" | "other" | "denied" | "failed">("starting");
  const [attempt, setAttempt] = useState(0);
  useBackToClose(true, onClose);
  const box = useDialog<HTMLDivElement>(true, onClose);
  const found = useRef(onCode);
  useEffect(() => { found.current = onCode; });

  useEffect(() => {
    let alive = true, timer = 0;
    let stream: MediaStream | null = null;
    const start = async () => {
      const [cam, { default: jsQR }] = await Promise.all([
        navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment", width: { ideal: 1280 } }, audio: false }),
        import("jsqr"),
      ]);
      const el = video.current;
      if (!alive || !el) { cam.getTracks().forEach(track => track.stop()); return; }
      stream = cam;
      el.srcObject = cam;
      await el.play();
      setState("looking");
      const canvas = document.createElement("canvas");
      const pen = canvas.getContext("2d", { willReadFrequently: true })!;
      const look = () => {
        if (!alive) return;
        if (el.videoWidth) {
          const k = Math.min(1, 720 / Math.max(el.videoWidth, el.videoHeight));
          canvas.width = Math.round(el.videoWidth * k);
          canvas.height = Math.round(el.videoHeight * k);
          pen.drawImage(el, 0, 0, canvas.width, canvas.height);
          const seen = jsQR(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height, { inversionAttempts: "dontInvert" });
          const code = seen && readInvite(seen.data);
          if (code) { alive = false; navigator.vibrate?.(60); found.current(code); return; }
          if (seen?.data) setState("other");
        }
        timer = window.setTimeout(look, 150);
      };
      look();
    };
    start().catch((err: unknown) => {
      stream?.getTracks().forEach(track => track.stop());
      if (!alive) return;
      console.warn("[scan]", err);
      setState(err instanceof DOMException && err.name === "NotAllowedError" ? "denied" : "failed");
    });
    return () => {
      alive = false;
      clearTimeout(timer);
      stream?.getTracks().forEach(track => track.stop());
    };
  }, [attempt]);

  const broken = state === "denied" || state === "failed";
  const big = "w-full min-h-[56px] rounded-2xl text-[17px] font-bold cursor-pointer active:brightness-90";
  return createPortal(
    <div ref={box} role="dialog" aria-modal="true" aria-label={t(lang, "scanQr")} className="fixed inset-0 z-[60] bg-black flex flex-col"
      style={{ paddingTop: "env(safe-area-inset-top)" }}>
      <div className="relative flex-1 min-h-0 overflow-hidden">
        <video ref={video} playsInline muted className={`absolute inset-0 w-full h-full object-cover ${broken ? "hidden" : ""}`} />
        {!broken && (
          <div aria-hidden="true" className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[70%] max-w-[300px] aspect-square rounded-3xl border-4 border-white"
            style={{ boxShadow: "0 0 0 9999px rgba(0,0,0,.45)" }} />
        )}
        <p role="status" className={`absolute inset-x-4 text-center text-[18px] font-semibold text-white ${broken ? "top-1/3" : "top-6"}`}>
          {t(lang, state === "denied" ? "scanDenied" : state === "failed" ? "scanFailed" : state === "other" ? "scanOther" : "scanHint")}
        </p>
      </div>
      <div className="shrink-0 p-3 flex flex-col gap-2" style={{ paddingBottom: "max(12px, env(safe-area-inset-bottom))" }}>
        {broken && (
          <button type="button" onClick={() => { setState("starting"); setAttempt(n => n + 1); }} className={big}
            style={{ background: "var(--color-accent)", color: "var(--color-on-accent)" }}>{t(lang, "tryAgain")}</button>
        )}
        <button type="button" onClick={onClose} className={`${big} bg-white/15 text-white`}>{t(lang, broken ? "scanType" : "close")}</button>
      </div>
    </div>,
    document.body,
  );
}
