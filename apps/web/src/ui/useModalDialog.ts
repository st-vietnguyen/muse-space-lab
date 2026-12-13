import { type RefObject, useEffect } from "react";

/**
 * The width a classic scrollbar takes from the page, 0 with scrollbars that overlay the page. Read from an element of
 * its own that always has one, because the page's own scrollbar is gone while a dialog is open.
 */
const classicScrollbarWidth = (): number => {
  const probe = document.createElement("div");
  probe.style.cssText = "position: absolute; visibility: hidden; overflow: scroll";
  document.body.append(probe);
  const width = probe.offsetWidth - probe.clientWidth;
  probe.remove();
  return width;
};

// Spec 004 FR-024, spec 007 FR-021: opens the dialog of `dialogRef` as a modal dialog once, when the component that
// calls the hook is mounted: the page behind is then not operable and not reachable with Tab. Spec 007 FR-004, FR-009,
// SC-001: the page behind does not scroll while a dialog is open, and does not move either: the place its scrollbar
// would take is kept as padding (`styles.css`), recomputed when the window is resized, since the page can start or
// stop scrolling then, so the page is where it will be once the dialog closes.
export const useModalDialog = (dialogRef: RefObject<HTMLDialogElement | null>): void => {
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const scrollbarWidth = classicScrollbarWidth();
    const keepScrollbarPlace = () => {
      const page = document.documentElement;
      const isPageScrolling = page.scrollHeight > page.clientHeight;
      page.style.setProperty("--page-scrollbar-width", `${isPageScrolling ? scrollbarWidth : 0}px`);
    };
    keepScrollbarPlace();
    if (!dialog.open) dialog.showModal();
    window.addEventListener("resize", keepScrollbarPlace);
    return () => window.removeEventListener("resize", keepScrollbarPlace);
  }, [dialogRef]);
};
