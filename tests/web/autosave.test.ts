import { describe, expect, test } from "vitest";

import {
  type AutosaveEvent,
  autosaveStateOf,
  type AutosaveStep,
  autosaveStepOf,
} from "../../apps/web/src/creator-studio/autosave.js";
import { AutosaveEventKind, SaveState } from "../../apps/web/src/enums/index.js";
import {
  ApiRefusal,
  ContentLanguage,
  ExhibitionFault,
  type ExhibitionFields,
  ExhibitionStatus,
  RoomTemplate,
} from "../../packages/contracts/src/index.js";
import { deepFreeze } from "../deep-freeze.js";

// Spec 010 FR-016 to FR-018 (plan, "The website"): the editor's save state, as a pure step from a state and an event to
// the next state and the save it starts, if any. The 2-second timer, the requests and the page are the hook's and the
// editor's (tests/e2e/exhibition-editor.spec.ts). Shape decided by the tests: `autosaveStateOf(exhibition)` is the state
// of an exhibition just loaded; `autosaveStepOf(state, event)` gives `{ state, save }`, where `state` holds the
// `saveState`, the `fields` on the page and the `revision` last received, and `save` is the change to send now
// (`ExhibitionChange`) or undefined. An event is `{ kind: AutosaveEventKind.<Kind>, … }`: `Change` with the `fields`,
// `TimerEnd` (2 seconds after the last change), `Answer` with the save's `result` (as `saveExhibition` gives it),
// `TryAgain`, `LoadLatest` with the latest `exhibition`, `Overwrite` with the latest `revision`. Every state and event
// is frozen before the step: it changes neither.

const EXHIBITION = {
  id: "3b241101-e2bb-4255-8caf-4136c566a962",
  title: "Spring light",
  description: "Paintings of the river at dawn.",
  lang: ContentLanguage.English,
  template: RoomTemplate.Minimal,
  status: ExhibitionStatus.Draft,
  revision: 3,
};
const LOADED_FIELDS = { title: EXHIBITION.title, description: EXHIBITION.description, lang: EXHIBITION.lang };

/** The fields after a first and a second change on the page. */
const FIRST_FIELDS = { ...LOADED_FIELDS, title: "Spring light at noon" };
const SECOND_FIELDS = { ...FIRST_FIELDS, description: "The river at noon.", lang: ContentLanguage.Vietnamese };
/** What another tab saved meanwhile. */
const LATEST = {
  ...EXHIBITION,
  title: "Spring light, by the other tab",
  description: "Changed elsewhere.",
  revision: 5,
};
const LATEST_FIELDS = { title: LATEST.title, description: LATEST.description, lang: LATEST.lang };

const change = (fields: ExhibitionFields): AutosaveEvent => ({ kind: AutosaveEventKind.Change, fields });
const TIMER_END: AutosaveEvent = { kind: AutosaveEventKind.TimerEnd };
const TRY_AGAIN: AutosaveEvent = { kind: AutosaveEventKind.TryAgain };
/** A successful save's answer: the stored exhibition at `revision`, as the server stored it (not as the page shows it). */
const savedAt = (revision: number): AutosaveEvent => ({
  kind: AutosaveEventKind.Answer,
  result: { ...EXHIBITION, title: "As the server stored it", revision },
});
const REVISION_CHANGED: AutosaveEvent = {
  kind: AutosaveEventKind.Answer,
  result: { fault: ExhibitionFault.RevisionChanged },
};
const NOT_FOUND: AutosaveEvent = { kind: AutosaveEventKind.Answer, result: { fault: ExhibitionFault.NotFound } };
const UNAVAILABLE: AutosaveEvent = { kind: AutosaveEventKind.Answer, result: { isUnavailable: true } };
const LOAD_LATEST: AutosaveEvent = { kind: AutosaveEventKind.LoadLatest, exhibition: LATEST };
const overwrite = (revision: number): AutosaveEvent => ({ kind: AutosaveEventKind.Overwrite, revision });

/** The first change saved and refused as a conflict: the state in which the two choices are shown. */
const IN_CONFLICT = [change(FIRST_FIELDS), TIMER_END, REVISION_CHANGED];
/** The first change saved and answered "not found": the exhibition no longer exists. */
const GONE = [change(FIRST_FIELDS), TIMER_END, NOT_FOUND];

