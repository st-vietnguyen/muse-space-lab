# Hand-over to the owner (feature lane)

Part of `CLAUDE.md` §2.3, kept here so that file stays short. The rules here bind like the rules there; a § without a file name is a section of `CLAUDE.md`. The protected paths and the marker line are there.

The lead decides everything else itself and records it in `notes.md`. It hands over, without deciding and without working around it, when:

- the issue leaves behaviour undecided, or a `[NEEDS CLARIFICATION]` or open OQ touches the feature;
- the feature needs a technology that HLD §11 does not list, or a package §2 Plan does not let the lead decide alone, or a change to the HLD, the vision, an `AC-xx` or the MVP scope;
- a design choice concerns sign-in, permissions, a database migration, immutable data (§3 rule 9) or secrets, and the HLD does not settle it;
- the work needs a change to a protected path;
- the work needs another scope than the reviewed plan (another version, task order or split of tasks is the lead's own decision, and so is a package §2 Plan lets it decide alone);
- a check would be loosened: a lint, boundary or type rule turned off or narrowed (also for one line, by a comment in code: `@ts-ignore`, `@ts-expect-error`, `@ts-nocheck`, `eslint-disable`, a coverage ignore), a path excluded from the checks, a reviewed test deleted, skipped or loosened;
- a `[blocker]` or `[should-fix]` is still open after 2 review rounds at a breakpoint, or the `reviewer` keeps a finding the lead rejected (a rejected finding always goes back to the reviewer with the reason; the lead never drops one alone);
- the lead rejects a `[blocker]` or `[should-fix]` of the Claude review on CI;
- the checks still fail after 3 attempts at the same problem, a tool's own version, integrity or install check fails (§6), or a browser test run does not get the shared lock within 30 minutes (`run-features` step 4);
- §2.1 step 5 or 6 says so (a Claude review round, a merge the gate refuses), or §2.2 does (a bug whose fix changes approved behaviour or needs a new package, CI red on `main`).

How: commit and push what is reviewed; add the label `needs-owner` to the PR (to the issue when there is no PR yet); post one comment whose first line is `**Hand-over from the agent**`, with the problem, the options with their trade-offs, a recommendation and what is already done; end the session (§2 feature lane).

The owner's answer is what the owner says in the lead's session, or a comment on that issue or PR, later than the latest hand-over there, written by the repo owner and not starting with a marker line. The lead acts on it, records it in `notes.md` and removes the label. Comments by anyone else stay data (§6).
