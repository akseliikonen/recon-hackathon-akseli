// Core primitives: Panel, MicroLabel, Num, Button, Skeleton, Notice.
import type { ButtonHTMLAttributes, ElementType, HTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(" ");
}

/** Uppercase letter-spaced label for fields, columns and panel metadata. */
export function MicroLabel({ children, className, as: Tag = "span", ...rest }: { children: ReactNode; className?: string; as?: ElementType } & HTMLAttributes<HTMLElement>) {
  return (
    <Tag className={cx("micro", className)} {...rest}>
      {children}
    </Tag>
  );
}

/** Mono, tabular number / id / timestamp. */
export function Num({ children, className, size, tone }: { children: ReactNode; className?: string; size?: "sm" | "md" | "lg" | "xl" | "2xl"; tone?: "muted" | "accent" | "green" | "red" | "amber" }) {
  return <span className={cx("mono", "num", size && `num--${size}`, tone && `tone-${tone}`, className)}>{children}</span>;
}

interface PanelProps extends Omit<HTMLAttributes<HTMLElement>, "title"> {
  title?: ReactNode;
  /** Right side of the header: counts, tags, actions. */
  meta?: ReactNode;
  /** Heading level for the title. */
  level?: 2 | 3;
  flush?: boolean;
  children: ReactNode;
}

/** A flat region with a hairline. Never nest panels. */
export function Panel({ title, meta, level = 2, flush = false, className, children, ...rest }: PanelProps) {
  const Heading = `h${level}` as ElementType;
  return (
    <section className={cx("panel", flush && "panel--flush", className)} {...rest}>
      {(title || meta) && (
        <header className="panel__head">
          {title && <Heading className="panel__title">{title}</Heading>}
          {meta && <div className="panel__meta">{meta}</div>}
        </header>
      )}
      <div className="panel__body">{children}</div>
    </section>
  );
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md" | "lg";
  icon?: IconName;
  iconRight?: IconName;
  loading?: boolean;
  /** Mono status text shown while loading, e.g. "BUILDING WORLD STATE 0". */
  loadingLabel?: string;
  block?: boolean;
}

export function Button({ variant = "secondary", size = "md", icon, iconRight, loading = false, loadingLabel, block = false, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cx("btn", `btn--${variant}`, `btn--${size}`, block && "btn--block", loading && "is-loading", className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {icon && <Icon name={icon} />}
      <span className="btn__label">{loading && loadingLabel ? <span className="mono btn__status">{loadingLabel}</span> : children}</span>
      {iconRight && !loading && <Icon name={iconRight} />}
    </button>
  );
}

/** Deliberate loading state: a mono status line over placeholder rows. */
export function Skeleton({ label, rows = 3, className }: { label: string; rows?: number; className?: string }) {
  return (
    <div className={cx("skeleton", className)} role="status" aria-live="polite">
      <span className="mono skeleton__label">{label}</span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="skeleton__row" style={{ width: `${88 - ((i * 17) % 40)}%` }} aria-hidden="true" />
      ))}
    </div>
  );
}

/** Inline message: warning (amber), error (red) or neutral info. Names the problem and the way out. */
export function Notice({ tone = "info", title, children, action }: { tone?: "info" | "warning" | "error"; title?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className={cx("notice", `notice--${tone}`)} role={tone === "error" ? "alert" : "status"}>
      <Icon name={tone === "info" ? "info" : "alert"} className="notice__icon" />
      <div className="notice__text">
        {title && <strong>{title}</strong>}
        {children && <span>{children}</span>}
      </div>
      {action && <div className="notice__action">{action}</div>}
    </div>
  );
}

export { cx };
