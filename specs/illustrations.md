# Interactive illustrations: one design system for every docs website

Status: done
Size: normal
Database change: no
New settings (.env keys): none
Restart needed after merge: no

## Goal
Any project whose docs come from the kit can add small interactive 2D / 3D illustrations that all look
and behave the same, on any subject. One page holds every rule, value and code sample, readable by
people and by AI models, and is published by one docs website of the owner.

## Not doing
- No change to illustrations that exist already in other projects.
- No WebGL, no 3D library, no new npm package.
- Nothing is added to a docs website that did not ask for it.

## Assumptions
- The style comes from five illustrations in production on a workshop's website: same camera, three-tone
  paints, frame, controls. Where they differed (line weights, words, slider size), one value was chosen.
- Shared parts belong to the kit (managed files); the illustrations belong to each site.
- An agent without network access reads the page from its own kit copy.

## Current situation
`kit docs upgrade` (lib/docs-upgrade.mjs) adds or updates managed files in a docs site. Skills are linked by
install.sh. `kit shots` (lib/shots.mjs) finds a Playwright and takes pictures.

## Changes
- `templates/docs/src/illustrations/`: tokens.css, illustration.css, words.ts, scene.ts, player.ts, and the
  components Frame, Controls, Choices, Scene, Callout, Key, Materials; `examples/`: the live examples.
- `templates/docs/src/content/docs/illustrations.mdx`: the design system page.
- `lib/docs-upgrade.mjs`: `addIllustrations()`, `newIllustration()`; an upgrade updates these files only where
  they are present.
- `lib/illustration-check.mjs`: the checklist a browser can do.
- `bin/kit`: `kit docs illustrations [--page] | new <Name> | check <address>... | guide`.
- `claude/skills/illustration/SKILL.md`, a line in `codex/AGENTS.md` and in the feature skill, install.sh,
  claude/settings.json, README.md.

## Test plan
`tests/test-illustrations.mjs`: scenes stay in the drawing at every setting; the page's values equal the
code's; playback never starts by itself and stops when hidden; files added only on request, own files
kept; a new illustration's imports exist; the checker's limits. Temp folders only, no browser.
In a browser, outside the test suite: `kit docs illustrations check` on the page and on a real site's pages.

## Try it
1. Open the docs website that publishes the page, "Illustration design system": the three examples move
   when you press Simulate or the slider.
2. In a project: ask Claude for an interactive illustration in a docs page: it uses the skill.

## Acceptance checks
- [x] The checker passes on the page: computer and phone, light and dark, no script, paper (3 examples, 2.8 KB of script each)
- [x] Illustrations made in another project from the kit and the page pass it too (3, on an emergency guide)
- [x] `scripts/test.sh` passes (135 tests)

## Later
- 2026-12-22, owner: in full screen the illustration must never scroll. `Frame.astro` fits the picture to the
  window; the checker opens every illustration in full screen at 1440 x 900 and 1024 x 640.
