const destinationFileName = "import_config.json";
const destinationStatus = document.getElementById("destination-status");
const destinationChoice = document.getElementById("custom-destination");
const destinationField = document.getElementById("custom-destination-field");
const ruleDialog = document.getElementById("subject-configuration");
const ruleSubject = document.getElementById("rule-subject");
const ruleEdit = document.getElementById("rule-edit");
const ruleMode = document.getElementById("rule-mode");
const ruleBrowser = document.getElementById("rule-browser");
const rulePreview = document.getElementById("rule-preview");
const ruleModeHelp = document.getElementById("rule-mode-help");
const ruleClose = document.getElementById("rule-close");
const ruleStatus = document.getElementById("rule-status");
let ruleEditor = null;


// Validate a folder identity without resolving it by name.
function isDestinationFolder(folder) {
    return hasLibraryKeys(folder, ["id", "name"]) && isLibraryId(folder.id) && isCachedLibraryName(folder.name);
}


// Validate a nested ticket destination and reject cyclic folder paths.
function isImportDestination(value) {
    return hasLibraryKeys(value, ["level", "path"]) && isDestinationFolder(value.level)
        && Array.isArray(value.path) && value.path.length > 0 && value.path.every(isDestinationFolder)
        && hasDistinctLibraryValues([value.level.id, ...value.path.map(({ id }) => id)]);
}


// Compare destination metadata independently of JSON property order.
function sameImportDestination(first, second) {
    if (first === undefined || second === undefined) {
        return first === second;
    }
    return isImportDestination(first) && isImportDestination(second)
        && first.level.id === second.level.id && first.level.name === second.level.name
        && first.path.length === second.path.length && first.path.every(
            // Both the ID and expected name must be preserved through recovery.
            (folder, index) => folder.id === second.path[index].id && folder.name === second.path[index].name
        );
}


// Accept only the versioned schema and one rule per subject.
function validateDestinationRules(config) {
    return hasLibraryKeys(config, ["version", "rules"]) && config.version === 1 && Array.isArray(config.rules)
        && config.rules.every(
            // Each path starts underneath the configured subject.
            rule => hasLibraryKeys(rule, ["level", "subject", "mode", "paths"])
                && isDestinationFolder(rule.level) && isDestinationFolder(rule.subject)
                && Array.isArray(rule.paths) && rule.paths.length > 0
                && (rule.mode === "choices" || (rule.mode === "fixed" && rule.paths.length === 1))
                && rule.paths.every(
                    // An empty relative path means the subject folder itself.
                    path => Array.isArray(path) && isImportDestination({ level: rule.level, path: [rule.subject, ...path] })
                )
                && hasDistinctLibraryValues(rule.paths.map(path => path.at(-1)?.id ?? rule.subject.id))
        )
        && hasDistinctLibraryValues(config.rules.map(rule => rule.subject.id))
        && hasDistinctLibraryValues(config.rules.map(rule => JSON.stringify([rule.level.id, rule.subject.name])));
}


// Find the configuration within the active library's exact import folder.
async function findDestinationFile(folder, requestSession, status = destinationStatus) {
    const files = await findImportFiles(
        `'${folder.id}' in parents and name = '${destinationFileName}'`,
        "id,parents,mimeType,version,isAppAuthorized,capabilities(canEdit)", requestSession,
        "Could not locate import destination rules.", status
    );
    const file = files[0];
    if (files.length > 1 || (file && (!isLibraryId(file.id) || file.mimeType !== "application/json"
        || file.parents?.length !== 1 || file.parents[0] !== folder.id || !file.version))) {
        throw new Error("Check that __imports contains one valid import_config.json file.");
    }
    return file && { ...file, name: destinationFileName };
}


