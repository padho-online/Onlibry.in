# Admin Panel aur access
@overview|AdminDashboard|/admin|upload

Desktop par sidebar aur mobile par **Admin menu** se modules open karein. **/admin** ka first view **Upload** hai. Separate analytics homepage nahi hai. Business stats **SubscriptionX > Overview** mein hain. Notice aur Instagram badges unread aur attention counts dikhate hain.

1. Onlibry account mein sign in karein aur Admin Panel open karein.
2. Sidebar se module choose karein. Review aur Preview pehle, Save/Publish baad mein.
3. Action dialog mein target ID, current state aur expected result verify karein.

Sidebar ke end mein **User Manual** kholein. **Admin modules** se relevant chapter par jump karein. Upar **Download PDF** se handbook ki copy save kar sakte hain. Web edition editable handbook se banti hai. Download mein latest generated PDF milta hai.

AdminGuard verified session aur user profile ka isAdmin check karta hai. Server operations applicable allowlist bhi enforce karte hain. Role assignment ka general UI nahi mila. Login ke baad 401 par session, 403 par permission check karein. **402 DEPLOYMENT_DISABLED** hosting/provider access issue hai. Prior handover mein Vercel fair-use block record hai. Is manual ke liye production recheck nahi hua.

# Files, Upload aur library
@overview|FileUploadManager,FilesManager,PdfTemplatePicker|/admin/upload,/admin/files|upload,files

**Upload** new files queue karta hai. **Files** listing, details, updates, bulk operations aur single upload ke liye hai. Filename badalna file ID ya purchase owner badalna nahi hai.

1. **Upload** > **Default Metadata** mein price, **Premium**, **Show on Website**, tags verify karein.
2. PDFs select karein. Har queue row ka file, price aur visibility dobara check karein. **Apply Default to All** queued row metadata replace karta hai.
3. **PDF template** mein **Default**, named template ya **No Template**. **Preview PDF** original se processed result generate karta hai. **Upload All** storage aur file record operations start karta hai.
4. Processing status dekhein. Same queue aur same selection ka retry stable upload ID reuse karta hai. Agar storage complete hai aur Sheet acknowledgement missing hai toh retry first checks existing record.
5. **Files > Details / Edit > Save** se existing metadata inspect/update karein. **+ Upload New File** single file path hai. **Bulk Update from Sheet** supplied edit fields apply karta hai. Exact IDs aur changed columns pehle check karein. **Clear Editor Sheet** temporary editor contents remove karta hai. Pending edits ka copy save karein.
6. **Delete** permanent cleanup action hai. Purchased/protected references removal block kar sakti hain. **Refresh** read-only reload hai.

Explicit premium flag and valid price se paid classification hoti hai. Unknown price ko free mat samjhein. Visibility catalog listing affect karti hai. Download aur viewing permissions separately evaluated hain. Tags example `subject:Maths, semester:1`. Existing original live PDF ko overwrite karne wala reversible template replacement control available nahi hai. File description editing ya standalone folder admin editor in routes mein verified nahi hua. **/folders** public browse link hai. Folder-based package rule actual membership data par depend karta hai.

**Troubleshooting.** Invalid/locked source PDF ho toh unencrypted original select karein. Preview fail hone par unprocessed PDF silently store nahi hota. User access failure mein exact file ID, payment order and grants check karein. Duplicate charge ya blind deletion mat karein.

# BookAdminX
@overview|BookAdmin,ChapterWorkspace,SourceWorkspace,ImportWorkspace,ValidationPanel,BookRichEditor,ModuleSettings,BookDialogs,BookLinksEditor,BookAnalytics,MediaLibrary,BulkImport|/admin/books|books

## Dashboard and book setup

Open **Admin Panel → BookAdminX → All books**. The cards summarize total, published, draft and archived counts. Use the status and access filters or search by title, slug or category. Sort results and use **Load more books** if needed. Row **Actions** include editing, preview, duplicate, JSON or HTML export, publication, version history and deletion. Use **Archive selected drafts** for eligible selections. Review the selected titles and their status before confirming.

Use **Categories** to open the list filtered to a category and **Reports & analytics** to review book activity alongside the catalog. **PDF manager** lists recent render jobs with the book, publication version, state and attempts. Open a job's book link to review its PDF settings. When a reader reports a stalled PDF, compare the job version with the live publication and check the reader's PDF permission before troubleshooting the rendering service.

1. Select **Create book** and choose **Empty book**, **Use template**, **Import file** or **Paste JSON or HTML**. Use **Use Books default** to inherit the module starting template. For a spreadsheet, create the draft first, then import into it.
2. Enter the title, category, description and cover. Use **Advanced information** for the slug and additional details. Review the slug before creation because it is read-only afterwards and forms the public URL. Use course, university, exam, language, author, subject, subcategory and tags to support the applicable discovery filters or SubscriptionX rules.
3. Create the draft. In **Book structure**, choose **Add chapter / unit**, enter a title and pick a position. Add a chapter number, description and introduction when needed.
4. Open a chapter to add topics and rearrange or duplicate content. **Add section**, **Add theory** and the formatting shortcuts add blocks in the selected topic or the chapter overview. Use **Move topic to chapter** or **Move to topic** when changing an item's parent. Reordering and moving preserve IDs. Duplication creates new IDs.
5. Use **Add question**, choose the chapter and topic, select the type and enter the prompt. Add the answer or explanation. For MCQs, provide 2–8 choices and select the correct one. **Rich question blocks** and **Rich answer blocks** support formatted explanations, equations, tables and managed images. Add marks, year, difficulty or source where relevant. **Save & add another** keeps the destination and question type. Select the question in its topic to edit, reorder, move or duplicate it.

## Visual formatting and structured blocks

| Task | Control and result |
| --- | --- |
| Format prose | Choose **Add rich visual block** or use **Open Visual Formatting Editor** on an eligible text block. The Jodit toolbar handles bold, italic, underline, strike-through, superscript, subscript, paragraphs, lists, indentation and horizontal rules. |
| Format selected text | Use **Highlight**, **Code**, **Bullets**, **Numbering**, **Quote**, **H4** or the clear-formatting tool. Use **HTML** to edit the current block's markup and **Visual** to apply it and return. Block formatting such as lists or quotes can promote a Rich text block to HTML. |
| Paste structured text | Paste two or more bullet or numbered lines, a Markdown pipe table with a separator row, or standalone SVG into an empty eligible text block. The editor can convert it on paste. For text already entered, use **Smart Convert** when it appears. Use **Convert Markdown to Rich Formatting** for supported inline formatting such as **bold**, italics and code. |
| Edit structured content | Use **Add bullet list** or **Add numbered list** for item-by-item editing. Use a **Table** block to add rows and columns. For equations, enter TeX in an equation block. For diagrams, use an SVG or a managed image block and review it in Draft preview. |

SVG diagram blocks fit their visible content automatically. Click or tap the diagram to expand it and use the zoom controls. Source validation can flag overlapping labels, intersecting connectors and unattached endpoints. Review those warnings in **Draft preview** and edit the source if the layout is unintended.

Try pasting two lines beginning with `- Definition` and `- Example` into an empty theory block. For numbering, use `1. Read the question` and `2. Check the answer`. Use an optional first line as the list heading. Inspect the order, numbering and indentation in **Draft preview**. Place tables, SVG and images in their dedicated blocks so the visual editor's allowed HTML rules preserve the intended structure.

Use **Undo** and **Redo** for draft edits and the visual editor toolbar for text edits within the active block. **Autosave draft** saves valid changes after a pause. If an edit conflict appears, copy unsaved work before reloading and review the newest revision. In source mode, apply or discard the source edit before switching workspace or saving.

## JSON, HTML and spreadsheet workflows

