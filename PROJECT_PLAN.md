# SchoolSync — Project plan (V3.0)

## Purpose
A personal school library for browsing, importing, organizing and searching course documents. Google Drive remains the source of truth. ChatGPT assists with course processing and learning on demand. No collaborative synchronization or shared school library. Access is intended for personal use and may be extended to explicitly authorized OAuth test users, each using their own Drive and compatible SchoolSync folder structure. Public source code and hosting do not imply public access to the application.

## Architecture
- Public source code and static hosting on GitHub Pages.
- Native HTML, CSS and JavaScript; Google Identity Services OAuth and Google Drive API.
- Private school files remain in Drive. No server, external database or paid AI API planned.
- PDF.js for integrated PDF viewing and text extraction; IndexedDB for a private local incremental search index.
- ChatGPT processes imports on demand in a dedicated conversation, not through an automated daily task or website AI API.

## Features and roadmap

### 1. Library and authentication
- Sign in with Google and locate the SchoolSync root folder.
- Browse folders, navigate back and open PDF files.
- Improve navigation with the current path, sorting and Drive pagination.
- Add sign-out, token expiration handling and clear error states.
- Integrate a PDF reader into the website.

### 2. Document imports
- Upload images, PDFs, text files (TXT, MD, RTF), word-processing files (DOC, DOCX, ODT), presentations (PPT, PPTX, ODP) and spreadsheets (XLS, XLSX, ODS, CSV) together in a single import from the browser to the temporary Drive import queue (`SchoolSync/__imports/__pendings`).
- Require a subject selected from the predefined SchoolSync list, including `.Ressources`. Require a sub-subject when the chosen subject has one and record both separately in the import ticket. Chapter, document date, document type and comments are optional.
- Name new batch folders `YYYY-MM-DD_Subject_XX` using the local import date and the next sequence for that date and subject. Use the full subject path for nested subjects.
- Enforce 200,000,000 bytes per file and 500,000,000 bytes per selection before hashing or uploading. Preserve the originals.
- Store an upload plan for interrupted transfers and publish the final JSON ticket after all expected originals are confirmed. Trash `upload-plan.json` only after reading back and verifying the final ticket; retry failed cleanup without reuploading. Automatic cleanup validates identity, location, type, role, content and permissions without requiring unchanged Drive versions; manual finalization retains version checks. Display verification progress and report success only after cleanup.
- Provide manual, on-demand inspection, finalization, resume and deletion of unfinished imports. Filter the search by the Drive batch folder creation time using the selected range. Store original file details and settings in new plans. Keep legacy plans compatible with automatic recovery and block deletion when preserved hash ownership cannot be proven. The author confirmed that the manual check and Verify & finalize work; exhaustive recovery and deletion scenarios remain unverified.
- Check regular files by SHA-256 against regular files in the pending queue and record their hashes in `metadata.json`. Check preserved files only against `SchoolSync/__imports/preserved_files.json` and update it after each confirmed upload. Mark preserved files with `keepOriginal: true` in the ticket and omit their per-file hashes.
- Let users select both categories for the same file. Leave the preserved registry untouched for regular-only imports.
- Use a version 2 preserved registry with file and batch IDs, SHA-256, display name and original subject values. Accept only `version` and `files` at the registry root. Reject unsupported formats without rewriting them. Do not scan or register historical library files.
- Offer on-demand registry maintenance with local search and filters, bounded direct file checks and a version-checked grouped update. Keep entries when Drive cannot confirm their status. When deleting unfinished batches, remove only owned registry entries with confirmed trash status. Retry incomplete registry cleanup through maintenance.
- Store explicit null optional fields and per-file preservation booleans in new upload plans and tickets. Record the ticket creation timestamp in `createdAt`. Keep read compatibility with older plans and tickets that omit the optional fields or preservation booleans. The author confirmed that the manual preserved-file check works; individual rename, trash and inaccessible-file scenarios remain unverified.
- Upload only new files in mixed batches, and create no folder when all selected files are duplicates.
- Serialize imports to the same queue across tabs of the same browser profile. Retain the existing OAuth scopes and folder authorization checks.

