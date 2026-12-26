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
> SchoolSync can read the entire connected Google Drive. Google grants write access to explicitly authorized or app-created files and folders, subject to your Drive permissions. Folder authorization does not extend to existing contents. SchoolSync uses application-level checks to restrict import changes to the validated `SchoolSync/__imports` hierarchy. SchoolSync should never permanently delete Drive files or empty the trash. When removing files, it should move them to the Drive trash, where Google normally keeps them for 30 days unless they are restored or permanently deleted earlier. Keep backups and use a dedicated test account without sensitive data.

---

## ✨ Features

- Sign in with Google and browse your private school library.
- Read PDFs directly in the browser.
- Import photos, PDFs and common office documents with subject and optional document details.
- Skip duplicate files, preserve selected originals and recover interrupted imports.
- Restore unfinished imports in stages and manage the preserved-file registry on demand.
- Ask a compatible AI assistant to organize imported material, update courses and help with revision.

Private documents remain in Google Drive. SchoolSync runs in the browser without a dedicated backend or paid AI API.

When Google Drive temporarily rate-limits a read, SchoolSync shows a countdown and makes up to four attempts. If the limit persists, wait before trying again. For an interrupted upload, use **Check unfinished imports** or retry with the same files.

Avoid simultaneous imports into the same library from different devices or browser profiles. Imports are coordinated across tabs of the same browser profile only.

On first use, open **Google Cloud settings**. **Read-only** requires an OAuth client ID and lets you browse Drive and view PDFs. **Full access** also requires the Picker API key and numeric project number from the same project and enables imports after Google grants the required permissions. SchoolSync checks formats when saving. Google checks the credentials during sign-in and Picker authorization. Edit, switch modes or reset from the same settings. Changing or resetting them ends the local session.

Use **Export configuration** to download the saved mode and identifiers as `schoolsync-config.json`. Use **Import configuration** to load that file in another browser. Replacing saved settings requires confirmation. Keep the file private because it may contain your Picker API key.

Select **Sign in with Google** to choose an authorized Google account. SchoolSync shows its authorization notice on first use, after revocation and when you request missing permissions. It skips the notice for routine sign-in when authorization is remembered in this browser. Access tokens stay in memory. Read-only mode allows browsing and PDF viewing, with import controls disabled until write permission is granted.

After sign-in with write permission, SchoolSync checks `__imports`, `__pendings` and an existing `preserved_files.json`. If access is incomplete, use **Authorize import access** at the top of the page. Google Picker offers multiple selection where available. SchoolSync rechecks access when Picker closes. If some items still need authorization, use the same button again. SchoolSync creates the registry only when an import needs it.

**Revoke Google access** clears the saved preference and asks Google to remove SchoolSync's permissions. After successful revocation, you must grant consent again the next time you sign in. No Drive documents are deleted. If revocation cannot be confirmed, open your Google Account's third-party connections, select SchoolSync and choose **Remove access**. [Google Account connections](https://myaccount.google.com/connections)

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
- [ ] Local search and indexing.
- [ ] Interface design and ergonomics.
- [ ] Individual Google Cloud configuration and setup documentation for future public distribution.
- [x] Explicit Google access revocation implemented.
- [ ] Final security audit before public release.
- [x] Authorization and import validation.
- [x] Both Google Cloud access modes and the SHA-256 file import fix manually validated.
- [x] JSON configuration import and export manually validated.
- [ ] SchoolSync structure template and library initialization.


---

## 🛠️ Local development

Run from the repository root:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`. Add this exact origin to your OAuth web client and include it in your Picker key's website restrictions. Use an authorized test account.

See [PROJECT_PLAN.md](PROJECT_PLAN.md) for technical requirements and the roadmap.