1. Select **Whole book**, a chapter, a topic or a question, then open **JSON Editor** or **HTML Editor**. Choose **Examples & schema** for the relevant full-book, chapter, topic, question, answer or tabular example, and **Download schema** for the reference. Choose **Answer JSON** or **Answer HTML** from a question for an answer-only edit.
2. Use **Import** to bring content into the draft. Choose **Format**, **Scope**, **Operation** and destination. JSON and HTML support **Append**, eligible **Insert before selection** operations and **Replace destination**. Upload or paste a source file. Recognized JSON and HTML can switch formats automatically. Surrounding Markdown code fences are supported. Ordinary HTML headings, paragraphs and lists can become book blocks, and the first heading can supply the title for a new draft. Book JSON containing a units array can omit default schema version and book type.
3. Use **Validate** or **Validate Source** and review any detailed diagnostics. **Strict** checks the canonical input. **Smart** diagnoses recoverable errors and suggests fixes. **Auto-Fix** applies eligible corrections and revalidates. The panel shows errors, warnings, formatting issues and limit usage. Use **Go to Error** where a source location is available.
4. Use **Fix This Issue** or **Fix All Safe Issues** for applicable repairs. Examples include omitted defaults, malformed delimiters, Markdown conversion, block type aliases, duplicate IDs and oversized topics, lists or tables that can be split safely. Use **Preview Corrections**, **Undo Corrections** or **Restore Original** to review or reverse changes. Review titles, destination, counts, MCQ options, answers and anything flagged for manual repair.
5. To update an existing book, choose **Replace destination** and select the book, chapter, topic or question to update. HTML and JSON retain the destination ID automatically. Matching chapters, topics and questions keep their IDs. If you rewrite and rename an item, carry its exported ID forward so its reader links and study data stay associated. Warnings allow you to continue. Resolve validation errors before applying the source.
6. Choose **Preview content**, then **Apply changes** in a source editor or **Import Validated Content** in Import. Confirm the replacement, review the draft and choose **Save draft**. Use **Export** for JSON or HTML at the current selection, or **Copy** or **Download** from the source editor.
7. For **Spreadsheet or delimited text**, choose XLSX, CSV, TSV or pipe-delimited TXT. Use the first row for headers and the first worksheet for XLSX. Map unit, topic, text and optional fields, then review accepted and skipped rows before append or replacement. Example headers are `unit,topic,type,text,answer,optionA,optionB,optionC,optionD,correct`. Use A–D or 1–4 for MCQ answers in that layout. In canonical JSON, MCQ `correct` is a zero-based index. Tabular append skips duplicate prompts within the target topic.

| Limit | Current capacity |
| --- | --- |
| Uploaded import file | 2 MiB. Spreadsheet and delimited imports accept up to 500 data rows and 50 columns. |
| Canonical book content | 1700 KiB. Up to 100 chapters and 100 topics per chapter; no fixed question, prompt-block or answer-block count within the content-size cap. |
| Question sub-blocks | Up to 20 rich prompt blocks and 20 rich answer blocks per question. |
| Structured blocks | Up to 100 items per list, 100 rows and 20 columns per table. Regular block text is up to 12,000 characters and SVG source up to 30,000. |

Missing required answers, invalid MCQ choices, disallowed markup and a book over the size limit need manual review. Split very large books into volumes or move large diagrams into Media. Imported managed images and covers need their original assets in the destination library. Source imports carry editorial content. Prices, reading progress and publication history are managed through their own controls.

## Publication and version recovery

1. Open **Draft preview** and check contents, sample, formatting, image descriptions, questions and links. Save with **Save draft**, then choose **Publish saved draft** or **Publish update**.
2. Open the public book to check details, sample, reader and any linked content. Verify access with the intended reader account when publishing restricted material.
3. Use **Settings → Versions → Copy to draft** to recover an older publication. Copying replaces the saved draft. Review the restored draft and publish it when ready.
4. Unpublish a live title before retirement or deletion. **Delete book** shows chapter, topic, question, version, PDF and dependency counts. Protected student or commerce records can block deletion. For eligible books, type the exact slug to enable **Permanently delete**.

## Per-book settings and access

| Editor setting | What to review |
| --- | --- |
| **General** | Title, public description, cover and educational metadata. The cover is visible to public visitors. Place restricted diagrams in managed image blocks. |
| **Classification** | **Related exams and collections** links to published practice exams and file collections. Choose **Load published practice exams** for mocks or quizzes. Enter **Published collection URL slug** to link a file collection. Save and publish to update the public links. |
| **Access & pricing** or **Offline** | Copy the Book ID and choose **Free** or **SubscriptionX or purchase**. Set the individual rupee price. At zero, restricted access comes through eligible SubscriptionX grants. Individual purchases include reading and can separately include PDF download or offline access. **Save book access** applies access to the current publication. Existing orders keep their checkout terms. Use **Allow offline copies of this free book** for free titles. |
| **Reader** | Set the contents label and reader defaults where available, including theme, text size, line spacing and width. Save and publish to update the stored defaults. SmartReaderX starts with its own theme, font and spacing presets and lets readers change them under **Reader settings**. |
| **PDF** | Choose **Textbook**, **Study notes** or **Exam practice**. Set A4 or Letter, portrait or landscape, page numbers and plain-text header/footer templates. Save and publish to apply. |
| **Advertisements** | **Allow Books ad placements** controls eligibility for the title. AdsManagerX placements and ad-free entitlements also apply. Restricted titles suppress details and reader ads. |
| **SEO** | Set **Public sample** for the public details page. Leave it blank to omit the excerpt. The Books sitemap includes free published titles and restricted titles with a public sample. |
| **Versions** and **Analytics** | Recover a publication or review **Book activity**. The report covers the last 30 days and counts signed-in readers by activity and location, along with completed PDF generation. Notes and highlighted text stay in readers' private study state. |

PDF header and footer variables are `{{title}}`, `{{category}}`, `{{slug}}`, `{{version}}`, `{{date}}`, `{{author}}`, `{{language}}`, `{{edition}}`, `{{page}}` and `{{pages}}`. Try `{{title}}` for the header and `{{page}} / {{pages}}` for the footer. Turning off page numbering suppresses both page variables. Eligible readers select **Prepare PDF** and then **Download PDF**. PDF and offline rendering include up to 40 managed images totaling 8 MiB, including the cover. External image URLs appear as links in the PDF.

In **SubscriptionX → Package Maker**, use the exact Book ID or set a dynamic book rule. Course, university, examination, language, subject, subcategory and whole-tag filters use current published metadata. Check matching and excluded titles. Configure reading, PDF, offline and ad-free benefits individually. Review **Books catalog**, **Book details** and **Book reader** in AdsManagerX.

## Templates, media and global settings

- **Templates** includes Textbook, Question and Answer, Previous Year Questions, Study Notes, Formula Book, MCQ Practice, Revision Book, Current Affairs and Custom Book. Preview or duplicate a starting template. For a custom template, enter a name and set its structure, contents label, reader defaults and PDF preferences. Use **Save template**. Creating a book copies those settings and content into its draft.
- **Media library** supports searching by image-name prefix, filtering by type, previewing, uploading and retiring assets. PNG, JPEG and WebP are supported up to the configured size. SVG requires a valid viewBox and a 64 KiB ceiling. Use **Add an uploaded image** in a topic, then set alternative text, caption, alignment and size. Free titles can also use external HTTPS images. Use managed images in restricted titles. Retirement requires that drafts, templates and published versions no longer reference the asset.
- **BookAdminX → Settings** controls the starting template, theme, text size, width, line spacing, ads, sample, sync delay, reading access, purchase PDF benefit, offline default, paper and PDF template for new drafts. Choose **Save Books settings**. In **Service limits**, set the maximum upload size, PDF render attempts and retained published versions. Zero retained versions keeps all history. A positive limit prunes older snapshots and their PDF jobs on the next publish while preserving the live version. Use **Reload saved settings** after a conflicting save.

## Reader handoff and support

Use **For You**, **Collections**, **All Books** and **My Books** to check discovery. SmartReaderX has contents, in-book search, zoom, Fit width, appearance and **Study tools**. Review highlights, bookmarks, notes and progress with a reader account as needed. **Continuous reading** opens successive topics on the same page. When a passage changes, a prior highlight is shown only where it still matches. Reader study data depends on stable content IDs.

Offline copies are stored in the same browser and device. Restricted copies need renewal within 24 hours or earlier if the entitlement expires. Free copies need renewal within seven days. The reader syncs eligible progress on reconnect and rechecks access to downloaded copies.

For a signed-in reader's topic report, open **Notice & Feedback → Book issues**. Check the reported publication version and topic before editing. Use **Book read** in **User Activities** to see meaningful read events.

## BookBulkX V1.0 (Google Sheets Bulk Metadata)

**BookAdminX** ke navigation bar me **Bulk Edit from Sheet** button aur **Sheet Settings** (`/admin/books/bulk`) diya gaya hai. Yeh FilesManager ke Google Sheets Editor mechanism par kaam karta hai:

