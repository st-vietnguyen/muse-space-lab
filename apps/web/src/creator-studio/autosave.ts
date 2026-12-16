import { type Exhibition, type ExhibitionChange, ExhibitionFault, type ExhibitionFields } from "@musespace/contracts";

import { AutosaveEventKind, SaveState } from "../enums/index.js";
import type { ExhibitionResult } from "./exhibitions-api.js";

/** What happens to the editor's changes; `TimerEnd` comes 2 seconds after the last change (spec 010 FR-016). */
export type AutosaveEvent =
  | { kind: AutosaveEventKind.Change; fields: ExhibitionFields }
  | { kind: AutosaveEventKind.TimerEnd }
  | { kind: AutosaveEventKind.Answer; result: ExhibitionResult<Exhibition> }
  | { kind: AutosaveEventKind.TryAgain }
  | { kind: AutosaveEventKind.LoadLatest; exhibition: Exhibition }
  | { kind: AutosaveEventKind.Overwrite; revision: number };

/** The editor's changes: the fields on the page, the revision last received, and where they stand. */
export type AutosaveState = {
  saveState: SaveState;
  fields: ExhibitionFields;
  revision: number;
  /** Whether a save is on its way: its answer has not come yet. */
  isSaveOnItsWay: boolean;
  /** Whether the fields changed after the save on its way was sent. */
  hasChangedSinceSent: boolean;
};

/** The next state, and the change to save now, if any. */
export type AutosaveStep = { state: AutosaveState; save: ExhibitionChange | undefined };

/** What a save refused with each fault leads to (FR-017 to FR-019). */
const FAULT_SAVE_STATES = {
  [ExhibitionFault.NotFound]: SaveState.Gone,
  [ExhibitionFault.RevisionChanged]: SaveState.Conflict,
  [ExhibitionFault.Published]: SaveState.Failed,
  [ExhibitionFault.Invalid]: SaveState.Failed,
} as const satisfies Record<ExhibitionFault, SaveState>;

/** Whether the title is empty or only spaces, which holds the save (FR-017). */
export const isTitleMissing = ({ title }: ExhibitionFields) => title.trim() === "";

const stepTo = (state: AutosaveState): AutosaveStep => ({ state, save: undefined });

/** Sends the fields on the page with `revision`. */
const saveWith = (state: AutosaveState, revision: number): AutosaveStep => ({
  state: { ...state, saveState: SaveState.Saving, revision, isSaveOnItsWay: true, hasChangedSinceSent: false },
  save: { ...state.fields, revision },
});

/** The changes of an exhibition just loaded: its fields and revision, saved. */
export const autosaveStateOf = ({ title, description, lang, revision }: Exhibition): AutosaveState => ({
  saveState: SaveState.Saved,
  fields: { title, description, lang },
  revision,
  isSaveOnItsWay: false,
  hasChangedSinceSent: false,
});

/**
 * A change: kept on the page, and saved once the timer ends; while a save is on its way, it waits for its answer. A
 * title missing holds the save (FR-017). The fields are disabled in a conflict, which nothing but a choice ends (FR-018).
 */
const changedStateOf = (state: AutosaveState, fields: ExhibitionFields): AutosaveState => {
  if (state.saveState === SaveState.Conflict) return state;
  const changed = { ...state, fields, hasChangedSinceSent: state.isSaveOnItsWay };
  if (isTitleMissing(fields)) return { ...changed, saveState: SaveState.Invalid };
  return { ...changed, saveState: state.isSaveOnItsWay ? SaveState.Saving : SaveState.Waiting };
};

/**
 * A save's answer: its revision is the one the next save carries; it never replaces the fields on the page, and what
 * was changed after it was sent waits to be saved (FR-016). A refusal or a failure leaves the fields unsaved; a title
 * missing still holds the save; an exhibition that no longer exists ends the editing (FR-017 to FR-019).
 */
const answeredStateOf = (state: AutosaveState, result: ExhibitionResult<Exhibition>): AutosaveState => {
  const answered = { ...state, isSaveOnItsWay: false, hasChangedSinceSent: false };
  const isHeld = isTitleMissing(state.fields);
  if ("id" in result) {
    const saveState = state.hasChangedSinceSent ? SaveState.Waiting : SaveState.Saved;
    return { ...answered, revision: result.revision, saveState: isHeld ? SaveState.Invalid : saveState };
  }
  const saveState = "fault" in result ? FAULT_SAVE_STATES[result.fault] : SaveState.Failed;
  return { ...answered, saveState: isHeld && saveState !== SaveState.Gone ? SaveState.Invalid : saveState };
};

/**
 * Spec 010 FR-016 to FR-018: what `event` does to the editor's changes `state`, and the save it starts, if any. A choice
 * of a conflict counts only in the conflict: the other choice's read may come back after the first one was applied.
 */
export const autosaveStepOf = (state: AutosaveState, event: AutosaveEvent): AutosaveStep => {
  if (state.saveState === SaveState.Gone) return stepTo(state);
  switch (event.kind) {
    case AutosaveEventKind.Change:
      return stepTo(changedStateOf(state, event.fields));
    case AutosaveEventKind.TimerEnd:
      return state.saveState === SaveState.Waiting ? saveWith(state, state.revision) : stepTo(state);
    case AutosaveEventKind.Answer:
      return stepTo(answeredStateOf(state, event.result));
    case AutosaveEventKind.TryAgain:
      return state.saveState === SaveState.Failed ? saveWith(state, state.revision) : stepTo(state);
    case AutosaveEventKind.LoadLatest:
      return stepTo(state.saveState === SaveState.Conflict ? autosaveStateOf(event.exhibition) : state);
    case AutosaveEventKind.Overwrite:
      return state.saveState === SaveState.Conflict ? saveWith(state, event.revision) : stepTo(state);
  }
};
