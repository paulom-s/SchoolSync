# 📚 SchoolSync

SchoolSync is a personal school library for organizing courses, exercises and assessments stored in Google Drive, with AI-assisted learning and document processing.

Developed with and primarily designed for a ChatGPT Plus subscription, SchoolSync aims to turn any large language model (LLM) with suitable Google Drive access into a personal educational assistant. Its library structure, instructions and import protocol are provider-independent. To process imports, the assistant must be able to read and update the relevant Drive files. Compatibility with other services has not been tested.

A public release is planned around a shared website where each user connects their own Google Cloud project and private Drive library. The individual setup is available in this codebase for closed testing.

**[🌐 Open SchoolSync](https://paulom-s.github.io/SchoolSync/)**

> [!WARNING]
> **Under active development — closed testing only. Do not use SchoolSync yet.**
>
> The source code and website are public, but application access is currently restricted to authorized Google OAuth test accounts. SchoolSync is experimental and not production-ready. Bugs, data loss and security or privacy issues may occur. Any authorized testing is entirely at your own risk.
>
> SchoolSync can read the entire connected Google Drive. Google grants write access to explicitly authorized or app-created files and folders, subject to your Drive permissions. Folder authorization does not extend to existing contents. Workspace setup and editing use separate checks for global and per-workspace files. SchoolSync uses application-level checks to restrict import changes to the validated `SchoolSync/__imports` hierarchy. SchoolSync should never permanently delete Drive files or empty the trash. When removing files, it should move them to the Drive trash, where Google normally keeps them for 30 days unless they are restored or permanently deleted earlier. Keep backups and use a dedicated test account without sensitive data.

---

## ✨ Features

- Sign in with Google and browse your private school library.
- Initialize a library with your own school level, subjects and optional sub-subjects.
- Read PDFs, plain text, Markdown and raster images in the browser. Open other files in Google apps or download them when Drive provides access.
- Plan weekly or alternating lessons, import and export supported ICS calendars, and manage tasks, events and notes independently for each school year.
- Import mixed photos, PDFs and office documents with a verified destination and optional processing comments.
- Skip duplicate files, preserve selected originals and recover interrupted imports.
- Restore unfinished imports in stages and manage the preserved-file registry on demand.
- Ask a compatible AI assistant to organize imported material, update courses and help with revision.

Private documents remain in Google Drive. SchoolSync runs in the browser without a dedicated backend or paid AI API.

When Google Drive temporarily rate-limits a read, SchoolSync shows a countdown and makes up to four attempts. If the limit persists, wait before trying again. For an interrupted upload, open **Manage imports → Unfinished imports** and use **Check unfinished imports** or retry with the same files.

Avoid simultaneous imports into the same library from different devices or browser profiles. Imports are coordinated across tabs of the same browser profile only.

Use **Library** to return from imports, and the folder path to jump to a parent. On small screens navigation moves to the top. Choose System, Light or Dark next to **Settings**.

Use **•••** on a subject to pick an emoji or restore the default folder. Themes sync globally and subject icons sync within their school year when authorized. Read-only changes stay local. In the PDF reader, use **Fit to width** or **Fit to page** and press Escape to return.

On first use, **Google Cloud settings** opens automatically. Reopen it from **Settings**. **Read-only** requires an OAuth client ID and lets you browse Drive and view PDFs. **Full access** also requires the Picker API key and numeric project number from the same project and enables imports after Google grants the required permissions. SchoolSync checks formats when saving. Google checks the credentials during sign-in and Picker authorization. Edit, switch modes or reset from the same settings. Changing or resetting them ends the local session.

The eye buttons reveal individual fields until you hide them or reopen settings. Masking does not encrypt saved values. Use **Export configuration** to download Google Cloud settings as `schoolsync-config.json`. Keep it private because it may contain your Picker API key. **Import configuration** accepts the current Google Cloud export and asks before replacing saved settings.

Select **Sign in with Google** to choose an authorized Google account. SchoolSync shows its authorization notice on first use, after revocation and when you request missing permissions. It skips the notice for routine sign-in when authorization is remembered in this browser. Access tokens stay in memory. Read-only mode allows browsing and PDF viewing, with import controls disabled until write permission is granted.

SchoolSync identifies a unique library in My Drive by public custom folder metadata, not by its display name. Unrelated folders named SchoolSync are ignored. If you already have an unmarked library named SchoolSync directly in My Drive, sign in with both Drive permissions, choose **Link existing library**, select the correct folder in Google Picker and confirm. Only identification metadata is added; the folder and its contents remain unchanged. Do not initialize a second library. If Drive has no library, sign in with both Drive permissions and choose **Initialize SchoolSync**. Enter your own school level and subjects, with one optional sub-subject per line. The app creates the root directly in My Drive with drive.file, without requiring full Drive write access or Picker selection of My Drive. It checks root creation capability, verifies each created item and its template contents, and marks the library complete only after verification. If setup is interrupted, sign in again and resume using the same browser profile and OAuth client.

### Workspace setup

Select a school year in **Workspace**. **Global library** opens the root. **Settings → Set default workspace** remembers a year for sign-in. Selecting it again and using **Clear default workspace** restores the global start page. Timetable and Tasks belong to the selected year.

The current hierarchy is defined by [the structure manifest](templates/structure.json). Global preferences use [version 2](templates/preferences.json); each year has [version 1 preferences](templates/workspace_preferences.json) and its own planner files. Keep global indexes and imports in place. Existing libraries must already use the current layout; no automatic migration runs. Back up data before any manual changes.

SchoolSync checks global components at sign-in and checks each school year when you open it. With full access, **Set up workspace** appears when missing workspace components can be created or editable files need a grant. Read the listed paths, authorize the requested items in Picker if needed, then confirm creation. If setup is interrupted, reopen it to check which components still need attention. Use **Settings → Refresh workspace** after external edits. Missing global instructions, indexes or import infrastructure are reported separately.

In **Timetable**, set a Monday with **Set week A** before adding alternating lessons. **Export ICS** uses an inclusive date range and defaults to your browser time zone. **Import ICS** previews weekly or alternating lessons before adding them. Series are added without date limits. Unsupported events are listed. **Tasks** separates scheduled dates from deadlines. Read-only users can view planner data and export locally. Planner data and preferences are cached in this browser profile. Use a private profile on a trusted device.

### Imports

In **Manage imports**, verify the import workspace and subject. **Remember for imports** overrides the active year. **Use active workspace** clears that override. The upload percentage counts confirmed originals. Wait for verification and cleanup before assuming success. **Configure subjects** offers automatic detection, one fixed folder, or a checklist of allowed folders in an expandable tree. The import ticket records the complete Drive path. A batch can contain different document types and chapters for the same destination. The assistant classifies each file and follows optional comments. **Refresh subjects** updates the automatic catalog and keeps your custom rules.

After sign-in with write permission, SchoolSync checks `__imports`, `__pendings` and existing `preserved_files.json` and `import_config.json` files. If access is incomplete, use **Authorize import access** at the top of the page. Google Picker offers multiple selection where available. SchoolSync rechecks access when Picker closes. If some items still need authorization, use the same button again. If the registry is missing, SchoolSync creates it when a preserved import needs it.

SchoolSync requires current upload plans, tickets and a version 3 preserved registry. Older formats are not supported during development.

**Settings → Revoke Google access** clears the saved preference and asks Google to remove SchoolSync's permissions. After successful revocation, you must grant consent again the next time you sign in. No Drive documents are deleted. If revocation cannot be confirmed, open your Google Account's third-party connections, select SchoolSync and choose **Remove access**. [Google Account connections](https://myaccount.google.com/connections)

## 🚀 Current progress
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
- [ ] Validate library linking and renamed roots, workspace setup, conditional writes and account isolation on real Drive.
- [ ] Lightweight structural and keyword index search.
- [ ] AI import-processing shortcut.
- [x] Individual Google Cloud configuration implemented.
- [ ] Google Cloud setup documentation and final validation.
- [x] Explicit Google access revocation implemented.
- [ ] Final security audit before public release.
- [x] Authorization and import validation.
- [x] Both Google Cloud access modes and the SHA-256 file import fix manually validated.
- [x] JSON configuration import and export manually validated.
- [x] SchoolSync structure template and library initialization implemented.
- [ ] Manual validation of initialization and current import formats.


---

## 🛠️ Local development

Run from the repository root:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`. Add this exact origin to your OAuth web client and include it in your Picker key's website restrictions. Use an authorized test account.

See [PROJECT_PLAN.md](PROJECT_PLAN.md) for technical requirements and the roadmap.