// Read the current Drive version and reuse only a matching account-local snapshot.
async function readDestinationRules(requestSession) {
    const folder = await findImportChildFolder(requestSession.rootFolderId, "__imports", requestSession, destinationStatus);
    const file = await findDestinationFile(folder, requestSession);
    const accountId = await identifyLibraryAccount(requestSession);
    const key = accountId && `schoolsync.importDestinations.${accountId}.${requestSession.rootFolderId}`;
    const cache = requestSession.destinationRules?.cache ?? (key && readLocalLibraryValue(key));
    let config = { version: 1, rules: [] };
    if (file) {
        config = cache?.id === file.id && cache.version === file.version && validateDestinationRules(cache.config)
            ? cache.config : await readDrive(`${driveApi}/files/${file.id}?alt=media`, requestSession,
                "json", "Could not read the import destination rules", undefined, destinationStatus);
        if (!validateDestinationRules(config)) {
            throw new Error("The import destination rules could not be read or have an unsupported format.");
        }
    }
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to load import destination rules.");
    }
    const snapshot = { folder, file, config, cache: { id: file?.id, version: file?.version, config } };
    requestSession.destinationRules = snapshot;
    if (key) {
        try {
            localStorage.setItem(key, JSON.stringify(snapshot.cache));
        } catch {
            // The verified snapshot remains available during this session.
        }
    }
    return snapshot;
}


// Load destination rules at sign-in and share a read already in flight.
async function loadDestinationRules(requestSession) {
    const pending = requestSession.destinationRulesLoading ??= readDestinationRules(requestSession);
    try {
        const snapshot = await pending;
        requestSession.destinationRulesError = "";
        return snapshot;
    } catch (error) {
        requestSession.destinationRules = null;
        requestSession.destinationRulesError = error.message;
        if (isSessionActive(requestSession)) destinationStatus.textContent = error.message;
        throw error;
    } finally {
        if (requestSession.destinationRulesLoading === pending) requestSession.destinationRulesLoading = null;
    }
}


// Find a rule by stable subject ID, or flag a replacement with the same name.
function findSubjectRule(config, levelId, subject) {
    return subject && config?.rules.find(
        // An existing rule must not silently apply to a replacement subject.
        rule => rule.subject.id === subject.id || (rule.level.id === levelId && rule.subject.name === subject.name)
    );
}


// Use the same rule for displaying and verifying the import selection.
function visibleDestinationRule(requestSession, subject) {
    return findSubjectRule(requestSession?.destinationRules?.config, importLevel.value, subject);
}


// Use the final folder as the choice label, leaving intermediate levels implicit.
function destinationLabel(rule, path) {
    const name = path.at(-1)?.name ?? rule.subject.name;
    return rule.paths.filter(p => (p.at(-1)?.name ?? rule.subject.name) === name).length > 1
        ? [rule.subject, ...path].map(({ name: part }) => part).join(" / ") : name;
}


// Replace automatic sub-subject controls only for a configured subject.
function renderCustomDestination() {
    const rule = visibleDestinationRule(session, importSubjects.get(importSubject.value));
    const choose = rule?.mode === "choices";
    destinationChoice.replaceChildren();
    destinationChoice.disabled = !choose;
    destinationChoice.required = Boolean(choose);
    destinationField.hidden = !choose;
    if (rule) {
        importSubjectDetail.hidden = true;
        importSubSubject.disabled = true;
        importSubSubject.required = false;
        if (choose) {
            destinationChoice.add(new Option("Select a destination", ""));
            rule.paths.forEach(
                // Use the terminal ID as the submitted selection.
                path => destinationChoice.add(new Option(destinationLabel(rule, path), path.at(-1)?.id ?? rule.subject.id))
            );
        }
    }
    destinationStatus.textContent = rule?.mode === "fixed"
        ? `Fixed destination: ${[rule.subject, ...rule.paths[0]].map(({ name }) => name).join(" / ")}`
        : session?.destinationRulesError ?? "";
}


// Display the verified destination hierarchy in maintenance views.
function formatImportDestination(destination) {
    return [destination.level, ...destination.path].map(({ name }) => name).join(" / ");
}


// Copy a destination in canonical field order for serialization and fingerprinting.
function canonicalImportDestination(destination) {
    // Capture only the verified ID and display name of each folder.
    const copy = ({ id, name }) => ({ id, name });
    return { level: copy(destination.level), path: destination.path.map(copy) };
}


