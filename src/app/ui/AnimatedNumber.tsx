// KPI numbers tick to their new value; the delta flashes green/red briefly (PROMPT §12 motion).
import { animate, useReducedMotion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { cx } from "./primitives";

interface Props {
  value: number;
  format: (value: number) => string;
  /** Which direction is good news. "none" = no colour flash. */
  good?: "up" | "down" | "none";
  className?: string;
}

export function AnimatedNumber({ value, format, good = "none", className }: Props) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(value);
  const [flash, setFlash] = useState<"up" | "down" | null>(null);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (start === value) return;
    if (good !== "none") setFlash(value > start ? "up" : "down");
    const clear = window.setTimeout(() => setFlash(null), 700);
    if (reduce) {
      setShown(value);
      return () => window.clearTimeout(clear);
    }
    const controls = animate(start, value, { duration: 0.45, ease: [0.16, 1, 0.3, 1], onUpdate: setShown });
    return () => {
      controls.stop();
      window.clearTimeout(clear);
    };
  }, [value, good, reduce]);

  const tone = flash === null ? null : (flash === "up") === (good === "up") ? "good" : "bad";
  return <span className={cx("mono", "anum", tone && `anum--${tone}`, className)}>{format(shown)}</span>;
}
