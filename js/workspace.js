// Only these files participate in workspace synchronization.
const workspacePaths = { global: "__system", preferences: "__system", timetable: "__planner", tasks: "__planner" };
const syncStatus = document.getElementById("sync-status");
const workspaceSetup = document.getElementById("setup-workspace");
const workspaceReload = document.getElementById("reload-workspace");
const conflictMessage = "Drive changed. Refresh workspace in Settings before editing again.";

// Keep cache keys separate even when switching libraries within an account.
function workspaceKey(owner, name) {
    const scope = name === "global" || name === "globalLocal" ? "global" : "level." + owner.level?.id;
    return `schoolsync.workspace.${owner.accountId}.${owner.rootFolderId}.${scope}.${name}`;
}

// Cache validated snapshots only. Missing browser storage never blocks Drive reads.
function cacheWorkspace(owner, name, value) {
    try {
        localStorage.setItem(workspaceKey(owner, name), JSON.stringify(value));
        return true;
    } catch {
        return false;
    }
}

// Reject unknown fields so external data cannot be silently discarded on save.
function validWorkspace(name, value) {
    if (name === "global") {
        return value?.version === 2 && hasLibraryKeys(value, ["version","theme","defaultWorkspaceId","defaultImportWorkspaceId"])
            && ["system","light","dark"].includes(value.theme)
            && (value.defaultWorkspaceId === null || isLibraryId(value.defaultWorkspaceId))
            && (value.defaultImportWorkspaceId === null || isLibraryId(value.defaultImportWorkspaceId));
    }
    if (name !== "preferences") return value?.version === 1 && validPlanner(name, value);
    if (value?.version !== 1 || !hasLibraryKeys(value, ["version", "icons"])
        || !value.icons || typeof value.icons !== "object" || Array.isArray(value.icons)) return false;
    for (const [id, icon] of Object.entries(value.icons)) {
        if (!isLibraryId(id) || typeof icon !== "string" || !isSubjectEmoji(icon)) return false;
    }
    return true;
}

// Look up an icon without trusting inherited properties.
function subjectIcon(id) {
    const icons = session?.appearance?.icons;
    return icons && Object.hasOwn(icons, id) ? icons[id] : "";
}

// Apply the account-specific preference to visible subjects and future planner renders.
function showAppearance(owner, value) {
    owner.appearance = value;
    applyTheme(owner.globalPrefs.theme);
    for (const icon of subjectGrid.querySelectorAll("[data-subject]")) {
        icon.textContent = subjectIcon(icon.dataset.subject);
    }
    if (owner.plannerPage) renderPlanner();
}

// Forget session data and restore the disconnected browser theme.
function resetWorkspace(owner) {
    setShortcutScope(null);
    owner?.workspacePicker?.dispose();
    workspaceDefault.hidden = true;
    workspaceDefault.disabled = true;
    clearWorkspaceDefault.hidden = true;
    clearWorkspaceDefault.disabled = true;
    themeControls.disabled = false;
    workspaceSetup.hidden = true;
    workspaceReload.disabled = true;
    syncStatus.textContent = "";
    try {
        applyTheme(localStorage.getItem("schoolsync.theme"));
    } catch {
        applyTheme("system");
    }
    resetPlanner();
}

// Validate a direct Drive child by exact name, parent, MIME type and identity.
async function workspaceChild(owner, parent, name, mimeType) {
    const item = await findInitializationItem(parent, name, owner, syncStatus);
    if (item && (!isLibraryId(item.id) || item.name !== name || item.mimeType !== mimeType
        || item.trashed || item.parents?.length !== 1 || item.parents[0] !== parent)) {
        throw new Error("Unexpected Drive location or type for " + name);
    }
    return item;
}

// Refuse ambiguous, moved or replaced roots before a mutation.
async function workspaceRoot(owner) {
    if (!owner.canUpload || !isSessionActive(owner)) throw new Error("Full access required.");
    const roots = await listSchoolSyncRoots(owner, syncStatus);
    if (roots?.length !== 1 || roots[0].id !== owner.rootFolderId || roots[0].properties.schoolSyncState !== "complete") {
        throw new Error(conflictMessage);
    }
    const root = await readDrive(`${driveApi}/files/${owner.rootFolderId}?fields=${initializationFields}`, owner, "json", "Cannot verify library");
    if (root?.id !== owner.rootFolderId || !isMarkedLibraryRoot(root)
        || root.properties.schoolSyncState !== "complete" || root.parents[0] !== roots[0].parents[0]) {
        throw new Error(conflictMessage);
    }
    return root;
}

