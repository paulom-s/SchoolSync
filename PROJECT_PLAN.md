# SchoolSync — Project plan (V3.0)

## Purpose
A personal school library for browsing, importing, organizing and searching course documents. Google Drive remains the source of truth. A compatible AI assistant assists with course processing and learning on demand. Access is currently restricted to authorized OAuth test users. Public distribution is planned through individual Google Cloud configuration and private Drive libraries.

## Architecture
- Public source code and static hosting on GitHub Pages.
- Native HTML, CSS and JavaScript; Google Identity Services OAuth and Google Drive API.
- Private school files remain in Drive. No server, external database or paid AI API planned.
- PDF.js for integrated PDF viewing and text extraction; IndexedDB for a private local incremental search index.
- AI assistant processes imports on demand in a dedicated conversation.

## Features and roadmap

### 1. Library and authentication
- Sign in with Google and locate the SchoolSync root folder.
- Browse folders, navigate back and open PDF files.
- Improve navigation with the current path, sorting and Drive pagination.
- Remember the authorization preference and handle token expiration with manual sign-in.
- Integrate a PDF reader into the website.

### 2. Document imports
- Upload images, PDFs, text files (TXT, MD, RTF), word-processing files (DOC, DOCX, ODT), presentations (PPT, PPTX, ODP) and spreadsheets (XLS, XLSX, ODS, CSV) together in a single import from the browser to the temporary Drive import queue (`SchoolSync/__imports/__pendings`).
- Require a subject selected from the predefined SchoolSync list, including `.Ressources`. Require a sub-subject when the chosen subject has one and record both separately in the import ticket. Chapter, document date, document type and comments are optional.
- Name new batch folders `YYYY-MM-DD_Subject_XX` using the local import date and the next sequence for that date and subject. Use the full subject path for nested subjects.
- Enforce 200,000,000 bytes per file and 500,000,000 bytes per selection before hashing or uploading. Preserve the originals.
- Store an upload plan for interrupted transfers and publish the final JSON ticket after all expected originals are confirmed. Trash `upload-plan.json` only after reading back and verifying the final ticket; retry failed cleanup without reuploading. Automatic cleanup validates identity, location, type, role, content and permissions without requiring unchanged Drive versions; manual finalization retains version checks. Display verification progress and report success only after cleanup.
- Provide manual, on-demand inspection, finalization, partial recovery and deletion of unfinished imports. Enable Upload missing files only for missing or invalid originals and a nonempty selection. Ignore unrelated, duplicate and already verified selections within the existing selection size limits. Filter the search by the Drive batch folder creation time using the selected range. Store original file details and settings in new plans. Keep legacy plans compatible with automatic recovery and block deletion when preserved hash ownership cannot be proven. Recovery and deletion scenarios validated.
- Check regular files by SHA-256 against regular files in the pending queue and record their hashes in `metadata.json`. Check preserved files only against `SchoolSync/__imports/preserved_files.json` and update it after each confirmed upload. Mark preserved files with `keepOriginal: true` in the ticket and omit their per-file hashes.
- Let users select both categories for the same file. Leave the preserved registry untouched for regular-only imports.
- Use a version 2 preserved registry with file and batch IDs, SHA-256, display name and original subject values. Accept only `version` and `files` at the registry root. Reject unsupported formats without rewriting them. Do not scan or register historical library files.
- Offer on-demand registry maintenance with local search and filters, bounded direct file checks and a version-checked grouped update. Keep entries when Drive cannot confirm their status. When deleting unfinished batches, remove only owned registry entries with confirmed trash status. Retry incomplete registry cleanup through maintenance.
- Store explicit null optional fields and per-file preservation booleans in new upload plans and tickets. Record the ticket creation timestamp in `createdAt`. Keep read compatibility with older plans and tickets that omit the optional fields or preservation booleans. Rename, trash and inaccessible-file scenarios validated.
- Upload only new files in mixed batches, and create no folder when all selected files are duplicates.
- Serialize imports to the same queue across tabs of the same browser profile. Avoid simultaneous imports into the same library from different devices or browser profiles; no distributed locking is planned. Retain the existing OAuth scopes and folder authorization checks.

### 3. AI-assisted processing
- Trigger processing manually in a dedicated conversation with a compatible AI assistant.
- Read queued images and metadata, transcribe and correct content, apply the relevant school instructions and format documents.
- Identify the appropriate existing document; merge or update it without duplication and preserve the existing hierarchy.
- Keep original imports until the output has been verified; report processing results and errors.
- Queue integration validated end to end. For `keepOriginal: true`, move the file unchanged; the website already maintains the preserved-file registry. Do not update the registry during processing.

