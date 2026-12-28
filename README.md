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

- Import DRM-free EPUB or PDF files (maximum 100 MB each). EPUB metadata and supported embedded covers are used when available; other books get a title-based cover.
- EPUB: paginated navigation, chapter selector, font scale, light/warm/dark themes, CFI locations, highlights, comments, colored tabs and bookmarks. Multiple annotations may share the same anchor.
- PDF: page navigation, fit-width or zoom, notes, tabs and bookmarks at **page level**. Text-anchored PDF annotation is intentionally deferred.
- Reusable tab categories retain their IDs when renamed or recolored. On small screens, use the annotations button to open the drawer.
- All book blobs, metadata, progress and annotations are saved locally in IndexedDB. Reader appearance is saved in localStorage. Browser/OS quota limits apply; no automatic sync or guaranteed permanence. Keep backups. Data belongs to the exact browser origin/profile; changing host or port changes the accessible library.

## Backup and restore

Use **Backup → Export full backup** for a ZIP containing `manifest.json` (schemaVersion 1) and original files keyed by source ID. This is a private archive; do not share it publicly. Restore validates schema, references, file signatures and SHA-256 fingerprints before an atomic IndexedDB transaction. It preserves source/annotation/category IDs and reading positions. A duplicate book, incompatible category or invalid file rejects the entire restore; no silent overwrite. For full replacement, use an empty browser profile. An untouched default category set may be replaced by the backup's category set. Other matching categories keep their existing records.

Unsupported backup schemas fail safely; future versions must add explicit migrations before reading or writing older schemas. Reader appearance is device-specific and not part of the backup. Removing a book permanently removes its file, progress and annotations after confirmation.

## Limitations

DRM-protected or password-encrypted files are not supported. EPUB scripts/embedded external content are restricted. Some malformed, fixed-layout or unusually formatted EPUBs may not render accurately; CFI anchors are edition-specific. Percentages for EPUB are approximate. PDF rendering is canvas-based (no text selection, OCR or text-layer accessibility in v0.1). Large books/backups need adequate memory and browser storage. Backup restore accepts ZIPs up to 500 MB; very large libraries may exceed this MVP limit. Safari/iPad and physical mobile devices require further testing. No service worker: the app host must be reachable for a fresh load, although user data never leaves the device.

## Tests

```sh
npm test
npm run build
npx playwright install --with-deps chromium
npm run test:e2e
```

Unit tests exercise IndexedDB transactions and backup validation/restore. Browser tests use generated original fixtures; no third-party book content is committed. CI runs both suites.

## Scope

- [MVP specification](docs/MARGINALIA_MVP_IMPLEMENTATION_SPEC.md)
- [Product blueprint](docs/MARGINALIA_PRODUCT_BLUEPRINT.md)
- [Future roadmap](docs/MARGINALIA_ROADMAP.md) — not implemented in v0.1.
