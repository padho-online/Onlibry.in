# Step-by-Step Google Sheets Setup Guide — ExamBulkX V1.0 & BookBulkX V1.0

> **Important:** ExamBulkX and BookBulkX use **two completely separate Google Spreadsheets** and **two separate Apps Script deployments**. Never combine Books and Exams into one spreadsheet.

---

## Part A: ExamBulkX V1.0 Setup (For Mock Tests & Quizzes)

### Step 1: Create the Spreadsheet
1. Open [Google Sheets](https://sheets.google.com) and click **Blank spreadsheet**.
2. Rename the spreadsheet to **`Onlibry ExamBulkX V1.0`**.
3. Copy the **Spreadsheet ID** from the browser URL:
   `https://docs.google.com/spreadsheets/d/`**`1AbC...YourSpreadsheetID...`**`/edit`

### Step 2: Install the Apps Script
1. In the spreadsheet menu, click **Extensions → Apps Script**.
2. Delete any default `myFunction` code in `Code.gs`.
3. Copy the entire contents of `docs/exambulkx/ExamBulkX-Code.gs` and paste it into `Code.gs`.
4. Click **Save** (Ctrl+S).

### Step 3: Set the Authentication Secret (Recommended)
1. In Apps Script, click **Project Settings** (gear icon on the left).
2. Scroll down to **Script Properties** and click **Add script property**.
3. Set:
   - **Property**: `BULK_SECRET`
   - **Value**: a strong random password (e.g. 24+ characters).
4. Click **Save script properties**. *(Never paste this secret into any spreadsheet cell.)*

### Step 4: Initialize the 8 Sheets
1. Reload your Google Sheet. Wait 3–5 seconds for the custom menu **ExamBulkX V1.0** to appear at the top.
2. Click **ExamBulkX V1.0 → Initialize / Repair Sheets**.
3. If Google asks for authorization, click **Continue → Choose your Google account → Advanced → Go to ... (unsafe) → Allow**.
4. Verify all 8 tabs are created: `Catalog`, `Editor`, `Taxonomy`, `Settings`, `Sync Logs`, `Errors`, `Trash`, `Backup`.

### Step 5: Deploy as Web App
1. In Apps Script, click **Deploy → New deployment**.
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Set:
   - **Description**: `ExamBulkX V1.0`
   - **Execute as**: **Me**
   - **Who has access**: **Anyone** *(protected by `BULK_SECRET`)*
4. Click **Deploy** and copy the **Web app URL** (`https://script.google.com/macros/s/.../exec`).

### Step 6: Connect in Onlibry Admin & First Sync
1. Open Onlibry Admin → **ExamEngineX → ExamBulkX (Bulk Metadata)** (`/admin/examenginex/bulk`).
2. Go to the **Settings** tab.
3. Paste:
   - **Google Spreadsheet ID**
   - **Google Apps Script Web App URL**
   - **Apps Script Shared Secret** (the `BULK_SECRET` from Step 3)
4. Keep **Enable automatic import** and **Enable automatic publishing** **unchecked** (recommended).
5. Click **Save Settings**, then click **Test Connection** — you should see a green confirmation with your spreadsheet name.
6. Go to **Google Sheets & CSV/XLSX → Export Database Catalog to Sheets**.
7. Open your Google Sheet: `Catalog` now has all current exams, `Trash` has archived exams, and `Taxonomy` has dropdown options.
8. To edit in bulk: add rows in the `Editor` tab (leave blank cells unchanged, use `__CLEAR__` to clear a field), then in Onlibry Admin click **Import Pending Sheet Changes → Preview & Validate → Confirm & Apply All Valid**.

---

## Part B: BookBulkX V1.0 Setup (For Books)

Repeat the exact same 6 steps using a **new, separate** spreadsheet:
1. Create a second Blank spreadsheet named **`Onlibry BookBulkX V1.0`** and copy its **Spreadsheet ID**.
2. Open **Extensions → Apps Script** and paste `docs/bookbulkx/BookBulkX-Code.gs`.
3. Add `BULK_SECRET` in **Project Settings → Script Properties** (use a distinct secret from ExamBulkX).
4. Reload the sheet and run **BookBulkX V1.0 → Initialize / Repair Sheets**.
5. Deploy as a **Web app** (Execute as: *Me*, Who has access: *Anyone*) and copy the `/exec` URL.
6. Open Onlibry Admin → **Books → Bulk Metadata (BookBulkX)** (`/admin/books/bulk`) → **Settings**, save the credentials, click **Test Connection**, and click **Export Database Catalog to Sheets**.
