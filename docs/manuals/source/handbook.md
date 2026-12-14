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
@overview|BookAdmin,ChapterWorkspace,SourceWorkspace,ImportWorkspace,BookDialogs,BookLinksEditor,MediaLibrary,BulkImport|/admin/books|books

Open **BookAdminX → All books** to search by title, slug or category. Filter by status and access, sort the list, or select and archive multiple drafts. Each row has an **Actions** button for editing, previewing, duplicating, exporting, publication, version history and deletion.

1. Choose **Create book**. Start with an empty book or a template, or import a file or paste JSON or structured HTML. Enter the title and review the generated slug under **Advanced information** before creating the draft.
2. In **Book structure**, choose **Add chapter / unit**. Give it a title, choose its position and optionally add a number, description and introduction. Select a chapter to add or move topics. Choose **Add section** or **Add theory** to create content directly in a chapter overview or in a selected topic.
3. Choose **Add question**, select a chapter and topic, enter the prompt and answer, and select a type. Multiple-choice questions need choices and a correct option. Use **Rich question blocks** and **Rich answer blocks** to insert tables, equations, formatted steps or uploaded images. **Save & add another** keeps the destination and question type. Select a question in the topic list to edit, reorder, move or duplicate it.
4. Select **Whole book**, a chapter, a topic or a question, then choose **JSON Editor** or **HTML Editor**. Use **Validate**, **Preview content** and **Apply changes**. Keep existing IDs whenever editing published content. Open **Examples & schema** for copyable full-book, chapter, topic, question, answer and spreadsheet examples. From a selected question, use **Answer JSON** or **Answer HTML** for answer-only edits.
5. Choose **Import** and set the scope, destination and operation. Paste JSON or HTML, or upload a source file. The importer detects either format and accepts Markdown code fences. Ordinary HTML headings, paragraphs and lists become content blocks. For new drafts, the first HTML heading can supply the book title. A JSON content object with a units array can omit the default schema version and book type. Use the **Smart Validator** panel inside the JSON/HTML editors and Import dialog to run single-pass diagnostics in **Strict**, **Smart**, or **Auto-Fix** mode. Click **Go to Error** to jump to and highlight the affected line, **Fix This Issue** or **Fix All Safe Issues** to apply deterministic safe fixes (syntax repairs, block type aliases, Markdown-to-rich-text formatting, nested HTML/SVG escaping, ID preservation/deduplication, and safe splitting for oversized topics/paragraphs/lists/tables), **Preview Corrections** to inspect before/after diffs, and **Undo Corrections** or **Restore Original** at any time. All corrected output is re-validated strictly before **Import Validated Content**. For XLSX, CSV, TSV or structured text, map columns and review the accepted and skipped rows. Replacements require confirmation. Use **Export** to download the selected content as JSON or HTML, or use the source editor to copy it.
6. Use **Draft preview**, then **Save draft** and **Publish saved draft** or **Publish update**. Save and publish are separate operations. In **Settings → Versions**, use **Copy to draft** to restore an earlier publication for editing and review.
7. Open **Delete book** from the row actions or editor menu. Review chapter, topic, question, version, PDF and dependency counts. Unpublish live titles before deletion. Books with protected student records or commercial dependencies require retirement review. For eligible books, enter the exact slug and choose **Permanently delete**.

The published cover is visible to every visitor. Keep private diagrams in managed image blocks. Imported IDs must be unique within the destination book. Imported managed images and covers need their original assets available in the destination library. Pricing, reader progress and publication history are managed separately from source files.

Open **Book access and price** to copy the Book ID, choose **Free** or **SubscriptionX or purchase**, and set the individual price in rupees. A zero price limits restricted reading to SubscriptionX grants. Paid individual purchases always include reading. Use the separate options to include PDF downloads or offline access in new purchases. Choose **Save book access** to apply the settings to the current publication. Existing orders retain the terms captured at checkout.