// Read once per session, reusing cached JSON only at the identical Drive ID and version.
async function loadWorkspaceFile(owner, name, parent, file) {
    if (!file) return { parent, missing: true };
    if (!file.version) throw new Error("Missing Drive version.");
    const cache = readLocalLibraryValue(workspaceKey(owner, name));
    let data = cache?.id === file.id && cache.version === file.version ? cache.data : null;
    if (!validWorkspace(name, data)) {
        const content = await readDrive(`${driveApi}/files/${file.id}?alt=media`, owner, "text", "Cannot read " + workspaceFilename(name), undefined, syncStatus);
        if (content === null) throw new Error("Contents inaccessible or Drive request failed.");
        try {
            data = JSON.parse(content);
        } catch {
            throw new Error("Invalid JSON syntax.");
        }
        if (!validWorkspace(name, data)) throw new Error("Invalid JSON schema.");
        if (!isSessionActive(owner)) throw new Error("Session ended.");
        cacheWorkspace(owner, name, { id: file.id, version: file.version, data });
    }
    return { file, parent, data, editable: Boolean(owner.canUpload && file.isAppAuthorized && file.capabilities?.canEdit) };
}

const workspaceDefault = document.getElementById("workspace-default");
const clearWorkspaceDefault = document.getElementById("clear-workspace-default");
const importDefault = document.getElementById("import-default");

// Resolve fixed filenames independently of folder names supplied by Drive.
function workspaceFilename(name) {
    return name === "global" ? "preferences.json" : name + ".json";
}

// Validate the selected level as a direct, visible root child before accessing its data.
async function workspaceBase(owner, root, name) {
    if (name === "global") return root;
    const level = owner.level;
    const { naming } = await loadLibraryManifest();
    if (!level || !isLibraryId(level.id) || level.name.startsWith(".") || !isDiscoverableLibraryName(level.name, naming)) throw new Error(conflictMessage);
    const actual = await readDrive(`${driveApi}/files/${level.id}?fields=${initializationFields}`, owner, "json", "Cannot verify workspace");
    if (actual?.id !== level.id || actual.name !== level.name || actual.trashed !== false
        || actual.mimeType !== folderMimeType || actual.parents?.length !== 1 || actual.parents[0] !== root.id) {
        throw new Error("Workspace moved, renamed or inaccessible. Refresh workspace.");
    }
    return actual;
}

// Update labels and lock controls that could change the current write target.
function updateDefaultButtons(owner) {
    const busy = owner.workspaceBusy || owner.catalogLoading || owner.importSelectionBusy || owner.uploading;
    const prefs = owner.globalPrefs;
    const levelId = owner.level?.id;
    const defaultId = prefs?.defaultWorkspaceId;
    const canChangeDefault = Boolean(owner.root && prefs && !busy);
    workspaceDefault.hidden = !canChangeDefault || !levelId || levelId === defaultId;
    workspaceDefault.disabled = workspaceDefault.hidden;
    clearWorkspaceDefault.hidden = !canChangeDefault || !defaultId;
    clearWorkspaceDefault.disabled = clearWorkspaceDefault.hidden;
    importDefault.disabled = Boolean(busy || !prefs);
    importDefault.textContent = prefs?.defaultImportWorkspaceId === importLevel.value ? "Use active workspace" : "Remember for imports";
    importDefault.disabled ||= !importLevel.value;
    workspaceSetup.disabled = themeControls.disabled = Boolean(busy);
    workspaceReload.disabled = Boolean(busy || !owner.rootFolderId);
    importLevel.disabled = Boolean(busy || !importLevel.options.length);
    refreshSubjects.disabled = Boolean(busy);
    document.getElementById("configure-subjects").disabled = importLevel.disabled;
    if (owner.importAuthorized) submitImportButton.disabled = Boolean(busy);
    const selector = document.getElementById("workspace-select");
    if (selector) selector.disabled = Boolean(busy);
}

// Explain setup, access and individual file failures without disabling other files.
function workspaceSummary(owner) {
    const messages = [];
    let setup = false;
    for (const [name, record] of Object.entries(owner.workspace)) {
        if (record.error) messages.push(name + ": " + record.error);
        else if (record.missing || (owner.canUpload && !record.editable)) {
            const path = (name === "global" ? "" : owner.level?.name + "/") + workspacePaths[name];
            messages.push(record.missing ? "Missing " + (record.parent ? path + "/" + workspaceFilename(name) : path + " and " + workspaceFilename(name))
                : path + "/" + workspaceFilename(name) + " is read-only");
            const target = record.file ?? record.parent ?? record.base;
            setup ||= !target?.capabilities || Boolean(record.missing ? target.capabilities?.canAddChildren : target.capabilities?.canEdit);
        }
    }
    workspaceSetup.hidden = !setup || !owner.canUpload;
    if (!owner.canUpload) messages.push("Preferences stay on this device.");
    syncStatus.textContent = [...new Set(messages)].join(" · ");
}

// Keep local-only choices separate from verified Drive versions.
function preferenceValue(owner, name, record) {
    const local = readLocalLibraryValue(workspaceKey(owner, name === "global" ? "globalLocal" : "local"));
    if (!record.editable && validWorkspace(name, local)) return local;
    return record.data ?? (name === "global"
        ? { version: 2, theme: "system", defaultWorkspaceId: null, defaultImportWorkspaceId: null }
        : { version: 1, icons: {} });
}