// Check each selected folder directly against its recorded name and parent.
async function checkDestinationPath(requestSession, destination) {
    const folders = [destination.level, ...destination.path];
    if (!folders.every(isDestinationFolder)) throw new Error("The selected destination has invalid folder details.");
    const actual = await Promise.all(folders.map(
        // Known IDs and expected parents allow these reads to run in parallel.
        folder => readDrive(`${driveApi}/files/${folder.id}?fields=id,name,mimeType,parents,trashed`,
            requestSession, "json", "Could not verify the selected destination", undefined, destinationStatus)
    ));
    for (const [index, folder] of folders.entries()) {
        const item = actual[index];
        const parentId = folders[index - 1]?.id ?? requestSession.rootFolderId;
        if (!item || item.id !== folder.id || item.name !== folder.name || item.mimeType !== folderMimeType
            || item.trashed !== false || item.parents?.length !== 1 || item.parents[0] !== parentId) {
            throw new Error("The selected destination moved, was renamed or is inaccessible. Refresh subjects or review Configure subjects.");
        }
    }
}


// Resolve and verify one authoritative destination in every mode.
async function resolveImportDestination(requestSession, level, subject, automaticId, selectedId, displayedRule) {
    if (!level || !subject) {
        throw new Error("Select a school level and subject before uploading.");
    }
    const { config } = await loadDestinationRules(requestSession);
    const rule = findSubjectRule(config, level.id, subject);
    if (JSON.stringify(rule) !== JSON.stringify(displayedRule)) {
        updateImportSubSubjects();
        throw new Error("The subject's destination rule changed. Review Configure subjects or select the destination again.");
    }
    let path;
    if (rule) {
        path = rule.mode === "fixed" ? rule.paths[0]
            : rule.paths.find(item => (item.at(-1)?.id ?? rule.subject.id) === selectedId);
        if (!path || rule.level.id !== level.id || rule.level.name !== level.name
            || rule.subject.id !== subject.id || rule.subject.name !== subject.name) {
            throw new Error("Select a valid destination or review the saved rule in Configure subjects.");
        }
    } else {
        await ensureSubjectChildren(subject, requestSession);
        const child = subject.subSubjects.find(item => item.id === automaticId);
        if (subject.subSubjects.length && !child) {
            throw new Error("Select a destination folder before uploading.");
        }
        path = child ? [child] : [];
    }
    const destination = canonicalImportDestination({ level, path: [subject, ...path] });
    await checkDestinationPath(requestSession, destination);
    return destination;
}


// Reset a library's destination editor when the session ends.
function resetDestinationSettings() {
    ruleEditor = null;
    ruleDialog.close();
    destinationStatus.textContent = "";
}


// Return the choices for the currently selected editing mode.
function draftPaths(editor) {
    return editor.drafts[ruleMode.value] ?? [];
}


// Compare the active mode and its paths with the saved subject rule.
function hasUnsavedRule(editor) {
    return Boolean(editor?.subject && (ruleMode.value !== (editor.saved?.mode ?? "automatic")
        || JSON.stringify(draftPaths(editor)) !== JSON.stringify(editor.saved?.paths ?? [])
        || (ruleMode.value !== "automatic" && editor.saved && (editor.saved.subject.id !== editor.subject.id
            || editor.saved.subject.name !== editor.subject.name || editor.saved.level.id !== editor.level.id
            || editor.saved.level.name !== editor.level.name))));
}