### 3. ChatGPT processing
- Trigger processing manually in a dedicated ChatGPT conversation.
- Read queued images and metadata, transcribe and correct content, apply the relevant school instructions and format documents.
- Identify the appropriate existing document; merge or update it without duplication and preserve the existing hierarchy.
- Keep original imports until the output has been verified; report processing results and errors; do not add a status field to the ticket.
- The existing transcription and course-processing workflow has been tested by the user. Validate only the new queue integration end to end. For `keepOriginal: true`, move the file unchanged; the website already maintains the preserved-file registry. Do not update the registry during processing.

### 4. Search
- Extract PDF text using PDF.js and build an incremental local index with IndexedDB.
- Refresh only changed or new files and remove stale entries.
- Search course content without AI requests or a server. Keep the index private to the browser and account; address cache clearing and account changes.

### 5. Interface
- Improve responsive layout, navigation, readability and mobile document import ergonomics.
- Keep the interface simple and consistent, with clear loading, empty and error states. Manual import tools display stage-specific feedback; progress bars remain planned.

### 6. Individual Google Cloud configuration (future public distribution)
- Keep the current personal-use model until this feature is implemented and validated. Distribute SchoolSync through a single shared GitHub Pages site, without requiring users to host their own instance.
- Replace hardcoded Google Cloud identifiers with runtime configuration: OAuth client ID, Google Picker API key and Google Cloud project number. Publish an empty configuration by default, without the author's identifiers.
- Provide a first-run setup and settings interface where each user enters their own configuration. Store only these configuration values as JSON in the browser's localStorage and load them automatically on subsequent visits. Configuration is specific to each browser/device and must be re-entered if site data is cleared.
- Optionally provide JSON import/export to transfer configuration between devices. Never persist OAuth access tokens, client secrets or account credentials in the configuration.
- Provide an in-site setup help button and document how to create a personal Google Cloud project, enable Drive and Picker APIs, configure OAuth and test users, restrict the Picker API key, and authorize the exact JavaScript origin `https://paulom-s.github.io` (plus localhost if needed for development).
- Each user authenticates with their own Google account and uses their own Cloud project and associated API quotas. No shared default project, additional hosting or SchoolSync backend is required.
- Before migration, review previously published identifiers and restrictions; replace or revoke the old Picker API key as appropriate. Removing identifiers from current files does not remove them from Git history.
- Validate the setup, authentication and import workflow on desktop and mobile before making this distribution model available. Retain the experimental-use and privacy warnings; individual projects do not eliminate Google OAuth requirements or application security risks.

### 7. Security hardening and OAuth session management
- Keep the existing session model: OAuth access tokens in memory only, local sign-out and expiration handling (typically one hour), cancellation of pending requests and clearing the displayed library. Google sign-in sessions and previously granted consent are separate from access-token expiration.
- No separate SchoolSync authentication or two-factor system is planned.
- Code review confirmed that current sign-out clears local state but does not revoke the Google OAuth grant. A copied access token may remain usable until expiration. No dedicated inactivity timeout was identified in the reviewed authentication code.
- Retain the current convenient sign-in and sign-out behavior for normal personal use. Automatic inactivity logout and mandatory revocation at every sign-out are not required at this stage.
- Consider an optional explicit “Revoke Google access” action for suspected compromise. Use Google Identity Services `google.accounts.oauth2.revoke()` while the token is available, handle the result, and clear local session state. Explain that revocation can remove the OAuth grant and require renewed consent; it does not necessarily require re-entering the Google password. Do not rely on page-close requests for guaranteed revocation.
- Prioritize preventing token theft: review XSS risks and unsafe DOM operations, strengthen Content Security Policy where compatible with Google services and PDF.js, review and pin external dependencies, retain minimal OAuth scopes and folder authorization checks, and review Git history and Google Cloud credential restrictions. Validate changes before public distribution.
- Local, version-pinned PDF.js and a restrictive meta CSP are in place. Validate the Google sign-in, Picker, Drive import and PDF viewer flows under this policy before marking the hardening milestone complete. See the README for dependency verification and Picker stylesheet maintenance.
- Direct authenticated Drive requests use a shared HTTPS origin and path allowlist and reject redirects. Google Picker continues to use its SDK authorization. Verify navigation, PDF downloads and imports with an authorized account.

