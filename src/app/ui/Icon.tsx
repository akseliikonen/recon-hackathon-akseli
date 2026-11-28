// One icon set: 16px grid, 1.5px stroke, square caps. No emoji, no glyph stand-ins.
import type { ReactNode } from "react";

export type IconName = "arrow-right" | "arrow-left" | "chevron-down" | "check" | "upload" | "info" | "alert" | "reset" | "loop" | "lock" | "pencil";

const PATHS: Record<IconName, ReactNode> = {
  "arrow-right": <path d="M2.5 8h11M9.5 4l4 4-4 4" />,
  "arrow-left": <path d="M13.5 8h-11M6.5 4l-4 4 4 4" />,
  "chevron-down": <path d="M4 6l4 4 4-4" />,
  check: <path d="M3 8.5l3.2 3L13 4.5" />,
  upload: <path d="M8 10.5v-8M4.5 5.5L8 2l3.5 3.5M2.5 10v3.5h11V10" />,
  info: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 7.25v3.5M8 5v.5" />
    </>
  ),
  alert: (
    <>
      <path d="M8 2.25L14.25 13H1.75L8 2.25z" />
      <path d="M8 6.5v3M8 11v.5" />
    </>
  ),
  reset: <path d="M2.75 8a5.25 5.25 0 109-3.7M2.5 2.5v3h3" transform="matrix(-1 0 0 1 16 0)" />,
  loop: <path d="M12.5 6.5v-2h-8a2 2 0 00-2 2V8M3.5 9.5v2h8a2 2 0 002-2V8M10.5 2.5l2 2-2 2M5.5 13.5l-2-2 2-2" />,
  lock: (
    <>
      <rect x="3.25" y="7.25" width="9.5" height="6.5" rx="1" />
      <path d="M5.25 7.25V5a2.75 2.75 0 015.5 0v2.25" />
    </>
  ),
  pencil: <path d="M2.5 13.5l.6-2.9 7.6-7.6 2.3 2.3-7.6 7.6-2.9.6zM9.5 4.2l2.3 2.3" />,
};

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      strokeLinejoin="miter"
      aria-hidden="true"
      focusable="false"
    >
      {PATHS[name]}
    </svg>
  );
}
