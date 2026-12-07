import { useEffect, useRef } from "react";

/**
 * Integrates a full-screen overlay with the browser / Android hardware back button.
 * Pushes a marker history entry on open, closes on `popstate`, and pops the entry
 * on programmatic close only if it is still the active history entry.
 */
export function useBackButtonClose(isOpen: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.history?.pushState !== "function" ||
      !isOpen
    ) {
      return;
    }

    let isActive = true;
    window.history.pushState({ dishDetail: true }, "");

    const handlePopState = () => {
      if (!isActive) return;
      isActive = false;
      onCloseRef.current();
    };

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      if (isActive) {
        isActive = false;
        const state = window.history.state as { dishDetail?: boolean } | null;
        if (state?.dishDetail === true && typeof window.history.back === "function") {
          window.history.back();
        }
      }
    };
  }, [isOpen]);
}
