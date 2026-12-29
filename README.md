# 📚 SchoolSync

A personal school library in Google Drive, with a browser-based document reader, planner and AI-assisted import workflow. Designed primarily for ChatGPT Plus; other assistants with suitable Drive access may work but have not been tested.

**[🌐 Open SchoolSync](https://paulom-s.github.io/SchoolSync/)**

> **Beta — feature-complete, pending final validation and security audit.** Updates may introduce bugs or incompatible changes and could cause data loss. Security safeguards are implemented, but the final security audit and real-Drive validation are incomplete; security and reliability are not guaranteed. Keep backups, avoid sensitive data and concurrent writes from different devices.

## ✨ Features

- Browse school documents and preview PDFs, text and images.
- Quickly access local favorites and recent files, customize the accent color and view Drive storage usage.
- Search indexed document titles, subjects, chapters, keyword sections and descriptions with typo tolerance, including long plural forms. Search can open indexed Google Docs, Sheets and Slides. For existing files or manual Drive changes, ask the assistant to update the structural index for the affected files or folders, then use **Refresh workspace**.
- Create a private library with your own school years and subjects.
- Manage timetables, supported ICS calendars, tasks, events and notes.
- Import documents, detect duplicates, preserve originals and recover interrupted uploads.
- Use a compatible AI assistant to process imports and help with revision.

<a id="google-cloud-setup"></a>

## ⚙️ Google Cloud setup

Each user needs their own Google Cloud project. *No client secret is needed by SchoolSync.*

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project.
2. In [API Library](https://console.cloud.google.com/apis/library), enable **Google Drive API** and, for full access, **Google Picker API**.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), configure branding (app name, support email and developer contact email), audience and data access. Select External if you use a personal Google account. For an external app in testing, add your own Google account as a test user. Configure the Drive scopes `https://www.googleapis.com/auth/drive.readonly` and, for full access, `https://www.googleapis.com/auth/drive.file`. Keep the app in testing for the beta; follow Google's applicable verification and usage requirements.
4. In [Clients](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**. Add `https://paulom-s.github.io` as an authorized JavaScript origin (no path or trailing slash). Copy the **client ID**, not the client secret. No redirect URI is required for the browser token flow.
5. For full access, open [Credentials](https://console.cloud.google.com/apis/credentials), create an API key, restrict it to **Google Picker API** and **Google Drive API**, and set website restrictions to `https://paulom-s.github.io/*` and `https://docs.google.com/*`. Copy the key and the numeric project number from the same project (see [project settings](https://console.cloud.google.com/iam-admin/settings)).
6. Open SchoolSync → **Google Cloud settings**. Enter the OAuth client ID for Read-only, or all three values for Full access. Save and sign in with your test account. Google may show an unverified-app warning; continue only for your own trusted test project.

*Keep exported configuration files private. Browser-stored settings are not encrypted. Google Console labels may vary; the guide still needs validation with an independent project.*

## 🎒 First use

Choose **Initialize SchoolSync** in Full access, enter your school year and subjects, and confirm. SchoolSync creates and verifies the library directly in My Drive using public templates and a custom folder marker. Resume interrupted setup using the same browser profile and OAuth client.

Already have a current-format unmarked SchoolSync library? Choose **Link existing library** instead, select the existing folder and confirm. Do not initialize a duplicate. The folder must remain directly in My Drive; its display name may change after linking.

Select a workspace to open **Recent files** and **Starred** from the sidebar. Favorites and the 20 most recent documents stay in this browser, scoped to the verified account, library and workspace. Favorites also work in Read-only mode and do not sync across devices. Clearing site data removes these local lists. Use **Clear recent files list** to clear the selected workspace’s history. Browser storage is unencrypted. Choose one of six accent colors under **Settings**. Drive storage shows account usage at sign-in when available.

Select a workspace to use Timetable and Tasks. Use **Set up workspace** to authorize or create missing planner components. Set week A before adding alternating lessons. ICS import supports a documented subset of recurring lessons. Workspace saves check the Drive version before writing, verify the saved content and record the latest verified Drive version. Conflict detection is best-effort and non-atomic. Another device or Drive editor can still write between checks. Avoid editing the same workspace from multiple devices at once. Save errors identify the failed check without revealing Drive identifiers or file contents. If a save reports a conflict or cannot be confirmed, refresh the workspace before trying again.

Use **Manage imports** to select a destination, add optional comments and upload. Authorize the requested folders/files in Picker, and wait for verification. Follow **Settings → AI assistant** to set up a dedicated ChatGPT project, connect Google Drive, copy the project instructions and save the project home URL for the connected Drive account and library. Settings stay visible. Account and library actions are disabled until available, and Google Cloud settings can be opened before sign-in. **Process imports** opens the project home in a new tab with the processing prompt in the URL for a fresh chat. Use **Unfinished imports** for interrupted uploads. The AI assistant needs separate Drive access; SchoolSync does not send documents to an AI API.

## 🔒 Privacy and safety

SchoolSync is a static browser application without a dedicated backend. Drive read-only permission can read the entire connected Drive; drive.file allows writing to explicitly authorized or app-created items, not automatically to existing folder contents. Access tokens stay in memory; settings and some library/planner data are cached locally. Use a trusted browser profile.

The public folder marker identifies a library, not an access-control boundary. SchoolSync checks permissions and paths before mutations. It is designed to trash rather than permanently delete files. Revoke permissions through Settings or [Google Account connections](https://myaccount.google.com/connections).

## 🚀 Current progress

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


## 🧪 Beta testing

Beta users need their own Google Cloud project and should use a dedicated Google account. Test initialization, document imports, planner edits and recovery on desktop and mobile. Report reproducible issues without including school documents, credentials or private Drive identifiers. A stable release remains pending the checks above.

## License

SchoolSync is distributed under the [MIT License](LICENSE). PDF.js and other bundled third-party components retain their own licenses and notices, including the [PDF.js license](vendor/pdfjs/6.5.438/LICENSE).

## 🛠️ Local development

Run `python3 -m http.server 8000` from the repository root. Add `http://localhost:8000` to OAuth JavaScript origins and `http://localhost:8000/*` to Picker key website restrictions.

See [PROJECT_PLAN.md](PROJECT_PLAN.md) for technical details and [templates/structure.json](templates/structure.json) for the library structure.
