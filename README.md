# 📚 SchoolSync

SchoolSync is a personal school library for organizing courses, exercises and assessments stored in Google Drive, with AI-assisted learning and document processing.

Designed primarily for ChatGPT Plus, SchoolSync should also work with other AI plans or assistants that provide suitable Google Drive access or task automation. To process imports, the assistant must be able to read and update the relevant Drive files. Compatibility with other services has not been tested.

A public release is planned: anyone will be able to use the same website by configuring their own Google Cloud project, enabling the required APIs and signing in with their own Google account. Each user will use their own API quotas and private Drive library. This setup is not available yet.

**[🌐 Open SchoolSync](https://paulom-s.github.io/SchoolSync/)**

> [!WARNING]
> **Under active development — closed testing only. Do not use SchoolSync yet.**
>
> The source code and website are public, but application access is currently restricted to authorized Google OAuth test accounts. SchoolSync is experimental and not production-ready. Bugs, data loss and security or privacy issues may occur. Any authorized testing is entirely at your own risk.
>
> The application requests read access to the connected Google Drive and limited write access through `drive.file`, which is not a strict folder-level boundary. Keep backups and use a dedicated test account without sensitive data.

---

## ✨ Features

- Sign in with Google and browse your private school library.
- Read PDFs directly in the browser.
- Import photos, PDFs and common office documents with subject and optional document details.
- Skip duplicate files, preserve selected originals and recover interrupted imports.
- Check unfinished imports and manage the preserved-file registry on demand.
- Ask ChatGPT or a compatible AI assistant to organize imported material, update courses and help with revision.

Private documents remain in Google Drive. SchoolSync runs in the browser without a dedicated backend or paid AI API.

Before opening Google authorization, SchoolSync explains the requested permissions, the risks and the Google verification warning you may see during closed testing. Continue only if you understand and accept the risks. With read access alone, you can browse and view PDFs in read-only mode. **Manage imports** still opens the import page, where operational controls are disabled and **Grant missing permissions** is available.

## 🚀 Current progress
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


---

## 🛠️ Local development

Run from the repository root:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`. Google sign-in requires an authorized account and OAuth origin. The current Google Cloud setup requires Drive and Picker APIs; individual configuration and an installation guide are planned.

See [PROJECT_PLAN.md](PROJECT_PLAN.md) for technical requirements and the roadmap.