1. **Spreadsheet**: Alag Google Sheet (`Onlibry — BookBulkX`) me 8 tabs hote hain (`Catalog`, `Editor`, `Taxonomy`, `Settings`, `Sync Logs`, `Errors`, `Trash`, `Backup`).
2. **Export Catalog to Sheet**: `/admin/books/bulk` → **Export Catalog to Sheet** database ke saare books (active `Catalog` aur archived `Trash`) aur canonical `Taxonomy` dropdowns sheet me bhejta hai. Pending `Editor` rows overwrite nahi hoti.
3. **Edit in Sheet (`Editor` tab)**: `Catalog` se `id` copy karke `Editor` tab me paste karein, `operation` (`UPDATE`, `ADD_TAGS`, `REMOVE_TAGS`, `REPLACE_TAGS`, `CLEAR_FIELD`, `PUBLISH`, `UNPUBLISH`, `SHOW`, `HIDE`, `MAKE_FREE`, `MAKE_PREMIUM`, `ARCHIVE`, `RESTORE`, `DELETE`) chunein, aur sirf wahi columns bharein jo badalne hain. Blank cells unchanged rehti hain; kisi field ko explicitly clear karne ke liye `__CLEAR__` likhein ya `CLEAR_FIELD` use karein.
4. **Sync to D1 (`Bulk Edit from Sheet`)**: **BookAdminX** nav bar me **Bulk Edit from Sheet** click karne par system `Editor` sheet padhta hai, server-side validate karta hai (`validateBook`, revision conflict check, formula injection protection), D1 me apply karta hai, pre-sync snapshot `book_bulk_backups` me save karta hai, aur sirf successful rows ko `Editor` se clear karta hai. Failed rows `Errors` aur `Sync Logs` me rehti hain.
5. **Preservation & Rollback**: Metadata-only sync se book units, topics, blocks, media assets, highlights, notes, reader progress, aur purchases bilkul nahi badalte. `MAKE_FREE` aur `MAKE_PREMIUM` ke beech switch karne par price `lastPricePaise` me preserve rehta hai. Kisi bhi update ko `/admin/books/bulk` → **History & Rollback** se wapas restore kiya ja sakta hai.

# FileCollectionsX
@overview|FileCollectionsAdmin|/admin/filecollectionsx|collection

Collection library discovery aur files grouping ke liye hai. SubscriptionX package access rules ke liye. Public membership apne aap paid file unlock nahi karti.

| Setting | Effect |
|---|---|
| Name, Slug, Description | Name se slug suggest hota hai; public link change cautiously. |
| Category, Parent | Grouping aur hierarchy. Circular parent rejected. |
| Mode | Manual exact IDs; Dynamic indexed tags; Hybrid IDs plus rules. |
| Included / Excluded IDs | Comma-separated catalog IDs. Exclusion exact file remove karta hai. |
| Include tags, Required tags, Exclude tags | Include group AND/OR; Required extra restriction; Exclude match suppress. |
| Access filter | All, Free ya Paid. Uses actual file classification. |
| Thumbnail, Icon, Accent | Metadata controls. Public cards thumbnail aur category icon fallback use karte hain. Har metadata field current card par visible ho, zaroori nahi. |
| Position, Featured, Pinned | Ordering and promotion controls. Personalization may reorder. |
| Published, SEO title, SEO description | Public eligibility and metadata. |

1. **New collection**. Name, rules aur category enter karein.
2. **Preview membership** se files and free/paid counts verify karein. **Save collection** with Published off for review.
3. Ready hone par **Published** select karein aur save. **Edit**, **Duplicate**, **Delete**, **Previous**, **Next** from listing. Duplicate unpublished variant prepare karta hai. Delete removes collection reference; file binaries independent hain.
4. **Validate import** then **Create collections**, up to ten rows. XLSX/CSV/TSV/JSON inputs supported. **Load categories > Rename category** affected collection labels change karta hai. **Load last 30 days** activity read karta hai.
5. Public **For You**, **Collections**, **All Files**, **See all**, detail filters review karein. Saved items **My Library > Saved Collections** mein open/remove. Old route redirects.

| Sample collection | Starting point |
|---|---|
| CPGET Mathematics | Manual exact verified IDs, then Hybrid with exact archive tag. |
| MSc Psychology | Dynamic, include both actual MSc and Psychology tags using All. |
| BTech notes | Hybrid with exact semester tag and manually reviewed PDFs. Exclude unrelated files. |
| Previous Year Question Papers | Dynamic with actual PYQ plus exam-specific required tag. |
| Manual reading list | Exact IDs, preview then publish. |
| Dynamic custom collection | Indexed subject tag. Existing validation se case/matching review. |

**Suggested Plans** actual covered/newly unlocked paid records and validity show karta hai. **Buy All Paid Files** remaining eligible paid files ka server quote banata hai; previously owned excluded. Covered files ko permanently buy karne wala opt-in conditionally appears. Purchase verified hone par relevant file grants separately settle. **Troubleshooting.** Unexpected result ho toh tags, Required/Exclude, visibility and access filter check karein. Save conflict par latest revision reload karein. Live Razorpay payment acceptance pending.

# AlgorithmX
@overview|AlgorithmX|/admin/algorithmx|algorithm

**AlgorithmX** master default OFF. **Homepage**, **Files discovery**, **Continue reading**, **Recently viewed**, **Trending** scopes control karte hain. Public layout ki actual shelves availability config aur UI integration se decide hoti hai. Homepage recommendations, trending aur latest shelves published Onlibry Books ko include kar sakti hain. Internal fields jinka screen control nahi hai unhe Admin editable na samjhein.

| Setting | Default/range aur effect |
|---|---|
| Content selection | Automatic. Manual curated, Automatic ranking-led, Hybrid eligible category. |
| Eligible category | Empty, max 80 characters. Hybrid applies exact category scope. |
| Recommendations per shelf | 6, allowed 1–16. Increase se more items. |
| Interest half-life (days) | 14, 1–90. Chhoti value older activity ko quickly downweight karti hai. |
| Preferred items per category | 2, 1–16. Chhoti value diversity prefer karti hai. |
| Catalog cache (seconds) | 120, 15–600. Increase se fewer fetches and slower catalog refresh. |
| Ranking weights | 0–100 each. Higher value relative signal importance badhati hai. |
| Activity weights | -20–100 each. Negative value activity-based suppression produce kar sakti hai. |

**Test profile > Run preview**. One change at a time and compare. **Save settings** durable config, **Reset to defaults** replaces working form, **Refresh trends** rebuild is a resource-consuming request. Exact weights appendix mein hain. Deduplication canonical IDs, file/slug origin aur title in category se duplicates suppress karta hai. Catalog rows is ranking flow se delete nahi hote.

# PDF Branding Template Studio
@overview|PdfBrandingPage,PdfTemplatePicker|/admin/pdf-branding|pdf,pdf-properties

1. Upload page ka **PDF templates** link open karein. **Template** dropdown se starter choose karein. **Create** ya **Duplicate** new working design.
2. Name, **Branding placement**, Header, Footer, Side margins, Page design aur Watermark edit karein. **Overlay** default hai aur original page size rakhta hai. **Outside** branding ke liye page badhata hai. **Live PDF preview** sample PDF par edits automatically dikhata hai. Apni file test karne ke liye **Original PDF** select karein. Header aur footer par 100% width page ke dono edges tak jaati hai.
3. **Save template** library mein stores. **Save as upload default** subsequent upload selector change karta hai. **Reset design to default** working form resets. **Delete** unused designs ke liye with confirmation.
4. Upload queue mein saved template choose karein. Branding saved placement ke hisaab se embed hoti hai. Overlay mein original content se overlap preview mein check karein. Original text selectable rehta hai.

No owner-facing Import JSON/Export JSON in this PDF Studio. Appendix JSON keys reference hain; values form mein set karein. Same processed PDF pe different template retry reject ho sakta hai. Original se process karein. Existing PDFs individually untouched by new default. Revision conflict ho toh reload and reapply.

# ExamEngineX
@overview|ExamEngineX|/admin/examenginex|exam,exam-create

