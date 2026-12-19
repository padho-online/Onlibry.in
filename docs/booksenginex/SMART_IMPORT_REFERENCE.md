# BooksEngineX Smart Import Validator & Auto-Fix System V1.0

This reference documents the deterministic validation, error diagnostics, formatting normalization, auto-fix engine, and exact AI-generation schema for BooksEngineX.

HTML and JSON replacements use the selected destination ID automatically. Whole-book updates also keep the catalog slug. The importer retains explicit descendant IDs and matches regenerated IDs using unique titles or block text under the corresponding parent. Use the original exported IDs for content you substantially rewrite. Validation evaluates the resulting draft, and warnings allow import to proceed.

## 1. Validation Modes

| Mode | Behavior |
|---|---|
| **Strict** | Validates against the exact canonical BooksEngineX schema without modifying source text. |
| **Smart** | Detects recoverable syntax, structure, formatting, ID, and limit issues in a single pass and displays actionable diagnostics with line/column locations and **Go to Error** navigation. |
| **Auto-Fix** | Applies all safe deterministic corrections, shows a before/after diff preview with undo/restore support, and immediately re-validates strictly. |

## 2. Supported Auto-Fix Rules

All automatic fixes preserve educational content, wording, answers, options, list items, table rows/columns, equations, and SVG diagrams.

| Issue | Auto-Fix Action |
|---|---|
| Markdown code fences (` ```json `, ` ```html `) | Strips surrounding triple-backtick fences. |
| UTF-8 BOM / JS comments / smart quotes | Removes BOM & comments outside strings; converts curly quotes to standard straight quotes. |
| Trailing commas / missing line commas in JSON | Removes trailing commas before `}`/`]`; inserts missing commas between adjacent entries on separate lines. |
| Unescaped `&` in structured HTML | Escapes bare ampersands to `&amp;`. |
| XML declarations / HTML comments | Removes `<?xml ...?>` and `<!-- ... -->` rejected by the strict XML parser. |
| Nested HTML tags inside `<p>` | Escapes inner formatting markup into `<p>` and converts block type to `rich-text` (inline tags) or `html` (block tags). |
| Raw `<svg>` inside `<p>` | Escapes SVG markup inside `<p>` and sets `data-type="svg"`. |
| Missing mandatory `<p>` inside `<div data-block>` | Inserts empty `<p></p>` as the first child. |
| Unsupported block type aliases | Converts aliases (`bullet-list` → `unordered-list`, `numbered-list` → `ordered-list`, `math` → `equation`, `callout` → `note`, etc.) to canonical types. |
| Missing `schemaVersion` / `bookType` | Normalizes `'1'`, `'1.0'`, `'v1'`, or missing `schemaVersion` to integer `1`; missing `bookType` to `'textbook'`. |
| Missing `text` property | Adds `"text": ""` safely. |
| Missing / invalid / duplicate IDs | Keeps the first valid ID intact; generates new UUIDs only for missing or duplicate IDs. |
| Markdown formatting (`**bold**`, `*italic*`, `==highlight==`, `__underline__`, `` `code` ``) | Converts to safe HTML tags (`<strong>`, `<em>`, `<mark>`, `<u>`, `<code>`) inside `rich-text` (or `rich-text` `answerBlocks` for formatted answers). |
| Uneven table row widths | Pads short rows with empty `""` cells to match the widest row without deleting cells. |
| List items as `{ text }` objects | Extracts plain string values. |
| MCQ `correct` as string index or letter (`"B"`) | Converts to zero-based integer (`1`). |
| Topic exceeding 150 blocks | Splits into ordered topics (`Title (Part 1)`, `Title (Part 2)`, …) preserving all block IDs, question order, and answers. |
| Oversized paragraph (>12,000 chars) | Splits at natural paragraph/sentence boundaries preserving 100% of text. Never splits SVG or equation blocks. |
| Oversized list (>100 items) | Splits into consecutive list blocks preserving all items. |
| Oversized table (>100 rows) | Splits into consecutive tables repeating the header row in each part. |
| Oversized `answerBlocks` (>20) | Merges adjacent plain-text/rich-text blocks without losing content. |

## 3. Manual Review Required (Never Auto-Guessed)

- Missing book/unit/topic titles or missing published answers.
- Invalid or missing MCQ options (<2 or >8 choices).
- Malicious HTML or SVG (`<script>`, `<iframe>`, `on*` event handlers, `javascript:` URLs, `<foreignObject>`).
- Book content exceeding 1000 KiB (never truncated automatically; split into volumes or move large SVGs to Media Library).
- SVG blocks exceeding 30,000 characters.
- List items or table cells exceeding 2,000 characters.
- Tables exceeding 20 columns.
- Unknown non-empty extra properties on books, units, topics, or blocks.

## 4. Current Structural Limits

| Parameter | Limit |
|---|---:|
| Book content JSON | 1000 KiB |
| Draft save envelope | 1150 KiB (1280 KiB API cap) |
| HTML source | 3 MiB |
| Import file upload | 2 MiB |
| Units per book | 100 |
| Topics per unit | 100 |
| Blocks per topic | 150 |
| Nested `answerBlocks` / `promptBlocks` | 20 per question |
| Normal block `text` / `answer` | 12,000 chars |
| SVG block `text` | 30,000 chars |
| List items per block | 100 |
| Characters per list item | 2,000 |
| Table rows | 100 |
| Table columns | 20 |
| Characters per table cell | 2,000 |
| MCQ options | 2 to 8 (1,000 chars each) |
| Unit / topic / book title | 180 chars |
| Slug | 100 chars (`^[a-z0-9]+(?:-[a-z0-9]+)*$`) |

## 5. AI-Generation Reference — Canonical Block Types (33)

`heading`, `subheading`, `paragraph`, `rich-text`, `html`, `question`, `mcq`, `definition`, `formula`, `example`, `note`, `tip`, `warning`, `summary`, `quote`, `code`, `separator`, `instruction`, `key-concept`, `explanation`, `answer`, `reference`, `image`, `managed-image`, `svg`, `inline-equation`, `equation`, `table`, `ordered-list`, `unordered-list`, `checklist`, `internal-link`, `external-link`.

### Minimal Valid JSON Example

```json
{
  "title": "Sample Study Guide",
  "slug": "sample-study-guide",
  "content": {
    "schemaVersion": 1,
    "bookType": "textbook",
    "units": [
      {
        "id": "unit-1",
        "title": "Unit I — Foundations",
        "topics": [
          {
            "id": "topic-1",
            "title": "Core Concepts",
            "blocks": [
              {
                "id": "b-1",
                "type": "rich-text",
                "text": "<strong>Definition:</strong> Force equals mass times acceleration."
              },
              {
                "id": "b-2",
                "type": "equation",
                "text": "F = m \\cdot a"
              },
              {
                "id": "b-3",
                "type": "unordered-list",
                "text": "Key points",
                "items": ["Scalar vs vector", "SI unit: Newton (N)"]
              },
              {
                "id": "b-4",
                "type": "table",
                "text": "Comparison",
                "rows": [
                  ["Quantity", "Unit"],
                  ["Force", "Newton (N)"],
                  ["Energy", "Joule (J)"]
                ]
              },
              {
                "id": "q-1",
                "type": "question",
                "text": "State Newton's second law.",
                "answer": "Force is proportional to the rate of change of momentum."
              }
            ]
          }
        ]
      }
    ]
  }
}
```
