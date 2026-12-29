# SchoolSync — Project plan (V3.2)

## Purpose
A personal school library for browsing, importing, organizing and searching course documents. Google Drive remains the source of truth. A compatible AI assistant assists with course processing and learning on demand. SchoolSync is feature-complete and available as a functional beta through individual Google Cloud configuration and private Drive libraries. OAuth access remains subject to each project's Google authorization settings. Updates may cause incompatible changes or data loss; final security and reliability validation is pending.

## Architecture
- Support current schemas only during development; no legacy compatibility or migration mechanisms. Retain safe recovery for current-format operations.
- Public source code under the MIT license and static hosting on GitHub Pages. Preserve the licenses and notices of bundled third-party components.
- Native HTML, CSS and JavaScript; Google Identity Services OAuth and Google Drive API.
- Private school files remain in Drive. No server, external database or paid AI API planned.
- PDF.js for integrated PDF viewing. Lightweight search uses the library’s structural and keyword indexes.
- AI assistant processes imports on demand in a dedicated conversation.

## Features and roadmap

### 1. Library and authentication
- Sign in with Google and locate exactly one marked direct child folder of My Drive. Root identity uses public Drive properties `schoolSyncLibrary: "paulom-s.github.io/SchoolSync/"` and `schoolSyncState: "pending" | "complete"`, independent of the display name and OAuth project. Reject malformed or duplicate marked roots; do not open pending roots except through verified local recovery. Restrict root discovery and mutation checks to My Drive’s direct children.
- Browse folders, navigate back and open PDF files.
- Improve navigation with the current path, sorting and Drive pagination.
- Remember the authorization preference and handle token expiration with manual sign-in.
- Integrate a PDF reader into the website.

### 2. Document imports
- Upload images, PDFs, text files (TXT, MD, RTF), word-processing files (DOC, DOCX, ODT), presentations (PPT, PPTX, ODP) and spreadsheets (XLS, XLSX, ODS, CSV) together in a single import from the browser to the temporary Drive import queue (`SchoolSync/__imports/__pendings`).
- Discover levels from the library root, subjects from the selected level, and automatic destinations from direct subject children. Exclude reserved and hidden names except `.Ressources` and recognize chapters by the exact `Chap. ` prefix. Keep the subject selector as part of destination selection. Accept mixed document types and chapters in one batch, with optional processing comments.
- Keep automatic detection as the default. **Configure subjects** offers an expandable tree for selecting one fixed folder or checking allowed folders at any depth, including the subject itself. Show the resulting import options in a preview. The import form uses terminal folder labels, expanding names when needed to distinguish identical labels.
- Store rules in `SchoolSync/__imports/import_config.json` as `{"version":1,"rules":[]}`. Rules identify their level and subject by ID and expected name. Each path lists ordered folder IDs and names below the subject. Load current rules from Drive and reuse an account/root cache only at the matching file version. Refreshing subjects does not change rules.
- Every new upload plan and ticket uses `destination: { level: { id, name }, path: [{ id, name }, ...] }` as the sole destination. The path starts at the subject and ends at the target. Verify each folder ID, name and parent before queuing or restoring originals, and compare the saved destination and comments before retiring a plan. The batch fingerprint binds the selected regular and preserved hashes to the destination and comments. Queue-wide SHA-256 deduplication remains independent of destination.
- Name new batch folders `YYYY-MM-DD_Destination_XX` using the local import date, a bounded destination label and the next sequence for that label. Use ticket IDs and the verified path for processing.
- Enforce 200,000,000 bytes per file and 500,000,000 bytes per selection before hashing or uploading. Preserve the originals.
- Store an upload plan for interrupted transfers and publish the final JSON ticket after all expected originals are confirmed. Trash `upload-plan.json` only after reading back and verifying the final ticket; retry failed cleanup without reuploading. Automatic cleanup validates identity, location, type, role, content and permissions without requiring unchanged Drive versions; manual finalization retains version checks. Display verification progress and report success only after cleanup.
- Provide manual, on-demand inspection, finalization, partial recovery and deletion of unfinished imports. Enable Upload missing files only for missing or invalid originals and a nonempty selection. Ignore unrelated, duplicate and already verified selections within the existing selection size limits. Filter the search by the Drive batch folder creation time using the selected range. Store original file details and settings in new plans. Reject plans without the current metadata schema before recovery. Block deletion when preserved hash ownership cannot be proven. Recovery and deletion scenarios validated.
- Check regular files by SHA-256 against regular files in the pending queue and record their hashes in `metadata.json`. Check preserved files only against `SchoolSync/__imports/preserved_files.json` and update it after each confirmed upload. Mark preserved files with `keepOriginal: true` in the ticket and omit their per-file hashes.
- Let users select both categories for the same file. Leave the preserved registry untouched for regular-only imports.
- Use a version 3 preserved registry with file and batch IDs, SHA-256, display name and the recorded destination. Require a destination for every entry. Reject invalid registries and avoid scanning historical library files.
- Offer on-demand registry maintenance with local search and filters, bounded direct file checks and a version-checked grouped update. Keep entries when Drive cannot confirm their status. When deleting unfinished batches, remove only owned registry entries with confirmed trash status. Retry incomplete registry cleanup through maintenance.
- Store optional comments as a string or null. Retain per-file preservation booleans, original filenames and MIME types, technical hashes and the creation timestamp. Existing published tickets remain in Drive. Rename, trash and inaccessible-file scenarios validated.
- Upload only new files in mixed batches, and create no folder when all selected files are duplicates.
- Serialize imports to the same queue across tabs of the same browser profile. Avoid simultaneous imports into the same library from different devices or browser profiles; no distributed locking is planned. Retain the existing OAuth scopes and folder authorization checks.

