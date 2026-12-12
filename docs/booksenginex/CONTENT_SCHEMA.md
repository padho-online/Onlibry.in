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
| answer | Optional draft text for questions and MCQs. Required at publication for questions. |
| options | Two to eight choices for an MCQ |
| correct | Zero-based index of the correct MCQ choice |

The runtime validates global ID uniqueness, actual MCQ index bounds, request size and publication completeness in addition to the structural schema. Every published unit has at least one topic and every topic has at least one block. Block text is required at publication except for separators. The current encoded content limit is 384 KiB per book. Metadata is stored outside the content document and copied into each publication snapshot. The current implementation supports plain text only.

The HTML Editor round-trips the canonical document through an article with nested unit and topic sections. Content blocks use a div with explicit ID and type attributes. The parser requires matching closing tags and validates each element and attribute against this representation. It rejects arbitrary markup and previews only the validated canonical content.
