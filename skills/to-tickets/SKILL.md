---
name: to-tickets
description: Break a plan or spec into tracer-bullet subtasks, each a narrow but complete path through every layer, each declaring what blocks it. Use when turning a settled design into the units someone will actually build.
---

# To Tickets

Break the plan or spec into **subtasks** — tracer-bullet vertical slices, each
declaring the subtasks that **block** it.

## 1. Gather context

Work from what is already in the conversation: the brief, the accepted spec, the
analysis. If a reference was passed (a path, an issue), read it in full.

## 2. Explore the codebase

Understand the current state of the code before slicing it. Titles and
descriptions should use the project's own vocabulary and respect the decisions
already made in the area you're touching.

Look for prefactoring that makes the implementation easier. *Make the change
easy, then make the easy change.*

## 3. Draft the slices

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer (schema, API,
  UI, tests) — vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to be built and verified in one sitting
- Any prefactoring goes first

</vertical-slice-rules>

Give each subtask its **blocking edges** — the subtasks that must be done before
it can start. A subtask with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A wide refactor is one
mechanical change — rename a column, retype a shared symbol — whose blast radius
fans across the codebase, so a single edit breaks thousands of call sites and no
vertical slice can land green. Don't force it into a tracer bullet; sequence it
as **expand–contract**. First expand: add the new form beside the old so nothing
breaks. Then migrate the call sites in batches sized by blast radius (per
package, per directory), each batch its own subtask blocked by the expand,
keeping the build green batch to batch because the old form still exists.
Finally contract: delete the old form once no caller remains, in a subtask
blocked by every migrate batch.

## 4. Hand the breakdown back

Return the breakdown as the stage's result — numbered, in dependency order,
blockers first. For each subtask give:

- **Title** — short and descriptive
- **Blocked by** — which subtasks gate it, or "none"
- **What it delivers** — the end-to-end behaviour this subtask makes work, from
  the user's perspective; not a layer-by-layer implementation list
- **Done when** — the acceptance criteria a reviewer can check

Avoid specific file paths and code snippets — they go stale fast. The exception
is a snippet that encodes a decision more precisely than prose can (a state
machine, a schema, a type shape); inline just the decision-rich part.

Write no code in this stage. The breakdown is the deliverable.