Use **Public sample** in the book draft when you want visitors to see an excerpt without reading access. Save and publish the draft to make this plain-text excerpt visible on the details page. Leave the sample blank to omit the excerpt. For a restricted book, upload book images to **Media** and insert them as managed images.

Open **BookAdminX → Settings** to set the starting template, reader theme, text size, width, line spacing, ad and sample defaults, sync delay, reading access, PDF purchase benefit, free offline copies, paper and PDF template. Choose **Save Books settings** to apply them to new drafts. Choose **Use Books default** when creating a book, or pick another template. Existing drafts can override the reader and sample choices under **Reader and preview settings**. Changes take effect on the next publication. AdsManagerX eligibility and SubscriptionX entitlement checks still apply.

In **Service limits**, change the maximum upload size, the number of PDF render attempts or how many published versions each book keeps. Upload and render limits apply to subsequent service operations. A version limit of zero keeps all history; any other value prunes older published snapshots and their queued PDF jobs the next time that book is published, and the live version is never removed. Use **Reload saved settings** to resolve a conflicting settings save.

Open **Book activity** in a draft to see the last 30 days of recorded activity for that title. Reader totals count signed-in users once per day for each activity and location. PDF render totals record completed generation. The report shows counts and keeps notes and highlighted text in the reader's private study state.

The public library opens on **For You**. Use **Collections** to browse published groupings or **All Books** for title, author and educational metadata search, filters and sorting. **My Books** opens saved and in-progress titles. The reader toolbar opens contents, in-book search, zoom, fit width, appearance and study tools. The document remains selectable and accessible.

Open **Settings → PDF** in the book editor, or open PDF settings in a reusable template. Choose **Textbook**, **Study notes**, or **Exam practice**, then set paper size and orientation. Type the header and footer as plain text. Available variables are `{{title}}`, `{{category}}`, `{{slug}}`, `{{version}}`, `{{date}}`, `{{author}}`, `{{language}}`, `{{edition}}`, `{{page}}` and `{{pages}}`. Turning off **PDF page numbers** suppresses both page variables. Save and publish the draft to apply its settings. Readers with PDF permission use **Prepare PDF** and then **Download PDF**. Rendering embeds up to 40 managed images totaling 8 MiB, including the cover. Images linked to external sites appear as links in the PDF.

Use **Allow offline copies of this free book** in **Book access and price** to offer offline reading for a free publication. Restricted offline access comes from a SubscriptionX grant or an individual purchase that includes it. Readers choose **Save for offline reading** and open the copy from **Offline books**. Managed images are included within the same 40-image, 8 MiB limit. Restricted copies require online renewal within 24 hours or sooner if access expires. Free copies need renewal within seven days. When the device reconnects, authorized learner progress syncs and withdrawn copies are removed when checked.

Readers can select plain passage text and choose **Highlight selection**. **Highlights in this topic** lists and removes saved passages. **Study overview** shows completion, bookmarks, notes and highlights. On reader pages, open **Study tools** beside the reading canvas to see progress, bookmarks, notes and highlights together while reading. **Reader settings** chooses theme, text size, line spacing and reading width, including **Full width** for wide screens. If revised text no longer matches a highlight, SmartReaderX skips that highlight in the new publication.

Choose **Continuous reading** in **Reading mode** to open successive topics on the same page. Use **Continue with** at the end of a topic to load the next one. Completion, bookmarks, notes and highlights remain available on the loaded topics.

Open **Related exams and collections** in the Visual Editor. Select **Load published practice exams**, find a mock or quiz, and link it. Enter the final part of a published collection's URL in **Published collection URL slug**, then choose **Link file collection**. Save and publish the draft. Readers find the links on the details page, and linked collection pages list published books.

Readers signed in to SmartReaderX can use **Report an issue in this topic**. In **Notice & Feedback**, filter to **Book issues** and check the publication version and topic before editing. In **User Activities**, select **Book read** to see meaningful reading events. The Books sitemap includes free published titles and restricted titles with a public sample. Global search matches public book titles and categories.

