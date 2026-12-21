# 📚 SchoolSync

**SchoolSync is a strictly personal, experimental course management and learning project, developed primarily for its author's own use. It is not currently offered as a public service.**

The source code and website are publicly accessible, but Google sign-in is restricted to explicitly authorized OAuth test accounts. Visitors who are not authorized cannot sign in or use the Google Drive features. Each authorized user accesses their own Google Drive using their own Google authorization and must have a compatible SchoolSync folder structure. Public hosting does not grant access to the author's or other users' private school documents.

A future public release is planned around individual Google Cloud configurations: each user would bring their own project and API quotas while using the same hosted website. This feature is not available yet, and a public release is not guaranteed.

> [!WARNING]
> 🚧 **Under active development — authorized test users only**
>
> ⚠️ If you are an authorized test user and choose to use SchoolSync, you authorize the application to read the entire Google Drive of the connected account (`drive.readonly`). Write and delete operations are intended to be limited to the SchoolSync folder. However, the `drive.file` permission also allows access to files created by or explicitly authorized for the application, and is not a strict folder-level security boundary.
>
> Authentication is handled by Google through Google Identity Services. SchoolSync is designed to operate directly in the browser, displaying and transferring documents through the Google Drive API without storing credentials or personal documents on a SchoolSync server. Google Drive remains the primary storage location. This does not exclude temporary browser processing or local caching, and the absence of unintended data storage or disclosure has not been independently verified.
>
> SchoolSync is still under active development and is not production-ready. Bugs, data loss, and security or privacy issues may occur. **Use is currently discouraged and entirely at your own risk.** If you choose to use it, keep backups of important documents and preferably use a dedicated Google account without sensitive data.

<p align="center">
  <a href="https://paulom-s.github.io/SchoolSync/"><strong>🌐 Open SchoolSync →</strong></a>
</p>

---

## 📖 How it works

1. Sign in with Google to access your private course library.
2. Browse subjects and chapters and open course, exercise and assessment PDFs.
3. Upload images, PDFs, text files (TXT, MD, RTF), word-processing files (DOC, DOCX, ODT), presentations (PPT, PPTX, ODP) and spreadsheets (XLS, XLSX, ODS, CSV) together and select a subject from the predefined SchoolSync list, including `.Ressources`. For subjects with sub-subjects, select one in the second dropdown.
4. Ask ChatGPT to process the uploaded material, organize it and update the appropriate course documents.
5. Search across your course library directly from the website (planned).

Google Drive remains the source of truth for school documents. The website is hosted on GitHub Pages, while private documents stay in Google Drive. Search is designed to run locally in the browser, without a dedicated server or paid AI API.

---

## 🚀 Development progress

- [x] Website and GitHub Pages setup
- [x] Google Cloud and OAuth configuration
- [x] Google sign-in and Drive access
- [x] Folder navigation and PDF opening
- [x] Improved folder navigation (path, sorting, pagination)
- [x] Handle sign-out and token expiry
- [x] Integrated PDF viewer
- [x] Document import queue
- [x] ChatGPT-assisted course processing (existing workflow; new queue integration to validate)
- [ ] Security hardening and optional Google access revocation
- [ ] Individual Google Cloud configuration and setup guide
- [ ] Simplified Drive authorization
- [ ] Automatic SchoolSync library initialization
- [ ] Local document search and indexing
- [ ] Responsive interface and visual improvements

*Unchecked features are planned. This checklist is maintained alongside PROJECT_PLAN.md.*

---

## 🛠️ Technology

- HTML, CSS and JavaScript
- GitHub Pages
- Google Identity Services and Google Drive API
- PDF.js (integrated viewer) and IndexedDB (planned for local search)

---

## PDF viewer and Content Security Policy

