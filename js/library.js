const libraryManifestUrl = new URL("templates/structure.json", window.location.href);
const librarySetupStatus = document.getElementById("library-setup-status");
const librarySubjectStatus = document.getElementById("library-subject-status");
const importLevel = document.getElementById("import-level");
const refreshSubjects = document.getElementById("refresh-library-subjects");
const libraryIdPattern = /^[A-Za-z0-9_-]+$/;
let libraryManifestPromise;

// Load the manifest from the site's template directory.
async function loadLibraryManifest() {
    try {
        libraryManifestPromise ??= fetch(libraryManifestUrl).then(
            // Read only a successful static manifest response.
            response => {
                if (!response.ok) {
                    throw new Error("Could not load the SchoolSync library template.");
                }
                return response.json();
            }
        );
        const manifest = await libraryManifestPromise;
        if (manifest.version !== 2 || manifest.root !== "SchoolSync"
            || manifest.rootProperties?.schoolSyncLibrary !== libraryMarker.schoolSyncLibrary) {
            throw new Error("The SchoolSync library template has an unsupported format.");
        }
        return manifest;
    } catch (error) {
        libraryManifestPromise = null;
        throw error;
    }
}


// Check the exact enumerable keys expected in portable data.
function hasLibraryKeys(value, keys) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value)
        && Object.keys(value).length === keys.length && keys.every(
            // Require every field to belong to the record.
            key => Object.hasOwn(value, key)
        ));
}


// Check that a list contains each value once.
function hasDistinctLibraryValues(values) {
    return new Set(values).size === values.length;
}


// Accept only nonempty Drive folder names in locally stored catalogs.
function isCachedLibraryName(name) {
    return typeof name === "string" && Boolean(name.trim()) && !/[\x00-\x1f\x7f]/.test(name);
}


// Validate an account and root scoped cache without accepting content or credentials.
function validateLibraryCache(cache, naming) {
    // Recheck the manifest conventions before using local or imported names.
    const validName = name => naming ? isDiscoverableLibraryName(name, naming) : isCachedLibraryName(name);
    if (!hasLibraryKeys(cache, ["version", "accountId", "rootId", "selectedLevelId", "levels"])
        || cache.version !== 2 || !isLibraryId(cache.accountId) || !isLibraryId(cache.rootId)
        || !Array.isArray(cache.levels)) {
        return false;
    }
    for (const level of cache.levels) {
        if (!hasLibraryKeys(level, ["id", "name", "subjects"]) || !isLibraryId(level.id)
            || !validName(level.name)) {
            return false;
        }
        if (level.subjects === null) {
            continue;
        }
        if (!Array.isArray(level.subjects)) {
            return false;
        }
        for (const subject of level.subjects) {
            if (subject?.subSubjects === null && hasLibraryKeys(subject, ["id","name","subSubjects"])
                && isLibraryId(subject.id) && validName(subject.name)) continue;
            if (!hasLibraryKeys(subject, ["id", "name", "subSubjects"]) || !validName(subject.name)
                || !isLibraryId(subject.id) || !Array.isArray(subject.subSubjects) || !subject.subSubjects.every(
                // Require a stable identity for every selectable automatic folder.
                folder => hasLibraryKeys(folder, ["id", "name"]) && isLibraryId(folder.id) && validName(folder.name)
            ) || !hasDistinctLibraryValues(subject.subSubjects.map(({ id }) => id))
                || !hasDistinctLibraryValues(subject.subSubjects.map(({ name }) => name))) {
                return false;
            }
        }
        if (!hasDistinctLibraryValues(level.subjects.map(({ name }) => name))
            || !hasDistinctLibraryValues(level.subjects.map(({ id }) => id))) {
            return false;
        }
    }
    return hasDistinctLibraryValues(cache.levels.map(({ id }) => id))
        && (!cache.levels.length ? cache.selectedLevelId === null : cache.levels.some(
            // The selected level must be present in the cached level list.
            level => level.id === cache.selectedLevelId
        ));
}


// Recognize opaque Drive and account identifiers before using them.
function isLibraryId(id) {
    return typeof id === "string" && libraryIdPattern.test(id);
}