/** Every step from the exhibition just loaded through `events`, in order; each state and event frozen first. */
const stepsOf = (events: readonly AutosaveEvent[]) =>
  events.reduce<AutosaveStep[]>(
    (steps, event) => [
      ...steps,
      autosaveStepOf(deepFreeze(steps.at(-1)?.state ?? autosaveStateOf(EXHIBITION)), deepFreeze(event)),
    ],
    [],
  );

/** The step of the last of `events`. */
const lastStepOf = (events: readonly AutosaveEvent[]): AutosaveStep => {
  const step = stepsOf(events).at(-1);
  if (step === undefined) throw new Error("No event to step through");
  return step;
};

/** The saves started along `events`, in order. */
const savesOf = (events: readonly AutosaveEvent[]) => stepsOf(events).flatMap(({ save }) => (save ? [save] : []));

/** Checks the save state, the fields on the page and the revision of `step`, and that it starts no save. */
const expectNoSave = (
  step: AutosaveStep,
  { saveState, fields, revision }: { saveState: SaveState; fields: ExhibitionFields; revision: number },
) => {
  expect(step.state.saveState).toBe(saveState);
  expect(step.state.fields).toStrictEqual(fields);
  expect(step.state.revision).toBe(revision);
  expect(step.save).toBeUndefined();
};

describe("autosaveStateOf", () => {
  test("should start saved, with the exhibition's fields and revision", () => {
    const state = autosaveStateOf(deepFreeze(EXHIBITION));

    expect(state.saveState).toBe(SaveState.Saved);
    expect(state.fields).toStrictEqual(LOADED_FIELDS);
    expect(state.revision).toBe(3);
  });
});

describe("autosaveStepOf, saving a change", () => {
  test("should wait after a change, with the changed fields, and start no save", () => {
    expectNoSave(lastStepOf([change(FIRST_FIELDS)]), {
      saveState: SaveState.Waiting,
      fields: FIRST_FIELDS,
      revision: 3,
    });
  });

  test("should start a save of the fields with the last revision when the timer ends", () => {
    const step = lastStepOf([change(FIRST_FIELDS), TIMER_END]);

    expect(step.state.saveState).toBe(SaveState.Saving);
    expect(step.save).toStrictEqual({ ...FIRST_FIELDS, revision: 3 });
  });

  test("should start one save, of the last fields, after several changes before the timer ends", () => {
    expect(savesOf([change(FIRST_FIELDS), change(SECOND_FIELDS), TIMER_END])).toStrictEqual([
      { ...SECOND_FIELDS, revision: 3 },
    ]);
  });

  test("should start no save when the timer ends with nothing changed", () => {
    expectNoSave(lastStepOf([TIMER_END]), { saveState: SaveState.Saved, fields: LOADED_FIELDS, revision: 3 });
  });

  test("should be saved with the answer's revision and keep the fields on the page, not the answer's", () => {
    expectNoSave(lastStepOf([change(FIRST_FIELDS), TIMER_END, savedAt(4)]), {
      saveState: SaveState.Saved,
      fields: FIRST_FIELDS,
      revision: 4,
    });
  });
});

describe("autosaveStepOf, a change while a save is on its way", () => {
  const CHANGED_WHILE_SAVING = [change(FIRST_FIELDS), TIMER_END, change(SECOND_FIELDS)];

  test("should keep saving with the new fields and start no second save", () => {
    expectNoSave(lastStepOf(CHANGED_WHILE_SAVING), {
      saveState: SaveState.Saving,
      fields: SECOND_FIELDS,
      revision: 3,
    });
  });

  test("should start no save when the change's timer ends before the answer", () => {
    expectNoSave(lastStepOf([...CHANGED_WHILE_SAVING, TIMER_END]), {
      saveState: SaveState.Saving,
      fields: SECOND_FIELDS,
      revision: 3,
    });
  });

  test("should wait with the answer's revision and keep the new fields after the answer", () => {
    expectNoSave(lastStepOf([...CHANGED_WHILE_SAVING, TIMER_END, savedAt(4)]), {
      saveState: SaveState.Waiting,
      fields: SECOND_FIELDS,
      revision: 4,
    });
  });

  test("should save the new fields with the answer's revision when the timer ends after the answer", () => {
    expect(savesOf([...CHANGED_WHILE_SAVING, TIMER_END, savedAt(4), TIMER_END])).toStrictEqual([
      { ...FIRST_FIELDS, revision: 3 },
      { ...SECOND_FIELDS, revision: 4 },
    ]);
  });
});

