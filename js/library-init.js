const initializeLibraryButton = document.getElementById("initialize-library");
const linkLibraryButton = document.getElementById("link-library");
const librarySetupDialog = document.getElementById("library-setup");
const libraryLayout = document.getElementById("library-layout");
const levelNameInput = document.getElementById("library-level-name");
const subjectRows = document.getElementById("library-subject-rows");
const initializeSubmit = document.getElementById("library-init-submit");
const initializeClose = document.getElementById("library-init-close");
const initializationProgress = document.getElementById("library-init-progress");
const initializationFields = "version,id,name,mimeType,parents,trashed,isAppAuthorized,capabilities(canAddChildren,canEdit),appProperties,properties";
let initializationRunning = false;


// Use a private browser recovery record for this account and OAuth application.
function initializationKey(accountId) {
    return `schoolsync.initialization.${accountId}.${googleCloudConfig.clientId}`;
}


// Add an editable subject with optional sub-subjects, one per line.
function addLibrarySubject(subject = { name: "", subSubjects: [] }) {
    const row = document.createElement("fieldset");
    const label = document.createElement("label");
    const name = document.createElement("input");
    const subLabel = document.createElement("label");
    const subSubjects = document.createElement("textarea");
    const remove = document.createElement("button");
    name.required = true;
    name.value = subject.name;
    subSubjects.rows = 2;
    subSubjects.value = subject.subSubjects.join("\n");
    label.append("Subject ", name);
    subLabel.append("Sub-subjects (optional, one per line) ", subSubjects);
    remove.type = "button";
    remove.textContent = "Remove subject";
    // Let the user remove the whole subject before initialization.
    remove.addEventListener("click", () => row.remove());
    row.append(label, document.createElement("br"), subLabel, document.createElement("br"), remove);
    subjectRows.append(row);
}

// Add a blank subject without any preset names.
document.getElementById("library-add-subject").addEventListener("click", () => addLibrarySubject());

// Close the setup form when Drive writes are idle.
initializeClose.addEventListener("click", () => librarySetupDialog.close());

// Keep the progress dialog open while Drive writes are in flight.
librarySetupDialog.addEventListener("cancel", event => {
    if (initializationRunning) {
        event.preventDefault();
    }
});


// Close and clear setup controls when the Drive session ends.
function resetLibraryInitialization() {
    initializeLibraryButton.hidden = linkLibraryButton.hidden = true;
    librarySetupDialog.close();
}


// Check whether a missing or pending root can be initialized with this session.
async function offerLibraryInitialization(requestSession, root) {
    if (!requestSession.canUpload) {
        librarySetupStatus.textContent = root
            ? "Library initialization is incomplete. Sign in with both Drive permissions to resume."
            : "No marked SchoolSync library was found. Use Full access to initialize or link an existing library.";
        return;
    }
    const accountId = await identifyLibraryAccount(requestSession);
    if (!isSessionActive(requestSession)) {
        return;
    }
    if (!accountId) {
        librarySetupStatus.textContent = "Could not verify the Drive account for setup. Sign in again to retry.";
        return;
    }
    const journal = readLocalLibraryValue(initializationKey(accountId));
    if (root && (journal?.ids?.[0] !== root.id || journal?.operation !== root.appProperties?.schoolSyncInit)) {
        librarySetupStatus.textContent = "The SchoolSync library is incomplete. Resume setup in the browser profile that started it.";
        return;
    }
    initializeLibraryButton.hidden = false;
    initializeLibraryButton.textContent = journal ? "Resume SchoolSync initialization" : "Initialize SchoolSync";
    linkLibraryButton.hidden = Boolean(root || journal);
    librarySetupStatus.textContent = journal ? "Resume the saved setup to finish creating the library."
        : "Create a new library, or link your existing SchoolSync folder if you already have one.";
}