// Set path controls and show the same labels the import form will display.
function renderRulePreview(editor) {
    const mode = ruleMode.value;
    const paths = draftPaths(editor);
    ruleModeHelp.textContent = {
        automatic: "Use the subject folder or offer its detected child folders.",
        fixed: "Send each import for this subject to one folder.",
        choices: "Offer only the checked folders. Intermediate folders stay implicit."
    }[mode];
    for (const input of ruleBrowser.querySelectorAll("input")) {
        input.type = mode === "fixed" ? "radio" : "checkbox";
        input.checked = paths.some(path => (path.at(-1)?.id ?? editor.subject.id) === input.value);
    }
    rulePreview.replaceChildren();
    if (!editor.subject) return;
    const title = document.createElement("p");
    title.textContent = "Import preview";
    rulePreview.append(title);
    if (mode === "automatic") {
        const subject = importSubjects.get(editor.subject.id);
        if (subject?.subSubjects === null) {
            title.textContent = "Loading destination folders…";
            ensureSubjectChildren(subject, editor.session).then(
                // Do not update a different subject after a slower request.
                () => {
                    if (ruleEditor === editor && editor.subject?.id === subject.id && isSessionActive(editor.session)) {
                        renderRulePreview(editor);
                        if (importSubject.value === subject.id) updateImportSubSubjects();
                    }
                }
            ).catch(
                // Keep lookup errors in the current preview only.
                error => { title.textContent = error.message; }
            );
            return;
        }
        const names = subject?.subSubjects?.map(({ name }) => name) ?? [];
        title.textContent += names.length ? `: ${names.join(", ")}` : `: ${editor.subject.name}`;
        return;
    }
    if (!paths.length) {
        title.textContent += ": select a folder in the tree.";
        return;
    }
    const list = document.createElement("ul");
    for (const [index, path] of paths.entries()) {
        const item = document.createElement("li");
        const label = path.at(-1)?.name ?? editor.subject.name;
        const full = [editor.subject, ...path].map(({ name }) => name).join(" / ");
        const name = document.createElement("strong");
        name.textContent = label;
        item.append(name);
        if (label !== full) {
            const location = document.createElement("small");
            location.textContent = full;
            item.append(location);
        }
        if (editor.session.canUpload) {
            const remove = document.createElement("button");
            remove.type = "button";
            remove.textContent = "Remove";
            // Remove stale selections even if their folders no longer appear in the tree.
            remove.addEventListener("click", () => {
                paths.splice(index, 1);
                renderRulePreview(editor);
            });
            remove.setAttribute("aria-label", "Remove " + full);
            item.append(remove);
        }
        list.append(item);
    }
    rulePreview.append(list);
}


// Render one selectable folder and lazily populate its child branch once opened.
function makeRuleTreeNode(editor, folder, path) {
    const item = document.createElement("li");
    const label = document.createElement("label");
    const input = document.createElement("input");
    input.name = "rule-folder";
    input.value = folder.id;
    label.append(input, ` ${folder.name}`);
    const branch = document.createElement("details");
    const summary = document.createElement("summary");
    summary.setAttribute("aria-label", "Subfolders of " + folder.name);
    summary.title = "Show or hide subfolders";
    const content = document.createElement("ul");
    branch.append(summary, content);
    item.append(label, branch);
    // Keep selections in the current draft when branches open or close.
    input.addEventListener("change", () => {
        if (ruleMode.value === "fixed") editor.drafts.fixed = [path];
        else if (input.checked) editor.drafts.choices.push(path);
        else editor.drafts.choices = editor.drafts.choices.filter(
            // The subject itself has an empty relative path.
            choice => (choice.at(-1)?.id ?? editor.subject.id) !== folder.id
        );
        renderRulePreview(editor);
    });
    let loading = false;
    let loaded = false;
    // Fetch direct children only after the user expands this branch.
    branch.addEventListener("toggle", async () => {
        if (!branch.open || loaded || loading) return;
        loading = true;
        const status = document.createElement("li");
        status.textContent = "Loading folders…";
        content.replaceChildren(status);
        try {
            const { naming } = await loadLibraryManifest();
            if (!editor.children.has(folder.id)) {
                editor.children.set(folder.id, await listLibraryFolders(folder.id, editor.session, { ...naming, chapterPrefixes: [] }));
            }
            if (ruleEditor !== editor || !item.isConnected || !isSessionActive(editor.session)) return;
            const children = editor.children.get(folder.id);
            content.replaceChildren();
            for (const child of children) content.append(makeRuleTreeNode(editor, child, [...path, child]));
            if (!children.length) {
                status.textContent = "No subfolders.";
                content.append(status);
            }
            loaded = true;
            renderRulePreview(editor);
        } catch (error) {
            status.textContent = `${error.message} Close and reopen this branch to retry.`;
        } finally {
            loading = false;
        }
    });
    return item;
}


// Keep the footer action in sync with the editable rule fields.
function disableRuleEditing(disabled) {
    ruleEdit.disabled = disabled;
    document.getElementById("rule-save").disabled = disabled;
}

