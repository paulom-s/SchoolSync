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
- Upload images, PDFs, text files (TXT, MD, RTF), word-processing files (DOC, DOCX, ODT), presentations (PPT, PPTX, ODP) and spreadsheets (XLS, XLSX, ODS, CSV) together in a single import from the browser to the temporary Drive import queue (`SchoolSync/__imports/pending`).
- Require a subject selected from the predefined SchoolSync list, including `.Ressources`. Require a sub-subject when the chosen subject has one and record both separately in the import ticket. Chapter, document date, document type and comments are optional.
- Name new batch folders `YYYY-MM-DD_Subject_XX` using the local import date and the next sequence for that date and subject. Use the full subject path for nested subjects.
- Enforce 200,000,000 bytes per file and 500,000,000 bytes per selection before hashing or uploading. Preserve the originals.
- Store an upload plan for interrupted transfers and publish the final JSON ticket after all expected originals are confirmed. Trash `upload-plan.json` only after reading back and verifying the final ticket; retry failed cleanup without reuploading.
- Check regular files by SHA-256 against regular files in the pending queue and record their hashes in `metadata.json`. Check preserved files only against `SchoolSync/__imports/preserved_files.json` and update it after each confirmed upload. Mark preserved files with `keepOriginal: true` in the ticket and omit their per-file hashes.
- Let users select both categories for the same file. Leave the preserved registry untouched for regular-only imports.
- Upload only new files in mixed batches, and create no folder when all selected files are duplicates.
- Serialize imports to the same queue across tabs of the same browser profile. Retain the existing OAuth scopes and folder authorization checks.

### 3. ChatGPT processing
- Trigger processing manually in a dedicated ChatGPT conversation.
- Read queued images and metadata, transcribe and correct content, apply the relevant school instructions and format documents.
- Identify the appropriate existing document; merge or update it without duplication and preserve the existing hierarchy.
- Keep original imports until the output has been verified; record processing status and errors.
- The existing transcription and course-processing workflow has been tested by the user. Validate only the new queue integration end to end. For `keepOriginal: true`, move the file unchanged; the website already maintains the preserved-file registry. Do not update the registry during processing.

### 4. Search
- Extract PDF text using PDF.js and build an incremental local index with IndexedDB.
- Refresh only changed or new files and remove stale entries.
- Search course content without AI requests or a server. Keep the index private to the browser and account; address cache clearing and account changes.

### 5. Interface
- Improve responsive layout, navigation, readability and mobile document import ergonomics.
- Keep the interface simple and consistent, with clear loading, empty and error states.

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