// Confirm the selected existing folder has the current global library structure before marking it.
async function verifyLinkCandidate(owner, id) {
    const myDrive = await requestInitializationDrive(`${driveApi}/files/root?fields=id`, owner);
    const root = await requestInitializationDrive(`${driveApi}/files/${id}?fields=${initializationFields}`, owner);
    if (root.id !== id || root.name !== "SchoolSync" || root.mimeType !== folderMimeType || root.trashed !== false
        || root.parents?.length !== 1 || root.parents[0] !== myDrive.id
        || root.properties?.schoolSyncLibrary !== undefined || root.properties?.schoolSyncState !== undefined
        || root.appProperties?.schoolSyncState === "pending") {
        throw new Error("The selected folder is not an unlinked, complete SchoolSync library in My Drive.");
    }
    const manifest = await loadLibraryManifest();
    const [system, imports] = await Promise.all([
        workspaceChild(owner, id, "__system", folderMimeType),
        workspaceChild(owner, id, "__imports", folderMimeType)
    ]);
    if (!system || !imports) throw new Error("The selected folder lacks the SchoolSync system or import folders.");
    const globalFiles = manifest.global.files.filter(file => file.path.startsWith("__system/"));
    const children = await initializationInventory(owner, system.id, globalFiles.map(file => file.path.split("/").at(-1)), librarySetupStatus);
    for (const file of globalFiles) {
        if (!inventoryComponent(children, system.id, file.path.split("/").at(-1), file.mimeType)) {
            throw new Error("The selected library is missing " + file.path);
        }
    }
    if (!await workspaceChild(owner, imports.id, "__pendings", folderMimeType)) throw new Error("The selected library lacks the import queue.");
    const prefs = inventoryComponent(children, system.id, "preferences.json", "application/json");
    const content = await readDrive(`${driveApi}/files/${prefs.id}?alt=media`, owner, "text", "Cannot read global preferences");
    if (content === null || !validWorkspace("global", JSON.parse(content))) throw new Error("The selected library does not use the current preference schema.");
    return root;
}

// Link an existing library only after the user selects it in Picker and confirms the metadata change.
async function linkExistingLibrary(owner) {
    if (!owner.canUpload || !isSessionActive(owner) || !owner.accountId || initializationRunning) return;
    if (!navigator.locks) throw new Error("Library linking requires a current browser and a secure connection.");
    initializationRunning = true;
    linkLibraryButton.disabled = initializeLibraryButton.disabled = true;
    try {
        await navigator.locks.request(`schoolsync-initialize-${owner.accountId}`, { ifAvailable: true }, async lock => {
            if (!lock) throw new Error("Library setup is already running in another tab.");
            const roots = await listSchoolSyncRoots(owner, librarySetupStatus);
            if (!roots || roots.length || readLocalLibraryValue(initializationKey(owner.accountId))) {
                throw new Error("A marked library or unfinished setup already exists. Sign in again.");
            }
            const candidates = await listDriveFiles(`'root' in parents and name = 'SchoolSync' and mimeType = '${folderMimeType}' and trashed = false`,
                "id,name,mimeType", owner, undefined, librarySetupStatus);
            if (!candidates?.length) throw new Error("No existing SchoolSync folder was found in My Drive.");
            await loadImportPicker();
            if (!isSessionActive(owner)) return;
            const { builder, expectedIds } = scopedPicker(candidates, owner, googleCloudConfig);
            const picker = google.picker;
            librarySetupStatus.textContent = "Select your existing SchoolSync folder in Google Picker.";
            const id = await new Promise((resolve, reject) => {
                const signal = owner.controller.signal;
                // Dispose the Picker and release the setup lock on selection, cancellation or session expiry.
                const finish = (selected, error) => {
                    signal.removeEventListener("abort", abort);
                    owner.workspacePicker?.dispose();
                    owner.workspacePicker = null;
                    if (error) reject(error);
                    else resolve(selected);
                };
                // Cancel the pending selection if the authenticated session ends.
                const abort = () => finish(null, new Error("Sign in again to link the library."));
                if (signal.aborted) {
                    abort();
                    return;
                }
                signal.addEventListener("abort", abort, { once: true });
                try {
                    // A single explicitly selected root may be linked; do not accept unrelated IDs.
                    owner.workspacePicker = builder.setCallback(result => {
                        const action = result[picker.Response.ACTION];
                        if (![picker.Action.PICKED, picker.Action.CANCEL, "error"].includes(action)) return;
                        const docs = result[picker.Response.DOCUMENTS];
                        const selected = docs?.[0]?.[picker.Document.ID];
                        if (action === picker.Action.PICKED && docs?.length === 1 && expectedIds.has(selected)) finish(selected);
                        else finish(null, new Error("Select exactly one existing SchoolSync folder."));
                    }).build();
                    owner.workspacePicker.setVisible(true);
                } catch (error) {
                    finish(null, error);
                }
            });
            librarySetupStatus.textContent = "Verifying the selected library…";
            const root = await verifyLinkCandidate(owner, id);
            if (!root.isAppAuthorized || !root.capabilities?.canEdit) throw new Error("Google did not grant permission to mark this folder.");
            if (!window.confirm("Link this existing SchoolSync folder? Only its identification metadata will be changed.")) {
                throw new Error("Library linking cancelled.");
            }
            const latestRoots = await listSchoolSyncRoots(owner, librarySetupStatus);
            if (!latestRoots || latestRoots.length) throw new Error("A marked library already exists. No changes were made.");
            const current = await verifyLinkCandidate(owner, id);
            if (!current.isAppAuthorized || !current.capabilities?.canEdit) throw new Error("Folder authorization changed.");
            await requestInitializationDrive(`${driveApi}/files/${id}?fields=${initializationFields}`, owner, {
                method: "PATCH", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ properties: { ...libraryMarker, schoolSyncState: "complete" } })
            });
            const verified = await listSchoolSyncRoots(owner, librarySetupStatus);
            if (verified?.length !== 1 || verified[0].id !== id || verified[0].properties.schoolSyncState !== "complete") {
                throw new Error("Could not verify a unique linked library. Sign in again to check the result.");
            }
            if (!isSessionActive(owner)) return;
            initializeLibraryButton.hidden = linkLibraryButton.hidden = true;
            librarySetupStatus.textContent = "Existing library linked and verified.";
            await openSchoolSyncLibrary(owner, verified[0]);
        });
    } finally {
        initializationRunning = false;
        linkLibraryButton.disabled = initializeLibraryButton.disabled = false;
    }
}