// Restore the selected subject snapshot and reset its unsaved draft.
function selectRuleSubject(editor) {
    editor.subject = editor.subjects.find(item => item.id === ruleSubject.value);
    editor.saved = findSubjectRule(editor.snapshot.config, editor.level.id, editor.subject);
    editor.drafts = { fixed: [], choices: [] };
    if (editor.saved) editor.drafts[editor.saved.mode] = [...editor.saved.paths];
    ruleMode.value = editor.saved?.mode ?? "automatic";
    ruleStatus.textContent = !editor.subject ? "No subjects were found in this level."
        : !editor.session.canUpload ? "Read-only access. You can view saved rules."
        : editor.subject.stale ? "This subject is missing. Choose Automatic detection to remove its rule." : "";
    disableRuleEditing(!editor.session.canUpload || !editor.subject);
    ruleBrowser.replaceChildren();
    if (editor.subject && !editor.subject.stale && editor.session.canUpload) {
        const tree = document.createElement("ul");
        tree.append(makeRuleTreeNode(editor, { id: editor.subject.id, name: editor.subject.name }, []));
        ruleBrowser.append(tree);
    }
    ruleBrowser.hidden = ruleMode.value === "automatic" || !editor.session.canUpload;
    renderRulePreview(editor);
}


// Open library settings for the currently selected level.
document.getElementById("configure-subjects").addEventListener("click", async () => {
    const requestSession = session;
    const selected = requestSession?.libraryCatalog?.levels.find(item => item.id === importLevel.value);
    if (!selected || !isSessionActive(requestSession)) {
        destinationStatus.textContent = "Select a school level before configuring subjects.";
        return;
    }
    const level = { id: selected.id, name: selected.name };
    const editor = { session: requestSession, level, children: new Map() };
    ruleEditor = editor;
    ruleSubject.replaceChildren();
    ruleSubject.disabled = true;
    ruleBrowser.replaceChildren();
    rulePreview.replaceChildren();
    ruleModeHelp.textContent = "";
    disableRuleEditing(true);
    ruleStatus.textContent = "Loading subject rules…";
    ruleDialog.showModal();
    try {
        const snapshot = requestSession.destinationRules ?? await loadDestinationRules(requestSession);
        const { naming } = await loadLibraryManifest();
        await checkDestinationPath(requestSession, { level, path: [] });
        const subjects = await listLibraryFolders(level.id, requestSession, naming);
        if (!isSessionActive(requestSession) || !ruleDialog.open || ruleEditor !== editor) return;
        for (const rule of snapshot.config.rules) {
            if (rule.level.id === level.id && !subjects.some(item => item.id === rule.subject.id || item.name === rule.subject.name)) {
                subjects.push({ ...rule.subject, stale: true });
            }
        }
        Object.assign(editor, { snapshot, subjects });
        for (const subject of subjects) {
            ruleSubject.add(new Option(subject.stale ? `${subject.name} (missing)` : subject.name, subject.id));
        }
        if (subjects.some(subject => subject.id === importSubject.value)) ruleSubject.value = importSubject.value;
        ruleSubject.disabled = !subjects.length;
        selectRuleSubject(editor);
    } catch (error) {
        if (isSessionActive(requestSession) && ruleEditor === editor) ruleStatus.textContent = error.message;
    }
});

// Confirm before discarding the active subject's draft.
ruleSubject.addEventListener("change", () => {
    const editor = ruleEditor;
    if (hasUnsavedRule(editor) && !window.confirm("Discard unsaved changes for this subject?")) {
        ruleSubject.value = editor.subject.id;
        return;
    }
    selectRuleSubject(editor);
});

// Swap the selection controls while preserving each mode's own draft.
ruleMode.addEventListener("change", () => {
    ruleBrowser.hidden = ruleMode.value === "automatic";
    renderRulePreview(ruleEditor);
});

// Use the same close behavior for the button and Escape.
function closeSubjectSettings() {
    if (ruleEditor?.saving || (hasUnsavedRule(ruleEditor) && !window.confirm("Discard unsaved destination changes?"))) return;
    ruleEditor = null;
    ruleDialog.close();
}

ruleClose.addEventListener("click", closeSubjectSettings);
// Keep Escape from bypassing the unsaved changes prompt.
ruleDialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeSubjectSettings();
});