// Inspect one scope with a named listing per parent, never traversing academic content.
async function inspectWorkspaceScope(owner, base, global) {
    const manifest = await loadLibraryManifest();
    const spec = global ? manifest.global : manifest.schoolYear;
    const records = {};
    const names = global ? ["global"] : ["preferences", "timetable", "tasks"];
    const messages = [];
    let parents;
    try {
        parents = await initializationInventory(owner, base.id, spec.folders.filter(
            // Only list direct technical folders here.
            path => !path.includes("/")
        ), syncStatus);
    } catch (error) {
        for (const name of names) records[name] = { error: error.message };
        return { records, messages };
    }
    await Promise.all(spec.folders.filter(
        // Nested queue metadata is included with its parent below.
        path => !path.includes("/")
    ).map(
        // Independent folders can be inspected concurrently.
        async folder => {
            const keys = names.filter(
                // Match only the resources maintained by workspace setup.
                name => workspacePaths[name] === folder
            );
            try {
                const parent = inventoryComponent(parents, base.id, folder, folderMimeType);
                const files = spec.files.filter(
                    // Keep the lookup bounded to declared files.
                    file => file.path.startsWith(folder + "/")
                );
                const children = parent ? await initializationInventory(owner, parent.id,
                    [...files.map(file => file.path.split("/").at(-1)), ...(folder === "__imports" ? ["__pendings"] : [])],
                    syncStatus) : [];
                if (global && !parent) messages.push("Missing " + folder);
                if (global && parent) {
                    const checks = folder === "__imports"
                        ? [...files, { path: "__imports/__pendings", mimeType: folderMimeType }]
                        : files;
                    for (const file of checks) {
                        if (file.path === "__system/preferences.json") continue;
                        try {
                            const item = inventoryComponent(children, parent.id, file.path.split("/").at(-1), file.mimeType);
                            if (!item && !["__imports/import_config.json","__imports/preserved_files.json"].includes(file.path)) {
                                messages.push("Missing " + file.path);
                            }
                        } catch (error) {
                            messages.push(folder + " / " + error.message);
                        }
                    }
                }
                await Promise.all(keys.map(
                    // A broken JSON file must not prevent checking its siblings.
                    async name => {
                        try {
                            const file = parent && inventoryComponent(children, parent.id, workspaceFilename(name), "application/json");
                            records[name] = { ...await loadWorkspaceFile(owner, name, parent, file), base };
                        } catch (error) {
                            records[name] = { error: error.message };
                        }
                    }
                ));
            } catch (error) {
                for (const name of keys) records[name] = { error: error.message };
                if (!keys.length) messages.push(folder + " / " + error.message);
            }
        }
    ));
    return { records, messages };
}

// Serialize switches with writes, clearing the previous planner before starting any reads.
async function refreshWorkspace(owner, startup = false, requested = undefined) {
    if (!owner?.rootFolderId || owner.workspaceBusy || owner.uploading || owner.catalogLoading || owner.importSelectionBusy || !isSessionActive(owner)) return;
    owner.workspaceBusy = true;
    const switching = requested !== undefined;
    updateDefaultButtons(owner);
    syncStatus.textContent = "Reading workspace…";
    const previous = owner.level?.id;
    const page = owner.plannerPage;
    const global = owner.workspace?.global;
    leavePlanner();
    resetPlanner();
    setShortcutScope(null);
    owner.workspace = {};
    owner.level = null;
    owner.appearance = null;
    workspaceSetup.hidden = true;
    if (activePdf) closePdf();
    navigationRequest++;
    navigationController?.abort();
    const rootVisible = startup && currentFolderPath.length === 1;
    if (!rootVisible) {
        subjectGrid.replaceChildren();
        document.getElementById("file-list").replaceChildren();
        document.getElementById("folder-path").replaceChildren();
        currentFolderPath = [];
    }
    folderStatus.textContent = "";
    try {
        if (!await identifyLibraryAccount(owner) || !isSessionActive(owner)) throw new Error("Account unavailable.");
        if (!startup && !switching) await selectImportLevel(owner, importLevel.value, true);
        if (!isSessionActive(owner)) return;
        const root = owner.root;
        const inspection = switching && global ? null : await inspectWorkspaceScope(owner, root, true);
        const record = inspection?.records.global ?? global;
        if (!isSessionActive(owner)) return;
        if (inspection) librarySetupStatus.textContent = inspection.messages.join(" · ");
        owner.workspace.global = record;
        owner.globalPrefs = preferenceValue(owner, "global", record);
        const levels = owner.libraryCatalog?.levels ?? [];
        const id = startup ? owner.globalPrefs.defaultWorkspaceId : requested ?? previous;
        // Match identities rather than display names across sessions.
        const level = levels.find(item => item.id === id);
        if (level) {
            owner.level = level;
            const base = await workspaceBase(owner, root, "preferences");
            const { records } = await inspectWorkspaceScope(owner, base, false);
            if (!isSessionActive(owner)) return;
            Object.assign(owner.workspace, records);
            showAppearance(owner, preferenceValue(owner, "preferences", owner.workspace.preferences));
            setShortcutScope(owner);
            showPlannerLinks();
        } else showAppearance(owner, { version: 1, icons: {} });
        const preferred = owner.globalPrefs.defaultImportWorkspaceId;
        // Ignore missing defaults without silently changing the stored preference.
        const target = levels.find(item => item.id === preferred) ?? level ?? levels[0];
        if (target && target.id !== importLevel.value) await selectImportLevel(owner, target.id);
        else if (switching) renderLibrarySubjects(target?.subjects);
        if (!isSessionActive(owner)) return;
        if (switching && !importForm.hidden) closeDocumentImportButton.click();
        if (level || !rootVisible) await listFolderContents(level ? [root,level] : [root]);
        if (!isSessionActive(owner)) return;
        workspaceSummary(owner);
        if (id && !level) syncStatus.textContent += " Workspace unavailable. Showing global library.";
        if (preferred && preferred !== target?.id) syncStatus.textContent += " Default import workspace unavailable. Check your destination.";
        if (page && level) document.getElementById("nav-" + page).click();
    } catch (error) {
        if (isSessionActive(owner)) {
            setShortcutScope(null);
            owner.level = null;
            owner.workspace = { global: owner.workspace.global };
            owner.appearance = { version: 1, icons: {} };
            resetPlanner();
            await listFolderContents([owner.root]);
            if (isSessionActive(owner)) syncStatus.textContent = error.message;
        }
    } finally {
        owner.workspaceBusy = false;
        if (isSessionActive(owner)) {
            renderLevelLinks();
            updateDefaultButtons(owner);
            renderPlanner();
        }
    }
}

