# BookAdminX

The shared [admin handbook](../manuals/source/handbook.md) documents the implemented controls. The [canonical content example](sample-content.json) can be pasted into **JSON Editor**. Use the visual editor to add units, topics and blocks, preview your changes, save the draft and publish. Version history can copy a previous publication to the draft. The platform currently publishes free structured reading content only.

## Bulk import reference

The first row is a header. Use XLSX first worksheet, CSV, TSV, or pipe-delimited TXT. Columns are `unit`, `topic`, `type`, `text`, `answer`, `optionA` through `optionD`, and `correct`. For MCQs, correct is A–D or 1–4. If type is omitted, the importer infers MCQ, question or paragraph from mapped fields. Matching topic titles and prompt text preserve IDs in tabular replacements. Append skips duplicate prompts inside the target topic. JSON and HTML import accept the canonical document and preserve supplied IDs. Append requires nonoverlapping stable IDs. Import is limited to 2 MiB and spreadsheets or delimited text to 500 data rows and 50 columns. Accepted rows are applied only after review, and replacement requires confirmation.

The media library accepts PNG, JPEG and WebP up to 2 MiB and SVG up to 64 KiB with a valid viewBox. Use structured media fields for caption, description, alignment and display size. Template PDF preferences are stored and await the book PDF renderer.