// Read cached data and ignore an unavailable local store.
function readLocalLibraryValue(key) {
    try {
        return JSON.parse(localStorage.getItem(key));
    } catch {
        return null;
    }
}


// Keep each local catalog separate by verified account and root.
function libraryCacheKey(accountId, rootId) {
    return `schoolsync.librarySubjects.${accountId}.${rootId}`;
}


// Save a catalog locally when browser storage is available.
function persistLibraryCache(cache) {
    if (cache.version !== 2 || !validateLibraryCache(cache)) {
        return;
    }
    try {
        localStorage.setItem(libraryCacheKey(cache.accountId, cache.rootId), JSON.stringify(cache));
    } catch {
        // Discovery remains usable for the current session.
    }
}


// Look up the authenticated Drive user's stable permission ID, without requesting an email address.
async function identifyLibraryAccount(requestSession) {
    if (requestSession.accountId) {
        return requestSession.accountId;
    }
    requestSession.accountLookup ??= readDrive(`${driveApi}/about?fields=user(permissionId),storageQuota(usage,limit)`,
        requestSession, "json", "Could not identify the Google Drive account").then(
        // Publish the verified identity once, even when several features await the lookup.
        info => {
            if (!isSessionActive(requestSession)) return null;
            const id = info?.user?.permissionId;
            requestSession.accountId = isLibraryId(id) ? id : null;
            showStorage(requestSession.accountId && info.storageQuota);
            syncAssistantAvailability();
            return requestSession.accountId;
        }
    ).finally(
        // Let existing workspace refreshes retry a failed lookup.
        () => { requestSession.accountLookup = null; }
    );
    return requestSession.accountLookup;
}


// Clear library-specific controls with the rest of the Drive session.
function resetLibraryControls() {
    document.getElementById("storage").hidden = true;
    librarySetupStatus.textContent = "";
    librarySubjectStatus.textContent = "";
    importLevel.replaceChildren();
    importLevel.disabled = true;
    refreshSubjects.disabled = true;
    renderLibrarySubjects(null);
    resetLibraryInitialization();
    resetDestinationSettings();
}


// Apply the manifest's naming conventions to discovered folders.
function isDiscoverableLibraryName(name, naming) {
    return isCachedLibraryName(name) && !name.startsWith(naming.reservedPrefix)
        && (!name.startsWith(naming.hiddenPrefix) || naming.hiddenExceptions.includes(name))
        && !naming.chapterPrefixes.some(
            // Chapters begin with the exact prefix specified by the manifest.
            prefix => name.startsWith(prefix)
        );
}


// List only immediate, visible child folders.
async function listLibraryFolders(parentId, requestSession, naming) {
    if (!isLibraryId(parentId)) {
        throw new Error("Drive returned an invalid folder identifier.");
    }
    const folders = await listDriveFiles(
        `'${parentId}' in parents and mimeType = '${folderMimeType}' and trashed = false`, "id,name",
        requestSession, undefined, librarySubjectStatus
    );
    if (!folders) {
        throw new Error("Could not discover SchoolSync folders. Use Refresh subjects to try again.");
    }
    return folders.filter(
        // Ignore internal folders and chapters without traversing them.
        folder => isLibraryId(folder.id) && isDiscoverableLibraryName(folder.name, naming)
    ).sort(
        // Use the same name ordering as the library browser.
        (first, second) => nameCollator.compare(first.name, second.name)
    ).map(({ id, name }) => ({ id, name }));
}


// Confirm that an uncached level selected from stored metadata is still in the verified root.
async function verifyCachedLibraryLevel(level, requestSession) {
    const actual = await readDrive(
        `${driveApi}/files/${level.id}?fields=id,name,mimeType,parents,trashed`,
        requestSession, "json", "Could not verify the selected school level", undefined, librarySubjectStatus
    );
    if (!actual || actual.id !== level.id || actual.name !== level.name || actual.trashed
        || actual.mimeType !== folderMimeType || actual.parents?.length !== 1
        || actual.parents[0] !== requestSession.rootFolderId) {
        throw new Error("The selected school level no longer matches this library. Use Refresh subjects.");
    }
}


