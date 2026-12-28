# Marginalia — Product Blueprint

Status: Approved concept / implementation not started. Date: 2026-12-28.
Repository: https://github.com/TtRatKb/Marginalia (public, empty at initial handoff).

## Product identity
Marginalia — *Where reading becomes thinking.* Personal, English-language reading and knowledge workspace. Designed for one user first. Beautiful, responsive and cozy, with configurable themes; defaults inspired by dusty rose, beige and warm off-white (no obligatory mustard vintage aesthetic). Responsive on desktop, iPad and phone. Standalone from Life RPG, with optional selected-data synchronization in a distant phase.

## Non-negotiables
- **No embedded AI** of any kind: no AI API, no local LLM, no built-in chatbot, no mandatory subscription. Optional manual ChatGPT export/import with prompts, versioned JSON contracts, previews and no silent overwrite, developed later. Core app fully usable without ChatGPT.
- **No social, public, accounts-for-communities or collaborative reading** in the currently approved development roadmap. Public book clubs, public comments, sharing and profiles are archived ideas, NOT scope.
- User-owned, privacy-first data: never upload book files automatically; sources kept locally. Export/import backup and future note-only sync must preserve identities, timestamps and annotations. Local-only MVP must explicitly explain that its data does NOT automatically sync devices.
- No copyrighted content bundled, no DRM circumvention. EPUB/PDF support applies to user-supplied accessible/DRM-free files. Kindle/KU/DRM-protected books are not imported directly. External books may later be listed by metadata with manually captured notes.
- No speculative prior code or designs; inspect actual repo at start. Avoid unnecessary refactors. Never erase user data in migrations.

## Product areas
1. **Home**: continue reading, short recents, optional rediscovered thought, quick capture.
2. **Library**: source library of EPUB, PDF, physical/Kindle book metadata, web articles, videos, podcasts and standalone sources. Storage on-device; local files; later optional links to personal cloud storage.
3. **Second Brain**: notes, Sources, Thoughts, Topics, Backlinks, Connections, optional relation types, suggestions for automatic organization, full-text search, folders/collections/tags and stable history of versions. No forced organization; capture first.
4. **Knowledge Garden**: switchable practical list and aesthetic growing garden; voluntary rediscovery, active recall, spaced repetition, simple ideas status (captured / want to try / trying / worked / not for me), reflection without streak-pressure.
5. **Tools**: global Search and Quick Capture, always accessible within the app.

## Navigation & Spaces
- Main navigation Home / Library / Second Brain / Garden; fast Space switcher integrated.
- Templates and custom Spaces (Fiction, Personal Growth, Teaching, Languages, Creative Writing etc). Spaces are filtered views of shared entities, not separate duplicate storage. An entity can belong to multiple Spaces.
- Theme hierarchy: global -> Space -> individual book, with inheritance; keep app, reader and tab styles independent. Save/create own palettes/themes.

## Reader
- Accessible EPUB and PDF reading; immersive/page and scroll views; reading progress, themes, fonts, typography and adaptable layouts (Immersive, Annotation Split, Study). Device-specific feasible layouts. Anchor annotations robustly, including after font/viewport changes; EPUB and PDF anchoring differ.
- Annotation types: highlight, underline, tab, personal inline comment, emoji reaction, sticky note, links, later handwriting/Apple Pencil. Multiple types can coexist on the same passage. Book-edge colored tabs, custom reusable tab sets, shapes/opacity/colors/styles; category semantic IDs independent of colors.
- Rereads: separate reading sessions; optionally overlay earlier sessions with spoiler-conscious viewing. Favourites/Reading Memories as aesthetic summary and plain annotation list; optional Theory Tracker with evidence, statuses, resolution and session context.
- Fiction annotations and knowledge annotations are equally first-class; use switchable workspaces, not separate apps.
- Japanese/foreign-language reading layer later: vocabulary, expressions, grammar, example phrases, user dictionaries, furigana where technically feasible; optional later Kotoba Quest integration.

## Knowledge model (conceptual)
Source; SourceEdition / FileFingerprint; ReadingSession; Anchor; Annotation; Thought; NoteDocument; NoteBlock; Topic; Folder; Collection; Tag; Space; Connection(optional relation type); Theme; TabCategory; TabSet; Revision; RecallItem; Experiment; Attachment. Stable opaque IDs and schema-versioned portable exports. Keep links to source anchors when available, distinguish original quote and user's comments. Editing an embedded Thought updates canonical content while preserving revision history.

## Storage & synchronization
For MVP: local-first, on-device persistence (e.g. IndexedDB), explicit backup/export/import, reliable re-open behavior and no account dependency. Future: notes, metadata, highlights, revisions and small personal attachments sync; full books remain local by default. Book file can be rematched per device with fingerprints, with explicit limitations across editions. Offline reading and note capture. Offline-to-online conflict handling planned before enabling cloud sync. Optional user-owned cloud files in later integration phase; do not assume access to arbitrary Dropbox/Drive files.

## Organization WITHOUT AI
Deterministic categorization based on source, user rules, tag conventions and keyword matches. High-confidence matches can be applied automatically and undone. Ambiguous matches shown as suggestions. No claim to understand semantic meaning automatically without suitable algorithm. Search supports text, tags and metadata; semantic search is not a dependency. Original notes immutable through automated processing; changes versioned or reversible.

## Later optional manual ChatGPT workflow
Export selected user-chosen content and source metadata with stable IDs plus prompt. The user manually pastes into ChatGPT and brings structured JSON back. Versioned schema with validation, preview and explicit choose-to-add/merge/replace for each record; never silently overwrite original; sanitize text. Use for organization, connections, learning material, thought development, language review. Core always works without any AI.

## Deferred / out of scope initially
Cloud sync, accounts, social, public comments, book clubs, shared collections, native-grade GoodNotes handwriting, full Notion replacement, complex graph visualization, OCR, local/remote LLM, automatic Life RPG sync, Kotoba Quest sync, live website capture, Kindle DRM reading, manga/comic-specific reader, publishing copyrighted books. Design hooks can be left, but no feature stubs falsely presented as functioning.

## Implementation principles
- Deliver an actual usable early reader, not a hollow multi-feature mockup.
- Responsive, accessible, fast; modular architecture, lazy load large/secondary features and avoid heavyweight dependencies unless needed.
- Never store uploaded copyrighted book contents in Git, analytics or remote logs.
- Keep handoff docs concise, small milestones, and tests for persistence and regression.
