# SchoolSync

SchoolSync is a personal school library for organizing courses, exercises and assessments stored in Google Drive, with ChatGPT-assisted learning and document processing.

**[Open SchoolSync](https://paulom-s.github.io/SchoolSync/)**

> [!WARNING]
> SchoolSync is experimental and restricted to authorized Google OAuth test accounts. It is not a public service or production-ready. The application requests read access to the connected Google Drive and limited write access through `drive.file`; this permission is not a strict folder-level boundary. Keep backups and preferably use a dedicated account without sensitive data.

## Features

- Sign in with Google and browse your private school library.
- Read PDFs directly in the browser.
- Import photos, PDFs and common office documents with subject and optional document details.
- Skip duplicate files, preserve selected originals and recover interrupted imports.
- Check unfinished imports and manage the preserved-file registry on demand.
- Ask ChatGPT to organize imported material, update courses and help with revision.

Private documents remain in Google Drive. SchoolSync runs in the browser without a dedicated backend or paid AI API.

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


## Local development

Run from the repository root:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000`. Google sign-in requires an authorized account and OAuth origin. The current Google Cloud setup requires Drive and Picker APIs; individual configuration and an installation guide are planned.

See [PROJECT_PLAN.md](PROJECT_PLAN.md) for technical requirements and the roadmap.
