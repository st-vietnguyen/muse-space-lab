# Spec 005 — `player-audio`

**Issue:** #18 · **Phase:** B · **Status:** Reviewed (2026-12-01)

## Context

The player of feature 004 shows a story; the clock of feature 003b can follow a narration, but only a simulated one. This feature lets Visitors hear the narration, kept on the story clock, and adds what makes the story usable without sound or motion: volume and mute, the transcript, and Reduced Motion in the player. It also answers the open risk of ADR-010: a timing check is run in every supported desktop browser, and its result decides whether the timing approach stays (go/no-go). Feature 007 adds Reduced Motion to the 3D gallery, 012 lets Creators upload narration, 014 reuses this player as the editor's preview, and 017 seeds the real reference media.

**Sources:** ROADMAP 005 · vision §3.2 (step 4), §3.3, §4 (MVP-0) · HLD §6.5 (ADR-010), §6.7 (Reduced Motion), §8.2, §10 (`story-runtime`: audio, cleanup), §11, §12.1 (supported browsers), §12.2, §12.4, §13.1, §13.3 (workflows 8, 9, 11) · AC-06 (narration), AC-07, AC-08, AC-11, AC-13, AC-14 · OQ-10, OQ-22, OQ-23 (all decided) · CLAUDE.md §3 rules 1, 2, 5, 7, 8 · spec 003b (the clock follows the narration) · spec 004 (the player).

**Terms.** The **story time** is the time the clock of features 003 and 003b reports. A story's narration has a start `S` (`startAtMs`) and a length `D` (`durationMs`); the **span** is the story time from `S` up to, not including, `S + D`; the **lead-in** is the story time before `S`. The **narration position** is how far into its sound file the narration is, from 0 to `D`. **In step** means: story time and `S` + narration position differ by no more than 100 ms. The **view**, the **stage** and the **frame** are those of spec 004.

## User scenarios

### US1 — Hear the story (P1)

As a Visitor, I hear narration in step with the images, so that sound and picture tell one story.

**Independent test:** open the narrated sample (FR-028), start the story and listen to the end; then pause, seek and close while the narration plays.

**Acceptance scenarios:**

1. **Given** a story with narration, **When** it plays, **Then** nothing is heard in the lead-in, the narration starts from its beginning when the story time reaches `S`, and narration and images stay in step.
2. **Given** the narration is playing, **When** I pause and later resume, **Then** sound and images stop together and the narration continues from where it stopped, within 50 ms.
3. **Given** a story with narration, **When** I seek (progress bar, keys, skip or replay) to a time inside the span, **Then** the narration continues from the matching position and narration and images are in step; **When** I seek to a time outside the span, **Then** nothing is heard.
4. **Given** the narration runs out of loaded sound on a slow connection, **When** it waits, **Then** the images, the caption and the progress bar wait with it, the player says that it is loading, and all continue together when the sound does.
5. **Given** the narration is playing, **When** I close the story, **Then** all sound stops within 200 ms and nothing of the story keeps running.
6. **Given** a story without narration, **When** it plays, **Then** it plays with captions only, exactly as before this feature, and the player shows no sound control.

### US2 — Decide whether the timing approach holds (P1)

As the owner, I know the timing works in every supported browser, so that later features are not built on a broken base.

**Independent test:** open the timing check in a browser and let it run; it ends with a table of measured values, each with its limit and "pass" or "fail".

**Acceptance scenarios:**

1. **Given** the timing check is opened in a browser, **When** it is started, **Then** it plays the narrated sample's narration on the same clock and narration control the player uses, pauses and resumes, seeks, closes, measures each against its limit and shows the results with the browser's name and version, ready to copy.
2. **Given** the connection is slowed while the timing check waits for it, **When** the narration runs out of loaded sound, **Then** the check measures how far the story time moved while the narration waited.
3. **Given** the results of the latest Chrome, Edge, Firefox and Safari on macOS, **When** every limit is met in every browser, **Then** the results are recorded with the feature and the timing approach stays; **When** any browser misses a limit, **Then** work on this feature stops and the owner decides how the timing design changes.

### US3 — Change the volume (P2)

As a Visitor, I set the volume or mute the narration, so that I listen at the level I want, or not at all.