1. **Create manually**. Type mock/quiz, title, category, duration, visibility/price, sections and marks set karein. **Add Question**, correct option and translation controls use karein.
2. **Save Draft** then **Preview questions**. **Start admin test attempt**, save answers and submit with fixture. Admin draft preview ko public student availability na assume karein.
3. **Quality Audit** and source check first. **Run Gemini Verification** is optional paid AI action. Official final key verify karke **Attach verified official final answer key**. Unclear answer mein **Needs Review**. Check single correct option, source and marks.
4. **Approve this question** after review. **Approve All Questions** applicable state mein only after full check. **Publish Exam** new publication; **Publish Update** version update. Prior attempts snapshot se linked rehte hain.
5. **Edit**, **Preview**, **Duplicate**, **Archive**, **Restore**, **Unpublish**, eligible **Delete draft**. Publication/attempt dependencies block destructive cleanup.

Question, option aur explanation text mein KaTeX equations ke saath SVG shapes paste kar sakte hain. SVG mein `viewBox` ya numeric `width` aur `height` dein, phir **Preview questions** mein diagram check karein.

| Import format | Example shape aur workflow |
|---|---|
| CSV/TSV/XLSX/XLSM/supported XLS | First row has Section, Question, Option A, Option B, optional C/D/E, Correct, Explanation, Marks, Negative. **Sample Excel/CSV Template** then **Import** and **Open Questions in Editor**. |
| Google Sheets | Applicable import handles sheet columns through service. Use the same logical question headers, verify access and preview. Live Sheet run not tested for this manual. |
| JSON | **Create New Exam → Import Exam JSON** then choose a local full draft with `questions` and `scheme`, such as `exam-full-draft.json`. The editor opens with exam details, section marks, answer keys, passages and explanations. Review and choose **Save Draft**. Question arrays or rows wrappers still use **Excel or CSV**. |
| DOCX/TXT/MD | Q1., A), B), Answer: B, optional Explanation. Unstructured text may require queued extraction. |
| PDF or image | Legible question source, queue through **Queue Gemini AI Extraction**. **Check job**, **Recent import jobs**, **Open Extracted Draft in Editor**. |

**Browse & Edit Questions**, filters, **Add Question**, ordering, **Save Draft Changes**, **Full Review** form. **Advanced: Raw Exam JSON > Save Raw JSON Draft** advanced full draft only; keep backup and use parser example first. Marking question/section/paper precedence inspect karein. Bilingual controls applicable question ki translation update karte hain.

### Exam workspace tabs

- **Exams** summary, Category/Publication status, view/edit, duplicate, publish/archive controls.
- **Create New Exam** internal MockCreatorX. **Google Sheet**, **PDF using AI**, **Excel or CSV**, **Import Exam JSON**, and **Create manually**. Import fields and recent jobs depending on source. PDF mode exposes queued extraction and official source evidence. **Google Sheet URL or ID > Import**.
- **Exam editor** (internal Review drafts): title/settings, sections, list of questions, preview and publication. Conditional **Preview original PDF region** compares extracted content with crop. **Hide Hindi** affects editor visibility. **Save Changes** and **Save Draft** persist the selected draft.
- **Advanced question tools** (Question Bank): kind/state and search filters, **Refresh**, **Next Page**, **Open Full Paper Editor** and QA. Source quality issues can require explicit paid verification, not automatic approval.
- **Test an attempt**: **Start admin test attempt**, **Resume saved attempt**, **Save answers**, **Submit**. Use a training draft, not a live student's record.

### Explanations and audit

From owned submitted result **ⓘ Explanation** is on demand. Admin per-question actions **Generate explanation**, **Generate**, **Regenerate**, **Retry**, **Approve**, **Invalidate**, **Save manual** current status ke hisaab se. Creation, import or publish does not bulk-generate explanations. **Retry extraction** / **Retry source checks and audit** last error and quota read karke run karein. Spreadsheet conversions, invalid options, mismatched languages, PDF crop sourcing and disputed keys pe specific review karein. Official results and timestamps read-only preserved except supported owner operations. Student traffic cutover authorized release gate mein hai.

### ExamBulkX V1.0 (Google Sheets Bulk Metadata)

**ExamEngineX** ke navigation bar me **Bulk Edit from Sheet** button aur header me **Sheet Settings** (`/admin/examenginex/bulk`) diya gaya hai. Yeh Books se bilkul alag, independent Google Sheet (`Onlibry — ExamBulkX`) aur `examenginex` D1 database par kaam karta hai:

1. **8-Tab Sheet Structure**: `Catalog`, `Editor`, `Taxonomy`, `Settings`, `Sync Logs`, `Errors`, `Trash`, aur `Backup`.
2. **Export Catalog to Sheet**: `/admin/examenginex/bulk` → **Export Catalog to Sheet** saare active exams (`Catalog`) aur archived exams (`Trash`) ko read-only `questionCount`, `sectionCount`, `totalMarks`, `versionId`, aur `createdAt`/`updatedAt` ke saath export karta hai.
3. **Edit in Sheet (`Editor` tab)**: `Catalog` se `paperId` copy karke `Editor` tab me paste karein, `operation` (`UPDATE`, `ADD_TAGS`, `REMOVE_TAGS`, `REPLACE_TAGS`, `CLEAR_FIELD`, `PUBLISH`, `UNPUBLISH`, `SHOW`, `HIDE`, `MAKE_FREE`, `MAKE_PREMIUM`, `ARCHIVE`, `RESTORE`, `DELETE`) select karein, aur sirf badalne wale fields bharein (blank = unchanged, `__CLEAR__` = clear field).
4. **Sync to D1 (`Bulk Edit from Sheet`)**: **ExamEngineX** nav bar me **Bulk Edit from Sheet** click karne par system `Editor` rows read karta hai, `validateExamDraft` / `paperMarking` aur `versionId` conflict check karta hai, D1 me apply karta hai, `exam_bulk_backups` snapshot save karta hai, aur succeeded rows ko `Editor` se clear karta hai.
5. **Preservation & Rollback**: Metadata-only sync se exam questions, options, correct answers, explanations, shared passages, KaTeX, SVG diagrams, aur student attempts bilkul untouched rehte hain. Kisi bhi mutation ko `/admin/examenginex/bulk` → **History & Rollback** se rollback kiya ja sakta hai.

# SubscriptionX
@overview|SubscriptionManager|/admin/subscriptionx|subscription,subscription-plans

**Overview**, **Individual Pricing**, **Benefits**, **Plan Manager**, **Package Manager**, **Subscriptions**, **Customers**, **Payments**, **Refunds**, **Coupons**, **Access Control**, **File Requests**, **LoggerX**, CRM/Revenue/Content/Search/Exam/Funnel/Retention Analytics, **Recommendations**, **Notifications**, **Audit Logs**, **Settings**.

1. **Package Manager** mein static exact items or dynamic rule scope. Files-only = file resources, mocks-only = mock resources, quizzes-only = quiz resources. Combined plan assign separate scoped packages. Per-exam plan exact content ID or verified category branch select karein.
2. **Plan Manager** mein selling price, visibility/status, duration/unit and linked package review. Paid price koi client free checkbox se override nahi hota. Compare coverage preview and do not associate unrelated packages.
3. **Customers / Access Control** se UID, expiration, one-time access, download, ad-free, explanations verify. Grants/revocations explicit write. **Benefits** independent feature permission. Resource scope isolation keep karein.
4. **Individual Pricing → Onlibry Books** shows live published book prices. **Edit in Books** opens the authoritative **Access & pricing** settings. Add a Book package to a plan under **Content packages**. Use **Benefits** to sell Book reading, Book PDF download or Offline books for all books or one book ID. Collection purchase amount tracked server quote. **File Requests** support queue is reader intent, automatic grant nahi.
5. **Payments** and **Orders** reconcile capture, signature and fulfillment. **Refunds** irreversible money effect. Amount and provider reference review before **Create refund**. **Coupons** scope, dates, redemption rules. **Notifications** audience and content review karein. **Audit Logs** read after change.
6. Live one-time purchase test pending. Existing subscriptions, Razorpay charge and verified ownership status change na karein for documentation/demo.

In a Books-enabled environment, open **Package Manager → Onlibry Books benefits**. Enable **Include book benefits**, then choose **Book reading**, **Book PDF downloads**, or **Book offline access** independently. **Ad-free** applies to books covered by that package. Choose **All books**, select books in the live catalog, or enter a Book ID to add or exclude an exact book. For a dynamic package that covers books only, select **Match all conditions** and set **Content type** equal to `book` before adding category or title conditions. Check the validity period before saving.

