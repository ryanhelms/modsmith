/* The small set of controls the app draws, on the kit's tokens only. No form
 * element: a sandboxed frame without allow-forms stops a submit before any
 * handler runs, so Enter and the button call one function. */
import { type KeyboardEvent, type ReactNode, useId } from "react";

import s from "./ui.module.css";

export function cx(...names: (string | false | null | undefined)[]): string {
  return names.filter(Boolean).join(" ");
}

export function Button({
  variant = "secondary",
  size,
  busy = false,
  label,
  onClick,
  children,
}: {
  variant?: "primary" | "secondary" | "ghost" | "link";
  size?: "sm";
  busy?: boolean;
  /** An accessible name when the visible text alone is not enough. */
  label?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  return (
    <button type="button" className={cx(s.button, s[variant], size === "sm" && s.sm)} aria-label={label} aria-busy={busy || undefined} disabled={busy} onClick={onClick}>
      {children}
    </button>
  );
}

export function TextField({
  label,
  value,
  onChange,
  onSubmit,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onSubmit?: () => void;
  placeholder?: string;
}) {
  const id = useId();
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>): void => {
    if (e.key === "Enter" && onSubmit) {
      e.preventDefault();
      onSubmit();
    }
  };
  return (
    <input
      id={id}
      className={s.input}
      type="text"
      value={value}
      placeholder={placeholder}
      aria-label={label}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={onKeyDown}
    />
  );
}

export function NoticeBar({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <div className={s.notice} role="status">
      <span>{text}</span>
      <Button variant="ghost" size="sm" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}

/** A short label. "warn" marks what the reader must act on: no license, GPL, drift. */
export function Pill({ tone, children }: { tone?: "warn" | "ok"; children: ReactNode }) {
  return <span className={cx(s.pill, tone && s[tone])}>{children}</span>;
}

export function Callout({ tone = "warn", title, children }: { tone?: "warn" | "info"; title: string; children?: ReactNode }) {
  return (
    <div className={cx(s.callout, s[tone])} role="note">
      <p className={s.calloutTitle}>{title}</p>
      {children ? <div>{children}</div> : null}
    </div>
  );
}

export function EmptyState({ title, body, action }: { title: string; body?: string | undefined; action?: ReactNode }) {
  return (
    <div className={s.empty} role="status">
      <p className={s.emptyTitle}>{title}</p>
      {body ? <p className={s.emptyBody}>{body}</p> : null}
      {action ? <div>{action}</div> : null}
    </div>
  );
}

export function Heading({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return (
    <div className={s.heading}>
      <h2 className={s.title}>{children}</h2>
      {sub ? <p className={s.sub}>{sub}</p> : null}
    </div>
  );
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className={s.facts}>
      {rows.map(([term, value]) => (
        <div className={s.fact} key={term}>
          <dt className={s.term}>{term}</dt>
          <dd className={s.value}>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Code the reader may copy: selectable text, with a copy button beside it when one is given. */
export function CodeBlock({ code, label, onCopy }: { code: string; label: string; onCopy?: () => void }) {
  return (
    <div className={s.codeWrap}>
      {onCopy ? (
        <div className={s.codeBar}>
          <Button size="sm" onClick={onCopy} label={`Copy ${label}`}>
            Copy
          </Button>
        </div>
      ) : null}
      <pre className={s.code} aria-label={label} tabIndex={0}>
        <code>{code}</code>
      </pre>
    </div>
  );
}
