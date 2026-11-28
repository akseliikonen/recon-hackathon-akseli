// Large option selector: a radio group (single) or checkbox group (multi) of tiles.
import { useRef, type CSSProperties, type KeyboardEvent } from "react";
import { Icon } from "./Icon";
import { cx } from "./primitives";

export interface SelectorOption {
  id: string;
  label: string;
  description?: string;
  /** Mono facts under the description: what the option does in numbers. Each part stays on one line. */
  meta?: string[];
  disabled?: boolean;
}

interface Props {
  options: SelectorOption[];
  selected: string[];
  onToggle: (id: string) => void;
  multi?: boolean;
  /** id of the element that labels the group. */
  labelledBy: string;
  /** Tiles per row at full width. */
  columns?: number;
  size?: "md" | "sm";
}

export function OptionSelector({ options, selected, onToggle, multi = false, labelledBy, columns, size = "md" }: Props) {
  const groupRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (dir === 0 || !groupRef.current) return;
    const items = Array.from(groupRef.current.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"));
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    items[(at + dir + items.length) % items.length]?.focus();
  };

  return (
    <div
      ref={groupRef}
      className={cx("opts", `opts--${size}`)}
      role={multi ? "group" : "radiogroup"}
      aria-labelledby={labelledBy}
      style={{ "--opt-cols": columns ?? Math.min(options.length, 5) } as CSSProperties}
      onKeyDown={onKeyDown}
    >
      {options.map((o) => {
        const on = selected.includes(o.id);
        return (
          <button
            key={o.id}
            type="button"
            role={multi ? "checkbox" : "radio"}
            aria-checked={on}
            disabled={o.disabled}
            className={cx("opt", on && "is-on")}
            onClick={() => onToggle(o.id)}
          >
            <span className={cx("opt__mark", multi && "opt__mark--multi")} aria-hidden="true">
              {on && <Icon name="check" size={10} />}
            </span>
            <span className="opt__label">{o.label}</span>
            {o.description && <span className="opt__desc">{o.description}</span>}
            {o.meta && o.meta.length > 0 && (
              <span className="opt__meta mono">
                {o.meta.map((part) => (
                  <span key={part}>{part}</span>
                ))}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
