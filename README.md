# Marginalia · v0.1

*Where reading becomes thinking.*

A personal, English-language, local-first EPUB/PDF reader. No accounts, backend, AI, analytics or social features.

## Run locally

Requires Node.js 22+ and npm. From this repository:

```sh
npm ci
npm run dev
```

Open the URL Vite prints. For a production build, use `npm run build` then `npm run preview`. Deploy the contents of `dist/` to a static HTTPS host (or use localhost); no server-side processing is needed. The build includes PDF.js worker, CMaps and standard fonts locally. The app expects modern browsers with IndexedDB, Web Crypto and dialog support.

## Browser deployment (GitHub Pages)

The repository includes a static Pages workflow. In repository **Settings → Pages**, choose **GitHub Actions** as the publishing source. Then open **Actions → Deploy Marginalia to Pages → Run workflow** on `main` for the first deployment; later pushes to `main` deploy automatically. Open the URL reported by the successful deployment.

Only the built application is hosted; imported books and annotations are never included in the repository or deployment. The standard Pages URL is publicly accessible, and other apps hosted on the same `github.io` origin share the browser's origin-level storage security boundary. Use trusted apps on that origin or an isolated hosting origin if stronger separation is required. Export a backup before moving between origins.

## Reading

- Import DRM-free EPUB or PDF files (maximum 250 MB each). EPUB metadata and supported embedded covers are used when available; other books get a title-based cover. Select multiple files or drag them into the Library. If a cloud-hosted book reports 0 bytes or cannot be read, download it locally before importing or compress the books to a ZIP in Finder. A book ZIP may include EPUB/PDF files (including nested folders) or EPUB package directories. Originals are extracted locally with a 500 MB archive/extracted-content budget and 250 MB per book; individual failures do not block other books. Backups still use the separate Restore input.
- EPUB: paginated navigation, chapter selector, font scale, light/warm/dark themes, CFI locations, highlights, comments, colored tabs and bookmarks. Multiple annotations may share the same anchor.
- PDF: page navigation, fit-width or zoom, page notes/tabs/bookmarks, and selectable-text highlights, tabs and comments. Mouse selection measures exact glyph boundaries without moving the page; the optional Freehand tool draws strokes and supports comments/tabs even on scanned pages. Text annotations use page-relative rectangles and a text snippet; they remain aligned on zoom and reopen. Jumping to a text annotation scrolls to the saved passage.
- Attachments: import original PNG, JPEG, WebP or PDF files (up to 25 MB per file), add searchable titles and descriptions, preview images, and download originals. Link them in documents or thoughts without duplicating files. References in document history also prevent deletion. PDF references are download-only; handwriting recognition and pen editing are not included.
- Global search: find saved book metadata, annotations, documents (including embedded thought text), thoughts, topics and theories; search text, tags and group labels. Earlier reading sessions are excluded unless explicitly enabled. Full book file text is not indexed.
- Organization rules: create explicit title/text/source/tag matches, suggested contains matches and opt-in exact automatic assignments on saves/imports. Review pending matches and run existing automatic matches; conflicting folders require a choice and never overwrite a folder. Undo removes only the assignment created by the rule and suppresses automatic reapplication.
- Organization: create custom/template Spaces, nested folders, flexible collections and tags. Books, documents, thoughts and topics share canonical records and can belong to multiple spaces/collections/tags and one folder. Switch views in the library, document and thought lists; new books/documents/thoughts created in an active view are assigned to it. Removing a group removes assignments, not content.
- Topics & Connections: create shared topics, assign documents and thoughts through topic membership, and link ideas with typed relationships and optional context. Incoming backlinks and current canonical thought embeddings are derived automatically. Explicit connections must be removed before deleting an item.
- Thoughts: save independent ideas, link original books and saved passages, revisit sources, and embed canonical thoughts in documents. Editing an embedded thought updates every reference; previous wording is versioned. Linked annotations/books and thoughts referenced by documents or their history cannot be deleted until dependencies are removed.
- Second Brain: create independent documents with text, heading, bullet, checklist and quote blocks, reorder blocks, search document titles and text, and restore earlier saved versions. Save documents explicitly; every changed save automatically preserves the previous version.
- Theory Tracker: record personal theories per reading session, link saved annotations as supporting, contradicting or neutral evidence, and resolve or revisit theories. Earlier reads are hidden by default. Unlink evidence before deleting a linked annotation; deleting a theory preserves its annotations.
- Reading Memories: open a book’s private memory gallery from the library or reader, switch to a compact list, filter and revisit saved highlights, notes, tabs, bookmarks and reactions. Each view is scoped to one selected read; choosing an earlier or later read can reveal spoilers. Star any annotation as a favourite (the original Favourite moment category is starred by default; you can explicitly override it). Stars and edits preserve the original annotation IDs. The view is derived from existing data rather than duplicating notes.
- Reading sessions: when a book is opened, its existing position and annotations become Read 1 (the book import date is used as the initial start date if the earlier start is unknown). Start a new read, switch back to another read, or manually mark a read finished/reopen it. Each read preserves its own position and annotations. Earlier notes are hidden by default; opt into the spoiler-warning overlay to see them read-only, or switch to that read to edit them. Completion is explicit rather than inferred from the last page.
- Private reactions: select text in EPUB or a text-enabled PDF and choose React. Sixteen emojis are available; multiple reactions coexist with highlights, tabs and comments, and are grouped into a clickable marker for the same passage. Use the annotation filter to revisit, edit or delete reactions. Scanned pages retain page notes (no text reactions).
- Tab Studio: create reusable designs (color, opacity, rounded, flag, ribbon or square); link designs to semantic categories without changing category IDs. Save category sets and choose them per book in the annotations panel. The set filters the annotation category picker, not existing notes. Book-edge tabs jump to saved anchors; they are listed in annotation order rather than representing exact page positions. On small screens, use the annotations button to open the drawer.
- All book blobs, metadata, progress and annotations are saved locally in IndexedDB. Reader appearance is saved in localStorage. Browser/OS quota limits apply; no automatic sync or guaranteed permanence. Keep backups. Data belongs to the exact browser origin/profile; changing host or port changes the accessible library.