### 8. Simplified Google Drive authorization
- Request the existing `drive.readonly` and `drive.file` scopes together during sign-in to reduce repeated OAuth consent prompts during imports and other write operations. Do not request full Drive write access.
- Keep the existing folder authorization checks and use Google Picker when explicit access to pre-existing files or folders is required. Selecting a folder does not automatically grant write access to all existing descendants under `drive.file`.
- Restrict application write and delete operations to the selected SchoolSync library. Verify the destination and permissions before mutations; handle missing or denied permissions without broadening scopes.
- Imports verify the destination path and write permissions before starting or resuming uploads. Individual files use that batch-level check, so a folder move after validation may go undetected until the next metadata operation. Other creates, registry updates and plan cleanup still revalidate their targets. Normal imports, duplicate prevention, interrupted-import recovery and preserved-file imports have been manually validated by the author. Moved or unauthorized targets remain to be tested. New batches reserve IDs in groups of up to 1,000 per request; plan and ticket validation reads run in parallel.
- Preserve the existing sign-out button for local session cleanup and provide a separate optional “Revoke Google access” action as described in section 7.

### 9. SchoolSync library initialization
- Include a versioned `structure.json` template in the public repository describing the standard SchoolSync folder hierarchy, with generic instruction document templates where needed. Exclude personal documents, account information, private identifiers and user-specific content.
- Use `__system/__global_instructions.txt`, `__system/__course_instructions.txt` and `__system/__formatting_instructions.txt` as UTF-8 `text/plain`, and `__system/__index.json` and `__system/__keyword_index.json` as UTF-8 `application/json`. Use a UTF-8 `text/plain` file named `__instructions.txt` in each relevant subject folder.
- Reuse the renamed `__imports/__pendings` folder and its contents when present.
- Add an “Initialize SchoolSync” button for users without a library. Create the root folder and its required descendants and generic documents directly in the connected user's Drive using the existing OAuth scopes. No public Drive template or access to another user's Drive is required.
- Detect existing libraries before creation. Do not overwrite existing files or create duplicate folders; support safe retries after interrupted initialization and verify the completed structure before opening the library.
- Validate initialization, authorization and import behavior on desktop and mobile.

### Implementation priorities
1. Security hardening (section 7), including Git history and dependency review.
2. Session management: retain existing sign-out and add optional explicit Google access revocation.
3. Individual Google Cloud configuration (section 6), including replacement or revocation of the previously published Picker API key as appropriate.
4. Simplified Drive authorization (section 8).
5. Library initialization (section 9).

## Learning workflow
Existing course documents should be suitable for revision. ChatGPT can generate exercises, flashcards and revision support on demand. No dedicated flashcard, revision or progress-tracking folders are planned.

## Current progress
- [x] Git repository, static site skeleton and GitHub Pages setup.
- [x] Google Cloud project, Drive API and OAuth web client configured.
- [x] Google sign-in, Drive access, root discovery, folder navigation and PDF opening.
- [x] Improve folder navigation (path, sorting, pagination).
- [x] Handle sign-out and token expiry.
- [x] Integrated PDF reader.
- [x] Document import queue.
- [x] ChatGPT processing workflow established; new queue integration to validate.
- [ ] Local search and indexing.
- [ ] Interface design and ergonomics.
- [ ] Individual Google Cloud configuration and setup documentation for future public distribution.
- [ ] Security hardening review; optional explicit Google access revocation.
- [ ] Simplified Drive authorization and permission checks.
- [ ] SchoolSync structure template and library initialization.
