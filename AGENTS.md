# SchoolSync — Agent instructions

## Workflow
- Read PROJECT_PLAN.md and inspect relevant existing code before making changes.
- Follow the user's requested scope. Implement requested changes directly when possible; do not implement unrelated improvements, refactors or roadmap items without approval.
- Ask questions when requirements are unclear or a significant architectural, security or product decision is needed.
- Keep code simple, readable and maintainable. Reuse existing functions and files; avoid unnecessary dependencies and files.
- Use English for code, identifiers, comments, UI, filenames, documentation and commit messages. Explain work to the user in French. Preserve the original language of school documents.
- Add a short English comment before each new JavaScript function, including event callbacks where appropriate. Explain the purpose of new or changed functions rather than every line.
- Balance quality with efficient use of AI context and quotas. Run only relevant checks; suggest optional extra tests instead of automatically running them.
- Report actual changes, checks performed, limitations and unresolved issues. Never claim unperformed tests succeeded.
- Update the progress section of PROJECT_PLAN.md when a requested milestone is completed. Do not silently change approved decisions.
- Do not commit, push or deploy unless requested. Preserve existing local changes.

## Architecture and security
- Static GitHub Pages site using native HTML, CSS and JavaScript. No backend, paid API or external database without approval.
- Google Drive is the private source of school documents. Use the designated school/professional Google account, not the personal account.
- Preserve the existing Drive hierarchy. No multi-user synchronization.
- Use Google Identity Services and Drive API with the minimum practical permissions. Keep access tokens in memory; handle expiry and errors. Never embed client secrets, private credentials, school documents or personal data in this public repository.
- Do not expose private Drive content through public hosting or public logs. Treat locally cached document text as private.
- For school document processing, consult the Drive index for reading; for creation or modification consult global instructions and only relevant subject/course/format instructions. If inaccessible, report the blocker rather than guessing.
- Do not delete or overwrite source imports before verifying successful processing.

## Local development
Run `python3 -m http.server 8000` from the repository root and open localhost:8000. Use targeted browser checks for affected features. Google authentication requires an authorized account and origin; do not assume it can be tested in a cloud environment.
