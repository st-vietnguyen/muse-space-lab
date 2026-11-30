---
paths:
  - "**/apps/web/**"
  - "**/tests/web/**"
  - "**/tests/e2e/**"
---

# React conventions

For React code in `apps/web` (`.tsx`, hooks, components) and its tests, on top of `code-conventions.md`. Stack: HLD §11 (React, Tailwind CSS with shadcn/ui, Zustand, TanStack Query, React Three Fiber). Authors follow this file; the Frontend lens of the skill `self-review` checks against it. Only what Prettier, ESLint and TypeScript do not already check.

## Components

- A function component is an arrow function assigned to a PascalCase `const`, with a named export. No `React.FC`, no class components.

  ```tsx
  type ArtworkCardProps = {
    artwork: Artwork;
    isCompact?: boolean;
    onSelect: (artwork: Artwork) => void;
  };

  export const ArtworkCard = ({ artwork, isCompact = false, onSelect }: ArtworkCardProps) => {
    return <article onClick={() => onSelect(artwork)}>{artwork.title}</article>;
  };
  ```

- The props type is named `<Component>Props` and stands right above its component; it is exported only when another file needs it. Props are destructured in the signature, with defaults there. `children` is typed with `PropsWithChildren` or `ReactNode`.
- Order in a file: imports, types, constants, then the component. Inside the component: state and hooks, handlers, effects, the return.
- Small components put together, not one component with mode flags: when a component collects unrelated boolean props, or has two large branches, split it.
- A component is pure: no change to props or state objects, no side effect during render.

## Handlers

- A handler prop starts with `on` (`onClose`). Its implementation is a named `handleXxx` function when it is longer than one line; a one-line inline arrow is fine.

## Hooks

- Rules of Hooks: no hook inside a condition, loop or nested function.
- Effect dependencies are complete and not wider than needed; an effect that subscribes cleans up.
- Derive, do not sync: a value computable from props or state is computed during render, not mirrored into state by an effect.
- `useMemo` / `useCallback` only where a measured or obvious cost needs it, not by default.
- Logic that needs several states or effects moves into a custom hook (`useName`), so the component reads as markup. State that always changes together is one state.

## Rendering

- An early return for a whole-component branch; a ternary for either/or; `&&` only with a boolean: `items.length > 0 && …`, never `items.length && …` (renders `0`).
- List keys are stable ids from the data; an index only for a static list that never reorders.
- A fragment instead of a wrapper element when no DOM node is needed. Boolean props in shorthand (`<Form hasPadding />`); no braces around a string prop.
- No `dangerouslySetInnerHTML` with story or creator content; URLs from creator input are limited to `http(s)` before they go into `href` or `src` (CLAUDE.md §3 rule 2, HLD §12.3).

## State and data

- Server data through TanStack Query, through the Backend API only (CLAUDE.md §3 rule 4); shared client state in Zustand; UI-only state local.
- Presentation components get data and callbacks through props; they do not fetch or decide permissions. A page component coordinates the route and the screen's states.
- Business logic lives in a hook or a pure package, not in a page component's effects.
- The Visitor flow reads only the static snapshot (CLAUDE.md §3 rule 5).
- The Supabase SDK only in the sign-in part (CLAUDE.md §3 rule 3); no secret in `VITE_*` variables, which Vite puts in the bundle (rule 10).

## Types

- No `any`; `unknown` plus narrowing for untrusted shapes (story data goes through `story-schema`).
- A non-null assertion `!` has a comment saying why it is safe.

## 3D scene and timeline

- Time and progress changes do not re-render the whole React scene, and the scene is not rebuilt when the story scene changes (HLD §12.1).
- Timing reads from the master clock, no `setTimeout` chains; `story-runtime` only emits events (CLAUDE.md §3 rules 7–8).
- Three.js objects, textures and listeners created by a component are disposed when it unmounts.

## Tests

- Tests live in `tests/`, with the test tools of HLD §11 only: pure logic in Vitest, what a person sees and does in the browser tests (Playwright). A new test library (for example Testing Library, jsdom) is a new package and goes through a plan and the owner's approval.
- A test asserts what the user sees and does, not internal state. A browser test finds elements by role and accessible name; a `data-testid` only where no role or name fits.
- Edge cases and error states, not only the happy path; no test that passes with no real assertion.
- Logic taken out into a hook or a pure function is tested on its own, not only through the page that uses it.
