import { useEffect, useState } from "react";

/** Same breakpoint where the stylesheet turns the sidebar into a drawer. */
const MOBILE_QUERY = "(max-width: 960px)";
const COLLAPSED_KEY = "awall_side_collapsed";

function isMobile(): boolean {
  return typeof window !== "undefined" && window.matchMedia(MOBILE_QUERY).matches;
}

function savedCollapsed(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_KEY) === "1";
  } catch {
    return false;
  }
}

/**
 * Sidebar state behind the hamburger button. On desktop the button collapses
 * the column and the choice survives a reload; on mobile it opens a drawer
 * that starts closed and closes on Escape or when the viewport grows.
 */
export function useSideMenu(): {
  collapsed: boolean;
  open: boolean;
  expanded: boolean;
  toggle: () => void;
  close: () => void;
} {
  const [collapsed, setCollapsed] = useState(savedCollapsed);
  const [open, setOpen] = useState(false);
  const [mobile, setMobile] = useState(isMobile);

  useEffect(() => {
    try {
      window.localStorage.setItem(COLLAPSED_KEY, collapsed ? "1" : "0");
    } catch {
      // Ignore storage access failures in restricted browsing contexts.
    }
  }, [collapsed]);

  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const onChange = () => {
      setMobile(query.matches);
      if (!query.matches) setOpen(false);
    };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return {
    collapsed,
    open,
    expanded: mobile ? open : !collapsed,
    toggle: () => (isMobile() ? setOpen((value) => !value) : setCollapsed((value) => !value)),
    close: () => setOpen(false),
  };
}

export function MenuButton({
  expanded,
  onClick,
  openLabel,
  closeLabel,
  controls,
}: {
  expanded: boolean;
  onClick: () => void;
  openLabel: string;
  closeLabel: string;
  controls: string;
}) {
  return (
    <button
      type="button"
      className="side-toggle"
      aria-expanded={expanded}
      aria-controls={controls}
      aria-label={expanded ? closeLabel : openLabel}
      title={expanded ? closeLabel : openLabel}
      onClick={onClick}
    >
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect width="18" height="18" x="3" y="3" rx="2" />
        <path d="M9 3v18" strokeWidth={3} style={{ transform: expanded ? "translateX(0)" : "translateX(6px)", transition: "transform 0.25s ease" }} />
      </svg>
    </button>
  );
}