// Report linking failures without modifying other library data.
linkLibraryButton.addEventListener("click", () => {
    const owner = session;
    if (!isSessionActive(owner)) return;
    linkExistingLibrary(owner).catch(error => {
        if (isSessionActive(owner)) librarySetupStatus.textContent = error.message;
    });
});

// Restore the recovery layout or open a blank form.
initializeLibraryButton.addEventListener("click", () => {
    if (!isSessionActive(session) || !session.canUpload || initializationRunning) {
        return;
    }
    const journal = readLocalLibraryValue(initializationKey(session.accountId));
    const layout = journal?.layout;
    levelNameInput.value = typeof layout?.name === "string" ? layout.name : "";
    subjectRows.replaceChildren();
    if (Array.isArray(layout?.subjects)) {
        for (const subject of layout.subjects) {
            if (typeof subject?.name === "string" && Array.isArray(subject.subSubjects)) {
                addLibrarySubject(subject);
            }
        }
    } else {
        addLibrarySubject();
    }
    libraryLayout.disabled = Boolean(journal);
    initializeClose.disabled = false;
    initializeSubmit.disabled = false;
    initializeSubmit.textContent = journal ? "Resume setup" : "Create library";
    initializationProgress.textContent = "";
    librarySetupDialog.showModal();
});


// Normalize user input before assigning folder names.
function readLibraryLayout() {
    return {
        name: levelNameInput.value.trim().normalize("NFC"),
        // Preserve the order entered for the structural index.
        subjects: Array.from(subjectRows.children, row => ({
            name: row.querySelector("input").value.trim().normalize("NFC"),
            // One line describes one optional sub-subject.
            subSubjects: row.querySelector("textarea").value.split("\n").map(line => line.trim().normalize("NFC")).filter(Boolean)
        }))
    };
}


