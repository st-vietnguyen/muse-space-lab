/**
 * Where the editor's changes stand (spec 010 FR-016 to FR-019): saved; changed and not saved yet; being saved; not
 * saved because the save failed; refused because another tab saved first; held while the title is missing; or the
 * exhibition no longer exists, which ends the editing.
 */
export enum SaveState {
  Saved = "saved",
  Waiting = "waiting",
  Saving = "saving",
  Failed = "failed",
  Conflict = "conflict",
  Invalid = "invalid",
  Gone = "gone",
}