**Independent test:** with the story open, change the volume and mute with the mouse, then with the keyboard alone.

**Acceptance scenarios:**

1. **Given** a story with narration is open, **When** I move the volume control, **Then** the narration is heard at that level at once, whether the story plays or is paused.
2. **Given** a story with narration is open, **When** I mute, **Then** nothing is heard while picture, captions, progress and the narration's position go on unchanged; **When** I unmute, **Then** the narration is heard again at the level set before.
3. **Given** only a keyboard, **When** I open a story with narration, **Then** I can reach and use mute and the volume control.

### US4 — Read instead of listening (P2)

As a Visitor who cannot or does not want to listen, I read the transcript, so that I never need sound to understand the story.

**Independent test:** with the story open, open the transcript with the mouse and with the keyboard, read it, close it.

**Acceptance scenarios:**

1. **Given** a story with a transcript is open, **When** I use the transcript control, **Then** the whole transcript is shown as text next to the picture while the story goes on; **When** I use the control again, **Then** the transcript is hidden.
2. **Given** a screen reader, **When** the transcript is open, **Then** it is announced as a named part of the player and its text can be read.
3. **Given** the sound is muted or the transcript is open, **Then** the captions are the same, at the same times.

### US5 — Watch without motion (P2)

As a Visitor who is sensitive to motion, I watch without pan or zoom, so that the story is comfortable to watch.

**Independent test:** set Reduced Motion in the system, or choose it in the player, and watch a sample story: the picture never moves, it changes by a fade at each scene change.

**Acceptance scenarios:**

1. **Given** Reduced Motion is set in my system, **When** I open a story, **Then** Reduced Motion is on in the player without any action of mine.
2. **Given** a story is open, **When** I choose Reduced Motion in the player, **Then** it is on from the next frame, and **When** I choose it again, **Then** it is off; the story time does not change.
3. **Given** Reduced Motion is on, **When** a scene plays, **Then** the picture stands still on the view the scene's effect ends on, and **When** the next scene starts, **Then** the picture fades from one still view to the next at the scene's start time; narration, captions, progress and every control are unchanged.

### US6 — Keep it working (P3)

As the owner, I see on every push that narration, transcript and Reduced Motion still work.

**Independent test:** the browser tests run in CI on a push and include the scenario below.

**Acceptance scenarios:**

1. **Given** a push, **When** the browser tests run, **Then** one scenario opens the narrated sample, starts the story, sees the narration start and stay in step, pauses, seeks, mutes, opens the transcript, turns Reduced Motion on, closes and sees that the sound has stopped, and fails if any of these stops working or if the page sends a request that is not a read of a static file.

## Edge cases