Use the drag handle or the Move buttons to reorder items. **Undo edit** and **Redo edit** apply to recent visual changes in this editing session. Turn on **Autosave draft** to save valid changes after a short pause. Resolve any error or editing conflict before attempting another save.

Choose a block type for fields such as table cells, list items, image descriptions, an HTTPS image URL, or a same-site link. Enter TeX in an equation block or paste SVG source into the SVG block. Rich text offers formatting buttons for selected text. Preview HTML and SVG to check how the allowed markup renders.

In JSON or HTML mode use **Import** to load the corresponding structured content file into the draft editor and **Export** to download it. Check imported content in Draft preview and save it before publishing. Restricted books use uploaded managed images. Free books can also use external HTTPS images.

Open **Media** to search, filter, preview or upload images. In a topic, open **Add an uploaded image** to use an existing asset or upload one. Edit alternative text, caption, alignment and size in the image block. Retirement is available only when no draft, template or publication references the asset. Retired bytes are retained for safe recovery.

Open **Templates** to preview or duplicate **Textbook**, **Question and Answer**, **Previous Year Questions**, **Study Notes**, **Formula Book**, **MCQ Practice**, **Revision Book**, **Current Affairs** or **Custom Book**. For a reusable template, set the starting structure, contents label, reader defaults and PDF preferences. Choosing a template when creating a book copies its content and settings into the new draft.

In SubscriptionX **Package Maker**, use Book ID for an exact publication family or configure a dynamic book rule. The course, university, examination, language, subject and subcategory conditions use metadata from the current publication. Book tag conditions match whole tags, case-insensitively. Test matching and excluded books before offering a package. Set reading, PDF, offline and ad-free benefits independently. In AdsManagerX, review **Books catalog**, **Book details** and **Book reader** placements. Restricted titles suppress details and reader advertisements.

Open **Bulk import** in the Visual Editor. Use the sample file to prepare XLSX, CSV, TSV or pipe-delimited text, or choose canonical JSON or HTML. Review column mapping, group names and the validation report. Append accepted rows or explicitly confirm replacement. Review the edited draft before publishing.

An editing conflict means another save, publication or status change ran first. Copy any unsaved work before refreshing and review the newer draft before applying your changes.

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
| JSON | Question array or questions/rows wrapper; option object IDs or named option columns. Draft accepts questions + scheme. Valid sample appendix. |
| DOCX/TXT/MD | Q1., A), B), Answer: B, optional Explanation. Unstructured text may require queued extraction. |
| PDF or image | Legible question source, queue through **Queue Gemini AI Extraction**. **Check job**, **Recent import jobs**, **Open Extracted Draft in Editor**. |

**Browse & Edit Questions**, filters, **Add Question**, ordering, **Save Draft Changes**, **Full Review** form. **Advanced: Raw Exam JSON > Save Raw JSON Draft** advanced full draft only; keep backup and use parser example first. Marking question/section/paper precedence inspect karein. Bilingual controls applicable question ki translation update karte hain.

### Exam workspace tabs

- **Exams** summary, Category/Publication status, view/edit, duplicate, publish/archive controls.
- **Create New Exam** internal MockCreatorX. **Google Sheet**, **PDF using AI**, **Excel or CSV**, and **Create manually**. Import fields and recent jobs depending on source. PDF mode exposes queued extraction and official source evidence. **Google Sheet URL or ID > Import**.
- **Exam editor** (internal Review drafts): title/settings, sections, list of questions, preview and publication. Conditional **Preview original PDF region** compares extracted content with crop. **Hide Hindi** affects editor visibility. **Save Changes** and **Save Draft** persist the selected draft.
- **Advanced question tools** (Question Bank): kind/state and search filters, **Refresh**, **Next Page**, **Open Full Paper Editor** and QA. Source quality issues can require explicit paid verification, not automatic approval.
- **Test an attempt**: **Start admin test attempt**, **Resume saved attempt**, **Save answers**, **Submit**. Use a training draft, not a live student's record.

