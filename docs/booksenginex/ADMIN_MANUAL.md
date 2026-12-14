# BookAdminX

Open **Admin Panel → User Manual → BookAdminX** for the current dashboard, visual editing, import, publishing, commerce, PDF and offline workflows. [Admin handbook](../manuals/source/handbook.md#bookadminx)

Use the sample content in **JSON Editor** and preview it before applying. A draft can start from free structured content, then use **Access & pricing** to configure restricted reading and independent purchase benefits. Use **Settings → PDF** to configure the PDF available to eligible readers. [Canonical content example](sample-content.json)

## Bulk import reference

Use the first row for headers and the first XLSX worksheet. Spreadsheet import accepts XLSX, CSV, TSV or pipe-delimited TXT. Start with the columns `unit`, `topic`, `type`, `text`, `answer`, `optionA` through `optionD`, and `correct`. For tabular MCQs, enter A–D or 1–4. If type is omitted, the importer infers MCQ, question or paragraph from mapped fields. Matching topic titles and prompt text can preserve IDs in tabular replacements. Append skips duplicate prompts in the target topic.

JSON and HTML accept the canonical document and preserve supplied IDs. Append requires nonoverlapping stable IDs. Review the scope, destination and operation before applying. The input file limit is 2 MiB. Spreadsheet and delimited text accept up to 500 data rows and 50 columns. Open **Examples & schema** in the editor for copyable source examples. [Smart Import and structural limits](SMART_IMPORT_REFERENCE.md)