In **Subscriptions**, **Extend** updates the expiry of the plan and its active benefits. Reading, downloads, ad-free access and explanation benefits end when their plan or purchase term expires. Lifetime purchases and separately purchased benefits follow their own terms.

**Troubleshooting.** Paid but locked: check exact payment/UID/item, captured status, grant scope, expiry and partial fulfillment. Replay should be idempotent. Second checkout mat open karein. Failed verification or webhook conflict provider record se reconcile. Refund and revoke different effects. Ad-free, download and reading separate permissions.

# Users, User Activities aur LoggerX
@overview|UsersManager,UserActivity|/admin/users,/admin/user-activity|users,activity,activity-confirm

**Users > Search** UID/email related lookup; **All users**, **Load more** paginated. **Enable**, **Disable**, **Revoke sessions** selected account. Confirm target UID. Disabled/revoked account can require login again. Entitlement and role change separate procedures.

**Log source** use **LoggerX** or **Earlier activity logs**. **Activity type**, **Account**, **Firebase UID**, **Search details**, **From (IST)**, **Through (IST)** and **Apply filters**. **Load more** snapshot pagination. Single **Delete > Delete permanently**. Bulk **Delete filtered logs > DELETE > Delete permanently**. Source, target count and filters check karein. Only supported activity records; official exam attempts, saves, purchases and unrelated audit history scope se bahar hain. Earlier result history depends on durable logged events.

Choose **Book read** or **PDF read** in **LoggerX**. Each reader opening has one row with **Opened** and **Closed** times in IST and the duration in hours, minutes and seconds. Duration counts time while the reader is visible and focused. Switching tabs pauses the timer. Moving between chapters in the same open book keeps the same session. When the browser has sent a checkpoint but has not reported a close, the row shows **Recorded duration** and **Last update**. Earlier logs display their original values.

Choose **Blog view (canonical)** in **LoggerX** to review qualifying article loads. Each row uses the persisted post title, slug and stable post ID. Non-qualifying, bot, preview, internal and duplicate views are not created. Legacy or historical blog activity remains available in earlier activity logs and is not merged into canonical counts.

Under **Excluded users**, enter a test account's exact **Email or Firebase UID** and select **Add excluded user** to pause new activity logging while that account is signed in. Use **Remove exclusion** to resume tracking. Existing records stay in history. Use the signed-in account during testing so the exclusion applies to it.

**SubscriptionX > LoggerX** broader activity, event filters and CSV export. Private exports safely retain karein. Activity on signed-in and guest sessions can be partial when browser transport is interrupted. Sensitive-looking search phrases filtered. **Refresh** before assuming missing event. Test permanent deletion only with isolated data.

# BloggerX aur editorial content
@overview|RecruitFetchX|/admin/bloggerx|recruit

**AutoBlog** lists discovered items, drafts and published content. **Logs** includes **Manual logs**, **Automation logs**, **Unclassified history**, **All logs**. Discovered notice source input hai; generated row article output; draft editorial review pending; published public. Failed and duplicate states logs se read karein.

1. **Automation settings · ON/OFF**, **Automatic research interval**, **Maximum blogs per cycle**, **Save schedule**. Source quality aur resource availability verify karke enable karein.
2. Inspect pending/running job phase and counts. Queued job waits for scheduler. Use **Refresh** and logs. If interrupted, check whether output already exists before re-running.
3. Pick the **AutoBlog** filter. Edit the related article in the Blog Dashboard editor. Validate title, links and official dates. Use **Publish Now**, **Unpublish** or **Delete** according to the row state.
4. Daily routine: source and drafts review, no duplicates, check quality, publish only after confirmation, then inspect logs and public read when authorized.

**Master Blogger** lists posts across authors for an authorized administrator. Search by title, slug or author, then filter by status. The summary cards show **Total Posts**, **Published**, **Drafts**, **Canonical Views** and separate **Legacy Raw Views**. Canonical views use the same qualifying definition as **Analytics**; legacy raw counters are preserved historical totals and are never added to canonical metrics. **Edit** opens the Blog Editor and returns to BloggerX. Published post slugs are locked to protect existing URLs, analytics and redirects; title and content edits do not regenerate the slug. Review the selected post before choosing **Publish**, **Move to Draft** or **Delete**.

**Analytics** reports canonical blog views for the selected period. The summary shows **Total Views (Canonical)**, **Time Spent**, **Avg Time / View**, **Unique Readers** (confirmed signed-in people and anonymous visitors), **Posts with Activity** and a separate **Published Posts** count. Use **Last 7 days**, **Last 30 days**, **Last 90 days**, **All time** or an IST **From** / **To** custom range, then review **Post-wise** or **Date-wise** tables with search and pagination. A view qualifies only after a published article loads on its canonical `/blog/<slug>` route while actually visible in a non-bot browser; each post counts once per visitor per rolling 30 minutes, and a legitimate revisit after that window counts again. Public blog pages no longer display view counts. Each public card and article has a share control using native sharing where available or a copy-link, WhatsApp, Telegram, Facebook, X and email dialog; share clicks do not open the article card. Reading duration excludes hidden-tab time, and failed loads, previews, admin pages, internal renders, social automation fetches, bots and legacy counters never increment canonical views.

**Automatic research** controls source ingestion, **Automatic blog generation** handles eligible source-to-draft work, **Automatic publishing** handles publish policy. **Publish generated drafts even without independent verification** weakens review and has its own confirmation. Leave it OFF for a manual fact-check workflow. Research interval choices 30 min, 1/2/3/6/12/24 hours (default 6); cycle maximum 1/3/5/10 (default 1). Manual jobs may bypass research interval.

Not all Worker prompts/model/sources are admin controls. User-facing configuration is in this chapter/appendix. Generate, re-render and retries can consume resources. The old `/admin/recruitfetchx` route also opens BloggerX.

# CurrentAffairsX
@overview|CurrentAffairsX|/admin/currentaffairsx|current,current-automation

**Active** shows generated, approved and scheduled articles. **Discovered** shows raw PIB sources, **Published** shows live articles and **Skipped** shows ignored sources. Other tabs include **Analytics**, **Automation**, **Logs** and **Editions**. The header shows **Active articles**, **Discovered** and **Published** counts with **Refresh** and **+ Create Article** controls. Only the selected tab loads its data; **Analytics** loads separately with refresh/cancellation and **Logs** load in bounded pages instead of reading the whole history.

1. **Automation** tab: **Scheduled discovery and generation**, **Automatic publishing**, model/**Save model**, **Daily Article Generation Limit**/**Save limit**. Non-negative integer; default 10, zero pauses automatic generation.
2. Existing 15-minute Worker tick dispatches one daily **5:00 PM IST** generation batch. Inputs newest eligible releases published in same IST day, verified publish dates and duplicate guard. Insufficient sources/failure can yield fewer than cap. IST midnight reset. Existing scheduled publishing is independent. Discovery retries use capped backoff and a heartbeat so a failed or timed-out source cannot stall every future tick.
3. **Discover releases** then inspect **discovered**. **Generate** manual paid action, **Ignore** suppresses, **Retry** reactivates supported skipped record. **Refresh image** re-reads source image.
4. Use **Create Article** for a custom entry or **Edit** for an existing article. Enter title, description and category, format the body in the rich-text editor, and use the MCQ editor to verify four distinct options, the selected answer and explanation. Use **Save draft**, **Restore** or **Regenerate** as appropriate. Verify facts against the official source.
5. Editing or restoring an already published article does **not** overwrite the live page. On **Save draft**, the editor shows a private revision banner and the list shows **Revision saved**; the public ID, slug, publication date, content and analytics stay unchanged until **Publish revision** is confirmed. **Discard revision** removes only the private revision. **Unpublish** is confirmed separately and returns the live article to draft. Errors are shown with their stable error code and HTTP status so failed actions can be retried safely.
6. **Approve**, then **Publish** or **Schedule** with valid future date. **Delete permanently** is offered for eligible unpublished records only. Existing published slugs and article IDs stay stable through edits and revisions. Social generation mode is separate.

Check **Generated today**, **Remaining today**, **Next reset**, **Status** and logs. Timeout, unresolved source date, parse/model failure or quota can pause progress. **Discovered** shows the last 72 hours. The scheduled cleanup permanently removes older discoveries that have no article and are outside an active generation lease. It uses the PIB publication date when available and the discovery time otherwise. Generated articles follow the existing six-month retention policy. Combined-post candidate scans and individual reconciliation work in bounded pages with persisted cursors so a large backlog continues on later ticks rather than being truncated or blocking the scheduler.

