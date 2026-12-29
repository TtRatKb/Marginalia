# Marginalia Bridge v1 — manual JSON contract (M6)

An optional local workflow for personal reading and knowledge. No external API, automatic transmission, accounts or background integration.

## Exchange

The Library's ChatGPT Bridge generates a plain-text prompt containing JSON context and the exact response format. The user manually chooses and reviews all content, copies or downloads it, then pastes it into a chat. A prompt works without context for dictated notes. Full books, files, anchors, revisions and review histories are never exported by the Bridge; book metadata and saved annotation quotations/comments are exportable when selected. Document reference blocks export IDs, not linked text.

Response envelope (JSON, no Markdown fences):
```json
{
  "format": "marginalia-bridge",
  "schemaVersion": 1,
  "records": [
    {"kind": "thought", "title": "A reflection", "body": "My words"}
  ]
}
```

All strings are plain text. Unknown fields, unsupported versions, malformed JSON, invalid lengths and unknown proposal types are rejected. Maximum 2 MiB / 100 records. Existing IDs must be exactly the ones exported or explicitly provided by the user; no guessed IDs.

| Kind | Required fields (besides kind) | Optional fields |
|---|---|---|
| thought | title (200 chars), body (50k) | sources: up to 200 unique {sourceId, annotationId?}; target |
| document | title (200), blocks: 1–200 {type, text (50k), checked?} | target |
| recall | entity: {kind,id}, question, answer (10k each) | target |
| topic | title (120), description (10k, may be empty) | none |
| connection | from, to: {kind,id}, type, note (10k, may be empty) | none |
| assignment | entity: {kind,id}, groupId | none |

Document text blocks: paragraph, heading, bullet, check (requires boolean checked), quote. Other block types cannot be authored by the Bridge. Entity kinds: thought/document/topic; assignment also allows book. Connections: related/supports/contradicts/inspired-by/belongs-to (from non-topic to topic). References to entities added in the same response are not supported. Use another export after creating the new entity.

For thought/document updates, target is {id,updatedAt}; recall additionally requires integer revision. Copy the exact values from the exported record. The target is a suggestion, not an instruction to overwrite.

## Preview and commit

- All records start Skip. Add creates a UUID, and rejects identical existing thought/document/card or existing topic/connection/group membership. Exact record duplicates and conflicting folder assignments abort the batch.
- Merge: append body/text blocks/answer, keep current title or question; Replace: replace current title/body, document text blocks or card question/answer. New document blocks receive IDs. Preserved canonical thought/attachment blocks are appended in their original relative order on Replace.
- Existing thought source/attachment links stay, permitting new valid source links; document and thought historical wording remains versioned. Card entity, schedule, reviews and pause status stay unchanged.
- Topics, connections and assignments are add-only. No group creation, deletion, folder move, source editing or automatic rules. User approval applies to explicitly chosen records only.
- Review current/proposed content and choose each mode. Replace requires an additional confirmation. The complete plan is validated against current state before commit and checked for conflicts. Any error rolls back the IndexedDB transaction. Update targets must match exported revision/timestamp and preview snapshot. No new persisted schema: existing native entities and full backups continue working.
- No direct Bridge changes to books, reading sessions, annotations, attachments or learning history. No M5/M7 features.

## Tests

Unit: selected context privacy, validation, exact selected import, duplicate prevention, rollback, stale rejection, preserved IDs/versions/links/card schedules and backup round-trip. Browser: paste/file upload, disabled import until selection, safe literal rendering, selected context export, replace confirmation, persistence, full backup restore and no external network requests.