// Validate reserved names and reject ambiguous siblings before any Drive writes.
function validateLibraryLayout(layout, naming, rootName) {
    if (!hasLibraryKeys(layout, ["name", "subjects"]) || !Array.isArray(layout.subjects) || !layout.subjects.length) {
        throw new Error("Enter a school level and at least one subject.");
    }
    // Reject path separators and names that are reserved for internal folders or chapters.
    const validName = name => isDiscoverableLibraryName(name, naming)
        && name === name.trim() && name.toLowerCase() !== rootName.toLowerCase() && !/[\\/]/.test(name) && new TextEncoder().encode(name).length <= 255;
    // Compare normalized names without altering the user's display names.
    const distinctNames = names => hasDistinctLibraryValues(names.map(
        // Catch case-only and Unicode composition duplicates.
        name => name.normalize("NFC").toLowerCase()
    ));
    if (!validName(layout.name) || layout.name.startsWith(".")) {
        throw new Error("Enter a valid school level name. Reserved, hidden and chapter names are unavailable.");
    }
    for (const subject of layout.subjects) {
        if (!hasLibraryKeys(subject, ["name", "subSubjects"]) || !validName(subject.name)
            || !Array.isArray(subject.subSubjects) || !subject.subSubjects.every(validName)) {
            throw new Error("Enter valid subject and sub-subject names. Reserved, hidden and chapter names are unavailable.");
        }
        if (!distinctNames(subject.subSubjects)) {
            throw new Error("Sub-subject names must be unique within each subject.");
        }
    }
    if (!distinctNames(layout.subjects.map(({ name }) => name))) {
        throw new Error("Subject names must be unique within the level.");
    }
}


// Fetch standard templates only from the manifest directory.
async function readInitializationTemplate(template) {
    if (!/^[A-Za-z0-9_.-]+\.(?:txt|json)$/.test(template) || template.startsWith(".")) {
        throw new Error("The library manifest contains an invalid template reference.");
    }
    const response = await fetch(new URL(template, libraryManifestUrl));
    if (!response.ok) {
        throw new Error("Could not load a required SchoolSync template.");
    }
    return response.text();
}


// Build a deterministic creation plan from the manifest and the user's layout.
async function buildInitializationPlan(manifest, layout) {
    const folders = [{ path: "", name: manifest.root, mimeType: folderMimeType }];
    const folderPaths = new Set([""]);
    // Keep parent folders before their descendants.
    const addFolder = (path, academic = false) => {
        const parts = path.split("/");
        const name = parts.pop();
        const parent = parts.join("/");
        if (!name || folderPaths.has(path) || !folderPaths.has(parent)) {
            throw new Error("The library template contains an inconsistent hierarchy.");
        }
        const depth = academic ? Math.max(0, parts.length - 1) : undefined;
        folders.push({ path, name, parent, depth, mimeType: folderMimeType });
        folderPaths.add(path);
    };
    for (const path of manifest.global.folders) {
        addFolder(path);
    }
    addFolder(layout.name, true);
    const files = [...manifest.global.files];
    for (const folder of manifest.schoolYear.folders) addFolder(layout.name + "/" + folder);
    for (const file of manifest.schoolYear.files) files.push({ ...file, path: layout.name + "/" + file.path });
    for (const subject of layout.subjects) {
        const subjectPath = `${layout.name}/${subject.name}`;
        addFolder(subjectPath, true);
        for (const subSubject of subject.subSubjects) {
            addFolder(`${subjectPath}/${subSubject}`, true);
        }
        for (const file of manifest.dynamic.subject.files) {
            files.push({ ...file, path: `${subjectPath}/${file.name}` });
        }
    }
    const templates = new Map();
    for (const file of files) {
        if (!templates.has(file.template)) {
            templates.set(file.template, await readInitializationTemplate(file.template));
        }
    }
    const filePaths = new Set(folderPaths);
    const plan = [...folders];
    // Upload the keyword index before the structural index, then the instructions and registry.
    const orderedFiles = [
        // The structural index links to the keyword index.
        ...files.filter(file => file.generator === "keywordIndex"),
        // The standard instructions link to both indexes.
        ...files.filter(file => file.generator === "structuralIndex"),
        // Install the remaining files after the indexes.
        ...files.filter(file => !file.generator)
    ];
    for (const file of orderedFiles) {
        const parts = file.path.split("/");
        const name = parts.pop();
        const parent = parts.join("/");
        if (!name || !folderPaths.has(parent) || filePaths.has(file.path)
            || !["text/plain", "application/json"].includes(file.mimeType)) {
            throw new Error("The library manifest contains an invalid file entry.");
        }
        filePaths.add(file.path);
        const template = templates.get(file.template);
        if (file.mimeType === "application/json") {
            try {
                const value = JSON.parse(template);
                const workspaceTypes = {
                    "preferences.json": "global",
                    "workspace_preferences.json": "preferences",
                    "timetable.json": "timetable",
                    "tasks.json": "tasks"
                };
                if (Object.hasOwn(workspaceTypes, file.template)
                    && !validWorkspace(workspaceTypes[file.template], value)) {
                    throw new Error("Invalid workspace template schema.");
                }
            } catch {
                throw new Error(`The library template “${file.template}” has invalid JSON or an unsupported schema.`);
            }
        }
        plan.push({ path: file.path, name, parent, mimeType: file.mimeType, generator: file.generator, template });
    }
    if (plan.filter(item => item.generator === "structuralIndex").length !== 1
        || plan.filter(item => item.generator === "keywordIndex").length !== 1) {
        throw new Error("The library manifest must define both indexes.");
    }
    return plan;
}