### Explanations and audit

From owned submitted result **ⓘ Explanation** is on demand. Admin per-question actions **Generate explanation**, **Generate**, **Regenerate**, **Retry**, **Approve**, **Invalidate**, **Save manual** current status ke hisaab se. Creation, import or publish does not bulk-generate explanations. **Retry extraction** / **Retry source checks and audit** last error and quota read karke run karein. Spreadsheet conversions, invalid options, mismatched languages, PDF crop sourcing and disputed keys pe specific review karein. Official results and timestamps read-only preserved except supported owner operations. Student traffic cutover authorized release gate mein hai.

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

**Troubleshooting.** Paid but locked: check exact payment/UID/item, captured status, grant scope, expiry and partial fulfillment. Replay should be idempotent. Second checkout mat open karein. Failed verification or webhook conflict provider record se reconcile. Refund and revoke different effects. Ad-free, download and reading separate permissions.

# Users, User Activities aur LoggerX
@overview|UsersManager,UserActivity|/admin/users,/admin/user-activity|users,activity,activity-confirm

**Users > Search** UID/email related lookup; **All users**, **Load more** paginated. **Enable**, **Disable**, **Revoke sessions** selected account. Confirm target UID. Disabled/revoked account can require login again. Entitlement and role change separate procedures.

**Log source** use **LoggerX** or **Earlier activity logs**. **Activity type**, **Account**, **Firebase UID**, **Search details**, **From (IST)**, **Through (IST)** and **Apply filters**. **Load more** snapshot pagination. Single **Delete > Delete permanently**. Bulk **Delete filtered logs > DELETE > Delete permanently**. Source, target count and filters check karein. Only supported activity records; official exam attempts, saves, purchases and unrelated audit history scope se bahar hain. Earlier result history depends on durable logged events.

**SubscriptionX > LoggerX** broader activity, event filters and CSV export. Private exports safely retain karein. Activity on signed-in and guest sessions can be partial when browser transport is interrupted. Sensitive-looking search phrases filtered. **Refresh** before assuming missing event. Test permanent deletion only with isolated data.

# AutoBlogX aur editorial content
@overview|RecruitFetchX|/admin/recruitfetchx|recruit

**Blogs** discovered/result items, drafts and published content. **Logs** includes **Manual logs**, **Automation logs**, **Unclassified history**, **All logs**. Discovered notice source input hai; generated row article output; draft editorial review pending; published public. Failed and duplicate states logs se read karein.

1. **Automation settings · ON/OFF**, **Automatic research interval**, **Maximum blogs per cycle**, **Save schedule**. Source quality aur resource availability verify karke enable karein.
2. Inspect pending/running job phase and counts. Queued job waits for scheduler. Use **Refresh** and logs. If interrupted, check whether output already exists before re-running.
3. Pick **Blogs** filter. Edit related article in Blog Dashboard editor. Validate title/links and official dates. **Publish Now**, **Unpublish**, **Delete** according to row state.
4. Daily routine: source and drafts review, no duplicates, check quality, publish only after confirmation, then inspect logs and public read when authorized.

**Automatic research** controls source ingestion, **Automatic blog generation** handles eligible source-to-draft work, **Automatic publishing** handles publish policy. **Publish generated drafts even without independent verification** weakens review and has its own confirmation. Leave it OFF for a manual fact-check workflow. Research interval choices 30 min, 1/2/3/6/12/24 hours (default 6); cycle maximum 1/3/5/10 (default 1). Manual jobs may bypass research interval.

Not all Worker prompts/model/sources are admin controls. User-facing configuration is in this chapter/appendix. Generate, re-render and retries can consume resources. Historical separate RecruitFetchX Worker retired; existing route name remains.

# CurrentAffairsX
@overview|CurrentAffairsX|/admin/currentaffairsx|current,current-automation