// Report the failing request or response format without exposing Drive data.
async function readWorkspaceWriteResponse(owner, url, options, format, step) {
    let response;
    try {
        response = await fetchAuthenticatedDrive(url, owner, options, syncStatus);
    } catch {
        throw new Error(step + ": Drive request failed. Refresh workspace.");
    }
    if (!response.ok) throw new Error(`${step}: Drive returned HTTP ${response.status}. Refresh workspace.`);
    try {
        return await response[format]();
    } catch {
        throw new Error(step + ": Drive response could not be read as " + format.toUpperCase() + ". Refresh workspace.");
    }
}

// Check each part of the uncached revision against the workspace schema and verified file identity.
async function verifyWorkspaceRevision(owner, name, fileId, parentId, preWriteVersion, patchVersion) {
    const afterWrite = patchVersion !== undefined;
    const step = afterWrite ? "Post-write metadata" : "Pre-write metadata";
    const verified = await readWorkspaceWriteResponse(owner, `${driveApi}/files/${fileId}?fields=${initializationFields}`,
        { cache: "no-store" }, "json", step);
    let issue;
    if (!isSessionActive(owner)) issue = "Drive session ended";
    else if (!verified || typeof verified !== "object" || Array.isArray(verified)) issue = "file metadata is missing";
    else if (verified.id !== fileId) issue = "file ID does not match";
    else if (typeof verified.version !== "string" || !/^\d+$/.test(verified.version)) issue = "file version is missing or invalid";
    else if (!afterWrite && verified.version !== preWriteVersion) {
        issue = "file changed since it was loaded";
    } else if (afterWrite && BigInt(verified.version) < BigInt(patchVersion)) {
        issue = "Drive returned metadata older than the saved version";
    } else if (verified.trashed !== false) issue = "file is trashed or its trash status is unknown";
    else if (verified.isAppAuthorized !== true) issue = "app authorization is missing";
    else if (verified.capabilities?.canEdit !== true) issue = "edit permission is missing";
    else if (!Array.isArray(verified.parents) || verified.parents.length !== 1) issue = "file does not have one verified parent";
    else if (verified.parents[0] !== parentId) issue = "file parent does not match";
    else if (verified.name !== workspaceFilename(name)) issue = "file name does not match";
    else if (verified.mimeType !== "application/json") issue = "file MIME type is not JSON";
    if (issue) throw new Error(`${step}: ${issue}. Refresh workspace.`);
    return verified;
}