// Read metadata or perform a scoped setup request through the Drive transport.
async function requestInitializationDrive(url, requestSession, options = {}) {
    if (!isSessionActive(requestSession) || !requestSession.canUpload) {
        throw new Error("Sign in with both Drive permissions to initialize SchoolSync.");
    }
    let response;
    try {
        response = await fetchAuthenticatedDrive(url, requestSession, options, initializationProgress);
    } catch (error) {
        if (error instanceof DriveRateLimitError) {
            throw new Error("Google Drive is temporarily rate-limiting library setup. Wait and resume setup.");
        }
        throw error;
    }
    if (response.status === 401) {
        disconnect("Google Drive access ended. Sign in again to resume setup.");
        throw new Error("Google Drive authorization has ended.");
    }
    if (!response.ok) {
        throw new Error(`Drive could not finish library setup (HTTP ${response.status}). Check permissions and resume setup.`);
    }
    return response.json();
}


// Look up an exact name under a verified parent without scanning the rest of the folder.
async function findInitializationItem(parentId, name, requestSession, status = initializationProgress) {
    if (!isLibraryId(parentId)) {
        throw new Error("Drive returned an invalid parent for the library.");
    }
    const escaped = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const items = await listDriveFiles(
        `'${parentId}' in parents and name = '${escaped}' and trashed = false`,
        initializationFields, requestSession, undefined, status
    );
    if (!items) {
        throw new Error("Could not verify the current library structure in Drive.");
    }
    if (items.length > 1) {
        throw new Error(`Multiple items named “${name}” were found in the same Drive folder.`);
    }
    return items[0] ?? null;
}


// Fetch only declared names, retaining duplicates for explicit validation.
async function initializationInventory(owner, parent, names, status) {
    if (!isLibraryId(parent)) throw new Error("Invalid component parent.");
    const clauses = names.map(
        // Names come from the static manifest or fixed workspace paths.
        name => "name = '" + name + "'"
    );
    const items = await listDriveFiles(
        `'${parent}' in parents and trashed = false and (${clauses.join(" or ")})`,
        initializationFields, owner, undefined, status);
    if (!items) throw new Error("Components inaccessible or Drive request failed.");
    return items;
}

// Diagnose the result of a successful scoped listing.
function inventoryComponent(items, parent, name, mimeType) {
    const matches = items.filter(
        // Keep wrong-type matches so they cannot be mistaken for missing items.
        item => item.name === name
    );
    if (matches.length > 1) throw new Error("Duplicate component: " + name);
    const item = matches[0];
    if (item && (!isLibraryId(item.id) || item.mimeType !== mimeType || item.trashed !== false
        || item.parents?.length !== 1 || item.parents[0] !== parent)) throw new Error("Invalid component: " + name);
    return item ?? null;
}

