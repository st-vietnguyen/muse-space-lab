import type { Snapshot } from "@musespace/contracts";
import { type MouseEvent, useId, useRef } from "react";
import { useTranslation } from "react-i18next";

import { ViewMode } from "../enums/index.js";
import { useModalDialog } from "../ui/useModalDialog.js";

type ExhibitionIntroProps = {
  exhibition: Snapshot["exhibition"];
  viewMode: ViewMode;
  onClose: () => void;
};

const HINT_KEYS = {
  [ViewMode.Room]: "intro.hintRoom",
  [ViewMode.Grid]: "intro.hintGrid",
} as const satisfies Record<ViewMode, string>;

// Spec 007 FR-020 to FR-022: the intro over the exhibition, a modal dialog named by the exhibition's title, with its
// description when it has one and the hint for the view shown; title and description are marked with the exhibition's
// language. "Enter exhibition", which has the focus as the only control, Escape, and a click on the dialog itself (the
// area around its panel) close it; `onClose` follows. It appears and goes without motion.
export const ExhibitionIntro = ({ exhibition, viewMode, onClose }: ExhibitionIntroProps) => {
  const { t } = useTranslation();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useModalDialog(dialogRef);

  const handleClick = (event: MouseEvent<HTMLDialogElement>) => {
    if (event.target === event.currentTarget) event.currentTarget.close();
  };

  return (
    <dialog
      ref={dialogRef}
      className="exhibition-intro"
      aria-labelledby={titleId}
      onClick={handleClick}
      onClose={onClose}
    >
      <div className="exhibition-intro-panel">
        <h2 id={titleId} lang={exhibition.lang}>
          {exhibition.title}
        </h2>
        {exhibition.description ? (
          <p className="exhibition-intro-description" lang={exhibition.lang}>
            {exhibition.description}
          </p>
        ) : null}
        <p>{t(HINT_KEYS[viewMode])}</p>
        <button type="button" onClick={() => dialogRef.current?.close()}>
          {t("intro.enter")}
        </button>
      </div>
    </dialog>
  );
};
