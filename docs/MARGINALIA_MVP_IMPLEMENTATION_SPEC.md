# Marginalia — First Usable Version (MVP v0.1) Implementation Spec

## Mission
Implement a **real working, local-first personal EPUB/PDF reading app** in the existing repository `TtRatKb/Marginalia`, using the actual current repo state. This is implementation, NOT a concept/design discussion. English UI. No external AI and no social features. Optimize tool calls and tokens. Preserve any code/data found at execution time.

## Scope guard
Only implement MVP v0.1 as defined here. Do not start a full Second Brain, cloud sync, user accounts, social networking, public sharing, native Apple Pencil notebook, knowledge garden, language learning, advanced Theory Tracker, full theme-builder, or Life RPG integrations. Do not add a backend just for future possibilities.

## Deliverable: minimum end-to-end user journey
1. Open a polished, responsive Marginalia app on desktop/iPad/mobile (UI in English).
2. Import a user-owned **DRM-free EPUB or PDF** from device; distinguish supported formats, reject invalid/unsupported files gracefully. Persist locally for later re-opening, subject to browser storage quotas; report errors rather than silently losing files.
3. Library displays imported items with title (EPUB metadata when reliably available, otherwise filename), type, progress, last opened, optional cover if readily extractable. Search/filter by title; reopen book. Remove with explicit confirmation; ensure annotations are not accidentally removed without clear warning.
4. Read EPUB with working navigation/scroll (choose one reliable mode initially), adjustable font size and reading theme (light/dark/warm), bookmarks/position persistence; PDF with page navigation and zoom/fit. Responsive reader, no fake controls.
5. Select text in EPUB and **highlight, add a colored tab, and/or attach a private text comment** to that location. List annotations in a reader sidebar/drawer and jump to their anchors. Local persistence after reload and reopening; use supported EPUB CFI/text anchoring or equivalent robust positions, and do not rely solely on pixel coordinates. For PDFs, prefer selection-anchored highlights/comments if genuinely feasible in first iteration; otherwise provide honest, working **page-level notes and tabs** and identify text-anchored PDF annotations as the next milestone; never show nonfunctional highlight buttons.
6. Simple editable reusable tab categories and colors (start with Fiction and Knowledge examples), semantic category IDs separate from color values; selected tabs render at book edge or accessible tab list. Custom full palette designer later.
7. **Export full personal data** as versioned JSON plus files where practical (prefer a ZIP containing manifest and imported books, or explicitly document/implement a two-part backup if ZIP is unsuitable), and restore via import with validation and duplicate policy. Backup must not silently overwrite. A backup should re-create reading progress, notes, tabs, source IDs, and files when included. The app must clearly warn that browser local storage is device-specific and not automatically synced or guaranteed permanent.
8. README: setup, commands, limitations (DRM, PDF text anchors, data locality), backups. CI or local tests for persistence/annotation serialization. GitHub workflow: changes on a feature branch, PR where possible, tests, compact report. Do not merge without user request.

## Visual requirements
Warm, bookish and readable, not a generic enterprise dashboard. Use an elegant display serif (fallback acceptable), modern comfortable body font, dusty rose + warm off-white + beige base, restrained accents. Thoughtful empty state, cover cards, loading and error states. Mobile has drawer/bottom controls, desktop sidebar. Ensure contrast, keyboard interactions, touch controls and prefers-reduced-motion. Prioritize functionality over intricate decoration.

## Data contract (minimum)
- `Source`: `id`, `kind` ('epub'|'pdf'), `title`, `author?`, `fileFingerprint`, `createdAt`, `updatedAt`, optional cover metadata. File blobs separately persisted locally.
- `ReadingProgress`: `sourceId`, `location` (EPUB CFI or structured location / PDF page), `percent?`, `updatedAt`.
- `TabCategory`: `id`, `name`, `color`, `scope?`, `createdAt`.
- `Annotation`: `id`, `sourceId`, `kind` ('highlight'|'tab'|'comment'|'pageNote' etc), `anchor` (format-aware versioned object), `categoryId?`, `textSnippet?`, `body?`, `createdAt`, `updatedAt`.
- `Backup`: `schemaVersion`, `exportedAt`, `sources`, `progress`, `tabCategories`, `annotations`, and source files or separately documented matching procedure. IDs preserved during restore. Migration strategy for future revisions.
- Keep all entity IDs opaque stable UUIDs or equivalent and never use array indices as identity.

## Tests / acceptance criteria
- EPUB import, read, change font size, save location, close, reopen: resumes at correct passage.
- EPUB highlight/tab/comment selection, reload, open from annotation list: location and content survive.
- PDF import, page navigation, page-level annotation, reload: persistence works. If true PDF text annotation implemented, test exact anchoring too.
- Multiple annotations on one location don't overwrite each other; tab recoloring changes style but not meaning.
- Invalid file/oversize/quota failure handled with useful message; removing book explains data deletion effect.
- Backup export + restore in a fresh browser profile/storage: comparable source count, annotation count, IDs, locations and book re-opening. Corrupted/old schema backups fail safely and do not destroy existing data.
- At least one automated test for persistence/serializer and one reader/annotation integration test if tooling permits; run build/typecheck/lint as configured. Report any browser-only/manual tests honestly as unverified, not passed.
- No unintended API requests carrying user book content; no external AI or collaboration dependencies.

## Explicit out-of-scope next milestones
- M1: richer PDF text-coordinate anchors, highlight precision, multiple EPUB layout modes and stable text rematching.
- M2: richer saved tab designs, inline reactions, Reading Memories, rereads.
- M3: Second Brain: notes, links, topics, source associations, backlinks and full text search; independent note editor(s).
- M4: Knowledge Garden; flashcards, rediscover, experiment statuses.
- M5: Apple Pencil handwriting and notebook interoperability, language layer, Theory Tracker.
- M6: optional manual ChatGPT structured export/import; import preview and conflict resolution.
- M7: optional note-only multi-device sync, cloud file references, Life RPG/Kotoba Quest integrations. Security/concurrency/storage review mandatory before remote sync.
- No social/public roadmap unless user changes scope explicitly.

## Efficiency & workflow rules
Read only relevant repo files, prioritize making the whole MVP user journey functional. Work in small cohesive commits/PR. Use established libraries where license and compatibility permit; prefer tested EPUB/PDF readers rather than reinventing parsers. Avoid massive new dependencies and overdesign. No speculative refactoring. Run available test/build scripts. Be explicit about unsupported reader cases and practical storage limits. Never invent passing tests.

## Suggested new-chat instruction
`Implementiere ausschließlich MVP v0.1 gemäß docs/MARGINALIA_MVP_IMPLEMENTATION_SPEC.md im Repository TtRatKb/Marginalia. Konzeptphase abgeschlossen. Verwende den tatsächlichen Repo-Stand und geeignete bewährte Reader-Bibliotheken. Liefere einen echten lokal gespeicherten EPUB/PDF-Reader mit Library, persistentem Lesefortschritt, EPUB-Highlights/Tabs/Kommentaren, PDF-Seitennotizen, Datenbackup und englischer, responsiver UI. Keine integrierte KI, keine sozialen Features, kein Backend/Sync, kein späterer Scope. Nutze einen Feature-Branch/PR, teste Build, Speicherung und Restore; berichte knapp über Ergebnis und Blocker. Arbeite token- und ressourcensparend und frage nicht erneut nach dem Konzept.`
