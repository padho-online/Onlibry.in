# Canonical content

[JSON Schema](../../booksenginex/content.schema.json) defines the editable content document. [Example](sample-content.json) contains a question and worked answer.

| Property | Stored value |
|---|---|
| schemaVersion | Integer 1 |
| bookType | Classification from the schema enum |
| units, topics, blocks | Ordered arrays. Order in the array determines reading order. |
| id | Stable, case-sensitive letters, digits, underscores or hyphens. Uniqueness spans the entire book. |
| title | Nonblank unit or topic title, up to 180 characters |
| type | Content block type from the schema enum |
| text | Plain text, up to 12,000 characters |
| answer | Plain-text answer for questions and MCQs. A published open question needs plain answer text or a rich answer block with content. |
| answerBlocks | Ordered content blocks with no fixed count limit in a question or MCQ answer. Uses stable IDs and the normal block types, excluding questions and MCQs. |
| options | Two to eight choices for an MCQ |
| correct | Zero-based index of the correct MCQ choice |

The runtime validates global ID uniqueness, actual MCQ index bounds, request size and publication completeness in addition to the structural schema. Every published unit has at least one topic and every topic has at least one block. Block text is required at publication except for separators. The current encoded content limit is 1700 KiB (1,740,800 bytes) per book. Metadata is stored outside the content document and copied into each publication snapshot. Advanced fields and output rendering rules are listed below.

## Full book JSON

BookAdminX imports and exports an object with required `title`, `slug` and `content`. The optional fields are `description`, `category`, `sample_text` and `metadata`. Title and slug limits are 180 and 100 characters. Slugs use lowercase letters, digits and single hyphens between words. Description, category and sample limits are 3,000, 120 and 1,800 characters. The `content` object uses the linked schema above. Full book transfer carries asset references. Import into a library containing those assets and assign a unique slug before creating the draft.

| Optional metadata fields | Value |
|---|---|
| `subtitle`, `author`, `shortDescription`, `publisher`, `edition`, `isbn`, `language` | Strings, up to 180, 180, 400, 160, 100, 32 and 80 characters respectively |
| `subject`, `subcategory`, `course`, `university`, `examination` | Strings, up to 120, 120, 120, 160 and 140 characters respectively |
| `academicYear`, `semester`, `difficulty` | Strings, up to 40, 40 and 60 characters respectively |
| `year`, `publicationDate` | Integer 1000–9999 and a valid date string in YYYY-MM-DD form |
| `tags`, `keywords` | Arrays of up to 20 nonblank strings of 80 characters each, deduplicated case-insensitively |
| `coverAssetId` | 64-character lowercase hexadecimal ID of an active managed image. The image becomes public on publication. |

The HTML Editor round-trips the canonical document through an article with nested unit and topic sections. Content blocks use a div with explicit ID and type attributes. The parser requires matching closing tags and validates each element and attribute against this representation. It rejects arbitrary markup and previews only the validated canonical content.

## Advanced block fields

| Block | Authoring fields and behavior |
|---|---|
| Rich text and safe HTML | Source in text. Rendering allows a limited set of formatting tags and strips all attributes. Rich text includes selection formatting controls. |
| SVG | Source in text, up to 30,000 characters. Preview and reader reuse the allowlisted diagram renderer. |
| Inline equation and equation | TeX in text. KaTeX uses disabled trust and bounded macro expansion. |
| Image and external link | HTTPS URL in url. Image text is alternative text. Image upload and managed storage are pending. |
| Internal link | Same-site absolute path such as /books/physics. |
| Table | Optional caption in text and rectangular rows with a column header as the first row. |
| Lists | Optional heading in text and string items. Checklist ticks are temporary within the current view. |

HTML uses the same block div. URLs are represented by a p with data-url, list values by li children of ol or ul, and table cells by tr and td children. Markup and TeX source remain escaped in the HTML envelope so parsing preserves the authored canonical string. Safe rendering may omit disallowed markup. The original source remains in the canonical document.

Managed images use a `managed-image` block with a SHA-256 `assetId`. Text is alternative text. Optional fields are `caption`, `alignment` (left, center, right), and `size` (small, medium, full). These fields appear as separate `p data-media` elements in the canonical HTML envelope. Optional canonical `settings` appear as escaped JSON in the article's `data-settings` attribute and hold contents, reader and PDF presentation defaults.