describe("autosaveStepOf, a conflict", () => {
  test("should be in conflict when the save is refused as revision changed, keeping the fields and revision", () => {
    expectNoSave(lastStepOf(IN_CONFLICT), { saveState: SaveState.Conflict, fields: FIRST_FIELDS, revision: 3 });
  });

  test.each([
    ["the timer's end", [TIMER_END]],
    ["try again", [TRY_AGAIN]],
    ["a change and its timer's end", [change(SECOND_FIELDS), TIMER_END]],
  ])("should stay in conflict and start no save on %s", (_name, events) => {
    const steps = stepsOf([...IN_CONFLICT, ...events]).slice(IN_CONFLICT.length);

    expect(steps.map(({ state }) => state.saveState)).toStrictEqual(events.map(() => SaveState.Conflict));
    expect(steps.map(({ save }) => save)).toStrictEqual(events.map(() => undefined));
  });

  test("should be saved with the latest fields and revision on load latest, starting no save", () => {
    expectNoSave(lastStepOf([...IN_CONFLICT, LOAD_LATEST]), {
      saveState: SaveState.Saved,
      fields: LATEST_FIELDS,
      revision: 5,
    });
  });

  test("should start a save of the fields on the page with the latest revision on overwrite", () => {
    const step = lastStepOf([...IN_CONFLICT, overwrite(5)]);

    expect(step.state.saveState).toBe(SaveState.Saving);
    expect(step.state.fields).toStrictEqual(FIRST_FIELDS);
    expect(step.save).toStrictEqual({ ...FIRST_FIELDS, revision: 5 });
  });

  test("should be in conflict again, starting no save, when the overwrite is refused as revision changed", () => {
    const events = [...IN_CONFLICT, overwrite(5), REVISION_CHANGED, TIMER_END];

    expectNoSave(lastStepOf(events), { saveState: SaveState.Conflict, fields: FIRST_FIELDS, revision: 5 });
    expect(savesOf(events)).toStrictEqual([
      { ...FIRST_FIELDS, revision: 3 },
      { ...FIRST_FIELDS, revision: 5 },
    ]);
  });

  test("should save with the newer revision on a second overwrite, and be saved after its answer", () => {
    const events = [...IN_CONFLICT, overwrite(5), REVISION_CHANGED, overwrite(6), savedAt(7)];

    expect(savesOf(events).at(-1)).toStrictEqual({ ...FIRST_FIELDS, revision: 6 });
    expectNoSave(lastStepOf(events), { saveState: SaveState.Saved, fields: FIRST_FIELDS, revision: 7 });
  });

  // Both choices stay on the page while a choice reads the latest version, so the second one's read may come back
  // after the first one's save has started.
  test.each([
    ["load latest", LOAD_LATEST],
    ["a second overwrite", overwrite(6)],
  ])("should keep saving the overwrite, starting no save, on %s after the overwrite started", (_name, event) => {
    expectNoSave(lastStepOf([...IN_CONFLICT, overwrite(5), event]), {
      saveState: SaveState.Saving,
      fields: FIRST_FIELDS,
      revision: 5,
    });
  });

  test("should be saved with the fields on the page when the overwrite is answered after a late load latest", () => {
    expectNoSave(lastStepOf([...IN_CONFLICT, overwrite(5), LOAD_LATEST, savedAt(6)]), {
      saveState: SaveState.Saved,
      fields: FIRST_FIELDS,
      revision: 6,
    });
  });
});