// Serialize same-profile edits and detect Drive changes without assuming a cross-device lock.
async function saveWorkspace(owner, name, data, expected) {
    const record = owner.workspace?.[name];
    if (!Object.hasOwn(workspacePaths, name) || !record?.editable || record !== expected || owner.workspaceBusy
        || !isSessionActive(owner) || !isLibraryId(owner.accountId)
        || !validWorkspace(name, data)) throw new Error("Cannot save. Check access and refresh the workspace.");
    if (record.writeUnconfirmed) throw new Error("Previous write not confirmed. Refresh workspace before editing again.");
    if (JSON.stringify(record.data) === JSON.stringify(data)) return;
    if (!navigator.locks) throw new Error("Saving workspace changes requires Web Locks in a secure browser context.");

    const { id: fileId, version: expectedVersion } = record.file ?? {};
    if (!isLibraryId(fileId) || typeof expectedVersion !== "string" || !/^\d+$/.test(expectedVersion)) {
        throw new Error(conflictMessage);
    }

    owner.workspaceBusy = true;
    updateDefaultButtons(owner);
    syncStatus.textContent = "Saving " + name + "…";
    try {
        await navigator.locks.request(`schoolsync.workspace.write.${fileId}`, { signal: owner.controller.signal },
            // Hold the lock from the live checks until the saved bytes and version are confirmed.
            async () => {
                const root = await workspaceRoot(owner);
                const base = await workspaceBase(owner, root, name);
                const parent = await workspaceChild(owner, base.id, workspacePaths[name], folderMimeType);
                if (!parent || parent.id !== record.parent.id) throw new Error(conflictMessage);
                const parentId = parent.id;
                const current = await workspaceChild(owner, parentId, workspaceFilename(name), "application/json");
                if (current?.id !== fileId) throw new Error(conflictMessage);
                await verifyWorkspaceRevision(owner, name, fileId, parentId, expectedVersion);

                const body = JSON.stringify(data, null, 2);
                // Require a refresh before another save if the PATCH or its readback is uncertain.
                record.writeUnconfirmed = true;
                const saved = await readWorkspaceWriteResponse(owner,
                    `${driveUploadApi}/files/${fileId}?uploadType=media&fields=id,version`,
                    { method: "PATCH", headers: { "Content-Type": "application/json" }, body }, "json", "Write response");
                if (saved?.id !== fileId) throw new Error("Write response: file ID does not match. Refresh workspace.");
                if (typeof saved.version !== "string" || !/^\d+$/.test(saved.version)) {
                    throw new Error("Write response: saved version is missing or invalid. Refresh workspace.");
                }
                if (BigInt(saved.version) <= BigInt(expectedVersion)) {
                    throw new Error("Write response: saved version did not advance. Refresh workspace.");
                }

                const content = await readWorkspaceWriteResponse(owner, `${driveApi}/files/${fileId}?alt=media`,
                    { cache: "no-store" }, "text", "Saved content");
                if (content !== body) throw new Error("Saved content: bytes do not match the submitted data. Refresh workspace.");
                const verified = await verifyWorkspaceRevision(owner, name, fileId, parentId, expectedVersion, saved.version);
                record.writeUnconfirmed = false;
                owner.workspace[name] = { ...record, data, file: verified };
                cacheWorkspace(owner, name, { id: verified.id, version: verified.version, data });
                workspaceSummary(owner);
            }
        );
    } catch (error) {
        if (isSessionActive(owner)) syncStatus.textContent = "Save not confirmed. " + error.message;
        throw error;
    } finally {
        owner.workspaceBusy = false;
        if (isSessionActive(owner)) updateDefaultButtons(owner);
    }
}

// Persist one changed preference using its original scoped snapshot.
async function changeAppearance(id, value, field = "theme") {
    const owner = session;
    if (!owner?.globalPrefs || owner.workspaceBusy || (id && !owner.level)) {
        if (owner?.globalPrefs) applyTheme(owner.globalPrefs.theme);
        return;
    }
    const name = id === null ? "global" : "preferences";
    const record = owner.workspace[name];
    const next = structuredClone(id === null ? owner.globalPrefs : owner.appearance);
    if (id === null) next[field] = value;
    else if (value) next.icons = { ...next.icons, [id]: value };
    else delete next.icons[id];
    try {
        if (record?.editable) await saveWorkspace(owner, name, next, record);
        else syncStatus.textContent = cacheWorkspace(owner, id === null ? "globalLocal" : "local", next)
            ? "Preferences saved locally." : "Browser storage unavailable.";
        if (!isSessionActive(owner)) return;
        if (id === null) owner.globalPrefs = next;
        showAppearance(owner, id === null ? owner.appearance : next);
        updateDefaultButtons(owner);
    } catch (error) {
        if (isSessionActive(owner)) {
            applyTheme(owner.globalPrefs.theme);
            syncStatus.textContent = "Preferences not confirmed. " + error.message;
        }
    }
}

// Save the selected workspace as the startup default.
workspaceDefault.addEventListener("click", () => changeAppearance(null, session.level.id, "defaultWorkspaceId"));

// Clear the saved startup default without changing the selected workspace.
clearWorkspaceDefault.addEventListener("click", () => changeAppearance(null, null, "defaultWorkspaceId"));

// Clearing this override makes future imports follow the selected workspace.
importDefault.addEventListener("click", () => changeAppearance(null,
    session.globalPrefs.defaultImportWorkspaceId === importLevel.value ? null : importLevel.value, "defaultImportWorkspaceId"));

// Refresh all snapshots only on explicit request.
workspaceReload.addEventListener("click", () => refreshWorkspace(session));