// Reserve stable Drive IDs and save the complete recovery record before any creation.
async function getInitializationJournal(plan, layout, requestSession, key) {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
        const journal = readLocalLibraryValue(key);
        if (!hasLibraryKeys(journal, ["fingerprint", "operation", "ids", "layout", "templates"])
            || !isLibraryId(journal.operation)
            || !Array.isArray(journal.ids) || journal.ids.length !== plan.length
            || !journal.ids.every(isLibraryId) || !hasDistinctLibraryValues(journal.ids)) {
            throw new Error("The saved setup no longer matches the library template. The existing Drive items were left in place.");
        }
        if (!Array.isArray(journal.templates) || journal.templates.length !== plan.length || plan.some(
            // A snapshot may keep file bytes, never add or move a manifest item.
            (item, index) => item.template === undefined ? journal.templates[index] !== null
                : typeof journal.templates[index] !== "string"
        )) {
            throw new Error("The saved setup has an invalid template snapshot.");
        }
        for (const [index, item] of plan.entries()) {
            if (item.template !== undefined) item.template = journal.templates[index];
        }
        if (journal.fingerprint !== await hashImportBytes(new TextEncoder().encode(JSON.stringify(plan)))) {
            throw new Error("The saved setup no longer matches the library template. The existing Drive items were left in place.");
        }
        return journal;
    }
    const fingerprint = await hashImportBytes(new TextEncoder().encode(JSON.stringify(plan)));
    const ids = [];
    while (ids.length < plan.length) {
        const count = Math.min(1000, plan.length - ids.length);
        const result = await requestInitializationDrive(`${driveApi}/files/generateIds?count=${count}`, requestSession);
        if (!Array.isArray(result.ids) || result.ids.length !== count || !result.ids.every(isLibraryId)) {
            throw new Error("Drive did not reserve all required library identifiers.");
        }
        ids.push(...result.ids);
    }
    if (!hasDistinctLibraryValues(ids)) {
        throw new Error("Drive returned duplicate library identifiers.");
    }
    // Keep retries stable when a future release revises only template contents.
    const templates = plan.map(item => item.template ?? null);
    const journal = { fingerprint, operation: crypto.randomUUID(), ids, layout, templates };
    localStorage.setItem(key, JSON.stringify(journal));
    return journal;
}


// Require the reserved ID, parent, name, MIME type and app-owned initialization marker.
function verifyInitializationItem(file, item, parentId, operation, requireWrite = false) {
    if (!file || file.id !== item.id || file.name !== item.name || file.mimeType !== item.mimeType
        || file.trashed || file.parents?.length !== 1 || file.parents[0] !== parentId
        || file.appProperties?.schoolSyncInit !== operation
        || (item.path === "" && !isMarkedLibraryRoot(file))
        || (requireWrite && (!file.isAppAuthorized || !file.capabilities?.canAddChildren))) {
        throw new Error(`The Drive item “${item.name}” does not match the saved setup. Review the existing library before retrying.`);
    }
    return file;
}


// Recheck the app-created parent chain before each write.
async function verifyInitializationParent(item, byPath, myDrive, operation, requestSession) {
    while (item) {
        const parent = byPath.get(item.parent);
        const file = await requestInitializationDrive(
            `${driveApi}/files/${item.id}?fields=${initializationFields}`, requestSession
        );
        verifyInitializationItem(file, item, parent?.id ?? myDrive.id, operation, true);
        item = parent;
    }
    const root = await requestInitializationDrive(`${driveApi}/files/root?fields=id,capabilities(canAddChildren)`, requestSession);
    if (root.id !== myDrive.id || !root.capabilities?.canAddChildren) {
        throw new Error("SchoolSync cannot create folders in this My Drive root.");
    }
}


// Create only new items, optionally storing final template bytes in the same request.
async function createInitializationItem(item, parentId, operation, content, requestSession) {
    const metadata = { id: item.id, name: item.name, mimeType: item.mimeType,
        appProperties: { schoolSyncInit: operation } };
    if (item.path === "") {
        // Omitting parents for a new root places it directly in My Drive.
        metadata.appProperties.schoolSyncState = "pending";
        metadata.properties = { ...libraryMarker, schoolSyncState: "pending" };
    } else {
        metadata.parents = [parentId];
    }

    const { url, options } = buildDriveFileCreation(metadata, content, initializationFields);
    return requestInitializationDrive(url, requestSession, options);
}


