# SchoolSync — Agent instructions

## Workflow
- Read PROJECT_PLAN.md and inspect relevant existing code before making changes.
- Do not inspect Git history, previous commits, or unrelated files unless explicitly requested or necessary to resolve a specific issue. Use the current code and project documentation as the primary sources of context.
- Follow the user's requested scope. Implement requested changes directly when possible; do not implement unrelated improvements, refactors or roadmap items without approval.
- Ask questions when requirements are unclear or a significant architectural, security or product decision is needed.
- Keep code simple, readable and maintainable. Reuse existing functions and files; avoid unnecessary dependencies and files.
- Use English for code, identifiers, comments, UI, filenames, documentation and commit messages. Explain work to the user in French. Preserve the original language of school documents.
- Add a short English comment before each new JavaScript function, including event callbacks where appropriate. Explain the purpose of new or changed functions rather than every line.
- Balance quality with efficient use of AI context and quotas. Run only relevant checks; suggest optional extra tests instead of automatically running them.
- Report actual changes, checks performed, limitations and unresolved issues. Never claim unperformed tests succeeded.
- Keep the progress checklists in README.md and PROJECT_PLAN.md synchronized. After completing or verifying a milestone, update both files in the same change. Mark only completed milestones as done. This rule applies to every assistant working on the repository. Do not silently change approved decisions.
- Do not commit, push or deploy unless requested. Preserve existing local changes.

## Documentation
- README.md is for human readers. Keep it short and accessible: project overview, main features, progress checklist, essential usage and safety information. Put detailed technical requirements in PROJECT_PLAN.md.
- PROJECT_PLAN.md is the technical reference for development. Document current features, applicable decisions, constraints and remaining tasks. Do not retain abandoned features, superseded decisions or the history of fixes.
- Keep the progress checklists identical in both documents and update them together.

## Architecture and security
- During development, support only current schemas and formats. Remove obsolete compatibility branches, migrations and legacy fallbacks unless explicitly requested. Preserve recovery for interrupted operations using current formats.
- Never permanently delete Google Drive files or folders or empty the Drive trash. All authorized deletions must move items to trash only, including import cleanup and maintenance.
- Focus on software development. Only modify the user's Google Drive or school documents when explicitly requested.
- Static GitHub Pages site using native HTML, CSS and JavaScript. No backend, paid API or external database without approval.
- Use Google Identity Services and Drive API with the minimum practical permissions. Keep access tokens in memory; handle expiry and errors. Never embed client secrets, private credentials, school documents or personal data in this public repository. Keep templates generic and aligned with current schemas, validators and initialization code. Format TXT templates with real paragraphs and JSON templates with two-space indentation; encode line breaks inside JSON strings correctly. Never assume access to personal Drive indexes from the development environment. Treat the public library marker as identification, not authorization; preserve live root and permission checks before mutations.
- Do not expose private Drive content through public hosting or public logs. Treat locally cached document text as private.

## Local development
Run `python3 -m http.server 8000` from the repository root and open localhost:8000. Use targeted browser checks for affected features. Google authentication requires an authorized account and origin; do not assume it can be tested in a cloud environment.