### 3. AI-assisted processing
- Trigger processing manually in a dedicated conversation with a compatible AI assistant.
- Read completed tickets and verify the authoritative destination chain in Drive. Apply optional processing comments and classify each file by document type and chapter within the destination. Ask before acting on ambiguous content or an invalid destination.
- Identify the appropriate existing document; merge or update it without duplication and preserve the existing hierarchy.
- Keep original imports until the output, destination and structural index have been verified. Reconcile index entries by Drive ID on retries before creating additional documents. Report processing results and errors.
- Queue integration validated end to end. For `keepOriginal: true`, move the file unchanged; the website already maintains the preserved-file registry. Do not update the registry during processing.

- Use a dedicated ChatGPT project with the built-in Google Drive connection. Settings loads copyable instructions from the static `templates/project_instructions.txt` file. The template delegates processing rules to the current Drive instructions and is outside Drive initialization.
- Store the HTTPS project home URL locally under `schoolsync.aiAssistantUrl.<permissionId>.<rootId>` using the verified Drive permission ID and linked root, independently of the OAuth client. Verify the Drive account when opening the library, independently of workspace discovery. Share the in-flight lookup and keep the assistant disabled if the account cannot be verified. Restore that setting on reconnect. Disconnect clears the active field and disables both assistant controls without deleting saved URLs. Clear the field to remove the current library’s setting. For ChatGPT, require a project home URL. **Process imports** opens the project home in a fresh tab with `q` set to `Read the project instructions and process all pending SchoolSync imports.`. Each click starts from the project home for a new conversation.

