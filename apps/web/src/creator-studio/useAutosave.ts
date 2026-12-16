import type { Exhibition } from "@musespace/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { Session } from "../auth/session.js";
import { AutosaveEventKind, SaveState } from "../enums/index.js";
import { type AutosaveEvent, autosaveStateOf, autosaveStepOf } from "./autosave.js";
import type { FieldValues } from "./ExhibitionFields.js";
import { exhibitionSavingOf, latestExhibitionOf } from "./exhibitions-api.js";

/** The editor saves this long after the last change (spec 010 FR-016). */
const SAVE_DELAY_MS = 2000;

/** Whether leaving the page would lose changes (FR-021): none once saved, or once the exhibition no longer exists. */
const HAS_UNSAVED_CHANGES = {
  [SaveState.Saved]: false,
  [SaveState.Waiting]: true,
  [SaveState.Saving]: true,
  [SaveState.Failed]: true,
  [SaveState.Conflict]: true,
  [SaveState.Invalid]: true,
  [SaveState.Gone]: false,
} as const satisfies Record<SaveState, boolean>;

type AutosaveOptions = {
  session: Session;
  exhibition: Exhibition;
  /**
   * Whether the creator area has confirmed the sign-in: not while it renews it or cannot reach the server. A save refused
   * as not signed in is tried again once it has.
   */
  isSignedIn: boolean;
};

// Spec 010 FR-016 to FR-021: the editor's changes, saved 2 seconds after the last one by the steps of `autosaveStepOf`.
// The timer is a debounce restarted by each change, not a timeline (CLAUDE.md §3 rule 8 concerns the story clock). Each
// choice of a conflict reads the exhibition again first: "load latest" shows it, "overwrite" saves the page's fields with
// its revision; a read answered "not found" ends the editing; one that cannot be read keeps the choices, which try it
// again, and says so (FR-020); a refused one is the creator area's to handle. While changes are not saved, the browser
// asks before the page is left.
export const useAutosave = ({ session, exhibition, isSignedIn }: AutosaveOptions) => {
  const client = useQueryClient();
  const { mutateAsync } = useMutation(exhibitionSavingOf(session, exhibition.id));
  const [state, setState] = useState(() => autosaveStateOf(exhibition));
  // The state the next event steps from: an answer or a timer may come before the page has rendered the last step.
  const stateRef = useRef(state);
  const [isLatestUnavailable, setIsLatestUnavailable] = useState(false);
  const hasUnsavedChanges = HAS_UNSAVED_CHANGES[state.saveState];

  const dispatch = (event: AutosaveEvent) => {
    const { state: next, save } = autosaveStepOf(stateRef.current, event);
    stateRef.current = next;
    setState(next);
    if (save !== undefined) {
      void mutateAsync(save).then((result) => dispatch({ kind: AutosaveEventKind.Answer, result }));
    }
  };

  const chooseWithLatest = async (eventOf: (latest: Exhibition) => AutosaveEvent) => {
    const latest = await latestExhibitionOf(client, session, exhibition.id);
    setIsLatestUnavailable("isUnavailable" in latest);
    if ("id" in latest) dispatch(eventOf(latest));
    else if ("fault" in latest) dispatch({ kind: AutosaveEventKind.Answer, result: latest });
  };

  // The language select of a stored exhibition offers no empty choice, so a change always has a language.
  const handleFieldsChange = ({ lang, ...fields }: FieldValues) =>
    dispatch({ kind: AutosaveEventKind.Change, fields: { ...fields, lang: lang ?? state.fields.lang } });

  const handleTryAgain = () => dispatch({ kind: AutosaveEventKind.TryAgain });

  const handleLoadLatest = () =>
    void chooseWithLatest((latest) => ({ kind: AutosaveEventKind.LoadLatest, exhibition: latest }));

  const handleOverwrite = () =>
    void chooseWithLatest((latest) => ({ kind: AutosaveEventKind.Overwrite, revision: latest.revision }));

  const endWaiting = useEffectEvent(() => dispatch({ kind: AutosaveEventKind.TimerEnd }));

  // Once the sign-in is confirmed again, a save refused meanwhile is tried again with the renewed sign-in (FR-016,
  // FR-020); "try again" starts a save only after a failure, so on the first render it does nothing.
  const retryWhenSignedIn = useEffectEvent(handleTryAgain);

  useEffect(() => {
    if (state.saveState !== SaveState.Waiting) return;
    const timer = setTimeout(endWaiting, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [state.saveState, state.fields]);

  useEffect(() => {
    if (isSignedIn) retryWhenSignedIn();
  }, [isSignedIn]);

  useEffect(() => {
    if (!hasUnsavedChanges) return;
    const askBeforeLeaving = (event: BeforeUnloadEvent) => event.preventDefault();
    addEventListener("beforeunload", askBeforeLeaving);
    return () => removeEventListener("beforeunload", askBeforeLeaving);
  }, [hasUnsavedChanges]);

  return { state, isLatestUnavailable, handleFieldsChange, handleTryAgain, handleLoadLatest, handleOverwrite };
};