// Let Picker grant only outstanding workspace IDs. Always rediscover grants afterwards.
async function authorizeWorkspace(owner, items) {
    await loadImportPicker();
    if (!isSessionActive(owner)) return;
    const { builder, expectedIds } = scopedPicker(items, owner, googleCloudConfig);
    const picker = google.picker;
    // Keep setup paused until the user finishes Picker.
    await new Promise((resolve, reject) => {
        // Reject unrelated IDs even if Picker returns a broader selection.
        owner.workspacePicker = builder.setCallback(result => {
            const action = result[picker.Response.ACTION];
            if (![picker.Action.PICKED, picker.Action.CANCEL, "error"].includes(action)) return;
            owner.workspacePicker?.dispose();
            owner.workspacePicker = null;
            const docs = result[picker.Response.DOCUMENTS];
            if (action === picker.Action.PICKED && docs?.length && docs.every(
                // Accept only IDs identified in the verified tree.
                doc => expectedIds.has(doc[picker.Document.ID])
            )) resolve();
            else reject(new Error("Workspace authorization not completed."));
        }).build();
        owner.workspacePicker.setVisible(true);
    });
}

// Add a single missing template using the initialization ID reservation and creation helpers.
async function addWorkspaceItem(owner, key, parent, folder) {
    if (!Object.hasOwn(workspacePaths, key)) throw new Error("Unknown component.");
    const name = folder ? workspacePaths[key] : workspaceFilename(key);
    const mimeType = folder ? folderMimeType : "application/json";
    const content = folder ? undefined : await readInitializationTemplate(key === "preferences" ? "workspace_preferences.json" : name);
    if (!folder && !validWorkspace(key, JSON.parse(content))) throw new Error("Invalid template.");
    const { ids } = await requestInitializationDrive(driveApi + "/files/generateIds?count=1", owner);
    if (!isLibraryId(ids?.[0])) throw new Error("Cannot reserve Drive ID.");
    const base = await workspaceBase(owner, await workspaceRoot(owner), key);
    const actual = folder ? base : await workspaceChild(owner, base.id, workspacePaths[key], folderMimeType);
    if (!actual?.isAppAuthorized || !actual.capabilities?.canAddChildren || actual.id !== parent.id) throw new Error("Parent not authorized.");
    if (await workspaceChild(owner, actual.id, name, mimeType)) throw new Error(conflictMessage);
    const item = { id: ids[0], path: name, name, mimeType };
    await createInitializationItem(item, actual.id, crypto.randomUUID(), content, owner);
    const created = await workspaceChild(owner, actual.id, name, mimeType);
    if (created?.id !== item.id) throw new Error(conflictMessage);
    return created;
}

// Scope each creation to the global system folder or the verified selected level.
async function setupWorkspace(owner) {
    const root = await workspaceRoot(owner);
    const level = owner.level && await workspaceBase(owner, root, "preferences");
    const grants = new Map();
    const missing = [];
    const global = await inspectWorkspaceScope(owner, root, true);
    const year = level ? await inspectWorkspaceScope(owner, level, false) : null;
    const records = { ...global.records, ...year?.records };
    for (const [key, record] of Object.entries(records)) {
        if (record.error || record.editable) continue;
        const base = key === "global" ? root : level;
        const target = record.file ?? record.parent ?? base;
        if (!(record.file ? target.capabilities?.canEdit : target.capabilities?.canAddChildren)) continue;
        if (!target.isAppAuthorized) grants.set(target.id, target);
        if (record.missing) missing.push(key);
    }
    if (grants.size) {
        syncStatus.textContent = "Authorize " + [...grants.values()].map(item => item.name).join(", ");
        await authorizeWorkspace(owner, [...grants.values()]);
        return;
    }
    if (!missing.length) throw new Error("No actionable components. Check Drive access and component errors.");
    const paths = missing.map(
        // Show the exact destination before asking for consent.
        key => (key === "global" ? "" : level.name + "/") + workspacePaths[key] + "/" + workspaceFilename(key)
    );
    if (!confirm("Create only these missing components and their required folders?\n" + paths.join("\n"))) return;
    for (const key of missing) {
        syncStatus.textContent = "Initializing " + key + "…";
        const base = key === "global" ? root : level;
        let parent = await workspaceChild(owner, base.id, workspacePaths[key], folderMimeType);
        if (!parent) parent = await addWorkspaceItem(owner, key, base, true);
        await addWorkspaceItem(owner, key, parent, false);
    }
}

// Serialize setup in this browser and recheck all files even after an interrupted attempt.
workspaceSetup.addEventListener("click", async () => {
    const owner = session;
    if (!owner?.canUpload || owner.workspaceBusy) return;
    owner.workspaceBusy = true;
    updateDefaultButtons(owner);
    syncStatus.textContent = "Checking workspace access…";
    let message = "";
    try {
        await navigator.locks.request(workspaceKey(owner, "global") + ".setup",
            // Discover missing components inside the same-profile lock.
            () => setupWorkspace(owner));
    } catch (error) {
        message = error.message;
    } finally {
        owner.workspaceBusy = false;
        await refreshWorkspace(owner);
        if (message && isSessionActive(owner)) syncStatus.textContent = message;
    }
});