**active** generated draft/approved/scheduled, **discovered** raw PIB source, **published** live, **skipped** ignored, **automation**, **logs**, **editions**. 44 discovered sources and 10 generated articles were different historical counters recorded in handover, not current live values.

1. **automation** tab: **Scheduled discovery and generation**, **Automatic publishing**, model/**Save model**, **Daily Article Generation Limit**/**Save limit**. Non-negative integer; default 10, zero pauses automatic generation.
2. Existing 15-minute Worker tick dispatches one daily **5:00 PM IST** generation batch. Inputs newest eligible releases published in same IST day, verified publish dates and duplicate guard. Insufficient sources/failure can yield fewer than cap. IST midnight reset. Existing scheduled publishing is independent.
3. **Discover releases** then inspect **discovered**. **Generate** manual paid action, **Ignore** suppresses, **Retry** reactivates supported skipped record. **Refresh image** re-reads source image.
4. **Edit** Title, Description, Category, Body, MCQs. **Save draft**, **Restore** previous version, **Regenerate** draft after confirmation. Body and MCQ facts verify against official source.
5. **Approve**, then **Publish** or **Schedule** with valid future date, **Unpublish** public record to draft. **Delete permanently** eligible unpublished records only. Social generation mode is separate.

Check **Generated today**, **Remaining today**, **Next reset**, **Status** and logs. Timeout, unresolved source date, parse/model failure or quota can pause progress. **Discovered** shows the last 72 hours. The scheduled cleanup permanently removes older discoveries that have no article and are outside an active generation lease. It uses the PIB publication date when available and the discovery time otherwise. Generated articles follow the existing six-month retention policy.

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
| Reconciliation | **Reconcile unpublished**, **Check Facebook history** for uncertain outcome and **Retry Facebook** when allowed. Avoid publishing a second copy while platform outcome uncertain. |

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

**Master advertisements** default false. Each placement checkbox separately controls render eligibility. **PDF interval** allowed 5, 10, 15, 20 pages, default 5. **Save settings** message indicates around one minute propagation. Premium/purchased/active exam protections apply through placement integration. Empty space can be inventory or eligibility, ad blocker, account scope, not necessarily failed save. **Settings unavailable. Reload after deployment.** means check existing config gateway first. Specific placement defaults in appendix.

The **books catalog**, **books details**, and **books reader** switches start off. In a Books-enabled environment, choose the placements you want and save settings. The public catalog uses the site ad-free rules. Book details and the reader check the book's SubscriptionX ad-free benefit. Restricted books and their samples have no reader ads.

# Home Editor, Notice & Feedback aur blog CMS
@overview|HomeEditor,NoticeFeedback,BlogDashboard,CreatePost,EditPost,HtmlEditor,PublishPanel|/admin/home,/admin/notice-feedback,/blog/dashboard,/blog/create,/blog/edit/:id|home,home-slider,notice,blog,blog-create

**Quick Access Buttons**, **Small Links**, **Categories**, **Notifications**, **Slider Cards** are the Home Editor tabs. Select a tab, add/edit form, fill label/icon/URL/category/order as applicable, use **Add/Update/Create**, **Cancel** discards form. Move buttons/card reorder affects public order. Delete confirm exact row. Slider Cards support image upload/URL or gradient preset. **Remove template** clears selection. Notifications category, content, pin/publish state need review. **Notice & Feedback** type filter, **Refresh**, **Mark as read**, **Newest notices**/**Older notices**. Mark as read does not delete messages.

**Blog Dashboard** is related signed-in workspace outside admin sidebar. **Create New Post**, **Edit Post**, title, metadata and asset inputs, HTML editor, preview and **Publish** panel. Save drafts and review source accuracy before publish. Status and owner permissions affect edit/unpublish/delete. **Post Not Found** check exact ID, authorization and record status. Blog CMS HTML layouts do not use Instagram JSON for article publication. Saved TemplateStudioX pack can render article as a social carousel later.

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
