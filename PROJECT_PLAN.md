# SchoolSync — Project plan (V3.0)

## Purpose
A personal school library for browsing, importing, organizing and searching course documents. Google Drive remains the source of truth. ChatGPT assists with course processing and learning on demand. No collaborative synchronization or other users.

## Architecture
- Public source code and static hosting on GitHub Pages.
- Native HTML, CSS and JavaScript; Google Identity Services OAuth and Google Drive API.
- Private school files remain in Drive. No server, external database or paid AI API planned.
- PDF.js for integrated PDF viewing and text extraction; IndexedDB for a private local incremental search index.
- ChatGPT processes imports on demand in a dedicated conversation, not through an automated daily task or website AI API.

## Drive organization
Preserve the existing SchoolSync hierarchy: school year, subjects and chapters, generally with separate course, exercise and assessment PDFs. Respect exceptions such as French, DNL and the physics/SVT subdivision of scientific education. Do not reorganize existing files.
Use SchoolSync/__system/__index to locate documents. For document creation or modification, consult __system/__global_instructions and relevant subject __instructions, __system/__course_instructions and __system/__formatting_instructions as needed. The current personal-only project scope supersedes obsolete collaboration instructions.

## Features and roadmap

### 1. Library and authentication
- Sign in with Google and locate the SchoolSync root folder.
- Browse folders, navigate back and open PDF files.
- Improve navigation with the current path, sorting and Drive pagination.
- Add sign-out, token expiration handling and clear error states.
- Integrate a PDF reader into the website.

### 2. Photo imports
- Upload course photos from the browser to the temporary Drive import queue (Importations/En attente).
- Allow optional subject, chapter, document type, comment and date metadata.
- Associate each import with a JSON ticket, unique identifier, content hash and processing status.
- Validate uploads and avoid duplicates. Confirm the necessary OAuth write permissions before implementing uploads; retain least privilege.

### 3. ChatGPT processing
- Trigger processing manually in a dedicated ChatGPT conversation.
- Read queued images and metadata, transcribe and correct content, apply the relevant school instructions and format documents.
- Identify the appropriate existing document; merge or update it without duplication and preserve the existing hierarchy.
- Keep original imports until the output has been verified; record processing status and errors.
- First validate that the available ChatGPT Drive tools can retrieve images and create or update PDFs reliably. Do not assume this workflow is already supported.

### 4. Search
- Extract PDF text using PDF.js and build an incremental local index with IndexedDB.
- Refresh only changed or new files and remove stale entries.
- Search course content without AI requests or a server. Keep the index private to the browser and account; address cache clearing and account changes.

### 5. Interface
- Improve responsive layout, navigation, readability and mobile photo import ergonomics.
- Keep the interface simple and consistent, with clear loading, empty and error states.

## Learning workflow
Existing course documents should be suitable for revision. ChatGPT can generate exercises, flashcards and revision support on demand. No dedicated flashcard, revision or progress-tracking folders are planned.

## Current progress — 2026-12-20
- [x] Git repository, static site skeleton and GitHub Pages setup.
- [x] Google Cloud project, Drive API and OAuth web client configured (reported by owner).
- [x] Google sign-in, Drive access, root discovery, folder navigation and PDF opening implemented and manually tested locally by owner.
- [ ] Synchronize local implementation to GitHub: the remote main branch inspected on this date still contains the initial HTML skeleton and an empty js/app.js.
- [ ] Improve folder navigation (path, sorting, pagination).
- [ ] Handle sign-out and token expiry.
- [ ] Integrated PDF reader.
- [ ] Photo import queue.
- [ ] Validate and implement ChatGPT processing workflow.
- [ ] Local search and indexing.
- [ ] Interface design and ergonomics.

## Next step
Inspect the current local working tree and reconcile it with the remote documentation without overwriting local work. Then implement the navigation improvements, followed by authentication lifecycle handling. Work on one requested milestone at a time.

## Known limitations
The locally reported prototype does not yet handle pagination, token expiration, sign-out or all navigation failure/race cases. PDF object URL cleanup needs consideration. The current read-only Drive permission is broader than the SchoolSync folder; upload permissions and account isolation need careful review. The import-processing workflow has not yet been validated end to end.
