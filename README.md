# 📚 SchoolSync

A personal school library in Google Drive, with a browser-based document reader, planner and AI-assisted import workflow. Designed primarily for ChatGPT Plus; other assistants with suitable Drive access may work but have not been tested.

**[🌐 Open SchoolSync](https://paulom-s.github.io/SchoolSync/)**

> **Beta — feature-complete, pending final validation and security audit.** Bugs or incompatible updates may cause data loss. Keep backups, avoid sensitive data and concurrent writes.

## ✨ Features

- Browse school documents and preview PDFs, text and images.
- Quickly access local favorites and recent files, customize the accent color and view Drive storage usage.
- Search indexed documents and course concepts, with typo tolerance and support for Google Docs, Sheets and Slides.
- Create a private library with your own school years and subjects.
- Manage timetables, supported ICS calendars, tasks, events and notes.
- Import documents, detect duplicates, preserve originals and recover interrupted uploads.
- Use a compatible AI assistant to process imports and help with revision.

<a id="google-cloud-setup"></a>

## ⚙️ Google Cloud setup

Each user needs their own Google Cloud project. *No client secret is needed by SchoolSync.* Read-only access lets you browse documents; Full access also enables library setup, imports and planner edits.

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project.
2. In [API Library](https://console.cloud.google.com/apis/library), enable **Google Drive API** and, for full access, **Google Picker API**.
3. In [Google Auth Platform](https://console.cloud.google.com/auth/overview), configure branding (app name, support email and developer contact email), audience and data access. Select External if you use a personal Google account. For an external app in testing, add your own Google account as a test user. Configure the Drive scopes `https://www.googleapis.com/auth/drive.readonly` and, for full access, `https://www.googleapis.com/auth/drive.file`. Keep the app in testing for the beta; follow Google's applicable verification and usage requirements.
4. In [Clients](https://console.cloud.google.com/auth/clients), create an OAuth client of type **Web application**. Add `https://paulom-s.github.io` as an authorized JavaScript origin (no path or trailing slash). Copy the **client ID**, not the client secret. No redirect URI is required for the browser token flow.
5. For full access, open [Credentials](https://console.cloud.google.com/apis/credentials), create an API key, restrict it to **Google Picker API** and **Google Drive API**, and set website restrictions to `https://paulom-s.github.io/*` and `https://docs.google.com/*`. Copy the key and the numeric project number from the same project (see [project settings](https://console.cloud.google.com/iam-admin/settings)).
6. Open SchoolSync → **Google Cloud settings**. Enter the OAuth client ID for Read-only, or all three values for Full access. Save and sign in with your test account. Google may show an unverified-app warning; continue only for your own trusted test project.

*Keep exported configuration files private. Browser-stored settings are not encrypted. Google Console labels may vary; the guide still needs validation with an independent project.*

## 🎒 First use

Choose **Initialize SchoolSync** in Full access, enter your school year and subjects, and confirm. Resume interrupted setup using the same browser profile and OAuth client.

For an existing current-format, unmarked library, use **Link existing library** instead. Avoid duplicates. Keep the library directly in My Drive; you may rename it after linking.

Select a workspace to browse documents, use **Timetable** and **Tasks**, or open **Recent files** and **Starred**. Use **Set up workspace** if planner components need authorization or creation. Set week A before adding alternating lessons. Favorites and the last 20 documents are local to the account, library and workspace, not synced across devices. Clear the history from Recent files and choose an accent under Settings.

Use **Manage imports** to select a destination, add comments and upload. Authorize the requested items in Picker. Use **Unfinished imports** to recover interrupted uploads.

Follow **Settings → AI assistant** to connect Google Drive in a dedicated ChatGPT project, copy the instructions and save its home URL. **Process imports** opens a fresh chat with the processing prompt. The assistant needs separate Drive access.

After manual Drive changes, ask the assistant to update the affected index entries, then use **Refresh workspace**. Refresh before retrying a conflicting or unconfirmed save.

## 🔒 Privacy and safety

SchoolSync is a static browser application without a dedicated backend. Drive read-only permission can read the entire connected Drive; drive.file allows writing to explicitly authorized or app-created items, not automatically to existing folder contents. Access tokens stay in memory; settings and some library/planner data are cached locally. Use a trusted browser profile.

Local browser storage is unencrypted; clearing site data removes local favorites and history. Drive write checks are best-effort, not atomic across devices. SchoolSync checks permissions and paths and is designed to trash rather than permanently delete files. Revoke permissions through Settings or [Google Account connections](https://myaccount.google.com/connections).

## 🚀 Current progress

### Completed

- [x] Static website, GitHub Pages hosting and MIT license.
- [x] Google authentication, individual Cloud configuration, read-only and full access, configuration transfer and access revocation.
- [x] Library initialization, linking, school-year workspaces and folder navigation.
- [x] Integrated document previews and indexed search, including real-Drive search validation.
- [x] Document imports, SHA-256 deduplication, original preservation and interrupted-upload recovery.
- [x] AI-assisted import processing and dedicated project shortcut.
- [x] Workspace preferences, timetables, supported ICS import/export and task management.
- [x] Drive authorization checks, bounded read retries and real-Drive workspace write confirmation.
- [x] Responsive interface, local favorites and recent files, storage indicator and customizable accents.

### Remaining (priority order)

- [ ] Validate on-demand import processing in a dedicated ChatGPT project.
- [ ] Validate the setup guide on a second independent Google Cloud project.
- [ ] Manual validation of initialization and current import formats.
- [ ] Validate library linking and renamed roots, workspace setup, workspace conflict detection and account isolation on real Drive.
- [ ] Validate shortcut navigation, isolation and storage quotas with authorized Drive accounts.
- [ ] Review licensing, privacy information and Google API policies before stable release.
- [ ] Final security audit before stable release, including dependency advisories, Git history, key rotation and Cloud restrictions.

## 🧪 Beta testing

Test with a dedicated Google account on desktop and mobile. Report reproducible problems in [GitHub Issues](https://github.com/paulom-s/SchoolSync/issues) without sharing school documents, credentials or private Drive identifiers.

## License

SchoolSync is distributed under the [MIT License](LICENSE). PDF.js and other bundled third-party components retain their own licenses and notices, including the [PDF.js license](vendor/pdfjs/6.5.438/LICENSE).

## 🛠️ Local development

Run `python3 -m http.server 8000` from the repository root. Add `http://localhost:8000` to OAuth JavaScript origins and `http://localhost:8000/*` to Picker key website restrictions.

See [PROJECT_PLAN.md](PROJECT_PLAN.md) for technical details and [templates/structure.json](templates/structure.json) for the library structure.
