# Code conventions

For all TypeScript in `packages/` and `apps/`; in `tests/` the parts on reuse, names and helpers hold, and test data keeps its plain values. What Prettier, ESLint, TypeScript and the boundary check already enforce is not repeated here. `apps/web` and its tests also follow `react.md` and `i18n.md` in this folder.

Authors follow this file in everything they write. A review reports a breach in the lines a change adds or edits as `[should-fix]`, and one in the older lines of a changed file as `[nit]`. Where older code differs, this file wins for new code; older code is brought in line by a task of its own, planned in the `tasks.md` of the feature that next changes the file, with its tests and its review, never as a side effect of another task.

## Before writing

- Read the neighbouring files and do the same thing the same way: names, file layout, error shape, how a result is returned.
- Search before adding a helper, type or enum (`grep` the name and the behaviour). One helper per behaviour, in the package that owns the data; a second copy with a small difference is a parameter, not a new function.

## Named values

- A value that names a kind, status, type or reason is a TypeScript string `enum`: PascalCase name and members, one enum per file, in the `enums/` folder of the package or app that owns it, exported through that folder's `index.ts`.

  ```ts
  // packages/story-schema/src/enums/effect-type.ts
  export enum EffectType {
    CinematicFocus = "cinematic-focus",
    MemoryReveal = "memory-reveal",
  }
  ```

- Never compare with, return or assign such a value as a string literal: `effect.type === EffectType.MemoryReveal`, not `=== "memory-reveal"`. A Zod schema is built from the enum (`z.literal(EffectType.MemoryReveal)`, `z.enum(RevealPlacement)`), so each value is written once.
- Not meant: `typeof` checks, names of JSON fields, a library's own codes, URL protocols. Test data written as JSON would be keeps its strings.

## Branching on a value

- Two or more `if`s in a row, or chained ternaries, on the same value become a lookup object typed `Record<TheEnum, …>`, so a missing case is a compile error.

  ```ts
  const PLAY_PAUSE_KEYS = {
    [ClockStatus.Playing]: "player.pause",
    [ClockStatus.Paused]: "player.play",
  } as const satisfies Record<ClockStatus, string>;
  ```

- When each case needs the narrowed type of a union, use a `switch` that covers every case.

## Names

- PascalCase: types, enums, components. camelCase: variables, functions, Zod schemas. `UPPER_SNAKE_CASE`: module-level constant values (numbers, strings, lookup objects).
- Booleans, and functions that return one, start with `is`, `has`, `should` or `can`.
- Whole words that say what the thing is; no abbreviations, no one-letter names outside a one-line callback.
- Files and folders are kebab-case. Exceptions: a component file is PascalCase (`StoryPlayer.tsx`), a hook file is `useName.ts`.

## Modules and functions

- Named exports only; no `export default`.
- A function with more than three parameters takes one object. Destructure what is used.
- Array methods instead of index loops; template literals instead of `+`; an implicit return for a one-expression function.
- A library that needs setup, or that the HLD keeps in one place, is used through one module of ours: i18next through `apps/web/src/i18n.ts`, GSAP only inside `story-runtime`. React and Zod are imported directly.
- A package returns a code (an enum) for anything a person will read; the app turns it into text (`i18n.md`).
