import { type ReactNode } from "react";
import { useDialog } from "../../hooks/useDialog";
import { useBackToClose } from "../../lib/router";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  /** What it is about, for screen readers. */
  label: string;
  children: ReactNode;
}

export default function Modal({ open, onClose, label, children }: ModalProps) {
  // Back closes the dialog instead of leaving the app.
  useBackToClose(open, onClose);
  const box = useDialog<HTMLDivElement>(open, onClose);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className="p-5 pb-7 w-full max-w-[460px] max-h-[calc(88dvh/var(--zoom,1))] overflow-auto"
        onClick={e => e.stopPropagation()}
        style={{
          background: "var(--color-card)",
          borderTopLeftRadius: 16,
          borderTopRightRadius: 16,
          borderTop: "1px solid var(--color-border-light)",
        }}
      >
        {children}
      </div>
    </div>
  );
}