// Collect one level's visible subjects without traversing their children.
async function discoverLevelSubjects(level, requestSession, naming) {
    const subjects = await listLibraryFolders(level.id, requestSession, naming);
    if (!hasDistinctLibraryValues(subjects.map(({ name }) => name))) {
        throw new Error("Duplicate subject folder names were found. Resolve them in Drive and refresh subjects.");
    }
    // Defer child reads until a subject is actually selected.
    return subjects.map(subject => ({ ...subject, subSubjects: null }));
}

// Share one direct child lookup between the form and the rule preview.
async function ensureSubjectChildren(subject, owner) {
    if (subject.subSubjects !== null) return;
    owner.childReads ??= new WeakMap();
    let pending = owner.childReads.get(subject);
    if (!pending) {
        const { naming } = await loadLibraryManifest();
        pending = owner.childReads.get(subject) ?? listLibraryFolders(subject.id, owner, naming);
        owner.childReads.set(subject, pending);
    }
    try {
        const children = await pending;
        // Ambiguous destination names must be fixed in Drive.
        if (!hasDistinctLibraryValues(children.map(child => child.name))) throw new Error("Duplicate destination names. Refresh subjects.");
        if (!isSessionActive(owner)) return;
        subject.subSubjects = children;
        if (owner.libraryCatalog?.accountId) persistLibraryCache(owner.libraryCatalog);
    } finally {
        owner.childReads.delete(subject);
    }
}

// Fill the import subject fields from the selected level's catalog.
function renderLibrarySubjects(subjects) {
    importSubjects.clear();
    importSubject.options.length = 1;
    importSubject.value = "";
    for (const subject of subjects ?? []) {
        importSubjects.set(subject.id, subject);
        importSubject.add(new Option(subject.name, subject.id));
    }
    updateImportSubSubjects();
}


// Load the selected catalog from verified local data or from Drive.
async function updateLibraryCatalog(requestSession, refresh = false, seed = null, listing = null, preferred = importLevel.value) {
    if (!isSessionActive(requestSession) || !requestSession.rootFolderId || requestSession.catalogLoading) {
        return;
    }
    requestSession.catalogLoading = true;
    const requestedLevel = preferred;
    if (refresh) {
        requestSession.libraryCatalog = null;
        importLevel.replaceChildren();
        levelLinks.replaceChildren();
        if (requestSession.accountId) {
            try {
                localStorage.removeItem(libraryCacheKey(requestSession.accountId, requestSession.rootFolderId));
            } catch {
                // In-memory discovery remains authoritative for this session.
            }
        }
    }
    importLevel.disabled = true;
    refreshSubjects.disabled = true;
    renderLibrarySubjects(null);
    librarySubjectStatus.textContent = "Loading subjects…";
    try {
        const { naming } = await loadLibraryManifest();
        const accountId = await identifyLibraryAccount(requestSession);
        if (!isSessionActive(requestSession)) {
            return;
        }
        const rootId = requestSession.rootFolderId;
        let cache = seed ?? requestSession.libraryCatalog;
        if (!cache && accountId && !refresh) {
            const local = readLocalLibraryValue(libraryCacheKey(accountId, rootId));
            if (validateLibraryCache(local, naming) && local.accountId === accountId && local.rootId === rootId) {
                cache = local;
            }
        }
        if (listing) await listing;
        if (!isSessionActive(requestSession)) return;
        // Reuse the live root listing and discard levels no longer in the library.
        const live = listing && requestSession.rootFolders?.filter(
            // Apply the same naming rules as automatic import discovery.
            item => isLibraryId(item.id) && !item.name.startsWith(".") && isDiscoverableLibraryName(item.name, naming)
        );
        const refreshLevels = !cache || refresh || (live && !seed);
        if (refreshLevels) {
            const folders = live || (await listLibraryFolders(rootId, requestSession, naming)).filter(
                // Resource folders may be destinations but cannot be school years.
                item => !item.name.startsWith(".")
            );
            if (refresh) requestSession.rootFolders = folders;
            cache = {
                version: 2, accountId, rootId,
                selectedLevelId: cache?.selectedLevelId ?? null,
                // Keep subject data only after discovery or a verified initialization.
                levels: folders.map(({ id, name }) => ({ id, name, subjects: null }))
            };
        }
        const level = cache.levels.find(
            // Reuse the requested or previously selected level when it still exists.
            item => item.id === (requestedLevel || cache.selectedLevelId)
        ) ?? cache.levels[0];
        requestSession.libraryCatalog = cache;
        if (level && level.subjects === null) {
            if (!refreshLevels) {
                await verifyCachedLibraryLevel(level, requestSession);
            }
            level.subjects = await discoverLevelSubjects(level, requestSession, naming);
        }
        if (!isSessionActive(requestSession)) {
            return;
        }
        cache.selectedLevelId = level?.id ?? null;
        requestSession.libraryCatalog = cache;
        renderLevelLinks();
        if (accountId) {
            persistLibraryCache(cache);
        }
        importLevel.replaceChildren();
        for (const item of cache.levels) {
            importLevel.add(new Option(item.name, item.id, item.id === cache.selectedLevelId));
        }
        importLevel.value = cache.selectedLevelId ?? "";
        renderLibrarySubjects(level?.subjects);
        librarySubjectStatus.textContent = !level ? "No school levels were found." : !level.subjects.length
            ? "No subjects were found in this level." : "";
    } catch (error) {
        if (isSessionActive(requestSession)) {
            librarySubjectStatus.textContent = error.message;
        }
    } finally {
        if (isSessionActive(requestSession)) {
            requestSession.catalogLoading = false;
            importLevel.disabled = !importLevel.options.length || Boolean(requestSession.importSelectionBusy);
            refreshSubjects.disabled = Boolean(requestSession.importSelectionBusy);
            renderLevelLinks();
        }
    }
}