### 4. Search
- Search the connected library's global version 1 structural and keyword indexes. Match case- and accent-insensitive terms across indexed labels, their ancestors and keywords. Rank direct folder names, direct file names, keyword or hierarchy matches, then approximate matches. Within each group, rank exact matches before prefixes and substrings. Approximate matching uses local Levenshtein distance for alphabetic terms, allowing one edit at four through seven letters and two edits from eight letters. For words of at least eight letters, retry with one trailing plural s removed when only one side has it. Show the total and the first 15 results. See more reveals the remaining results in a scrollable list.
- Structural entries use `label`, `depth`, `url` and an optional text `note` in hierarchy order. Identify level headings by their direct Drive folder IDs. Workspaces and their direct children use depth 0, with deeper rows increasing by one per folder. Index visible workspace documents using the exact Drive name, including extensions, and a direct `https://drive.google.com/file/d/<id>/view` link. Keep one entry per Drive ID under the verified parent. Initialization generates rows for the folders it creates.
- The AI processing workflow updates the structural index after verified document creation, rename, move or trash. It rereads the written index and verifies a single current row per visible output before retiring the batch. Confirm trash or departure from the indexed hierarchy before removing rows.
- For existing documents and manual Drive changes, reconcile specified file IDs or the direct contents of selected folders and verify their parent paths. Keep unrelated entries and notes. Missing or inaccessible files need verification before removal. After targeted maintenance, use **Refresh workspace** to load the updated index.
- Keyword rows use `section`, `description` and `url` to target a folder or document. Search both text fields and merge matches by Drive ID.
- Load indexes on the first nonempty search and keep a complete snapshot in the current Drive session. Refresh workspace discards the snapshot. Incomplete loads can retry and reuse previously read JSON at the same Drive ID and version. Report missing indexes and give row numbers and reasons for invalid entries while searching usable data.
- Accept direct Drive, Google Docs, Sheets and Slides index URLs and verify a selected item's live ancestry before opening it in the document viewer, library browser or permission-aware Drive actions. Search does not read document contents or scan the folder tree.

### 5. Interface
- Show Recent files and Starred as workspace pages. Store favorites and the 20 most recent distinct successful previews and external opens under `schoolsync.workspace.<permissionId>.<rootId>.level.<workspaceId>.starred` and `.recent` in localStorage. Each entry has a unique ID, last known name and folder flag. Starring works with read-only Drive access. The Recent files header clears only the active workspace’s local history.
- Keep six preset accent colors under **Settings**, with lavender purple as the default. Store the choice under `schoolsync.accent` and apply it to the interface and same-origin SVG favicon independently of the Drive session.
- Render stored labels without background requests. On selection verify live ancestry, type and trash status through search navigation. Use current names and links, reject moves outside the selected year and retain unavailable references until removed or evicted. Display account usage and optional capacity from the shared account lookup. Hide missing usage and clear the indicator on disconnect.
- Use a sidebar on desktop and top navigation at 720px and below. The workspace selector uses live direct levels and excludes hidden and resource folders. Breadcrumbs navigate ancestors. Returning from imports preserves the folder and form state.
- Render direct subject folders in a grid using the manifest discovery rules. Keep chapters, nested folders and files in the list. Use neutral folder icons with a distinct stack for .Ressources. Emoji overrides follow the folder ID, including after renames.
- Keep the destination tree and selected paths side by side on desktop and stacked on narrow screens. PDF zoom is relative to the selected page or width fit and responds to viewport changes.
- Store the disconnected system/light/dark preference under `schoolsync.theme`. Use native dialogs, collapsible recovery and maintenance sections, and labeled PDF controls. Escape closes the reader when no dialog or settings menu is open.
- Place library search above the folder browser and the processing shortcut at the top of Manage imports. Keep Settings actions visible across connection states and disable them until their requirements are met. Show Set default workspace when the selected workspace differs from the saved default. Show Clear default workspace whenever a default is saved. Hide both during workspace operations. Show top status bar actions only when relevant. Google Cloud configuration remains available without signing in, with full-access fields disabled in read-only mode.
- Keep the interface simple and consistent, with clear loading, empty and error states. Show operation indicators and indeterminate progress during preparation and verification. During uploads report confirmed originals divided by expected originals, including verified resumed files.

