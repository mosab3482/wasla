import { Check, Copy, Languages, Moon, Sun, X } from "lucide-react";
import { createContext, use, useCallback, useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { usePrefs } from "../prefs.tsx";

export function Button({ kind = "plain", busy, className = "", children, ...props }: ComponentProps<"button"> & { kind?: "primary" | "plain" | "quiet" | "danger"; busy?: boolean }) {
  return (
    <button type="button" {...props} className={`button ${kind} ${className}`} aria-busy={busy || undefined} disabled={props.disabled || busy}>
      {children}
    </button>
  );
}

export function IconButton({ label, children, className = "", ...props }: ComponentProps<"button"> & { label: string }) {
  return (
    <button type="button" {...props} className={`icon-button ${className}`} aria-label={label} title={label}>
      {children}
    </button>
  );
}

export function CopyButton({ text, label, className = "button plain" }: { text: string; label?: string; className?: string }) {
  const { t } = usePrefs();
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1_600);
    return () => clearTimeout(timer);
  }, [copied]);
  const iconOnly = className.includes("icon-button");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // The clipboard is blocked on plain-http pages. Show the text so it can be copied by hand.
      toast({ text });
    }
  };
  return (
    <button type="button" className={className} onClick={copy} aria-label={label ?? t.common.copy} title={iconOnly ? (label ?? t.common.copy) : undefined}>
      {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
      {!iconOnly && <span>{copied ? t.common.copied : t.common.copy}</span>}
      <span className="visually-hidden" role="status">{copied ? t.common.copied : ""}</span>
    </button>
  );
}

interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
  optional?: boolean;
  className?: string;
  children(ids: { id: string; "aria-describedby": string | undefined; "aria-invalid": true | undefined }): ReactNode;
}
export function Field({ label, hint, error, optional, className = "", children }: FieldProps) {
  const { t } = usePrefs();
  const id = useId();
  const described = error || hint ? `${id}-note` : undefined;
  return (
    <div className={`field ${className}`}>
      <label htmlFor={id}>
        {label}
        {optional && <span className="optional"> ({t.common.optional})</span>}
      </label>
      {children({ id, "aria-describedby": described, "aria-invalid": error ? true : undefined })}
      {(error || hint) && <p id={described} className={error ? "field-error" : "hint"} role={error ? "alert" : undefined}>{error ?? hint}</p>}
    </div>
  );
}

/** A native dialog: focus trap, Escape and the top layer come from the browser. */
export function Dialog({ title, open, onClose, children, className = "" }: { title: string; open: boolean; onClose(): void; children: ReactNode; className?: string }) {
  const { t } = usePrefs();
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);
  return (
    <dialog ref={ref} className={`dialog ${className}`} aria-labelledby={titleId} onClose={onClose} onClick={(event) => event.target === ref.current && onClose()}>
      {open && (
        <div className="dialog-body">
          <header>
            <h2 id={titleId}>{title}</h2>
            <IconButton label={t.common.close} onClick={onClose}><X aria-hidden /></IconButton>
          </header>
          {children}
        </div>
      )}
    </dialog>
  );
}

/** Options as a row of radio buttons. */
export function Segmented<T extends string>({ label, value, options, onChange, className = "" }: { label: string; value: T; options: [NoInfer<T>, ReactNode][]; onChange(value: NoInfer<T>): void; className?: string }) {
  const name = useId();
  return (
    <fieldset className={`segmented ${className}`}>
      <legend className="visually-hidden">{label}</legend>
      {options.map(([option, text]) => (
        <label key={option}>
          <input type="radio" name={name} checked={option === value} onChange={() => onChange(option)} />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Chips<T extends string | number>({ label, values, options, onChange }: { label: string; values: T[]; options: [T, string][]; onChange(values: T[]): void }) {
  return (
    <fieldset className="chips">
      <legend className="visually-hidden">{label}</legend>
      {options.map(([option, text]) => (
        <label key={option}>
          <input
            type="checkbox"
            checked={values.includes(option)}
            onChange={(event) => onChange(event.target.checked ? [...values, option] : values.filter((value) => value !== option))}
          />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function LanguageButton() {
  const { t, toggleLang, lang } = usePrefs();
  return (
    <button type="button" className="button quiet" onClick={toggleLang} aria-label={t.nav.languageLabel} lang={lang === "ar" ? "en" : "ar"}>
      <Languages aria-hidden />
      <span>{t.nav.language}</span>
    </button>
  );
}

export function ThemeButton() {
  const { t, theme, toggleTheme } = usePrefs();
  return (
    <IconButton label={theme === "dark" ? t.nav.toLight : t.nav.toDark} onClick={toggleTheme}>
      {theme === "dark" ? <Sun aria-hidden /> : <Moon aria-hidden />}
    </IconButton>
  );
}

/* Toasts */

interface Toast {
  text: string;
  tone?: "error";
  action?: { label: string; run(): void };
}
const ToastContext = createContext<(toast: Toast) => void>(() => {});
export const useToast = () => use(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const { t } = usePrefs();
  const [toast, setToast] = useState<(Toast & { key: number }) | null>(null);
  const show = useCallback((next: Toast) => setToast({ ...next, key: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), toast.action ? 9_000 : 5_000);
    return () => clearTimeout(timer);
  }, [toast]);
  return (
    <ToastContext value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {toast && (
          <div key={toast.key} className={`toast ${toast.tone ?? ""}`}>
            <span dir="auto">{toast.text}</span>
            {toast.action && <button type="button" onClick={() => { toast.action!.run(); setToast(null); }}>{toast.action.label}</button>}
            <button type="button" className="toast-close" aria-label={t.common.close} onClick={() => setToast(null)}><X aria-hidden /></button>
          </div>
        )}
      </div>
    </ToastContext>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