const shortcuts = document.getElementById("shortcuts");
const clearRecent = document.getElementById("clear-recent");
const shortcutTitle = document.getElementById("shortcut-title");
const shortcutStatus = document.getElementById("shortcut-status");
const shortcutEmpty = document.getElementById("shortcut-empty");
const shortcutList = shortcuts.querySelector("ul");
const starredButton = document.getElementById("nav-starred");
const recentButton = document.getElementById("nav-recent");
const recentLimit = 20;

// Validate stored labels and unique IDs before using them in Drive paths.
function validShortcuts(items, recent = false) {
    if (!Array.isArray(items) || (recent && items.length > recentLimit)) return false;
    const ids = new Set();
    for (const item of items) {
        if (!hasLibraryKeys(item, ["id", "name", "folder"]) || !isLibraryId(item.id)
            || ids.has(item.id) || typeof item.name !== "string" || !item.name.trim()
            || item.name.startsWith("__") || typeof item.folder !== "boolean" || (recent && item.folder)) return false;
        ids.add(item.id);
    }
    return true;
}

// Clear private rows and invalidate pending lookups on workspace changes.
function setShortcutScope(owner) {
    leaveShortcuts();
    shortcutList.replaceChildren();
    shortcutStatus.textContent = "";
    starredButton.hidden = recentButton.hidden = !owner;
    if (!owner) return;
    const recent = readLocalLibraryValue(workspaceKey(owner, "recent"));
    const starred = readLocalLibraryValue(workspaceKey(owner, "starred"));
    owner.starred = validShortcuts(starred) ? starred : [];
    owner.starStorageFailed = false;
    owner.shortcutNames = new Map();
    owner.recent = validShortcuts(recent, true) ? recent : [];
}

// Keep only successful previews and external opens from the selected year.
function rememberDocument(owner, file, levelId) {
    if (!isSessionActive(owner) || !levelId || owner.level?.id !== levelId || !owner.recent) return;
    // Move a repeated visit to the front.
    const others = owner.recent.filter(item => item.id !== file.id);
    owner.recent = [{ id: file.id, name: file.name, folder: false }, ...others].slice(0, recentLimit);
    cacheWorkspace(owner, "recent", owner.recent);
    if (!shortcuts.hidden && recentButton.hasAttribute("aria-current")) {
        // Keep the existing link or reader trigger when moving its row.
        const row = Array.from(shortcutList.children).find(
            // A recent row is identified by its Drive ID.
            entry => entry.dataset.shortcutId === file.id
        );
        if (row && row !== shortcutList.firstElementChild) {
            const focused = row.contains(document.activeElement) ? document.activeElement : null;
            shortcutList.prepend(row);
            focused?.focus();
        }
    }
}

// Update the pressed state for every visible copy of the action.
function updateStar(button, item) {
    // Match by identity even when a label changed.
    const starred = session.starred.some(entry => entry.id === item.id);
    button.setAttribute("aria-pressed", String(starred));
    button.setAttribute("aria-label", "Star " + item.name);
    button.title = starred ? "Unstar" : "Star";
}

// Keep the star control available even with read-only Drive access.
function addStar(row, file, levelId) {
    const owner = session;
    if (!levelId || levelId !== owner.level?.id || !owner.shortcutNames) return;
    owner.shortcutNames.set(file.id, file.name);
    const item = { id: file.id, name: file.name, folder: file.folder ?? file.mimeType === folderMimeType };
    const button = document.createElement("button");
    button.className = "star";
    button.dataset.star = item.id;
    button.append(starredButton.querySelector("svg").cloneNode(true));
    updateStar(button, item);
    // Toggle the latest local list and leave Drive untouched.
    button.addEventListener("click", () => {
        if (!isSessionActive(owner) || owner.level?.id !== levelId) return;
        const key = workspaceKey(owner, "starred");
        const stored = !owner.starStorageFailed && readLocalLibraryValue(key);
        const items = validShortcuts(stored) ? stored : owner.starred;
        const next = button.getAttribute("aria-pressed") === "true"
            // Remove stale references by ID even if the file is unavailable.
            ? items.filter(entry => entry.id !== item.id)
            // Keep at most one entry per Drive item.
            : [item, ...items.filter(entry => entry.id !== item.id)];
        owner.starred = next;
        owner.starStorageFailed = !cacheWorkspace(owner, "starred", next);
        for (const action of document.querySelectorAll("[data-star]")) {
            updateStar(action, { id: action.dataset.star, name: owner.shortcutNames.get(action.dataset.star) });
        }
        if (!shortcuts.hidden && shortcutList.contains(button) && starredButton.hasAttribute("aria-current")) {
            const nextRow = row.nextElementSibling ?? row.previousElementSibling;
            row.remove();
            shortcutEmpty.hidden = Boolean(shortcutList.children.length);
            (nextRow?.querySelector(".star") ?? shortcutTitle).focus();
        }
        if (owner.starStorageFailed) (shortcuts.hidden ? syncStatus : shortcutStatus).textContent = "Browser storage unavailable. Stars are temporary.";
    });
    row.append(button);
}