## Backup and restore

Use **Backup → Export full backup** for a ZIP containing `manifest.json` (schemaVersion 2, 3 for Tab Studio data, 4 for reactions, 5 for reading sessions, 6 for explicit favourites, 7 for theories, 8 for documents, 9 for thoughts, 10 for topics and connections, 11 for organizational groups, 12 for organization rules, 13 for attachments, 14 for PDF freehand marks, 15 for idea lifecycle and reflections, or 16 for learning cards; versions 1–15 remain readable) and original books and attachments keyed by ID. This is a private archive; do not share it publicly. Restore validates schema, references, file signatures and SHA-256 fingerprints before an atomic IndexedDB transaction. It preserves source/annotation/category IDs and reading positions. A duplicate book or attachment, incompatible category/design/set or invalid file rejects the entire restore; no silent overwrite. For full replacement, use an empty browser profile. An untouched default category set may be replaced by the backup's category set. Other matching categories keep their existing records.

Unsupported backup schemas fail safely. Older app versions cannot read newer backup schemas. Existing version 1 page/EPUB anchors and IDs are preserved without an IndexedDB migration. Tab Studio fields are added only when used; version 3 also stores saved designs, sets and per-book set choices. Version 4 also stores private emoji reactions and their existing EPUB/PDF text anchors. Version 5 stores independent reading sessions, their progress, completion dates and annotation associations. Version 6 preserves explicit favourite choices, including overrides of the default Favourite moment category. Reader appearance is device-specific and not part of the backup. Removing a book permanently removes its file, progress and annotations after confirmation.

## Limitations

