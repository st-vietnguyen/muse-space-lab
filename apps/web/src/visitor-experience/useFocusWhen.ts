import { type RefObject, useEffect } from "react";

// Spec 007 FR-013, FR-021: the element of `ref` (a view's region, the intro's "Enter exhibition") takes the keyboard
// focus when `shouldTakeFocus` becomes true, or when it is shown with it true.
export const useFocusWhen = (ref: RefObject<HTMLElement | null>, shouldTakeFocus: boolean): void => {
  useEffect(() => {
    if (shouldTakeFocus) ref.current?.focus();
  }, [ref, shouldTakeFocus]);
};