describe("autosaveStepOf, a failed save", () => {
  test.each([
    ["the server is unavailable", UNAVAILABLE],
    ["the server refuses the fields", { kind: AutosaveEventKind.Answer, result: { fault: ExhibitionFault.Invalid } }],
    [
      "the sign-in is refused as not signed in",
      { kind: AutosaveEventKind.Answer, result: { refusal: ApiRefusal.NotSignedIn } },
    ],
    [
      "the sign-in is refused as not invited",
      { kind: AutosaveEventKind.Answer, result: { refusal: ApiRefusal.NotInvited } },
    ],
  ] satisfies Array<[string, AutosaveEvent]>)(
    "should be failed, keeping the fields and revision, when %s",
    (_name, answer) => {
      expectNoSave(lastStepOf([change(FIRST_FIELDS), TIMER_END, answer]), {
        saveState: SaveState.Failed,
        fields: FIRST_FIELDS,
        revision: 3,
      });
    },
  );

  test("should start a save of the fields with the last revision on try again", () => {
    const step = lastStepOf([change(FIRST_FIELDS), TIMER_END, UNAVAILABLE, TRY_AGAIN]);

    expect(step.state.saveState).toBe(SaveState.Saving);
    expect(step.save).toStrictEqual({ ...FIRST_FIELDS, revision: 3 });
  });

  test("should save the fields changed while the failed save was on its way on try again", () => {
    const step = lastStepOf([change(FIRST_FIELDS), TIMER_END, change(SECOND_FIELDS), UNAVAILABLE, TRY_AGAIN]);

    expect(step.save).toStrictEqual({ ...SECOND_FIELDS, revision: 3 });
  });

  test("should wait after a change that follows the failure, and save on the timer's end", () => {
    const events = [change(FIRST_FIELDS), TIMER_END, UNAVAILABLE, change(SECOND_FIELDS)];

    expectNoSave(lastStepOf(events), { saveState: SaveState.Waiting, fields: SECOND_FIELDS, revision: 3 });
    expect(lastStepOf([...events, TIMER_END]).save).toStrictEqual({ ...SECOND_FIELDS, revision: 3 });
  });
});

describe("autosaveStepOf, a title missing", () => {
  test.each(["", "   "])("should be invalid for the title %j and start no save when the timer ends", (title) => {
    const missing = { ...FIRST_FIELDS, title };
    const events = [change(missing), TIMER_END];

    expect(stepsOf(events).map(({ state }) => state.saveState)).toStrictEqual([SaveState.Invalid, SaveState.Invalid]);
    expect(lastStepOf(events).state.fields).toStrictEqual(missing);
    expect(savesOf(events)).toStrictEqual([]);
  });

  test("should wait again once a title is given, and save it on the timer's end", () => {
    const events = [change({ ...FIRST_FIELDS, title: "" }), change(SECOND_FIELDS), TIMER_END];

    expect(stepsOf(events).map(({ state }) => state.saveState)).toStrictEqual([
      SaveState.Invalid,
      SaveState.Waiting,
      SaveState.Saving,
    ]);
    expect(savesOf(events)).toStrictEqual([{ ...SECOND_FIELDS, revision: 3 }]);
  });

  test("should stay invalid with the answer's revision when the title is emptied while a save is on its way", () => {
    const emptied = { ...FIRST_FIELDS, title: "" };
    const events = [change(FIRST_FIELDS), TIMER_END, change(emptied), savedAt(4)];

    expectNoSave(lastStepOf(events), { saveState: SaveState.Invalid, fields: emptied, revision: 4 });
    expect(savesOf([...events, change(SECOND_FIELDS), TIMER_END]).at(-1)).toStrictEqual({
      ...SECOND_FIELDS,
      revision: 4,
    });
  });

  test.each([
    ["try again after a failed save", "", [UNAVAILABLE, TRY_AGAIN]],
    ["overwrite after a conflict", "  ", [REVISION_CHANGED, overwrite(5)]],
  ])(
    "should start no save on %s while the title is missing, keeping the fields",
    (_name, title, eventsAfterEmptying) => {
      const missing = { ...FIRST_FIELDS, title };
      const events = [change(FIRST_FIELDS), TIMER_END, change(missing), ...eventsAfterEmptying];

      expect(lastStepOf(events).save).toBeUndefined();
      expect(lastStepOf(events).state.fields).toStrictEqual(missing);
      expect(savesOf(events)).toStrictEqual([{ ...FIRST_FIELDS, revision: 3 }]);
    },
  );
});

describe("autosaveStepOf, an exhibition that no longer exists", () => {
  test("should be gone when a save is answered not found, keeping the fields", () => {
    expectNoSave(lastStepOf(GONE), { saveState: SaveState.Gone, fields: FIRST_FIELDS, revision: 3 });
  });

  test.each([
    ["a change and its timer's end", [change(SECOND_FIELDS), TIMER_END]],
    ["try again", [TRY_AGAIN]],
    ["load latest", [LOAD_LATEST]],
    ["overwrite", [overwrite(5)]],
    ["a late successful answer", [savedAt(4)]],
  ])("should stay gone and start no save on %s", (_name, events) => {
    const steps = stepsOf([...GONE, ...events]).slice(GONE.length);

    expect(steps.map(({ state }) => state.saveState)).toStrictEqual(events.map(() => SaveState.Gone));
    expect(steps.map(({ save }) => save)).toStrictEqual(events.map(() => undefined));
  });
});
