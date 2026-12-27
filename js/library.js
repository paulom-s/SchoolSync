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
        if (manifest.version !== 1 || manifest.root !== "SchoolSync") {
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
    const lookup = requestSession.accountLookup ??= readDrive(`${driveApi}/about?fields=user(permissionId)`,
        requestSession, "json", "Could not identify the Google Drive account");
    const info = await lookup;
    if (requestSession.accountLookup === lookup) requestSession.accountLookup = null;
    const id = info?.user?.permissionId;
    if (isSessionActive(requestSession) && isLibraryId(id)) {
        requestSession.accountId = id;
        return id;
    }
    return null;
}


// Clear library-specific controls with the rest of the Drive session.
function resetLibraryControls() {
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


// Collect one level's subjects and their immediate non-chapter children.
async function discoverLevelSubjects(level, requestSession, naming) {
    const subjects = await listLibraryFolders(level.id, requestSession, naming);
    if (!hasDistinctLibraryValues(subjects.map(({ name }) => name))) {
        throw new Error("Duplicate subject folder names were found. Resolve them in Drive and refresh subjects.");
    }
    const catalog = [];
    for (const subject of subjects) {
        const children = await listLibraryFolders(subject.id, requestSession, naming);
        if (!hasDistinctLibraryValues(children.map(({ name }) => name))) {
            throw new Error("Duplicate sub-subject folder names were found. Resolve them in Drive and refresh subjects.");
        }
        catalog.push({ ...subject, subSubjects: children });
    }
    return catalog;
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
async function updateLibraryCatalog(requestSession, refresh = false, seed = null) {
    if (!isSessionActive(requestSession) || !requestSession.rootFolderId || requestSession.catalogLoading) {
        return;
    }
    requestSession.catalogLoading = true;
    const requestedLevel = importLevel.value;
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
        const refreshLevels = !cache || refresh;
        if (refreshLevels) {
            const folders = await listLibraryFolders(rootId, requestSession, naming);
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
            importLevel.disabled = !importLevel.options.length;
            refreshSubjects.disabled = false;
        }
    }
}

// Discover another level only when it has no cached subjects.
importLevel.addEventListener("change", () => updateLibraryCatalog(session));

// Reload the levels and selected subjects from Drive.
refreshSubjects.addEventListener("click", () => updateLibraryCatalog(session, true));