**Analytics** shows canonical qualified Current Affairs views only: **Total Views (Canonical)**, **Time Spent**, **Avg Time / View**, **Unique Readers** (confirmed signed-in and anonymous), and **Articles with Activity** for the selected IST range (**Last 7 days**, **Last 30 days**, **Last 90 days**, **All time** or custom **From (IST)** / **To (IST)**). Use **Date-wise** or **Article-wise** tables with search and pagination to inspect results. A view qualifies only after a published article loads on its `/current-affairs/article/<slug>` route while actually visible in a non-bot browser; each article counts once per visitor per rolling 30 minutes, and a legitimate revisit after that window counts again. Reading time counts cumulative visible time only; hidden tabs, previews, admin routes, internal renders, social/automation fetches and duplicate retries do not count. Legacy raw view counters and historical events are preserved separately and never added to canonical metrics; the boundary note explains when canonical collection began.

Public Current Affairs cards and article pages show no view counts. Each card/article has a **Share** control using native Web Share where available or a dialog with the canonical link, copy feedback and WhatsApp/Telegram/Facebook/X/email actions; share clicks do not open the card. The public **Most viewed** list is preserved and uses the canonical top list with safe fallback to listing rows. Listing pagination uses lightweight 24-row pages without sending article bodies, and `/sitemap-current-affairs.xml` uses bounded keyset pagination.

# InstaPublishX aur SchedulerX
@overview|InstaPublishX,PostCentricX,CurrentAffairsModeX,SchedulerX,AutoDetectX,AutoRenderX,AutoComposeX,ApprovalX,AutoPublishX,CarouselGenerator,BlogCarouselGenerator,CurrentAffairsCarousel|/admin/instagram|insta,post-centric,insta-automation

Manual compose sources **Exam updates**, **Blog posts**, **Current affairs**. Select source, **Prepare media**, review caption/time, compose or **Publish now** only intentional public action. **Clear draft** working compose state. **Connect**, **Refresh**, **Publishing history** read/check platform controls.

| Stage | Operator checklist |
|---|---|
| AutoDetectX | **Automatic content detection** plus University notices, Published blogs, Published current affairs. New eligible content after activation; disabled interval is not automatically backfilled. **Scan ... now** explicit read. |
| AutoRenderX | **Render / retry** builds media, **Reset media** resets generated state. Inspect preview, parts and errors before retry. Supported university notice override upload/link/Drive max 2.5 MB upload. **Remove replacement** original source. |
| AutoComposeX | **Generate captions** optionally replaces existing draft captions. Caption limit 2200 chars. Read link and content facts. |
| ApprovalX | **Save edits**, approve/reject/revoke per part. Publishing time (IST) can be blank for auto. Deleting or rearranging slides may invalidate approval; **Delete Image** check resulting order. |
| AutoPublishX | **Transfer approved** queues eligible part. Instagram/Facebook independent. **Verify Facebook connection** requires provider permission. Prior handover says Facebook unverified/disabled. |
| SchedulerX | **Queue & activity**, state, due time and evidence. **Cancel job** eligible jobs. Turning automation off does not cancel scheduled jobs. |
| Reconciliation | **Reconcile unpublished**, **Check Facebook history** for uncertain outcome, **Retry Facebook** when Instagram published and **Retry Instagram** when Facebook published. Avoid publishing a second copy while platform outcome uncertain. |

**Automation settings** includes automatic rendering, composition, approval, queue transfer and platform switches. **Detection interval** 5/15/30/60 min. **Automatic publishing gap** 0/1/5/15/30/60. **Daily automatic publishing limit (parts)** 1–50. **Save settings** multi-step write. Automatic approval requires explicit confidence. Posts already manually reviewed can be excluded.

**Automation settings → Current Affairs Publishing Mode**: In Combined Post mode, follow planned parts and publishing progress in **Posts**, and completed parts in **Published history**. **Recent Combined Parts** remains available in settings. Source articles are excluded from the individual Posts queue. Enable **Facebook publishing** under **Automation settings** for Combined parts to use Facebook. For an older Instagram publication with slides still available, open its record and select **Publish to Facebook**. **Scan current affairs now** queues eligible articles published today (IST) for the next scheduler cycle. Repeat after more articles publish to include them without repeating earlier parts. Once a batch is planned, the scheduler renders one part per cycle. Default cover/closing occupy two slots, so a ten-slide template can hold eight articles per part. Use **Scheduler & Pipeline Status** to check progress. In Individual Post mode, new articles appear in the individual queue. **Delete permanently** is available on the post card and in its details at every stage. Wait for any active publication to finish. For an uncertain result, check both platform histories and follow the confirmation shown in the post. The action removes the Onlibry record, its queue data and unused generated media. Existing Instagram and Facebook publications stay online.

# TemplateStudioX
@overview|TemplateStudioX|/admin/instagram|studio,studio-editor

1. **New template**, or **Duplicate** existing. Set **Name**, slide limit. **Slides and visible layers**, **Content sections > Edit Design**.
2. **Layer**, **Add**, **Copy layer**, **Delete layer**, **Undo**, **Redo** on working design. Position, size, rotation, opacity, fit, image fallback and typography check. Hidden excludes painting. Locked affects editor dragging.
3. **Insert Field**, **Insert Article Image**, **Image source**, **Fit**, **Alignment**, **Font family**. **Live sample source**, **Sample item**, **Render all slides**. Missing source value can leave image blank or use configured fallback.
4. **Save template**, **Export JSON**, **Import JSON**. Save after import and actual preview. **Archive/Unarchive**, **Reset original** stock designs, **Restore version**, custom **Delete** confirmation.
5. **Template assignments** global/category/rotation with **Save assignments**. **Upload carousel & compose** uses media storage and compose workflow. Review before public publish.

**Invalid template name or slide limit**, **Invalid typography**, **Invalid image styling**, **Text overflow in layer**: check inputs against schema, shorten text, expand box, adjust fonts and confirm preview. Template changed conflict: reload revision before retry. Render fitted text can shrink down to its minimum; strict render may stop when still overflowing.

# AdsManagerX
@overview|AdsManagerX|/admin/adsmanagerx|ads

AdsManagerX V3 uses a SubscriptionX-style workspace organized into nine tabs: **Overview**, **Ad Providers**, **Pages & Placements**, **Creative Studio**, **Campaign Manager**, **Device & Responsive**, **Subscription & Ad-Free**, **Analytics & Reports**, and **Settings & Diagnostics**. **Reload** discards unsaved edits, **Save Changes** validates and publishes a versioned snapshot (around one minute propagation), and **Unsaved Changes** warns before edits are lost.