// Restore the file browser when leaving a shortcut page.
function leaveShortcuts() {
    if (shortcuts.hidden) return;
    shortcuts.hidden = true;
    searchRequest++;
    starredButton.removeAttribute("aria-current");
    recentButton.removeAttribute("aria-current");
    closeDocumentImportButton.setAttribute("aria-current", "page");
    documentBrowser.hidden = false;
}

// Resolve only the chosen item, refusing paths outside this workspace.
async function openShortcut(owner, item, button) {
    const level = owner.level;
    const request = ++searchRequest;
    shortcutStatus.textContent = "Checking Drive…";
    try {
        const path = await resolveSearchPath(owner, item, request, shortcutStatus);
        if (request !== searchRequest || !button.isConnected || shortcuts.hidden || !isSessionActive(owner) || owner.level !== level) return;
        if (!path || path.length < 3 || path[1].id !== level.id) {
            shortcutStatus.textContent = "Item unavailable in this workspace.";
            return;
        }
        const file = path.at(-1);
        owner.shortcutNames.set(file.id, file.name);
        button.textContent = file.name;
        shortcutStatus.textContent = "";
        if (item.folder) {
            leaveShortcuts();
            await listFolderContents(path);
            if (!shortcuts.hidden || !isSessionActive(owner) || documentBrowser.hidden) return;
            document.getElementById("back-button").focus();
        } else if (viewerKind(file) && file.capabilities?.canDownload !== false) {
            openDocument(file, button, level.id);
        } else {
            const actions = document.createElement("div");
            renderFileActions(actions, file, level.id);
            button.replaceWith(actions);
            (actions.querySelector("a") ?? shortcutTitle).focus();
        }
    } catch (error) {
        if (request === searchRequest && isSessionActive(owner)) shortcutStatus.textContent = error.message;
    }
}

// Render saved names without fetching every item's metadata.
function showShortcuts(source) {
    const owner = session;
    if (!isSessionActive(owner) || !owner.level || !owner.starred || owner.workspaceBusy) return;
    closePdf();
    leavePlanner();
    leaveShortcuts();
    navigationRequest++;
    navigationController?.abort();
    searchRequest++;
    importForm.hidden = documentBrowser.hidden = true;
    openDocumentImportButton.removeAttribute("aria-current");
    closeDocumentImportButton.removeAttribute("aria-current");
    source.setAttribute("aria-current", "page");
    const recent = source === recentButton;
    const items = recent ? owner.recent : owner.starred;
    clearRecent.hidden = !recent;
    clearRecent.disabled = !items.length;
    shortcutTitle.textContent = source.textContent;
    shortcutList.replaceChildren();
    shortcutStatus.textContent = "";
    shortcutEmpty.hidden = Boolean(items.length);
    shortcutEmpty.replaceChildren(source.querySelector("svg").cloneNode(true));
    const message = document.createElement("p");
    message.textContent = recent ? "No recent files yet" : "No starred items yet";
    shortcutEmpty.append(message);
    for (const saved of items) {
        const item = { ...saved, name: owner.shortcutNames.get(saved.id) ?? saved.name };
        const row = document.createElement("li");
        row.dataset.shortcutId = item.id;
        if (item.folder) row.className = "folder";
        const button = document.createElement("button");
        button.textContent = item.name;
        // Check the current name, permissions and parents on demand.
        button.addEventListener("click", () => openShortcut(owner, item, button));
        row.append(button);
        if (!recent) addStar(row, item, owner.level.id);
        shortcutList.append(row);
    }
    shortcuts.hidden = false;
    shortcutTitle.focus();
}

for (const source of [starredButton, recentButton]) {
    // Open the matching page from the workspace navigation.
    source.addEventListener("click", () => showShortcuts(source));
}


// Clear only the selected workspace's local reading history.
clearRecent.addEventListener("click", () => {
    const owner = session;
    if (!isSessionActive(owner) || !owner.level || !owner.recent?.length
        || shortcuts.hidden || !recentButton.hasAttribute("aria-current")) return;
    try {
        localStorage.removeItem(workspaceKey(owner, "recent"));
    } catch {
        shortcutStatus.textContent = "Could not clear recent files. Browser storage is unavailable.";
        return;
    }
    owner.recent = [];
    searchRequest++;
    shortcutList.replaceChildren();
    shortcutStatus.textContent = "";
    shortcutEmpty.hidden = false;
    clearRecent.disabled = true;
    shortcutTitle.focus();
});
