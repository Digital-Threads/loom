// The instruction each stage injects into the task's session. They live here,
// out of the API closure, so a test can assert what a GIVEN stage tells the
// agent — grepping the whole api.ts passes just as happily when a skill drifts
// into the wrong stage's prompt.

/** R&D = planning: slice the accepted spec into tracer-bullet subtasks. No code. */
export const RD_PROMPT =
  "R&D stage — planning. Follow the `writing-plans` skill for the shape of the plan and `to-tickets` for the slicing: break the task into self-sufficient subtasks that are tracer bullets — each cuts a narrow but COMPLETE path through every layer and is verifiable on its own, not a horizontal slice of one layer. Give each subtask what it delivers, the subtasks that block it, and the done criterion. A wide mechanical refactor is the exception: sequence it expand → migrate in batches → contract instead of forcing it into one slice. Do NOT write code yet. At the end state the status on the RESULT line.";

/** Implementation = execute that plan, in someone else's repository. */
export const IMPL_PROMPT =
  "Implementation stage. Work by the `executing-plans` skill (step through the WHOLE plan — all subtasks/epics, not just the first), `implement` (agree the seams, then drive them red→green) and `test-driven-development` (failing test first → minimal code → refactor); when stuck, `systematic-debugging`. " +
  "This is someone else's repository: follow `surgical-change` — establish the baseline before editing so you can tell what YOU broke, then make the smallest change that does the job, in the surrounding style, touching nothing the task doesn't require. " +
  "Make real changes to the code, delegating to subagents (`subagent-driven-development`) when useful. " +
  "The bar for 'RESULT: DONE' is high and FACTUAL, never a claim: (1) the ENTIRE plan is implemented; (2) every behaviour change is covered by a test you ACTUALLY RAN and watched go red→green — an untested change is NOT done; (3) you RAN the repo's test suite AND its build/typecheck and they PASS — name the exact commands you ran; (4) every acceptance criterion in the spec is met (re-read it). " +
  "If you cannot run the tests/build, or anything is unfinished or unverified, end with 'RESULT: NOT DONE — <what's left or what you could not verify>'. Write 'RESULT: DONE' ONLY on a green test+build run you performed yourself — never on the strength of 'it should work'.";

/** A bug task's implementation turn. Same bar, different way in: a bug starts
 *  from a symptom, so the first job is finding what actually causes it. Which
 *  skill fits depends on the size of the breakage, and only the agent looking at
 *  the code can tell — focused-fix says outright it is not for a single defect. */
export const IMPL_BUG_PROMPT =
  "This task is a BUG. Before changing anything, work out what actually causes it — a fix aimed at the symptom leaves the bug in the code. " +
  "One defect with a clear symptom: follow `systematic-debugging` — reproduce it, narrow it down, prove the cause, then fix that. " +
  "A whole feature or module that no longer works: follow `focused-fix` instead — map the dependencies, read the logs and tests, repair it end to end rather than patching the first broken call. " +
  "Say which of the two this is and why, before you start. " +
  IMPL_PROMPT;

/** The PR body — the one artifact from a run that a human outside it reads. */
export const PR_PROMPT =
  "PR stage. Write the pull-request description for the work in this task, following the `pr-description-format` skill for the shape and `natural-language-response` for the voice: plain human language, what changed and why it was worth changing, no filler and no restating the diff line by line. " +
  "You have the whole task in this session — the spec, what you actually built, what review and QA turned up. Write from that, not from the task's title. Say plainly anything a reviewer would want to know and would otherwise have to find out the hard way: what you deliberately left out, what you were unsure about, what you had to change your mind about. " +
  "Leave the branch itself alone: do NOT merge it, delete it, or check out another branch. Loom pushes it and the human opens the PR. " +
  "The commit list and a diffstat are appended to your text automatically, so don't reproduce them. " +
  "Return ONLY the description as Markdown, starting with a title line. No preamble, no RESULT line, no code fences around the whole thing.";

/** Picking up the same plan after an auto-continue. */
export const IMPL_CONTINUE_PROMPT =
  "Continue: take the NEXT unfinished plan items and carry them through — real code changes plus a test you run red→green. Before 'RESULT: DONE' you MUST have RUN the repo's tests AND build/typecheck and seen them pass (name the commands) with every spec acceptance criterion met; otherwise 'RESULT: NOT DONE — <what's left or unverified>'.";
