# Bundled skills

Loom is self-contained: every skill a pipeline stage names in its prompt ships
inside this package and is copied into the user's `~/.claude/skills` on first run
(`src/core/install/bundled-skills.ts`). Nothing a stage relies on may depend on
the user having installed some plugin themselves.

Most of these skills were written by other people. They travel inside our npm
package, so each one has to say where it came from.

## Adding a skill

1. Copy the upstream skill directory to `skills/<name>/`. Take `SKILL.md` and
   only the reference files it actually links to — leave demo material, sample
   assets and test fixtures behind. This package is downloaded by every user.
2. Write `skills/<name>/VENDOR.json`:

   ```json
   {
     "skill": "<name>",
     "source": "superpowers",
     "sourceUrl": "https://github.com/obra/superpowers",
     "version": "6.2.0",
     "license": "MIT",
     "author": "Jesse Vincent"
   }
   ```

   `source: "loom"` marks a skill we wrote ourselves — it is covered by the
   package licence and needs nothing else.
3. For anything not ours, copy the upstream `LICENSE` to `skills/<name>/LICENSE`.
4. Add the name to `BUNDLED_SKILLS` in `src/core/install/bundled-skills.ts`, and
   name the skill in the stage prompt that needs it. A skill nobody calls is dead
   weight the user still downloads.

## Changing an upstream skill

Sometimes an upstream skill almost fits but collides with how Loom works — for
example a skill that ends by telling the agent to review its own work and commit,
when in Loom review is a separate gated stage and the host does the committing.

Edit the copy, and put the reason in `VENDOR.json`:

```json
"adapted": "dropped the self-review and commit steps — Loom has a review stage and commits itself"
```

## What the tests enforce

`test/core/install/vendored-skills.test.ts` fails the build when a skill
directory has no `VENDOR.json`, when a third-party skill has no `LICENSE`, or
when an adapted copy does not say why it diverges. Upstream versions are pinned
by hand — a vendored copy never updates itself, so bumping one is a deliberate
act.