### 4. Search
- Extract PDF text using PDF.js and build an incremental local index with IndexedDB.
- Refresh only changed or new files and remove stale entries.
- Search course content without AI requests or a server. Keep the index private to the browser and account; address cache clearing and account changes.

### 5. Interface
- Improve responsive layout, navigation, readability and mobile document import ergonomics.
- Keep the interface simple and consistent, with clear loading, empty and error states. Manual import tools display stage-specific feedback; progress bars remain planned.

### 6. Individual Google Cloud configuration (future public distribution)
- Keep the current personal-use model until this feature is implemented and validated. Distribute SchoolSync through a single shared GitHub Pages site, without requiring users to host their own instance.
- Start with an empty default configuration. First-run setup and Google Cloud settings allow entry, editing and reset of the OAuth client ID, Google Picker API key and Google Cloud project number.
- Read-only mode requires only the OAuth client ID. Full access also requires the Picker API key and numeric Cloud project number. Validate formats before saving or loading the selected identifiers as JSON under `schoolsync.googleCloud` in localStorage. Configuration is specific to the browser profile and site origin. For full access, use all three values from the same Cloud project. The stored fields determine the mode and existing three-field configurations continue to use full access. Google validates the credentials, enabled APIs and account authorization during the live workflow.
- Changing or resetting the configuration ends the local session and clears the remembered authorization preference. Reset removes the saved configuration. OAuth tokens remain in memory. The form accepts only the three configuration fields.
- The in-site Setup help covers project creation, Drive API, Picker API for full access, OAuth consent and test users, the exact JavaScript origin `https://paulom-s.github.io`, and the optional local origin `http://localhost:8000`. Restrict the browser key to Google Picker API and website referrers including the site and `https://docs.google.com/*`. [Google Picker setup](https://developers.google.com/workspace/drive/picker/guides/web-picker-sample)
- Import and export configuration locally as `schoolsync-config.json`. The top-level `mode` is `read-only` or `full` and must match the validated identifier fields. Reject other fields and require confirmation before replacing saved settings. The file may contain the Picker API key and must stay private.
- Each user authenticates with their own Google account and uses their own Cloud project and associated API quotas. No shared default project, additional hosting or SchoolSync backend is required.
- Before migration, review previously published identifiers and restrictions; replace or revoke the old Picker API key as appropriate. Removing identifiers from current files does not remove them from Git history.
- Validate the setup, authentication and import workflow on desktop and mobile before making this distribution model available. Retain the experimental-use and privacy warnings; individual projects do not eliminate Google OAuth requirements or application security risks.

### 7. Security hardening and OAuth session management
- Keep OAuth access tokens in memory only. Save a boolean authorization preference in localStorage after authorization with read access, including read-only grants. Clear it if a new token lacks read access. Google sign-in sessions and previously granted consent are separate from access-token expiration.
- No separate SchoolSync authentication or two-factor system is planned.
- Start Google authorization only after a user click. Use the standard Google account chooser for routine sign-in. The saved browser preference determines whether to show SchoolSync's notice and contains no account identifier. Google returns granted scopes after authorization. At token expiry, cancel pending requests, clear the library and offer manual sign-in.
- “Revoke Google access” is the only disconnection action. Enable it only with an unexpired access token and at least one granted Drive scope. It confirms that SchoolSync's Google permissions will be removed, the session will end, renewed consent will be required, and Drive documents will remain intact. Clear the saved connection preference on confirmation, reuse local session cleanup and pass the current in-memory token to Google Identity Services `google.accounts.oauth2.revoke()`. Disable sign-in while awaiting the callback. Report success only when Google returns `successful: true`. On error or after 30 seconds without confirmation, explain that access may remain authorized and direct the user to the Google Account's third-party connections. The CSP permits the SDK's specific OAuth revocation endpoint. Token expiration and page closure do not trigger revocation. No additional OAuth scopes or Drive requests are required.
- Prioritize preventing token theft: review XSS risks and unsafe DOM operations, strengthen Content Security Policy where compatible with Google services and PDF.js, review and pin external dependencies, retain minimal OAuth scopes and folder authorization checks, and review Git history and Google Cloud credential restrictions. Validate changes before public distribution.
- Local, version-pinned PDF.js and a restrictive meta CSP are in place. Google sign-in, Picker, Drive import and PDF viewer flows validated under this policy. Use the official PDF.js 6.5.438 legacy distribution in `vendor/pdfjs/6.5.438/`. Its verified archive SHA-256 is `55138aa33b5f1f6f68809895338b947f395f344eb6381d424b2420d6daa6a844`. Verify upstream advisories, archive integrity, runtime resources and licenses on upgrades. The meta CSP permits WebAssembly decoding and pins the Picker stylesheet by hash; verify official stylesheet changes before updating the hash. Meta CSP cannot enforce `frame-ancestors` or report-only mode.
- Direct authenticated Drive requests use a shared HTTPS origin and path allowlist and reject redirects. Google Picker continues to use its SDK authorization. Navigation, PDF downloads and imports validated with an authorized account.

### 8. Simplified Google Drive authorization
- Request only `drive.readonly` in configured read-only mode. In full-access mode, request `drive.readonly` and `drive.file` together during sign-in. Do not request full Drive write access.
- Show a security and privacy notice before first authorization, after revocation and when the user explicitly requests missing permissions. Present three concise sections: Permissions, Google verification, and Security & risks. Explain the requested permissions, the limits of safeguards, backups, and the unverified-app warning expected during closed testing, including Google's Back to safety and Continue options. When the notice applies, open Google OAuth after the user continues.
- Check the granted scopes with Google Identity Services `hasGrantedAllScopes()` after each token response. Require read access for the library and both scopes for import management and Drive mutations. Offer explicit reauthorization for incomplete grants and keep the available access when a retry is declined without a new token. Clear permission state with the session.
- Keep **Manage imports** available with operational controls disabled when write access is unavailable. In configured read-only mode, explain how to switch modes in settings. In full-access mode with only read consent, offer reauthorization. Offer explicit reauthorization when Google reports refused permissions and report genuine sign-in failures separately.
- After sign-in with both OAuth scopes, check `isAppAuthorized` and `canAddChildren` on both `__imports` and `__pendings`, and `isAppAuthorized` and `canEdit` on an existing `preserved_files.json`. Show the top-level **Authorize import access** button when access is incomplete. Only a click opens the filtered Google Picker view with grantable items still missing authorization. Enable multiple selection where available, validate returned IDs and recheck grants after Picker closes, including on cancellation. Hide the button when all required access is confirmed. Drive owner permissions must be granted separately. When the registry is absent, leave its creation to the existing validated import path.
- SchoolSync can read the entire Drive. Google grants write access to explicitly authorized or app-created files and folders, subject to the user's Drive permissions. Authorization of an existing folder does not extend to its existing children. SchoolSync restricts import mutations to the validated `SchoolSync/__imports` hierarchy through application-level checks.
- Imports verify the destination path and write permissions before starting or resuming uploads. Individual files use that batch-level check, so a folder move after validation may go undetected until the next metadata operation. Other creates, registry updates and plan cleanup still revalidate their targets. Moved or unauthorized targets and automatic finalization validated. New batches reserve IDs in groups of up to 1,000 per request; plan and ticket validation reads run in parallel.

### 9. SchoolSync library initialization
- Include a versioned `templates/structure.json` template in the public repository describing the standard SchoolSync folder hierarchy, with generic instruction document templates in the same directory. Resolve template paths relative to the manifest directory. Exclude personal documents, account information, private identifiers and user-specific content.
- Use `__system/__global_instructions.txt`, `__system/__course_instructions.txt` and `__system/__formatting_instructions.txt` as UTF-8 `text/plain`, and `__system/__index.json` and `__system/__keyword_index.json` as UTF-8 `application/json`. Use a UTF-8 `text/plain` file named `__instructions.txt` in each relevant subject folder.
- Reuse the existing `__imports/__pendings` folder and its contents when present.
- Add an “Initialize SchoolSync” button for users without a library. Create the root folder and its required descendants and generic documents directly in the connected user's Drive using the existing OAuth scopes. No public Drive template or access to another user's Drive is required.
- Replace `{{STRUCTURAL_INDEX_URL}}` and `{{KEYWORD_INDEX_URL}}` in newly created templates with verified direct Drive file URLs. Populate the structural index from verified folders and initialize the keyword index empty. Never publish personal IDs or overwrite existing instructions or indexes.
- Detect existing libraries before creation. Do not overwrite existing files or create duplicate folders; support safe retries after interrupted initialization and verify the completed structure before opening the library.
- Validate initialization, authorization and import behavior on desktop and mobile.

### Implementation priorities
1. Individual Google Cloud configuration (section 6), including credential restrictions and replacement or revocation of the previously published Picker API key as appropriate.
2. Library initialization (section 9).
3. Local search and indexing (section 4).
4. Interface design and ergonomics (section 5).
5. Final security audit, desktop/mobile and independent-account validation, documentation and public release decision.

## Learning workflow
Existing course documents should be suitable for revision. AI assistant can generate exercises, flashcards and revision support on demand. No dedicated flashcard, revision or progress-tracking folders are planned.

## Current technical configuration
- Google Identity Services uses the validated runtime OAuth client ID. Picker uses the validated runtime project number and browser API key. Configuration values are passed as SDK arguments and rendered only as form values. Google endpoints and the CSP are fixed.
- Direct bearer-token requests are limited to HTTPS `www.googleapis.com` Drive v3 file and upload endpoints and reject redirects.
- Direct Drive reads have up to four total attempts on HTTP 429 or HTTP 403 with an explicit temporary rate-limit reason. Other errors, including permanent quota and permission errors, do not trigger retries. Delays start at 1, 2 and 4 seconds plus up to 250 ms of jitter. Honor an exposed `Retry-After` delay or date if the wait is at most 30 seconds; otherwise stop and tell the user to retry later. The operation's status shows a cancellable countdown and groups concurrent waits. Keep mutations and ID allocation single-attempt, with existing import recovery and validation paths.
- Import recovery matches original SHA-256 hashes independently of local filenames, restores saved names and settings, and skips verified uploads. Photos are regular imports only.
- Manual recovery can restore just the matched originals. Keep `upload-plan.json` after a partial upload, refresh the batch and list the remaining originals. Publish the final ticket only when every expected original is present and verified.
- Manual unfinished-import filters are Last hour, Last 24 hours, Last 7 days and Ever (default). Registry maintenance loads the JSON first, then checks only explicitly requested files. It updates names, retains moved files and removes entries only on confirmed trash status; ambiguous failures retain entries.
- Registry entries contain `sha256`, `fileId`, `batchId`, `name`, `subject` and `subSubject`. Same-profile operations are serialized; separate Drive checks and writes leave a cross-device concurrency window.
- Import success is displayed only after verification and cleanup. Regular-only imports do not read the preserved registry.
- Internal instruction and index names beginning with `__` are hidden from library navigation.

## Remaining implementation checks
- [x] Bounded read retries validated with targeted simulations; live rate-limit behavior has not been tested.
- [x] Explicit Google access revocation manually validated.
- [x] Full and partial OAuth consent, manual sign-in after reload or expiration, notice visibility and preference removal on revocation validated.
- [x] Manual interruption recovery by refreshing during uploads validated.
- [x] Partial recovery, unfinished batch deletion, preserved registry maintenance and end-to-end AI assistant processing validated. Cross-device concurrent imports are a documented limitation.
- [x] Unified Picker authorization after revocation validated, including mixed folder/file selection and partial or cancelled selection.
- [ ] Review Cloud key restrictions and previously published identifiers during individual configuration migration.
- [ ] Perform the final security audit: logs, token handling, dependency advisories, Git history, mutation safety and quota monitoring.
- [ ] Validate configuration input, editing, reset and account isolation.
- [ ] Validate the complete workflow on desktop and mobile with a second independent authorized account before deciding on public release.

## Current progress
- [x] Git repository, static site skeleton and GitHub Pages setup.
- [x] Google Cloud project, Drive API and OAuth web client configured.
- [x] Google sign-in, Drive access, root discovery, folder navigation and PDF opening.
- [x] Improve folder navigation (path, sorting, pagination).
- [x] Bounded retries for temporary Google Drive rate limits.
- [x] Manual Google sign-in with a remembered authorization preference and token expiration handling.
- [x] Partial OAuth consent, read-only mode and authorization notices.
- [x] Unified Drive import access setup.
- [x] Integrated PDF reader.
- [x] Document import queue.
- [x] AI-assisted processing workflow and queue integration validated.
- [ ] Local search and indexing.
- [ ] Interface design and ergonomics.
- [ ] Individual Google Cloud configuration and setup documentation for future public distribution.
- [x] Explicit Google access revocation implemented.
- [ ] Final security audit before public release.
- [x] Authorization and import validation.
- [x] Both Google Cloud access modes and the SHA-256 file import fix manually validated.
- [x] JSON configuration import and export manually validated.
- [ ] SchoolSync structure template and library initialization.
