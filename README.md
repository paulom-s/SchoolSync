# 📚 SchoolSync

> [!WARNING]
> 🚧 **Under active development — experimental project**
>
> ⚠️ SchoolSync is not production-ready. Bugs, incomplete features, and potential security or privacy issues may occur. Use with caution, keep backups of important documents, and avoid using sensitive data until the project has been properly tested.

SchoolSync is a personal course management and learning platform powered by Google Drive. It brings school documents, course photos and search tools together in a simple web interface.

<p align="center">
  <a href="https://paulom-s.github.io/SchoolSync/"><strong>🌐 Open SchoolSync →</strong></a>
</p>

---

## 📖 How it works

1. Sign in with Google to access your private course library.
2. Browse subjects and chapters and open course, exercise and assessment PDFs.
3. Upload photos of new course material, optionally adding information about the subject or chapter.
4. Ask ChatGPT to process the uploaded material, organize it and update the appropriate course documents.
5. Search across your course library directly from the website.

Google Drive remains the source of truth for school documents. The website is hosted on GitHub Pages, while private documents stay in Google Drive. Search is designed to run locally in the browser, without a dedicated server or paid AI API.

---

## 🚀 Development progress

- [x] Website and GitHub Pages setup
- [x] Google Cloud and OAuth configuration
- [x] Google sign-in and Drive access
- [x] Folder navigation and PDF opening
- [x] Improved folder navigation (path, sorting, pagination)
- [x] Handle sign-out and token expiry
- [ ] Integrated PDF viewer
- [ ] Course photo uploads
- [ ] ChatGPT-assisted course processing
- [ ] Local document search and indexing
- [ ] Responsive interface and visual improvements

*Unchecked features are planned. This checklist is maintained alongside PROJECT_PLAN.md.*

---

## 🛠️ Technology

- HTML, CSS and JavaScript
- GitHub Pages
- Google Identity Services and Google Drive API
- PDF.js and IndexedDB (planned)

---

## 💻 Local development

Run the following command from the repository root:

```bash
python3 -m http.server 8000
```

Open `http://localhost:8000` in your browser. Google authentication requires an authorized account and origin.

---

See [PROJECT_PLAN.md](PROJECT_PLAN.md) for the detailed development roadmap.