// Generate the two indexes and replace direct links in the standard templates.
function finalizeInitializationFiles(plan, verifiedFolders) {
    const structural = plan.find(
        // The manifest designates the structural index file.
        item => item.generator === "structuralIndex"
    );
    const keywords = plan.find(
        // The manifest designates the keyword index file.
        item => item.generator === "keywordIndex"
    );
    const links = {
        STRUCTURAL_INDEX_URL: `https://drive.google.com/open?id=${structural.id}`,
        KEYWORD_INDEX_URL: `https://drive.google.com/open?id=${keywords.id}`
    };
    for (const item of plan) {
        if (item.template === undefined) {
            continue;
        }
        let content = item.template.replace(/\{\{(STRUCTURAL_INDEX_URL|KEYWORD_INDEX_URL)\}\}/g,
            // Substitute only the recognized placeholders with reserved Drive file URLs.
            (_, key) => links[key]);
        if (/\{\{[^{}]+\}\}/.test(content)) {
            throw new Error("A standard instruction template contains an unresolved placeholder.");
        }
        if (item.generator) {
            const index = JSON.parse(content);
            index.entries = item === keywords ? [] : plan.filter(
                // Include user-defined folders in hierarchical order.
                folder => Number.isInteger(folder.depth)
            ).map(
                // Use the verified Drive folder rather than the unverified input.
                folder => {
                    const actual = verifiedFolders.get(folder.path);
                    return { label: actual.name, depth: folder.depth, url: `https://drive.google.com/drive/folders/${actual.id}` };
                }
            );
            const { issues } = parseSearchIndex(index, item === structural);
            if (issues.length) throw new Error("Generated index is invalid: " + issues[0]);
            content = JSON.stringify(index, null, 2) + "\n";
        }
        item.content = content;
    }
}


// Identify the setup root by its marker, not by an unrelated same-named folder.
async function findSetupItem(item, parentId, owner) {
    if (item.path !== "") return findInitializationItem(parentId, item.name, owner);
    const roots = await listSchoolSyncRoots(owner, initializationProgress);
    if (!roots || roots.length > 1) throw new Error("Cannot verify a unique SchoolSync library.");
    return roots[0] ?? null;
}

// Create or resume the library, then verify every expected item before enabling imports.
async function initializeSchoolSync(requestSession, layout, key) {
    const manifest = await loadLibraryManifest();
    validateLibraryLayout(layout, manifest.naming, manifest.root);
    const plan = await buildInitializationPlan(manifest, layout);
    const roots = await listSchoolSyncRoots(requestSession, initializationProgress);
    if (!roots) {
        throw new Error("Could not check for existing SchoolSync libraries.");
    }
    const saved = readLocalLibraryValue(key);
    if (roots.length > 1 || (roots.length === 1 && (roots[0].id !== saved?.ids?.[0]
        || roots[0].appProperties?.schoolSyncInit !== saved?.operation
        || roots[0].properties.schoolSyncState !== "pending"))) {
        throw new Error("An existing SchoolSync library was detected. No new library was created.");
    }

    const journal = await getInitializationJournal(plan, layout, requestSession, key);
    const myDrive = await requestInitializationDrive(`${driveApi}/files/root?fields=id,capabilities(canAddChildren)`, requestSession);
    if (!isLibraryId(myDrive.id) || !myDrive.capabilities?.canAddChildren) {
        throw new Error("SchoolSync cannot create folders in the My Drive root.");
    }
    for (const [index, item] of plan.entries()) {
        item.id = journal.ids[index];
    }
    const byPath = new Map(plan.map(
        // Associate each item with its reserved parent.
        item => [item.path, item]
    ));
    const verifiedFolders = new Map();
    for (const [index, item] of plan.entries()) {
        const parent = byPath.get(item.parent);
        const parentId = parent?.id ?? myDrive.id;
        initializationProgress.textContent = `Setting up library (${index + 1}/${plan.length}): ${item.name}`;
        if (item.template !== undefined && item.content === undefined) {
            finalizeInitializationFiles(plan, verifiedFolders);
        }
        let actual = await findSetupItem(item, parentId, requestSession);
        if (!actual) {
            await verifyInitializationParent(parent, byPath, myDrive, journal.operation, requestSession);
            actual = await createInitializationItem(item, parentId, journal.operation, item.content, requestSession);
        }
        verifyInitializationItem(actual, item, parentId, journal.operation, item.mimeType === folderMimeType);
        if (item.mimeType === folderMimeType) {
            verifiedFolders.set(item.path, actual);
        }
    }

    initializationProgress.textContent = "Verifying the completed library…";
    for (const item of plan) {
        const parentId = byPath.get(item.parent)?.id ?? myDrive.id;
        const actual = await findSetupItem(item, parentId, requestSession);
        verifyInitializationItem(actual, item, parentId, journal.operation, item.mimeType === folderMimeType);
        if (item.mimeType === folderMimeType) {
            verifiedFolders.set(item.path, actual);
        }
        if (item.content !== undefined) {
            const content = await readDrive(`${driveApi}/files/${item.id}?alt=media`, requestSession, "text",
                "Could not verify the SchoolSync template", undefined, initializationProgress);
            if (content !== item.content) {
                throw new Error(`The saved file “${item.name}” differs from the setup template. Its contents were left unchanged.`);
            }
        }
    }
    const rootItem = plan[0];
    const currentRoots = await listSchoolSyncRoots(requestSession, initializationProgress);
    if (currentRoots?.length !== 1 || currentRoots[0].id !== rootItem.id) {
        throw new Error("Could not verify a unique SchoolSync library in Drive.");
    }
    const root = await requestInitializationDrive(`${driveApi}/files/${rootItem.id}?fields=${initializationFields}`,
        requestSession);
    verifyInitializationItem(root, rootItem, myDrive.id, journal.operation, true);
    if (!root.capabilities?.canEdit || root.properties.schoolSyncState !== "pending") {
        throw new Error("Could not confirm write access to finish the SchoolSync library.");
    }
    const completed = await requestInitializationDrive(`${driveApi}/files/${root.id}?fields=${initializationFields}`, requestSession, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ properties: { ...libraryMarker, schoolSyncState: "complete" },
            appProperties: { schoolSyncInit: journal.operation, schoolSyncState: "complete" } })
    });
    verifyInitializationItem(completed, rootItem, myDrive.id, journal.operation);
    if (completed.properties.schoolSyncState !== "complete" || completed.appProperties?.schoolSyncState !== "complete") {
        throw new Error("Drive did not confirm the completed library.");
    }
    if (!isSessionActive(requestSession)) {
        return;
    }
    try {
        localStorage.removeItem(key);
    } catch {
        // Drive already confirmed the completed library.
    }
    const level = verifiedFolders.get(layout.name);
    // Seed automatic destinations using the IDs of the final verified folder tree.
    const subjects = layout.subjects.map(subject => {
        const path = `${layout.name}/${subject.name}`;
        const { id, name } = verifiedFolders.get(path);
        const subSubjects = subject.subSubjects.map(
            // Reuse verified child IDs without relisting the new library.
            child => {
                const actual = verifiedFolders.get(`${path}/${child}`);
                return { id: actual.id, name: actual.name };
            }
        );
        return { id, name, subSubjects };
    });
    const cache = { version: 2, accountId: requestSession.accountId, rootId: root.id, selectedLevelId: level.id,
        levels: [{ id: level.id, name: level.name, subjects }] };
    persistLibraryCache(cache);
    initializeLibraryButton.hidden = linkLibraryButton.hidden = true;
    librarySetupDialog.close();
    librarySetupStatus.textContent = "SchoolSync library created and verified.";
    await openSchoolSyncLibrary(requestSession, completed, false, cache);
}

