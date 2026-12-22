---
name: illustration
description: Build or change an interactive 2D or 3D illustration in a docs website page (a picture with a slider, choices or a Play button that shows how something works). Not for diagrams (mermaid), charts, photos or screenshots.
---

# Interactive illustration

It is part of a normal change: `/feature` stays the process (work copy, tests, review, merge).

1. **Read the design system first**: the file `kit docs illustrations guide` prints. It is one page
   with every rule, value and code sample. Follow it; don't invent another style.
2. **Is it worth making?** Apply its first section. If a table, a mermaid diagram or a photo says it as
   well, say so and make that instead.
3. **Facts first.** Write down what the picture claims and where each number comes from (the page, its
   sources, AGENTS.md). Nothing in the picture may go beyond them. Unsure: ask, don't guess.
4. In the docs work copy: `kit docs illustrations` (once per site), then
   `kit docs illustrations new <Name>`. It creates `src/components/illustrations/<Name>.astro` and
   `<name>.ts` in the docs folder. The page must be `.mdx` to import it.
5. Put the facts and the drawing in the `.ts` file (no page access) and test them with `node --test`.
   Edit files in `src/illustrations/` never: they are the kit's.
6. Build, serve the build on a preview port, then
   `kit docs illustrations check <address of the page>`. Fix every FAILED line, then **look at the
   pictures** in `.kit/illustrations/`: computer and phone, light and dark.
7. Go through the checklist at the end of the design system. Add the page to the `kit shots --check`
   list in `scripts/test.sh`, when the project has one.

Something the design system lacks or gets wrong: finish with what it has, then propose the change to
the owner as it describes ("Propose a change"). Don't fork the shared parts in a site.