// Save only inside __imports using the same scope, path and version checks as the registry.
async function writeDestinationRules(editor, config) {
    const requestSession = editor.session;
    const current = await loadDestinationRules(requestSession);
    if (current.file?.id !== editor.snapshot.file?.id || current.file?.version !== editor.snapshot.file?.version
        || current.folder.id !== editor.snapshot.folder.id) {
        throw new Error("Destination rules changed in Drive. Close and reopen Configure subjects.");
    }
    const folder = { id: current.folder.id, name: "__imports", mimeType: folderMimeType };
    const body = JSON.stringify(config, null, 2);
    if (current.file) {
        const file = { id: current.file.id, name: destinationFileName, mimeType: "application/json", version: current.file.version };
        await checkImportPath([folder, file], requestSession, "canEdit");
        await requestImportDrive(`${driveUploadApi}/files/${file.id}?uploadType=media&fields=id,version`,
            requestSession, { method: "PATCH", headers: { "Content-Type": "application/json" }, body });
    } else if (config.rules.length) {
        await reserveImportIds(folder.id, "subject-destinations", folder.id, [destinationFileName], null, requestSession);
        const created = await createImportFile([folder], destinationFileName, {
            name: destinationFileName, mimeType: "application/json", appProperties: { importRole: "destinationRules" }
        }, body, requestSession);
        requestSession.reservedImportIds.delete(`${folder.id}/${destinationFileName}`);
        if (created.recovered) {
            throw new Error("A destination configuration already exists. Reopen Configure subjects before making changes.");
        }
    }
    const saved = await loadDestinationRules(requestSession);
    if (JSON.stringify(saved.config) !== JSON.stringify(config)) {
        throw new Error("Drive did not confirm the requested destination rules. Reopen Configure subjects.");
    }
    return saved;
}


// Validate the draft and serialize changes across tabs of this browser profile.
document.getElementById("subject-configuration-form").addEventListener("submit", async event => {
    event.preventDefault();
    const editor = ruleEditor;
    if (!editor?.subject || editor.saving || !isSessionActive(editor.session) || !editor.session.canUpload) return;
    if (!navigator.locks) {
        ruleStatus.textContent = "Saving requires a current browser and a secure connection.";
        return;
    }
    const mode = ruleMode.value;
    const subject = { id: editor.subject.id, name: editor.subject.name };
    const rules = editor.snapshot.config.rules.filter(item => item.subject.id !== subject.id
        && (item.level.id !== editor.level.id || item.subject.name !== subject.name));
    const paths = draftPaths(editor);
    if (mode !== "automatic") rules.push({ level: editor.level, subject, mode, paths });
    const config = { version: 1, rules };
    if (!validateDestinationRules(config) || (editor.subject.stale && mode !== "automatic")) {
        ruleStatus.textContent = "Select the required destination folders before saving.";
        return;
    }
    if (!hasUnsavedRule(editor)) {
        ruleStatus.textContent = "No changes to save.";
        return;
    }
    editor.saving = true;
    disableRuleEditing(true);
    ruleSubject.disabled = true;
    ruleStatus.textContent = "Saving destination rules…";
    try {
        const saved = await navigator.locks.request(`document-import-queue-${editor.session.rootFolderId}`,
            { signal: editor.session.controller.signal },
            // Verify selected paths before writing the rules to Drive.
            async () => {
                if (mode !== "automatic") {
                    for (const path of paths) {
                        await checkDestinationPath(editor.session, { level: editor.level, path: [subject, ...path] });
                    }
                }
                return writeDestinationRules(editor, config);
            });
        if (isSessionActive(editor.session)) updateImportSubSubjects();
        if (ruleEditor === editor) {
            editor.snapshot = saved;
            selectRuleSubject(editor);
            ruleStatus.textContent = "Destination rule saved.";
        }
    } catch (error) {
        if (ruleEditor === editor) {
            ruleStatus.textContent = `${error.message} Check Authorize import access if Drive denied the change.`;
        }
    } finally {
        editor.saving = false;
        if (ruleEditor === editor) {
            disableRuleEditing(false);
            ruleSubject.disabled = false;
        }
    }
});
