---
name: implement
description: Use when carrying out a piece of work that already has a spec or a set of tickets — the design is settled and what remains is to build it. Not for exploring what to build.
---

Implement the work described in the spec or tickets.

Agree the seams first — the points where the behaviour is observable — and drive
those with tests: failing test, minimal code, refactor. Between seams, write the
code that gets you to the next one.

Run the typechecker often and the test file you are working on often. Run the
full suite once, at the end.

Work the whole plan, not the first item of it. A plan half-built is not built.