DRM-protected or password-encrypted files are not supported. EPUB scripts/embedded external content are restricted. Some malformed, fixed-layout or unusually formatted EPUBs may not render accurately; CFI anchors are edition-specific. Percentages for EPUB are approximate. PDF text selection requires embedded text; scanned/image-only pages support freehand marks, page notes and tabs (no OCR). Text annotations are edition/file-specific and use rectangles rather than arbitrary polygon outlines; unusual text layouts may be approximate. Large books/backups need adequate memory and browser storage. Backup restore accepts ZIPs up to 500 MB; very large libraries may exceed this MVP limit. Safari/iPad and physical mobile devices require further testing. No service worker: the app host must be reachable for a fresh load, although user data never leaves the device.

## Tests

```sh
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
```

Unit tests exercise IndexedDB transactions and backup validation/restore. Browser tests cover partial PDF selection/geometry, zoom, navigation, persistence and ZIP restore as well as EPUB; they use generated original fixtures; no third-party book content is committed. CI runs both suites.

## Scope

- [MVP specification](docs/MARGINALIA_MVP_IMPLEMENTATION_SPEC.md)
- [Product blueprint](docs/MARGINALIA_PRODUCT_BLUEPRINT.md)
- [Future roadmap](docs/MARGINALIA_ROADMAP.md) — not implemented in v0.1.

## Knowledge Garden (M4a)

Open **Garden** from the library or Second Brain to revisit existing documents, thoughts and topics in a card garden or compact list. Filter the shared records by group, type and text, sort by recent/oldest/title, or voluntarily rediscover a matching idea. No duplicate content, learning schedule or pressure is created; the view is derived from your saved records.

**Idea lifecycle (M4b):** From a Garden entry choose **Reflect** to optionally track Captured, Want to try, Trying, Worked or Not for me, and add dated reflections. Edit/delete reflections or reset lifecycle separately from the original document, thought or topic. Filter by status and search reflection text in the Garden. Original deletion is protected while lifecycle data exists; resetting requires confirmation. No deadlines, streaks or automatic status changes.

**Active Recall (M4c):** In Garden choose **Active Recall**, or **Learn** on a specific idea. Create your own question/answer cards linked to documents, thoughts or topics, then review ready cards when you choose. Reveal the answer, rate Again (10 minutes), Hard (minimum 6 hours), Good (minimum 1 day), or Easy (minimum 3 days); subsequent intervals adapt to the previous interval, up to 365 days. Pausing preserves schedules, skipping leaves them untouched, editing preserves review history. Card data is included in backups. Deleting a referenced original is guarded while learning cards exist. No AI, notifications, goals, streaks or automatic card generation.

## ChatGPT Bridge (M6)

Open **ChatGPT Bridge** in the Library. Add a request or dictation (optional), explicitly select individual books (metadata only), saved annotations, thoughts, documents, topics, learning cards or groups, then generate a prompt. Review the exact output, copy or download it, and manually paste it into ChatGPT. No data is sent automatically, no API key or account is required by Marginalia, and nothing is preselected. Links in the selected material carry stable IDs, but linked texts/attachments are not expanded automatically; select them explicitly if applicable. Annotations from any read are labeled by read, so choose carefully to avoid spoilers.

Paste the returned JSON or choose a JSON file in **Import JSON**, then **Preview JSON**. Every proposal defaults to Skip. The v1 response accepts thoughts, text-block documents, learning cards, new topics, connections and additive group assignments. Choose Add, or for a thought/document/card with a matching exported target, Merge or Replace. Merge keeps the existing title/question and appends text; Replace updates text/title/question. Existing thought source/attachment links, embedded document references (kept in original relative order after replacement text), versions, card identities and review schedules remain intact. Topics, connections and group assignments are additive only. Existing folders are never silently moved. References must point to already-existing IDs, not other new proposals in the same response. No automatic organization rules are run on Bridge imports; group changes are individually approved.

The exact versioned return schema is described in the generated prompt and [Bridge contract](docs/MARGINALIA_BRIDGE_V1.md). Imports accept up to 100 records / 2 MB, reject unknown fields, missing references, duplicate additions, stale update targets and conflicting updates, and are committed together in one local transaction. Use Add as new or re-export a current target to resolve a stale update. No book, annotation, reading-position, history or sync settings can be edited directly by the Bridge. A Bridge import is not a full backup restore; back up before bulk imports. No backup schema changes are required.