- **Narration from the story's start** (`S` = 0): the narration starts with the story.
- **Narration that ends with the story** (`S + D` = the story's length): the story ends when the narration does (003b FR-009).
- **Sound file shorter than `D`:** the narration ends early; the story plays on in silence and the narration is not started again. **Longer than `D`:** the narration is stopped when the story time leaves the span.
- **Seek while paused:** the narration moves to the matching position and stays silent; resume plays from there.
- **Seek out of the span and back:** nothing is heard outside; back inside, the narration continues from the matching position. This holds also when the narration had already reached the end of its sound file: after a seek back into the lead-in it starts again from position 0 when the story time reaches `S` (FR-002), as after "Replay".
- **Seek or pause while the narration waits for data:** allowed; after a pause nothing continues until resume.
- **The end of the story:** all sound has stopped; "Replay" plays from time 0 and the narration starts again at `S`.
- **The browser refuses to start sound** (no user action it accepts): the story pauses at that story time and the play control offers "Play"; using it starts sound and picture together.
- **The narration file cannot be loaded,** before the story starts or while it plays: all sound stops and the player shows "This story cannot be played" with the close control, as for a failed image (004).
- **The connection drops in the middle of the narration file** (no answer and no error from the server): the browser keeps asking for the rest and reports no failure. The story then waits as in FR-007 ("Loading…", with pause and close usable) for as long as the browser keeps trying, and shows "This story cannot be played" when the browser reports the failure. A time limit for that wait is not part of this feature (the owner's decision of 2026-12-01, `notes.md`).
- **The narration's position stands still, or falls behind, without the browser saying that it waits** (seen in Safari after a start, a resume and a seek: the position stands for 70 to 85 ms at a time, or runs so slowly that it falls up to 175 ms behind before the browser's next report): the story time stays within 50 ms of the narration (FR-032); picture, caption and progress bar may step back by up to that much. No "Loading…" is shown, because the browser reports no wait.
- **Slow narration file:** the player shows "Loading story…" until the images have loaded and the narration can start playing; closing while loading works.
- **Close while the narration is loading or waiting for data:** the load is given up; nothing is heard later.
- **Browser tab in the background** (the browser draws no frames there): a narration that is playing plays on and the story time follows it; on return the picture shows the current story time. A narration that should have started or stopped meanwhile (the story time passed `S` or left the span while the tab was in the background) does so at the first frame after the return, at the position that matches the story time then.
- **Volume at 0** is silent without being muted; unmute at volume 0 stays silent.
- **A story with a transcript and no narration:** the transcript control is shown, the sound controls are not. **A story without a transcript:** no transcript control.
- **A long transcript** scrolls inside its own area with the mouse and the keyboard; captions and controls stay visible and usable.
- **Transcript text that looks like markup** is shown literally.
- **Reduced Motion is switched during a scene, while paused, or the system setting changes while the player is open:** the picture changes to the other mode at the next frame; a choice made in the player is kept when the system setting changes afterwards.
- **Reduced Motion and a seek:** the picture after a seek is the one playback shows at that time (004 FR-016 holds in both modes).
- **Reduced Motion in the first scene:** the scene's still view is shown from time 0, with no fade.
- **Reduced Motion, two Memory Reveal scenes in a row:** during the fade the earlier scene's archival image is still shown underneath while the new one fades in over it; after the fade only the new one is shown.
- **Reduced Motion in a Memory Reveal scene:** the view is the one the scene before ended on, and the archival image is fully shown for the whole scene; its stage (`beside`) has its full-visibility size for the whole scene, so nothing slides.
- **Reduced Motion and a scene shorter than 2 000 ms:** the fade takes half the scene.
- **Window resized in Reduced Motion:** the still picture follows the new window shape (004 FR-014).

## Functional requirements

### Narration on the clock

- **FR-001** For a story with narration the player MUST play the narration's sound file, found among the assets it was given, and nothing else that makes sound. For a story without narration it MUST create no sound and behave as specified in 004.
- **FR-002** The narration MUST be silent in the lead-in and start from position 0 when the story time reaches `S`. While the story plays inside the span, narration and images MUST stay in step (HLD §6.5).
- **FR-003** The narration MUST drive the clock as 003b specifies: every time the narration starts playing, finishes a seek, reports its position or starts waiting for data, the player MUST report it to the one story clock with the narration's position at that moment (003b FR-001). FR-032 adds one more occasion for such a report. Nothing else MUST keep time: no second clock and no timer (CLAUDE.md §3 rule 8).
- **FR-004** Pause MUST stop narration and picture together; resume MUST continue the narration from the position it stopped at. Across a pause of any length the narration position MUST move by no more than 50 ms (AC-07).
- **FR-005** A seek to a story time `t` inside the span, by any control, MUST move the narration to position `t − S`; once the narration has finished seeking, narration and images MUST be in step (AC-07). The story keeps playing or stays paused as it was (003 FR-007); a paused story's narration stays silent.
- **FR-006** Whenever the story time is outside the span, the story is paused or the story has ended, the narration MUST be silent. A narration that reached the end of its sound file MUST NOT be started again while the story time stays inside the span.
- **FR-007** While the narration waits for data inside the span, the story time MUST stop (status buffering, 003b FR-005): picture, caption and progress bar stand still, the play control still offers "Pause", and the player MUST show "Loading…" as a status a screen reader announces. When the narration plays again, everything continues together and the status text goes away. The place of this status MUST be in the player from the moment the player opens, with only its text changing: a screen reader announces a text that appears in a status it already knows, and not reliably a status that is put into the page together with its text. "Loading story…" (FR-009) is the text the same status opens with, as in 004; whether a screen reader reads it at the opening is not settled by this rule (`notes.md`, "Known limits").
- **FR-008** Close (004 FR-023) MUST stop all sound within 200 ms and give up the narration's file: after close nothing is played, loaded or reported, and no frame is requested (AC-07, HLD §12.4).
- **FR-009** The story MUST start only when its images have loaded (004 FR-006) and its narration can start playing; until then the player shows "Loading story…". If the narration's file fails to load, before the start or during the story, all sound MUST stop and the player MUST show "This story cannot be played" with the close control. With the failure every control but close goes away or can no longer be used (the progress bar stays, disabled), so the keyboard focus MUST then be on the close control, where it also starts while the story loads (004 FR-024), whichever control had it.
- **FR-010** If the browser refuses to start the narration, the player MUST pause the story at that story time and offer "Play"; using "Play" MUST start narration and picture together.
- **FR-011** The control of the narration (FR-002 to FR-008, FR-010) MUST be logic that runs without a browser, tested with a simulated time source and a simulated sound element, and the limits of AC-07 MUST be asserted there as written: 50 ms after a pause, 100 ms after a seek, silence at once on close (HLD §13.1). The browser tests check the same behaviour with wider limits.
- **FR-032** (added 2026-12-07 by the owner's answer on Safari's record, `notes.md`) While the story plays inside the span and the narration has been started and has not ended, every reading the player takes of the story time (one per frame, and one after each command) MUST compare the clock's narration position with the narration's own position. When the two are more than 50 ms apart, the narration's position MUST be reported to the clock at once as a position report (003b FR-001), and that same reading MUST give the story time the clock has after the report. So no frame shows picture and narration more than 50 ms apart while the narration plays, whatever the browser's own reports do; this holds after a start, a resume and a seek too, where a browser can hold the narration's position for a while without saying that it waits (Safari 18.6, `notes.md`). The narration's position is only read for this, never set. The rule MUST NOT apply while the story is paused, while it waits for the narration (FR-007), in the lead-in, after the span, or once the narration has reached the end of its sound file (FR-006). It is part of the narration's control (FR-011) and is tested there, with a simulated narration whose position stands still while the clock runs. HLD §6.5 names this rule with 100 ms; the owner chose 50 ms on 2026-12-07, and the HLD says so since.

### Volume and mute

- **FR-012** For a story with narration the player MUST offer a mute control and a volume control. Each MUST work with the mouse and with the keyboard alone (reachable with Tab; mute with Enter or Space; the volume with the arrow keys, in steps of 5% of the full level), have an accessible name, say its state (muted or not; the level), and show where the keyboard focus is. A story without narration shows neither.
- **FR-013** The volume control MUST set the narration's level between silent (0%) and full (100%) at once, playing or paused. A story opens at full level, not muted.
- **FR-014** Mute MUST silence the narration without changing anything else: the narration keeps its position and keeps driving the clock, and picture, captions and progress are the same as without mute. Unmute MUST bring back the level set before.

### Transcript

- **FR-015** For a story with a transcript the player MUST offer a transcript control that shows and hides the transcript. It MUST work with the mouse and with the keyboard alone (Tab; Enter or Space), have an accessible name and say whether the transcript is shown. A story without a transcript has no such control.
- **FR-016** The shown transcript MUST contain the story's whole transcript text, with its line breaks, as plain text that is never interpreted as markup or code (CLAUDE.md §3 rule 2). It MUST be a named part of the player that assistive technology can find and read, reachable with Tab and scrollable with the keyboard when the text is longer than its area.
- **FR-017** Showing or hiding the transcript MUST NOT change the story time, the narration, the captions or whether the story plays. While shown, it MUST NOT cover the caption or the controls.

### Reduced Motion

- **FR-018** Reduced Motion MUST be on when the player opens if the Visitor's system asks for reduced motion, and off otherwise. The player MUST offer a Reduced Motion control (mouse and keyboard, an accessible name, saying whether it is on) that switches it. Until the Visitor uses the control, Reduced Motion follows the system setting, also when that setting changes while the player is open; after that the Visitor's choice holds while the player is open.
- **FR-019** With Reduced Motion on, at every story time inside a scene the view MUST be the view that scene ends on with Reduced Motion off (004 FR-009 to FR-011): the region for Cinematic Focus, the whole artwork for Final Reveal, the unchanged view for Memory Reveal. In a Memory Reveal scene the archival image MUST be shown fully (opacity 1) with the stage and place it has at full visibility (004 FR-010), for the whole scene: the owner decided on 2026-12-01 that "the effect's final view" (HLD §6.7) means this for a Memory Reveal, whose last moment without Reduced Motion shows no archival image. Nothing pans, zooms or slides.
- **FR-020** With Reduced Motion on, each scene after the first MUST begin with a crossfade from the still picture of the scene before to its own: it starts at the scene's start time and lasts 1 000 ms, or half the scene when the scene is shorter than 2 000 ms. During it, the picture of the scene before stays fully shown underneath while the new one goes from invisible to fully shown, evenly over the fade; neither picture moves or changes size. The first scene is shown from time 0 without a fade. During a fade two pictures of the artwork are shown, and after a Memory Reveal scene two archival images when the next scene is a Memory Reveal too; so with Reduced Motion on, "one picture element" (004 FR-007) and "never more than one archival image at a time" (004 FR-012) hold outside the fades only.
- **FR-021** Reduced Motion MUST NOT change the story time, the narration, the captions and their times, the progress bar or any control. What the player shows MUST still depend only on the story, the story time, the window size and whether Reduced Motion is on, so a seek shows what playback shows (004 FR-016), and the window's size is followed as before (004 FR-014).
- **FR-022** What is shown with Reduced Motion on (the still view, the archival image, the picture underneath and how far the fade is) MUST be a pure calculation from the story and the story time, tested without a browser.

### The timing check

- **FR-023** The app MUST have a timing check, opened by its own address, that anyone can run in a browser by opening it and using one control. It MUST use the narrated sample's story and narration (FR-028) and the same clock and narration control the player uses (FR-011), and it MUST read only static files (AC-11).
- **FR-024** The timing check MUST measure by itself and show, each with its limit and "pass" or "fail":
  - **start:** whether the browser let the narration start by itself at `S`, and the largest difference between story time and `S` + narration position in the first second of the narration (limit 100 ms). A refused start is a "fail" of this row, whatever the difference: the narration did not start at its set time;
  - **in step:** the largest such difference while the narration plays undisturbed for at least 10 s (limit 100 ms);
  - **pause:** across a pause of at least 3 s, how far the narration position moved while paused, and the largest difference between story time and `S` + narration position in the 1 500 ms after the resume (the larger of the two; limit 50 ms; without a frame in those 1 500 ms the row is "not measured"). A resume the browser refuses is a "fail" of this row whatever the two values are, also without a frame, as a refused start is of the start row: the narration did not go on, and with clock and narration both standing still the values alone would read as a pass. Until 2026-12-07 the second value was how far the narration is, 1 500 ms after the resume, from where it would be had it gone on from the paused position without a break. That is the time a browser needs to make sound again, which nothing in the player changes (Safari 18.6: 73 ms); by the owner's decision of 2026-12-07 the row measures instead what a Visitor notices, picture and narration in step after the resume. The older value stays in the record (FR-031);
  - **seek:** for at least three seeks inside the span, one of them backwards and one not on a whole second, the largest such difference after the narration finished seeking (limit 100 ms);
  - **close:** the time from closing until the narration is silent and stays so (limit 200 ms).
- **FR-025** The timing check MUST also offer a step for a stalled narration, which the tester starts after slowing the connection as the page's instructions say. The step MUST load the narration's file afresh, so that it comes over the slowed connection and not from what the browser already holds, and play it; while it runs, each time the narration starts waiting for data inside the span it measures how far the story time moved until the narration played again (limit 100 ms). If the narration never waited, the row says "not measured"; that is not a pass.
- **FR-026** The timing check MUST show the browser's own description of itself (name and version) and all results as text that can be copied in one piece. How each value becomes "pass", "fail" or "not measured" MUST be a pure calculation, tested without a browser.
- **FR-027** The feature is complete only when the results of the timing check in the latest Chrome, Edge, Firefox and Safari on macOS are recorded in this feature's notes and pull request. If any browser misses a limit, or a row stays "not measured", the work stops and the owner decides (go/no-go for ADR-010). The owner's decisions of 2026-12-04 on the first results ("Clarifications"; `notes.md`, "Timing check results"): the check is not run in Edge and Firefox; Safari's stall row stays "not measured"; Safari missed the limits of start, pause and seek, the approach of ADR-010 stays, the cause is found (FR-031) and fixed in tasks of this feature, and Chrome and Safari are measured again before the pull request. The owner's decisions of 2026-12-07 on Safari's run with the record ("Clarifications"; `notes.md`, "Safari 18.6 with the record of T010"): clock and narration are brought together on every frame above 50 ms (FR-032), and the pause row's second value is the largest difference after the resume (FR-024); Chrome and Safari are measured again with both in place.
- **FR-031** (added 2026-12-04 by the owner's answer on Safari's failing rows) The timing check's text to copy MUST also hold, after the rows, a **record** of the moments the start, pause and seek rows measure, so that one run in a browser shows why a row has its value:
  - for the start of the narration, the resume after the pause and each of the three seeks: the largest difference between story time and `S` + narration position in that moment and when it was, counted from the command (the narration's start, the resume, the seek), taken over the same frames the row counts, so that for the start, for each seek and, since 2026-12-07, for the resume (the pause row's second value, FR-024) it is the value the row's rule gives for that moment (a seek counts only frames read after the narration finished seeking, FR-024); the reports the narration made in that moment (it began to play, paused, waits for data, began or finished seeking, its position advanced), in order, each with its time since the command, the narration's position, and the story clock's narration position right before and right after the report (the first 40 of a moment; a moment with more says that it was cut); and the readings of the moment's first frames (30 at most) and of the frame with that largest difference: time, narration position, clock position, and whether the narration was seeking at that frame;
  - for the pause: the narration's position when the pause was asked for, every report until the resume, and the position right before the resume;
  - for the resume: whether the narration's position was set before it was started again, how far the narration's position moved while paused, and how far it is, 1 500 ms after the resume, from where it would be had it gone on from the paused position without a break (until 2026-12-07 these two were the values the pause row is the larger of; since then the second one is shown for information only, FR-024);
  - for the start, the resume and each seek: whether the browser said, when the command was given, that it had enough of the sound file to play on.
    Times and positions are whole milliseconds. The record MUST NOT change what is measured: every row keeps the value, limit and verdict it has without the record, and the record is taken from the frames the check already reads and from the narration's own reports, never from a timer. It is part of the one text to copy (FR-026), in at most 40 lines. How the record's lines are built from what was collected MUST be a pure calculation, tested without a browser.

### The sample and the tests on every push

- **FR-028** A second sample exhibition written by hand, the **narrated sample**, MUST ship with the app and be reachable by its own link. Its one artwork's story MUST be the whole reference story (HLD §8.2), equal to the reference story fixture of feature 002: the three scenes, the narration (`S` = 5 000 ms, `D` = 55 000 ms) and the transcript; its narration's sound file, at most `D` long and no more than 100 ms shorter, is kept in the project and read as a static file. The sample exhibition of 004 stays as it is, without narration: it is the story that plays with captions only (FR-001).
- **FR-029** A browser test MUST run on every push and: open the narrated sample's link, start the story, see that the narration starts at `S` and that story time and narration position grow together, pause and see both stand still, seek inside the span and see both at the target, mute, show the transcript and read its text, turn Reduced Motion on and see a still picture that differs from the moving one, close, and see that the narration is silent and no frame is requested. It MUST fail if the page made a request that is not a GET to the page's own site. Another browser test MUST run the timing check to its end in the test browser and see every row of FR-024 measured, with wider limits than FR-024 so that it does not fail by chance (HLD §13.1).
- **FR-030** Every text the app itself shows for this feature (control names, states, messages, the timing check's labels) MUST be English and come from the app's translation file through the i18n library (OQ-22, 004 FR-025).

## Key entities

- **Narration:** part of a story (002): the asset of its sound file, `S` and `D`. The snapshot resolves the asset to an address, as it does for archival images (004 FR-004).
- **Transcript:** part of a story (002): plain text; required when a story has narration.
- **Timing result:** one row of the timing check: what was measured, the value in milliseconds, the limit, and "pass", "fail" or "not measured".

## Success criteria

- **SC-001** Every limit of AC-07 is asserted as written in tests that run without a browser: the narration position moves 0 ms across a simulated pause of 10 minutes (limit 50 ms), clock and narration are 0 ms apart after a simulated seek (limit 100 ms), and no sound, report or frame follows a close. With a simulated narration whose position stands still for 200 ms after a start, after a resume and after a seek while the clock runs, no reading is more than 50 ms from the narration (FR-032).
- **SC-002** The timing check's results for the latest Chrome, Edge, Firefox and Safari on macOS are recorded; every row is "pass", or the owner has decided what happens (FR-027).
- **SC-003** The browser scenario and the timing check run of FR-029 pass in CI on every push.
- **SC-004** For a set of story times covering every scene, boundary and fade, the Reduced Motion picture after a seek equals the one reached by playing, value for value.
- **SC-005** `pnpm lint`, `pnpm typecheck`, `pnpm test` and `pnpm test:e2e` pass; the browser tests of 004 pass unchanged.

## Constraints and decisions

- At most one narration, played through the browser's own sound element and followed by the one master clock (ADR-010, HLD §6.5); this feature's timing check is the go/no-go for that decision.
- One runtime and one player for Visitors and the editor's preview (CLAUDE.md §3 rule 1, ADR-004): the narration control lives with the clock, not in the page.
- A story is data: the transcript is shown as text only (rule 2).
- The Visitor page reads only static files (rule 5, AC-11); `story-runtime` calls no API (rule 7); no timer chains (rule 8).
- Supported browsers: the latest Chrome, Edge, Firefox and Safari on macOS (OQ-10, HLD §12.1). The automated browser tests run in Chromium (HLD §11).
- Strict limits in tests without a browser, wider ones in browser tests (HLD §13.1).
- Clock and narration are compared at every reading and brought together when more than 50 ms apart (FR-032; HLD §6.5, whose number was 100 ms until the owner's answer of 2026-12-07). AC-07 is unchanged.
- Reduced Motion as in HLD §6.7: no pan, zoom or camera move; scene changes by crossfade on the timeline; narration and captions kept.
- UI text is English, from the app's translation file (OQ-22).
- The reference story has narration (OQ-23).

## Assumptions

- **The narrated sample's narration is a sound made for the sample,** not a voice reading the transcript: a soft tone with a click every second and a higher click every tenth second, so that sound and picture can be compared by ear. The project has no recording, and the reference media arrive with the seed (017). It is an MP3 file, the kind Creators will upload (HLD §9.2).
- **The narrated sample is a second exhibition,** next to the sample of 004, which stays without narration: the merged tests of 004 keep the story they were written for, and the project keeps a real story that plays with captions only. 016 and 017 replace both samples.
- **The owner runs the timing check in the four browsers on macOS.** The agent works in a Linux container without those browsers; it runs the check in Chromium (FR-029) and hands the address and the steps to the owner.
- **The stalled connection is produced with the browser's or the system's own tool for slowing the network,** as the timing check's instructions say; the check only measures. A browser in which no stall could be produced leaves the row "not measured" for the owner to decide (FR-027).
- **A narration that cannot be loaded fails the story** like an image that cannot be loaded; it does not fall back to a silent story.
- **A refused start pauses the story** instead of playing it silently.
- **Volume, mute and the Reduced Motion choice last for one opening of the player.** Each opening starts at full level, not muted, with Reduced Motion as the system says.
- **Volume steps are 5%;** the sound controls are hidden, not disabled, for a story without narration.
- **The transcript does not pause the story,** is shown beside the picture over part of it, and Escape still closes the story (004 FR-023).
- **Reduced Motion fades last 1 000 ms** (half of a scene shorter than 2 000 ms) and start at the scene's start.
- **The loading text while the narration waits** is "Loading…".
- **The timing check stays in the app** after this feature, at its own address, outside the Visitor's exhibition page.

## Out of scope

- Ambient background sound and Static Mode (MVP-1).
- Reduced Motion in the 3D gallery and in the 3D↔2D transition (007).
- Uploading narration and measuring its length (012); checking that `D` matches the file (016, `domain`).
- Marking captions and the transcript with the exhibition's content language (a known limit of 004; it needs the page to pass the language to the player).
- Remembering volume, mute or Reduced Motion between stories or visits.
- A transcript that follows the narration (highlighting, excerpts per scene: Static Mode, MVP-1).
- Adding Firefox or WebKit to the automated browser tests (HLD §11 leaves this to after the spike; it changes CI).
- Phones and tablets (vision §2.2).

## Mapping to the issue's criteria

| Issue #18 criterion | Requirements |
|---|---|
| Narration starts at its set time and stays in step with the images | FR-001–FR-003 |
| Pause and resume: the narration continues from where it stopped, within 50 ms | FR-004, FR-011 |
| Seek: narration and images differ by no more than 100 ms | FR-005, FR-011 |
| The narration stalls on a slow connection: the images wait | FR-007 |
| Close: all sound stops within 200 ms | FR-008, FR-011 |
| Volume and mute work with the mouse and with the keyboard | FR-012–FR-014 |
| A story without narration plays with captions only | FR-001 |
| The transcript can be opened with the mouse or the keyboard; screen readers can read it | FR-015–FR-017 |
| Captions stay the same when the sound is muted | FR-014, FR-017 |
| Reduced Motion, from the system or chosen in the player: no pan, zoom or camera move; final view per scene; crossfade at the same times; narration and captions unchanged | FR-018–FR-022 |
| Played in the latest Chrome, Edge, Firefox and Safari on macOS; pause, seek, a stalled connection and close measured against the limits; results recorded | FR-023–FR-027 |
| Any browser misses a limit: work stops and the owner decides | FR-027; FR-031 by the owner's decision of 2026-12-04; FR-032 and the pause row of FR-024 by the owner's decisions of 2026-12-07 |
| The automated browser test also covers narration, the transcript and Reduced Motion | FR-029 |

## Clarifications

- 2026-12-01 — What does a Memory Reveal scene show in Reduced Motion? The issue and HLD §6.7 say "each scene shows the effect's final view"; a Memory Reveal's last moment has no archival image (004 FR-010). The owner chose "Hiện ảnh suốt scene (Recommended)" ("the image is shown for the whole scene"), with one clarifying sentence added to HLD §6.7 in this feature's PR (`notes.md`, "Owner's answers"). FR-019 says so.
- 2026-12-04 — The first results of the timing check (Chrome 156 passes every row; Safari 18.6 misses the limits of start, pause and seek; `notes.md`, "Timing check results"). The owner said the check is not run in Edge and Firefox ("trên máy tôi không có edge và firefox, làm tiếp mà không cần đo 2 trình duyệt đó"), chose "A: tìm và sửa (Recommended)" for Safari's failing rows (the approach stays; tasks of this feature find the cause and fix it; Chrome and Safari are measured again before the pull request) and "Đo trên Chrome (Recommended)" for the stall row (Safari's stays "not measured"). FR-027 says so, and FR-031 is the first of those tasks. A fix that needs a change to HLD §6.5, AC-07 or FR-024 is asked of the owner first (`notes.md`, "Owner's answers").
- 2026-12-07 — Safari's run with the record (`notes.md`, "Safari 18.6 with the record of T010"): start 83.3 ms (pass), pause 73.4 ms and seek 175.1 ms (fail). The record shows the narration's position standing still, or nearly so, in bouts after a start and a seek (it falls 70 to 175 ms behind) while the clock runs on until the browser's next report, and Safari needing 73 ms to make sound again after a resume, with the position not moved while paused and not set by the player. Asked which distance brings the clock back to the narration on every frame, the owner chose "50 ms (Recommended)" over "100 ms như HLD": FR-032, and HLD §6.5 changes its number. Asked what the pause row does, the owner chose "Đo độ lệch hình–tiếng (Recommended)" over "Giữ nguyên, ghi nhận trượt" and "Nâng giới hạn lên 100 ms": FR-024's pause row measures the largest difference between story time and narration after the resume, limit 50 ms as before; AC-07 keeps its words, and the reviewed tests of the row are corrected and reviewed again.