The viewer uses [Mozilla PDF.js 6.5.438 (legacy build)](https://github.com/mozilla/pdf.js/releases/tag/v6.5.438) from `vendor/pdfjs/6.5.438/`. The directory contains the viewer's runtime files and their upstream licenses. The SHA-256 digest of the official legacy ZIP is `55138aa33b5f1f6f68809895338b947f395f344eb6381d424b2420d6daa6a844`, verified against the GitHub release asset metadata. For upgrades, check [upstream security advisories](https://github.com/mozilla/pdf.js/security/advisories), verify the new archive, and update the browser module, worker, resources and licenses together.

`index.html` sets the CSP through a meta element for GitHub Pages. It limits Google sources to those used by sign-in, Picker and Drive, and PDF.js uses a same-origin worker. The policy permits WebAssembly compilation for PDF decoding and pins the inline Picker dialog stylesheet by hash. If Google changes that stylesheet, verify the new stylesheet from the official Picker module before replacing the hash and retesting the dialog. A meta policy cannot set `frame-ancestors` or run in report-only mode.

SchoolSync sends OAuth bearer tokens on direct API requests only to the HTTPS origin `www.googleapis.com` and the Drive v3 file and upload endpoints used by the app. It checks the destination before setting the authorization header and fails the request if Drive redirects it. The Google Picker SDK receives the token separately through its supported authorization method.

---

## Internal library files

The library uses UTF-8 TXT (`text/plain`) for instructions and UTF-8 JSON (`application/json`) for indexes. These internal names use the `__` prefix and are hidden from library navigation.

- `__system/__global_instructions.txt`
- `__system/__course_instructions.txt`
- `__system/__formatting_instructions.txt`
- `__system/__index.json`
- `__system/__keyword_index.json`
- `__instructions.txt` in each relevant subject folder

The import queue is `SchoolSync/__imports/__pendings`. Renaming the existing folder preserves its Drive ID and queued batches.

## Google Picker setup

The following describes the current implementation. Individual Google Cloud configuration through the website is planned but not yet available.

Enable the Google Picker API in the Google Cloud project that owns the existing SchoolSync OAuth client. Set the project **number** and a browser API key in `pickerConfig` in `js/photo-import.js`. Restrict the key to the Google Picker API and the website referrers that serve SchoolSync.

The import page opens while SchoolSync checks Drive access in the background. Uploads are available after Drive confirms access.

When Drive reports that the account can write to `SchoolSync/__imports/__pendings` and SchoolSync needs access to it, use **Authorize import folder**. SchoolSync checks the selected folder and verifies access with Drive before uploading.

Duplicate files are skipped within their respective import category, even if renamed. New batches use `YYYY-MM-DD_Subject_XX` folder names and include one `metadata.json` listing the files in that batch. The form reports imported files and skipped duplicates.

Import tickets record their creation timestamp in `createdAt`.

Photos are always regular imports. For other supported files, preservation is optional. Regular uploads check SHA-256 against regular files in the pending queue and record their hashes in `metadata.json`. Use **Keep original file** to check that file against `SchoolSync/__imports/preserved_files.json` instead. SchoolSync updates the registry after Drive confirms the upload and marks the ticket entry with `keepOriginal: true`. Select **Also import as regular** to submit the same file once in each category. Use **Authorize preserved files** if Google Picker is needed for registry access. Regular-only imports do not read the registry.

The import limits are 200,000,000 bytes per file and 500,000,000 bytes per selection, including any duplicates. Originals are uploaded unchanged. Retry an interrupted import with the same files and form values. An upload plan records the expected files before transfer; the final ticket is written after Drive confirms every file. SchoolSync trashes `upload-plan.json` only after reading back the final ticket and verifying that it covers all expected files. Automatic cleanup validates the plan and ticket by identity, location, name, type, role and content, without rejecting a version change alone. Manual finalization retains version checks. The success message appears only after verification and plan cleanup; during finalization the UI displays `Verifying N files...`. If cleanup fails, retrying the same import resumes cleanup without uploading the files again.

Choose **Last hour**, **Last 24 hours**, **Last 7 days**, or **Ever**, then select **Check unfinished imports**. Drive filters the batch folders by creation time before SchoolSync checks them for saved plans. **Ever** is the default. New plans retain the original filenames, sizes, preservation choices and import settings. **Verify & finalize** checks the originals and ticket before cleaning up the plan. **Resume** accepts the full original selection or only the missing or invalid originals. It matches by SHA-256 even if local filenames changed, restores the saved names and settings, and skips verified uploads. Older plans may not recognize duplicates skipped from the original selection. A missing preserved photo in an older plan cannot be uploaded through Resume. Older plans without these details can still use the normal upload form with the original selection and settings. If a batch already has a ticket, manual cleanup verifies it and checks the preserved registry without rewriting the ticket.

**Delete import** requires confirmation and checks that the folder is still unfinished. Registry entries are eligible for removal only when their SHA-256, file ID and batch ID match verified originals, and Drive confirms those files are in the trash. If the batch reaches the trash but registry cleanup fails, use **Check preserved files** to retry from confirmed file status. The browser serializes manual actions with uploads in the same profile. Drive version checks reject changes detected before saving, but Drive checks and writes are separate requests across devices.

**Check preserved files** loads only the registry on demand and displays `Loading preserved_files.json...`. Both manual tools show status messages during lengthy operations and report the final result or error. Once it is loaded, search by filename and filter by subject or sub-subject locally. Select individual rows or all visible rows, then use **Check selected** or **Check all**. SchoolSync checks each requested file ID directly, updates names, and removes entries only when Drive explicitly confirms trash status. Moves preserve the original subject and sub-subject. Inaccessible files, ambiguous 404s and other failed checks keep their entries. The check does not delete Drive files.

The preserved registry accepts only `version: 2` and a `files` array at the root. Entries contain `sha256`, `fileId`, `batchId`, `name`, `subject` and `subSubject`. Unsupported formats, including old hash-only registries and version 2 registries with extra root fields, are rejected without rewriting the file. The app does not migrate registries or scan existing library documents.

New upload plans and tickets store `subSubject` and absent optional text as `null`, and include per-file boolean `keepOriginal` and `alsoImportAsRegular` fields. Existing plans and tickets can omit these fields.

SchoolSync checks the destination path back to the active library and verifies write access before starting or resuming uploads. Individual file uploads reuse that batch-level check. New batches reserve file IDs in groups (up to 1,000 per request), and plan and ticket validation reads run in parallel. If a folder moves after validation and Drive still permits writes, files can be uploaded to the moved folder before the next metadata check detects the change. Other creates still recheck the destination. Before updating the registry or trashing the plan, SchoolSync also checks the relevant metadata names, roles and permissions, and retains version checks for registry updates and manual finalization. Automatic plan cleanup does not require unchanged versions. Existing registries without a role marker can still be updated if the expected identity and valid contents are confirmed. If a check fails, SchoolSync stops the import and keeps the existing retry workflow.


The author manually validated normal imports, duplicate prevention, interrupted-import recovery and preserved-file imports. The author also confirmed that both manual check tools work, including manual finalization. The latest automatic cleanup correction still requires explicit confirmation on a real import. Concurrent folder moves and denied targets have not been independently tested.

The planned individual configuration will include an in-site Google Cloud setup help button and an automatic library initialization button.

---

## 💻 Local development

Run the following command from the repository root:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000` in your browser. Use `localhost`, not `127.0.0.1`: only the localhost development origin is authorized in the Google OAuth configuration. Google authentication also requires an authorized account.

---

See [PROJECT_PLAN.md](PROJECT_PLAN.md) for the detailed development roadmap.
