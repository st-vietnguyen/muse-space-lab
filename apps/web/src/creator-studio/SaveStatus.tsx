import { useTranslation } from "react-i18next";

import { SaveState } from "../enums/index.js";

type SaveStatusProps = {
  saveState: SaveState;
  /** Whether "Try again" is offered after a failure: not while the creator area checks the sign-in, which tries again. */
  canTryAgain: boolean;
  onTryAgain: () => void;
};

// Changes held by a conflict or a missing title are not saved yet; the editor shows no status once the exhibition no
// longer exists.
const SAVE_STATE_KEYS = {
  [SaveState.Saved]: "studio.save.saved",
  [SaveState.Waiting]: "studio.save.notSavedYet",
  [SaveState.Saving]: "studio.save.saving",
  [SaveState.Failed]: "studio.save.notSaved",
  [SaveState.Conflict]: "studio.save.notSavedYet",
  [SaveState.Invalid]: "studio.save.notSavedYet",
  [SaveState.Gone]: "studio.save.notSaved",
} as const satisfies Record<SaveState, string>;

// Spec 010 FR-017: whether the changes are saved, not saved yet, being saved, or not saved because the save failed,
// which "Try again" saves.
export const SaveStatus = ({ saveState, canTryAgain, onTryAgain }: SaveStatusProps) => {
  const { t } = useTranslation();

  return (
    <>
      <p role="status">{t(SAVE_STATE_KEYS[saveState])}</p>
      {saveState === SaveState.Failed && canTryAgain && (
        <button type="button" onClick={onTryAgain}>
          {t("studio.tryAgain")}
        </button>
      )}
    </>
  );
};
