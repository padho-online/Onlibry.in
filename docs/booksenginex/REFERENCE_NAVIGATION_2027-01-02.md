# Reference-based section cleanup — 2 January 2027

## Book content
All 13 published books (3,210 question records; no draft-only books) were exported from BookAdminX. Five reference-only FAQ lists in two topics were found. Each reference was verified against an existing complete question using its unit, topic, original question number and wording. Worked numerical data was matched as applicable. Each entry now uses the existing internal-link block with its original question text, examination dates and stable question route.

| Book | Questions | Lists | Linked | Removed | Published version |
|---|---:|---:|---:|---:|---:|
| Total Quality Management | 291 | 2 | 20 | 0 | 15 |
| Operations Management | 301 | 3 | 26 | 0 | 14 |
| Other 11 books | 2618 | 0 | 0 | 0 | unchanged |
| Total | 3210 | 5 | 46 | 0 | |

Both changed books were saved, published and re-exported through existing BookAdminX. The exports exactly match the validated candidates. All original question IDs, answer blocks, units, topics, book metadata, and access status are preserved. No answer duplication or section deletion was needed. Academic references and distinct similar-problem practice exercises remain intact. Backup of the original JSON is retained in the owner's Library.

## Reader and generation
Use the existing canonical internal-link type, with the full original question text and /books/{slug}/read/{unitId}/{topicId}/{questionId} as URL. Do not use PDF page numbers. In SmartReaderX, the existing online/offline router navigates to the question, centers its heading, and briefly outlines it independently of saved highlights and progress. The publication guard rejects recognized unresolved reference-only answer pointers and missing same-book question destinations while allowing standalone answers and study references. No schema, cap, storage, API or other module change.

## Verification
36 BooksEngineX content, reader-index, Smart Validator and reference-navigation tests passed. All 13 books pass canonical publication validation. Both modified books pass BookAdminX validation with zero errors (existing SVG layout warnings only). Exam import parser and AdsManagerX config/GPT checks passed. Local full build and exam smoke are blocked by the unavailable Vite/KaTeX dependencies; hosted production build and live link navigation should be verified after push. Base main: 2e65e2fe.
