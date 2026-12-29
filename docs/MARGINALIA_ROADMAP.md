# Marginalia — Future roadmap (NOT current implementation scope)

Priority: working personal application first; no public/social feature development. Each milestone must be independently usable and protect user data.

- **v0.1 MVP (now)**: Local EPUB/PDF library and reader; EPUB text-anchored highlights, tabs, private comments; PDF page notes/tabs unless text anchors demonstrably reliable; simple tabs/colors; reading state; backup/restore; polished UI.
- **M1 Reader Reliability**: more precise PDF text annotations, EPUB anchor recoverability across reflow/editions, improved navigation, annotation tests across browsers/devices.
- **M2 Reading Experience**: full Tab Studio (reusable designs, category/color separation), reaction system, multiple reading sessions/rereads, optional Theory Tracker and Reading Memories (classic vs aesthetic).
- **M3 Second Brain**: documents, block pages, handwriting references, embedding, thoughts, topics, connections/backlinks and optional typed relations, folders/collections/tags, Spaces, search, auto organization by transparent rules, automatic versions.
- **M4 Knowledge Garden**: list/garden views, rediscovery, opt-in spaced repetition and active recall, idea statuses and reflection; no guilt/streak pressure.
- **M5 Advanced Personal Workspace**: Apple Pencil/sketchbook verification, Japanese/other-language reading aids, personal cloud-file pointers where provider access permits.
- **M6 Manual ChatGPT Bridge**: implemented Bridge v1 — optional prompt export/JSON import, per-record selection and preview, add/merge/replace for thought/document/card, additive topic/connection/group assignment. See [contract](MARGINALIA_BRIDGE_V1.md). Always functional without ChatGPT.
- **M7 Personal Integrations**: selected-note sync after security/offline/conflict design, optional Life RPG reading progress exports and Kotoba Quest vocabulary exports.

Non-goals until separately requested: collaborative book clubs, public inline discussions, community accounts, public collections, social infrastructure, AI providers/LLMs, DRM circumvention, manga-specific reader.

Release discipline: no phase creep, compact specs/tests and a branch/PR for each milestone; migrations and backups before changes to stored data.