### 6. Individual Google Cloud configuration (beta distribution)
- Individual configuration is implemented for beta use. Distribute SchoolSync through a single shared GitHub Pages site, without requiring users to host their own instance.
- Start with an empty default configuration. First-run setup and Google Cloud settings allow entry, editing and reset of the OAuth client ID, Google Picker API key and Google Cloud project number.
- Mask all three configuration fields when opening settings. Each visibility button affects only its own field. This is visual privacy only. Storage, validation and export use the original values.
- Read-only mode requires only the OAuth client ID. Full access also requires the Picker API key and numeric Cloud project number. Validate formats before saving or loading the selected identifiers as JSON under `schoolsync.googleCloud` in localStorage. Configuration is specific to the browser profile and site origin. For full access, use all three values from the same Cloud project. Require the current configuration schema with an explicit access mode. Reject obsolete formats. Google validates the credentials, enabled APIs and account authorization during the live workflow.
- Changing or resetting the configuration ends the local session and clears the remembered authorization preference. Reset removes the saved configuration. OAuth tokens remain in memory. The form accepts only the current mode and relevant configuration identifiers.
- The in-site Setup help covers project creation, Drive API, Picker API for full access, OAuth consent and test users, the exact JavaScript origin `https://paulom-s.github.io`, and the optional local origin `http://localhost:8000`. Restrict the browser key to Google Picker API and website referrers including the site and `https://docs.google.com/*`. [Google Picker setup](https://developers.google.com/workspace/drive/picker/guides/web-picker-sample)
- New `schoolsync-config.json` exports contain only a `googleCloud` section. Import the same format after validating its identifiers and access mode. Confirm replacement and keep exports private because they may contain the Picker API key.
- Each user authenticates with their own Google account and uses their own Cloud project and associated API quotas. No shared default project, additional hosting or SchoolSync backend is required.
- Before public release, review previously published identifiers and restrictions; replace or revoke the old Picker API key as appropriate. Removing identifiers from current files does not remove them from Git history.
- Validate the setup, authentication and import workflow on desktop and mobile before making this distribution model available. Retain the experimental-use and privacy warnings; individual projects do not eliminate Google OAuth requirements or application security risks.

### 7. Security hardening and OAuth session management
- Keep OAuth access tokens in memory only. Save a boolean authorization preference in localStorage after authorization with read access, including read-only grants. Clear it if a new token lacks read access. Google sign-in sessions and previously granted consent are separate from access-token expiration.
- No separate SchoolSync authentication or two-factor system is planned.
- Start Google authorization only after a user click. Use the standard Google account chooser for routine sign-in. The saved browser preference determines whether to show SchoolSync's notice and contains no account identifier. Google returns granted scopes after authorization. At token expiry, cancel pending requests, clear the library and offer manual sign-in.
- “Revoke Google access” is the only disconnection action. Enable it only with an unexpired access token and at least one granted Drive scope. It confirms that SchoolSync's Google permissions will be removed, the session will end, renewed consent will be required, and Drive documents will remain intact. Clear the saved connection preference on confirmation, reuse local session cleanup and pass the current in-memory token to Google Identity Services `google.accounts.oauth2.revoke()`. Disable sign-in while awaiting the callback. Report success only when Google returns `successful: true`. On error or after 30 seconds without confirmation, explain that access may remain authorized and direct the user to the Google Account's third-party connections. The CSP permits the SDK's specific OAuth revocation endpoint. Token expiration and page closure do not trigger revocation. No additional OAuth scopes or Drive requests are required.
- Prioritize preventing token theft: review XSS risks and unsafe DOM operations, strengthen Content Security Policy where compatible with Google services and PDF.js, review and pin external dependencies, retain minimal OAuth scopes and folder authorization checks, and review Git history and Google Cloud credential restrictions. Validate changes before stable release.
- Local, version-pinned PDF.js and a restrictive meta CSP are in place. Google sign-in, Picker, Drive import and PDF viewer flows validated under this policy. Use the official PDF.js 6.5.438 legacy distribution in `vendor/pdfjs/6.5.438/`. Its verified archive SHA-256 is `55138aa33b5f1f6f68809895338b947f395f344eb6381d424b2420d6daa6a844`. Verify upstream advisories, archive integrity, runtime resources and licenses on upgrades. The meta CSP permits WebAssembly decoding and pins the Picker dialog and Google Identity Services button stylesheets by hash. Verify the SDK origin and exact stylesheet bytes before updating either hash. Meta CSP cannot enforce `frame-ancestors` or report-only mode.
- Direct authenticated Drive requests use a shared HTTPS origin and path allowlist and reject redirects. Google Picker continues to use its SDK authorization. Navigation, PDF downloads and imports validated with an authorized account.

### 8. Simplified Google Drive authorization
- Request only `drive.readonly` in configured read-only mode. In full-access mode, request `drive.readonly` and `drive.file` together during sign-in. Do not request full Drive write access.
- Show a security and privacy notice before first authorization, after revocation and when the user explicitly requests missing permissions. Present three concise sections: Permissions, Google verification, and Security & risks. Explain the requested permissions, the limits of safeguards, backups, and the unverified-app warning expected during beta testing, including Google's Back to safety and Continue options. When the notice applies, open Google OAuth after the user continues.
- Check the granted scopes with Google Identity Services `hasGrantedAllScopes()` after each token response. Require read access for the library and both scopes for import management and Drive mutations. Offer explicit reauthorization for incomplete grants and keep the available access when a retry is declined without a new token. Clear permission state with the session.
- Keep **Manage imports** available with operational controls disabled when write access is unavailable. In configured read-only mode, explain how to switch modes in settings. In full-access mode with only read consent, offer reauthorization. Offer explicit reauthorization when Google reports refused permissions and report genuine sign-in failures separately.
- After sign-in with both OAuth scopes, check `isAppAuthorized` and `canAddChildren` on both `__imports` and `__pendings`, and `isAppAuthorized` and `canEdit` on existing `preserved_files.json` and `import_config.json` files. Show the top-level **Authorize import access** button when access is incomplete. Only a click opens the filtered Google Picker view with grantable items still missing authorization. Enable multiple selection where available, validate returned IDs and recheck grants after Picker closes, including on cancellation. Hide the button when all required access is confirmed. Drive owner permissions must be granted separately. When the registry is absent, leave its creation to the existing validated import path.
- SchoolSync can read the entire Drive. Google grants write access to explicitly authorized or app-created files and folders, subject to the user's Drive permissions. Authorization of an existing folder does not extend to its existing children. SchoolSync restricts import mutations to the validated `SchoolSync/__imports` hierarchy through application-level checks.
- Imports verify the destination path and write permissions before starting or resuming uploads. Individual files use that batch-level check, so a folder move after validation may go undetected until the next metadata operation. Other creates, registry updates and plan cleanup still revalidate their targets. Moved or unauthorized targets and automatic finalization validated. New batches reserve IDs in groups of up to 1,000 per request; plan and ticket validation reads run in parallel.

### 9. SchoolSync library initialization
- Include a versioned `templates/structure.json` template in the public repository describing the standard SchoolSync folder hierarchy, with generic instruction document templates in the same directory. Resolve template paths relative to the manifest directory. Exclude personal documents, account information, private identifiers and user-specific content.
- Use `__system/__global_instructions.txt`, `__system/__course_instructions.txt` and `__system/__formatting_instructions.txt` as UTF-8 `text/plain`, and `__system/__index.json` and `__system/__keyword_index.json` as UTF-8 `application/json`. Use a UTF-8 `text/plain` file named `__instructions.txt` in each relevant subject folder.
- Reuse the existing `__imports/__pendings` folder and its contents when present.
- Add an “Initialize SchoolSync” button for users without a library. Create the root folder and its required descendants and generic documents directly in the connected user's Drive using the existing OAuth scopes. No public Drive template or access to another user's Drive is required. With drive.file, create the root without an explicit parent after checking My Drive's canAddChildren capability; verify its actual parent and app authorization. Validate preference and planner template schemas before any setup write.
- Replace `{{STRUCTURAL_INDEX_URL}}` and `{{KEYWORD_INDEX_URL}}` in newly created templates with verified direct Drive file URLs. Populate the structural index from verified folders and initialize the keyword index empty. Never publish personal IDs or overwrite existing instructions or indexes.
- Detect existing marked libraries before creation. An unrelated unmarked folder named SchoolSync does not prevent initialization. Add the public marker and pending state when creating the root, and mark it complete only after verifying all planned items and contents. Keep private initialization operation markers for local recovery. Before use, explicitly link a current-format unmarked SchoolSync folder directly in My Drive through Picker: validate its global system and queue structure, current preferences, edit grant and uniqueness; confirm the metadata-only write and read it back. Never automatically adopt folders by name. Do not overwrite existing files; support safe retries after interrupted initialization and verify the completed structure before opening the library. A marked library may be renamed, but must remain directly in My Drive. Independent-device setup/linking still has a concurrency window.
- Store a local recovery record keyed by verified account and OAuth client. Reserve Drive IDs before creating files and match the operation marker, ID, MIME type and parent before reusing a setup item. Keep all existing content intact and block setup on conflicts. Keep template bytes in new local recovery records so content-only template changes do not break a retry. Use a same-profile Web Lock and verify the completed folder tree and template bytes before marking the root complete. Resume using the original browser profile and OAuth client. Simultaneous initialization from independent devices or profiles is unsupported.
- Generate a flat structural index in hierarchy order with `label`, `depth` and `url`. Use depth 0 for levels and subjects and depth 1 for direct subject children. Validate both generated indexes against the search schemas. Create the empty keyword index first, then the structural index, then the instructions that link to both.
- Cache subject and child folder IDs and names by authenticated account, root ID and level ID. Seed the cache from verified initialization folders. Rebuild invalid caches from Drive. Discover only direct child folders and offer manual refresh. Cache data has no role in Drive authorization.
- Validate initialization, recovery, subject discovery and portability, authorization and imports on desktop and mobile.

### 10. Workspace storage and planner

Use these current UTF-8 JSON schemas. Each workspace is a visible direct level folder identified by its Drive ID. Templates show the initial values. Keep all keys, including explicit nulls. Reject unknown fields and unsupported versions. Maintain stable IDs when editing records.

| Path | Fields and semantics |
| --- | --- |
| `__system/preferences.json` | `version: 2`, `theme` (system, light or dark), `defaultWorkspaceId` and `defaultImportWorkspaceId` (Drive folder ID or null). |
| `<workspace>/__system/preferences.json` | `version: 1` and `icons` mapping Drive subject folder IDs to single emoji graphemes. |
| `<workspace>/__planner/timetable.json` | `version: 1`, `referenceMonday` (ISO date of a week A Monday or null until configured), `lessons` (array of recurring series). |
| `<workspace>/__planner/tasks.json` | `version: 1`, `entries` (array of tasks, events and notes). |

Keep instructions, indexes and the import queue global. Preferences contain no subject catalog. Resolve defaults against live levels and open the global library if the preferred year is unavailable. The import level is independent of the planner and defaults to the explicit import preference, then the active year, then a visible level. The confirmed ticket destination remains authoritative.

Each lesson has `id` (unique stable UUID), `title` (nonempty string), `subjectId` (Drive folder ID or null), `day` (integer, Monday 0 through Sunday 6), `start` and `end` (24-hour HH:mm, start before end on the same day), `repeat` (weekly, A or B), `room` and `notes` (strings, empty when absent). A/B requires a reference. Weeks alternate in both directions. Edits affect the whole series. Overlapping times require confirmation. Local ICS export emits folded UTF-8 CRLF lines and bounded weekly recurrence groups in UTC. The selected browser zone or UTC determines wall times. Offset changes split groups. The export range is inclusive and capped at 3,660 days.

ICS import reads local files up to 2 MB and 500 VEVENTs. Use uppercase properties with SUMMARY, DTSTART, DTEND and a weekly RRULE, INTERVAL 1 or 2, optional matching single BYDAY, WKST, COUNT or UNTIL. Use whole-minute same-day lessons in floating local time, the browser's exact TZID, or UTC. Reject incompatible zones and UTC series with changing local offsets. Alternating lessons require an existing A Monday. No exception dates, overrides, nested alarms or one-off entries. Preview flags skipped events, duplicates and overlaps. Confirmation adds selected series without calendar date bounds, preserving existing records.

Each entry has `id`, `title` and `subjectId` as above, `type` (task, event or note), `description` (string), `scheduled` and `deadline` (independent YYYY-MM-DD or null), `completed` (boolean, false except for completed tasks), `createdAt` and `updatedAt` (ISO UTC timestamps with milliseconds). Keep creation time unchanged. Only missed deadlines make open entries overdue.

- Drive is authoritative. Load on connection and explicit refresh. Cache by verified permission ID, root, workspace ID for scoped records, resource, Drive file ID and version. Local-only appearance overrides are separate. Browser storage is private but unencrypted. Never export planner data in Cloud configuration.
- Require both scopes, a unique live root, exact direct parents, name, MIME type, file identity, version, app authorization and edit capability for workspace writes. Serialize writes per Drive file with Web Locks in the same browser profile and origin. Require the loaded Drive version to match uncached metadata immediately before a single PATCH. Compare the saved content with the submitted data, then make one final uncached metadata GET to recheck identity and permissions. Accept a final version at least as recent as the PATCH response and cache that verified version. Reject missing versions, a change before writing, or a final version older than the PATCH. Report the failing pre-write check, upload response, readback or post-write metadata check without displaying file data or credentials. Conflicts and unconfirmed writes require refresh and manual reapplication. Never retry a mutation automatically. This is best-effort, non-atomic conflict detection. A different browser, device or Drive editor can still write between the version check and PATCH, or after the content readback.
- Workspace setup uses the initialization helpers and an explicit Picker action. Setup adds missing preference and planner files and their required folders. Global instructions, indexes and import infrastructure are checked by name, MIME type and parent, with missing components reported separately. Import rules and the preserved registry remain optional until needed by imports. The version 2 structure manifest declares global and school-year components separately. The inventory performs one paginated, name-filtered listing per relevant parent. Duplicate names, wrong MIME types, invalid preference or planner JSON, and unsuccessful reads produce separate errors. Only a successful listing can establish that a component is missing among visible items. Scope changes reuse the global result and workspace JSON caches are keyed by file ID and version. Revalidate the selected year as a direct child before every scoped write. Creation needs an authorized parent with canAddChildren. Recheck after Picker or interruption. Web Locks coordinate setup in the same profile only. Do not run first setup concurrently on independent devices.
- Reuse the live level listing. Load direct automatic children when selecting a subject or previewing its rule. Null subSubjects means not yet requested. Refresh subjects invalidates the catalog and reloads destination rules. Keep import authorization and mutation checks separate.
- Preview PDFs up to 200 MB, text and Markdown up to 5 MB as plain text, PNG, JPEG, GIF (first frame) and WebP up to 40 MB and 40 million preview pixels. Large JPEG frame headers allow downsampling before canvas allocation. Offer authorized external links on preview failure. Use Drive browser links on approved Google origins for unsupported files, including native Docs, Sheets and Slides. Only show download when canDownload and a supported webContentLink are available.

### Implementation priorities
1. Validate the on-demand ChatGPT project workflow. Scheduled processing is optional and outside the stable-release requirements.
2. Independent Google Cloud setup, real-Drive validation of initialization, imports, linking, workspaces, workspace conflict detection and account isolation; review licensing, privacy and Google API policies.
3. Final security audit, including dependency advisories, Git history, credential restrictions and replacement or revocation of the previously published Picker API key as appropriate.

## Learning workflow
Existing course documents should be suitable for revision. AI assistant can generate exercises, flashcards and revision support on demand. No dedicated flashcard, revision or progress-tracking folders are planned.

## Current technical configuration
- Google Identity Services uses the validated runtime OAuth client ID. Picker uses the validated runtime project number and browser API key. Configuration values are passed as SDK arguments and rendered only as form values. Google endpoints and the CSP are fixed.
- Direct bearer-token requests are limited to HTTPS `www.googleapis.com` Drive v3 file and upload endpoints and the exact read-only `about?fields=user(permissionId),storageQuota(usage,limit)` request. Reject redirects. The permission ID scopes the subject catalog to a Drive account without collecting email addresses.
- Direct Drive reads have up to four total attempts on HTTP 429 or HTTP 403 with an explicit temporary rate-limit reason. Other errors, including permanent quota and permission errors, do not trigger retries. Delays start at 1, 2 and 4 seconds plus up to 250 ms of jitter. Honor an exposed `Retry-After` delay or date if the wait is at most 30 seconds; otherwise stop and tell the user to retry later. The operation's status shows a cancellable countdown and groups concurrent waits. Keep mutations and ID allocation single-attempt, with existing import recovery and validation paths.
- Import recovery matches original SHA-256 hashes independently of local filenames, restores saved names and settings, and skips verified uploads. Photos are regular imports only.
- Manual recovery can restore just the matched originals. Keep `upload-plan.json` after a partial upload, refresh the batch and list the remaining originals. Publish the final ticket only when every expected original is present and verified.
- Manual unfinished-import filters are Last hour, Last 24 hours, Last 7 days and Ever (default). Registry maintenance loads the JSON first, then checks only explicitly requested files. It updates names, retains moved files and removes entries only on confirmed trash status; ambiguous failures retain entries.
- Registry entries contain `sha256`, `fileId`, `batchId`, `name` and `destination`. Same-profile operations are serialized; separate Drive checks and writes leave a cross-device concurrency window.
- Import success is displayed only after verification and cleanup. Regular-only imports do not read the preserved registry.
- Internal instruction and index names beginning with `__` are hidden from library navigation.

## Remaining validation checks
- [x] Bounded read retries validated with targeted simulations; live rate-limit behavior has not been tested.
- [x] Explicit Google access revocation manually validated.
- [x] Full and partial OAuth consent, manual sign-in after reload or expiration, notice visibility and preference removal on revocation validated.
- [x] Manual interruption recovery by refreshing during uploads validated.
- [x] Partial recovery, unfinished batch deletion, preserved registry maintenance and end-to-end AI assistant processing validated. Cross-device concurrent imports are a documented limitation.
- [x] Unified Picker authorization after revocation validated, including mixed folder/file selection and partial or cancelled selection.
- [ ] Review Cloud key restrictions and previously published identifiers before stable release.
- [ ] Perform the final security audit: logs, token handling, dependency advisories, Git history, mutation safety and quota monitoring.
- [ ] Validate configuration editing, reset and account isolation on real Drive.
- [ ] Manually validate library initialization, interrupted setup, dynamic subjects and configuration portability.
- [ ] Manually validate automatic and nested destinations, read-only rules, interrupted imports and preserved originals on Drive.
- [ ] Validate the complete workflow on desktop and mobile with a second independent authorized account before deciding on stable release.

## Current progress

### Completed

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
- [x] Interface design and ergonomics.
- [x] Text, Markdown and raster previews with permission-aware Google links.
- [x] School-year workspaces, global defaults, workspace icons and independent planner files implemented.
- [x] Import workspace selection, confirmed-file progress and preview fallback actions.
- [x] Local ICS export and reviewed weekly or biweekly ICS import.
- [x] Individual Google Cloud configuration implemented.
- [x] Google Cloud setup guide published and linked from the site.
- [x] Explicit Google access revocation implemented.
- [x] Authorization and import validation.
- [x] Both Google Cloud access modes and the SHA-256 file import fix manually validated.
- [x] JSON configuration import and export manually validated.
- [x] SchoolSync structure template and library initialization implemented.
- [x] Lightweight structural and keyword index search, manually validated on the owner's real Drive.
- [x] AI import-processing shortcut.
- [x] Workspace write confirmation verified on the owner’s real Drive.
- [x] MIT license for SchoolSync.
- [x] Local starred items and recent files, Drive storage and customizable light and dark accents.

### Remaining (priority order)

- [ ] Validate on-demand import processing in a dedicated ChatGPT project.
- [ ] Validate the setup guide on a second independent Google Cloud project.
- [ ] Manual validation of initialization and current import formats.
- [ ] Validate library linking and renamed roots, workspace setup, workspace conflict detection and account isolation on real Drive.
- [ ] Validate shortcut navigation, isolation and storage quotas with authorized Drive accounts.
- [ ] Review licensing, privacy information and Google API policies before stable release.
- [ ] Final security audit before stable release, including dependency advisories, Git history, key rotation and Cloud restrictions.