**Pages & Placements** lets you select any website page (Home, Blog Articles, Blog Listing, Current Affairs Articles, Current Affairs Listing, File Library, PDF Reader, Books & SmartReaderX, Mock Tests, Quizzes) and manage its placements in display order. For each placement you can toggle **Active**, reorder the **Advertising Provider Priority** chain (**Adsterra** with specific unit or **Auto**, **Personal Ads** with optional campaign, or legacy **Google Ad Manager**), set **Visible on Devices**, **Max Width**/**Max Height**, **Display Schedule & Frequency Caps**, **Preview**, or click **Edit Creative** / **Create Personal Ad** to jump directly into **Creative Studio**.

**Creative Studio (Personal Ads)** provides a three-panel editor with **Simple** and **Advanced** modes: properties on the left (**Creative Name**, **Format** `Promo Card` or `Pure Image Banner`, **Status** `Active`/`Draft`/`Paused`/`Archived`, **Desktop / Primary Image URL**, **Mobile Image URL**, **Destination URL**, **Layout Variant** `Split`/`Card`/`Overlay`/`Compact`, **Headline**, **Description**, **CTA Button Text**, plus styling, colors, alignment, focal X/Y, border radius and overlay opacity), a live responsive preview across **Mobile (390px)**, **Tablet (768px)**, **Laptop (1280px)** and **Desktop (1440px)** in the center, and dimensions, schedule and **Assigned Campaigns** on the right. Use **Campaign Manager** to group creatives, set **Priority (1–100)** and **Visitor Eligibility** (`All Eligible Visitors`, `Free Visitors Only`, `Non-Ad-Free Users`).

**Subscription & Ad-Free** integrates directly with SubscriptionX (`evaluateAccess` + `activePlanIds`). Configure global rules (**Hide third-party ads for Ad-Free subscribers**, **Also hide Personal Ads for Ad-Free subscribers**, **Treat system notices separately from advertising**, and **When entitlement check fails or is loading** fail-closed gate to prevent ad flicker), map each live SubscriptionX plan to **Hide Third-Party Ads** and **Hide Personal Ads**, and verify behaviour using the **Subscription Eligibility Testing Simulator** (Free Visitor, Active Ad-Free Subscriber, Paid Subscriber with Ads Allowed, Expired, Cancelled, Pending Payment, Loading Gate).

**Ad Providers** manages **Adsterra** (**Publisher ID**, **Approved domain**, **Allowed script hosts**, write-only **Publisher API token**, **Sync Adsterra**, **Load Adsterra Report**, **Clear Stored Token**, and dashboard `GET CODE` **Verify Match**), **Personal Ads**, and legacy **Google Ad Manager**. Eight supplied units start **pending** verification and **inactive**; unverified or intrusive entries (Smartlink/Popunder) remain in **Quarantined Entries** and never execute. Keep `public/ads.txt` unchanged unless Adsterra supplies a verified seller line; preserve the existing Google AdSense line.

**Device & Responsive** configures **Mobile** (0–767), **Tablet** (768–1199), **Laptop** (1200–1439) and **Desktop** (1440+) breakpoints and includes the **Breakpoint Simulator**. **Analytics & Reports** shows LoggerX impressions, requests, clicks, no-fill, fill rate and CTR with **Export CSV** (distinct from Adsterra API reporting). **Settings & Diagnostics** holds **Master Advertisements Enabled**, **Emergency Kill Switch**, **Preview Mode**, **PDF Reader Page Interval** (5, 10, 15, 20), **Provider Timeout (ms)**, and **Configuration Version History & Rollback**.

Premium, purchased content, active exams, preview and ad-free subscription protections are checked before provider requests. Mock test and quiz placements (`mock_test_start`, `mock_test_result`, `quiz_test_start`, `quiz_test_result`) never render inside active examinations or over questions, answer options, timers, navigation or submit controls—only on eligible listing, pre-start transition and completed result surfaces, and users proceed immediately without waiting when an ad is unavailable.

For post-deployment verification and troubleshooting: confirm `GET /api/adsmanagerx` returns sanitized configuration without exposing `ADSTERRA_PUBLISHER_API_TOKEN`, verify that disabled, unverified, outside-schedule, frequency-capped or width-overflow placements collapse to zero height/width with no gap, and verify that **Approved domain** matches `onlibry.in` before turning off **Preview mode**. Empty space usually means eligibility, inventory or an ad blocker, not a failed save. **Settings unavailable. Reload after deployment.** means check the config gateway first. Specific placement defaults are in the appendix.

The **books catalog**, **books details**, and **books reader** placements start off. In a Books-enabled environment, enable only the placements you want and save settings. The public catalog uses the site ad-free rules. Book details and the reader check the book's SubscriptionX ad-free benefit. Restricted books and their samples have no reader ads.

# Home Editor, Notice & Feedback aur blog CMS
@overview|HomeEditor,NoticeFeedback,BlogDashboard,CreatePost,EditPost,HtmlEditor,PublishPanel|/admin/home,/admin/notice-feedback,/blog/dashboard,/blog/create,/blog/edit/:id|home,notice,blog,blog-create

**Quick Access Buttons**, **Small Links**, **Categories**, **Notifications** and **HomeSliderX V2.0** are the Home Editor tabs. Select a tab, fill the form and choose **Add**, **Update** or **Create**. Use **Cancel** to discard form edits. Reordering buttons and cards changes public order. Confirm the exact row before deleting. Manage all banners through **HomeSliderX V2.0 → Manage Slides**. Review the notification category, content, pin and publishing state. In **Notice & Feedback**, use the type filter, **Refresh**, **Mark as read**, **Newest notices** and **Older notices**.

The notification form and icon picker open in viewport dialogs. Scroll the form to reach its fields. The Create, Update and Cancel controls remain visible while scrolling. Press Escape to close an idle dialog. HomeSliderX keeps your current banner and device preview when you switch Home Editor tabs. When saving a template or Brand Kit asset, enter its name and category in the same dialog.

**Blog Dashboard** is related signed-in workspace outside admin sidebar. **Create New Post**, **Edit Post**, title, metadata and asset inputs, HTML editor, preview and **Publish** panel. Save drafts and review source accuracy before publish. Blog Dashboard shows **Legacy raw views** only as a separate historical counter; canonical blog metrics are in BloggerX **Analytics** and **Master Blogger**. Published posts lock their slug and show a read-only field; unpublished drafts may change it to a unique lowercase slug. Duplicate or invalid slugs return an inline error and do not navigate or save. Status and owner permissions affect edit/unpublish/delete. **Post Not Found** check exact ID, authorization and record status. Blog CMS HTML layouts do not use Instagram JSON for article publication. Saved TemplateStudioX pack can render article as a social carousel later.

# HomeSliderX V2.0
@overview|Workspace,Studio,Canvas,Inspector,Fields,SettingsPanel,SliderNav,SourceEditor|/admin/home|homesliderx

Open **Home Editor → HomeSliderX V2.0**. Start with **New banner**, apply one of the 22 editable templates or use **Manage Slides → Create editable draft** to upgrade a legacy card. Existing cards serve until an eligible published replacement takes over. Use **Save draft** to persist edits, and **Preview** to test them before publishing.

**Visual Banner Studio** has **Elements**, **Layers**, **Media**, **Brand Kit** and **Templates**. Drag elements into place. Drag the handles to resize and rotate. Shift-select elements to group, align, distribute, copy or duplicate them. Use the layer list to lock, hide and reorder elements. **Grid**, **Snap**, **Rulers**, **Zoom** and **Fullscreen** help position elements. **Undo** and **Redo** apply to the draft. The studio saves valid edits after a short pause and offers local recovery when possible.

Edit Desktop, Laptop, Tablet, Mobile or Custom. **Canvas dimensions** controls width, height, padding and the custom breakpoint. Desktop, Laptop and Tablet default to a shared 2.69:1 frame ratio (1440 × 535, 1024 × 381 and 768 × 286). Frame height follows the actual banner width and saved slider settings. Layer boxes and positions scale across the full frame. Text and strokes scale proportionally, and media uses its chosen fit. **Auto Responsive** generates proportional laptop and tablet layouts from Desktop. **Copy layout** makes a device-specific copy. **Match frame ratio** applies the configured responsive ratio to the current draft canvas while preserving horizontal placement and vertical proportions. Use **Preview viewport** to inspect a chosen width.

Mobile Standard is 390 × 192 and Compact is 390 × 160. Set custom dimensions in **Canvas dimensions**. Choose **Optimize Mobile Layout**, compare the original and proposed designs, and apply the draft when ready. The action resizes and reflows the copy, artwork and links, and hides decorative layers where needed. **Undo** reverts the draft change. **Reset layout** restores mobile inheritance. Existing published layouts keep their saved dimensions until replaced.

In **Slider Settings**, use the collapsible **Live device preview** to inspect Desktop, Laptop, Tablet portrait and landscape, Mobile and custom widths with real rendered size and ratio. **Responsive dimensions** sets the shared ratio preset (16:9, 21:9, 3:1, 2.69:1, 4:1 or custom 1–6), linked or per-device overrides, height mode and bounds, container/max width, padding, margins and gap. **Device visibility and columns**, **Slider behaviour**, **Navigation controls**, **Advanced appearance** and **Mobile layout** cover device visibility, playback, keyboard and reduced-motion options, placement, sizing and colors for arrows and dots, background, overflow, shadow, border, radius, image fit, and the mobile height at a 390 px banner width. Use 0 to follow the design. Rendered minimum and maximum heights bound the frame and its responsive layer positions. The per-slide mobile target overrides the global height. **Mobile nav position** selects an outside row or an inside footer below the artwork. Invalid values show an error; **Restore last saved** and **Reset to defaults** are available before saving.

**Template Library** previews each built-in template across devices. Import or export JSON and canonical HTML, apply a template to an existing design, save a new template, and rename, categorize or delete reusable copies. Two layered MBA free e-book promotions include the official Onlibry logo and link to Books Collections. **Media Library** uses the shared image library. **Brand Kit** inserts Onlibry colors, gradient, logo, text and button styles, and saved groups.

Use **JSON** or **HTML** to validate, format, copy and preview a draft, then apply the valid source. Banner JSON can use up to 800 KiB (819,200 UTF-8 bytes) for autosave, publishing and reusable designs. The HTML editor accepts the canonical authoring structure. **PNG** and **WebP** export still artwork. Remote media needs export-compatible CORS. The shared renderer supports headings, paragraphs, rich runs, images, SVG and QR images, buttons, links, icons, shapes, badges, dividers, cards, countdowns, video, patterns, containers and dynamic text.

In **Scheduling and Targeting**, enter ISO start and expiry timestamps with an offset. Daily hours use the selected timezone and support overnight windows. Choose an audience and eligible devices. **Publish / schedule** writes a separate immutable snapshot. Use **Version History** to save a checkpoint, restore the draft or publish a previous version. **Slider Settings** controls carousel timing, transitions, arrows, dots, progress, pause behavior, navigation, layout, visibility and ordering. Edited values persist after **Save slider settings**. The carousel groups **Previous banner**, slide indicators and **Next banner**. Set autoplay and pause behavior in **Slider behaviour**. A blank Custom canvas falls back to the standard device layout, including in live previews.

**Analytics** shows aggregate impressions, estimated unique tab sessions, button and link clicks, device performance and CTR by UTC date. Export CSV or confirm a reset. **Dynamic variables** live-load published book totals, free books, visible files, catalog mock tests and quizzes. Enter a fallback for unavailable values.

The repository's HomeSliderX admin manual includes the full properties reference, JSON schema, canonical HTML examples and release limitations.

# IndexX SEO aur sitemap
@overview|IndexXDashboard|/admin/seo|index

Tabs **Overview**, **Keywords**, **Pages**, **Daily**, **Devices**, **Countries**, **Sitemaps**, **URL Inspection**. Start date/property and source connection status check karein. Compare top pages and terms. Sitemap published routes vs submitted provider records distinguish karein. Inspect canonical public URL and verify indexing state in Search Console when authorised. Empty time series may be delayed, upstream unconfigured, or no results. 401/403 check user/allowlist/property. Public collection SEO metadata is edited in FileCollectionsX. No arbitrary user-facing server redirects/environment editor discovered.

# Automation schedules and operations
@overview|||

| Workflow | Tick or trigger | Owner verification |
|---|---|---|
| Current Affairs discovery and retention | Blog Worker every 15 min UTC | Verify official PIB and logs. |
| Current Affairs generation | Daily 17:00 IST in that tick | Limit and remaining, same-day PIB, completion. |
| Article publication | Scheduled due work during maintenance | Approved article timestamp and publication state. |
| RecruitFetchX / AutoBlogX | Blog Worker every 5 min, research schedule settings apply | Pending phases and cycle cap. |
| InstaPublishX / SchedulerX | Production every 2 min, detection and publishing settings additionally gate | Queue due time and each platform outcome. |
| Combined Current Affairs post | Saved IST cutoff, existing compose pipeline | Mode plus approved parts and state. |
| AlgorithmX | SubscriptionX hourly minute 17 UTC | Trend status. Manual refresh is a separate operation. |
| Exam extraction / explanations | Eligible queue request | Jobs, retries and specific needs-review. |
| Razorpay settlement | Verified callback/webhook and reconciliation | Captured order and per-resource grants. |

### Resource usage and normal operations

Vercel serves React and authenticated gateway. Cloudflare Workers/D1 serve catalog, commerce, logging and automation; R2 stores PDFs/assets. Firebase Auth handles accounts and Firestore backs some config/records. Cloudinary hosts applicable rendered social media. Google and Meta service checks require their provider availability. Gemini extraction/generation/verification can consume paid credits. No single global quota-reset control is an admin feature. Use provider consoles to review usage.

| Cadence | Checklist |
|---|---|
| Daily | Review Admin badges, notices, draft approval, 5 PM batch, pending payment issues and scheduled posts. |
| Weekly | Review trends, search quality, SEO coverage, duplicate/failed jobs, activity logs and sampled access. |
| Monthly | Reconcile subscription expiry, settings/backups, storage usage, retention and template versions. |
| Low-resource | Keep manual approval, small imports, scoped filters, default cache, sampled render previews and targeted retries. Avoid repeated scans or unnecessary rebuilds. |

### Emergency troubleshooting

| Symptom | First action |
|---|---|
| Vercel HTTP 402 DEPLOYMENT_DISABLED | Team owner checks provider fair-use/billing. Do not bypass production restriction. Wait for documented restoration then verify own authorized routes. |
| Missing sidebar or HTTP 401/403 | Confirm signed-in admin identity and allowlist. Retry only after account permission fixed. |
| D1/AI quota exhausted | Stop repeated rechecks. Review provider quotas, then retry a single scoped eligible job. |
| Duplicate content | Compare external source ID and existing publication evidence before creating another job. |
| Publication uncertain | Look for actual platform permalink, reconcile before retry. |
| Payment successful but locked | Capture and exact order-user-file check, confirm grant and expiry, never immediately charge again. |
| Wrong exam key | Review official evidence, fix draft and publish a new version. Prior submissions remain version-scoped. |
| PDF branding wrong | Check stored processed PDF preview and template default, rerun original in fixture. Old published binaries are left intact. |
| Delete risk | Verify source/UID/filters/count and dependent records. Cancel if target uncertain. |

[Onlibry](https://onlibry.in) · [Vercel](https://vercel.com/dashboard) · [Cloudflare](https://dash.cloudflare.com) · [Firebase](https://console.firebase.google.com) · [Razorpay](https://dashboard.razorpay.com) · [Search Console](https://search.google.com/search-console) · [Meta Business Suite](https://business.facebook.com)

# JSON aur template creation guide
@overview|||

JSON mein keys aur strings double quotes mein, number aur boolean quotes ke bahar. Object curly braces, array square brackets. Comma items ke beech. Last item ke baad extra comma mat rakhein. PDF placeholder single braces **{title}**. Instagram double braces **{{title}}**. Placeholder string ke andar likhein.

1. Desired system ke minimum working example se shuru karein.
2. Insta template pack ki seven base role keys retain karein, even when background-only. One slide ke liye cover and closing configuration limit ke saath match karein. Multi-slide plans source and roles se build hote hain.
3. Ek property change, actual local preview, then validate copy. **Import JSON** sirf TemplateStudioX ka visual-template route. PDF examples ko editor fields manually set karein.
4. Set default/assign category after rendered sample and overflow check. Image missing check legitimate source entity data and fallback. Pack example mein site example URL, valid colors and size boundary keep karein.
5. **Export JSON** se secure editable backup. Template revision conflict mein latest reload/restore. Legacy source data ko wipe karke template issue repair na karein.

| System | Shape aur compatibility |
|---|---|
| Instagram | Pack > seven role slides > layers; optional sections/visibility/layout. Recruitment/blog, Current Affairs, university, quiz/mock and manual source supported according to fields available. |
| PDF | Internal flat design object. Header/footer/logo/watermark, margins/borders and page variables. No JSON import/export UI. |
| Homepage Slider | Existing record with image_url template:key. Six presets. No variable parser or arbitrary JSON pack upload. |
| Blog/notice legacy helper | Built-in HTML/canvas layout utilities; current saved visual packs drive shared carousel path. No separate general-purpose JSON uploader. |
| Exam/collection | Operational import JSON, distinct from template formats. |

Template creation cheat sheet: **shape** fill rectangle, **text** wraps/fits inside its box, **image** URL/field with fit and optional rounded corners; bigger density reduces readable text. Headers, footers, logo, charts or images are render compositions; do not invent unsupported layer types. Full values and limits follow in JSON dictionaries.

### Admin dialogs

Admin dialogs use the shared modal surface. The title and close control stay visible while the dialog body scrolls; action buttons supplied in the footer stay visible as well. Use the close button or Escape to close when the workflow allows it. Clicking the backdrop closes only dialogs that permit it. The page behind a modal is inert until the dialog closes, and keyboard focus returns to the control that opened it. Long forms remain inside the viewport on small screens and browser zoom.