// Serialize initialization by account across browser tabs.
document.getElementById("library-setup-form").addEventListener("submit", async event => {
    event.preventDefault();
    const requestSession = session;
    if (initializationRunning || !isSessionActive(requestSession) || !requestSession.canUpload) {
        return;
    }
    if (!navigator.locks || !crypto.subtle || !requestSession.accountId) {
        initializationProgress.textContent = "Library setup requires a current browser, a secure connection and a verified Drive account.";
        return;
    }
    const key = initializationKey(requestSession.accountId);
    initializationRunning = true;
    const layout = readLibraryLayout();
    libraryLayout.disabled = true;
    initializeSubmit.disabled = true;
    initializeClose.disabled = true;
    try {
        await navigator.locks.request(`schoolsync-initialize-${requestSession.accountId}`,
            { ifAvailable: true },
            // Hold the lock through final verification.
            async lock => {
                if (!lock) {
                    throw new Error("SchoolSync initialization is already running in another tab.");
                }
                const stored = readLocalLibraryValue(key);
                await initializeSchoolSync(requestSession, stored?.layout ?? layout, key);
            });
    } catch (error) {
        if (isSessionActive(requestSession)) {
            const saved = readLocalLibraryValue(key);
            libraryLayout.disabled = Boolean(saved);
            initializeSubmit.textContent = saved ? "Resume setup" : "Create library";
            initializationProgress.textContent = error.message;
        }
    } finally {
        initializationRunning = false;
        initializeSubmit.disabled = false;
        initializeClose.disabled = false;
    }
});