// Discard stale options immediately, but retain the global destination rules.
async function selectImportLevel(owner, id, refresh = false) {
    if (!isSessionActive(owner) || owner.uploading || owner.catalogLoading || owner.importSelectionBusy) return;
    const catalog = owner.libraryCatalog;
    owner.importSelectionBusy = true;
    updateDefaultButtons(owner);
    // Invalidate only the new import level when changing the selection.
    const level = catalog?.levels.find(item => item.id === id);
    if (level && !refresh) level.subjects = null;
    await Promise.all([updateLibraryCatalog(owner, refresh, null, null, id),
        loadDestinationRules(owner).catch(
            // The rule loader reports failures in the form.
            () => {}
        )]);
    owner.importSelectionBusy = false;
    if (isSessionActive(owner)) {
        updateImportSubSubjects();
        updateDefaultButtons(owner);
    }
}

// Change the import destination without switching planner data.
importLevel.addEventListener("change", () => selectImportLevel(session, importLevel.value));
// Reload the live root and discard the current catalog.
refreshSubjects.addEventListener("click", () => selectImportLevel(session, importLevel.value, true));

// Format the account snapshot without treating a missing limit as zero.
function showStorage(quota) {
    const panel = document.getElementById("storage");
    const bar = panel.querySelector("progress");
    const label = panel.querySelector("span");
    panel.hidden = !quota || !/^\d+$/.test(quota.usage) || !Number.isFinite(Number(quota.usage));
    if (panel.hidden) return;
    // Use the same binary units for used and total storage.
    function size(bytes) {
        const unit = Math.min(5, Math.floor(Math.log(Math.max(1, bytes)) / Math.log(1024)));
        return Number((bytes / 1024 ** unit).toFixed(1)) + " " + ["B","KB","MB","GB","TB","PB"][unit];
    }
    const limit = Number(quota.limit);
    bar.hidden = !(limit > 0 && Number.isFinite(limit));
    label.textContent = size(quota.usage) + " used";
    if (!bar.hidden) {
        bar.value = Math.min(100, 100 * quota.usage / limit);
        label.textContent = size(quota.usage) + " of " + size(limit) + " used";
    } else if (quota.limit === undefined) label.textContent += " · Unlimited";
}
