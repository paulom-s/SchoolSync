const driveFileScope = "https://www.googleapis.com/auth/drive.file";
const importForm = document.getElementById("photo-import");
const documentBrowser = document.getElementById("document-browser");
const openDocumentImportButton = document.getElementById("open-document-import");
const closeDocumentImportButton = document.getElementById("close-document-import");
const importFields = document.getElementById("photo-import-fields");
const importSubject = document.getElementById("import-subject");
const submitImportButton = document.getElementById("submit-document-import");
const importSubjectDetail = document.getElementById("import-subject-detail");
const importSubSubject = document.getElementById("import-sub-subject");
const importSubjects = new Map([
    [".Ressources", []],
    ["SP - Maths", []],
    ["SP - NSI", []],
    ["SP - Physique-Chimie", ["Physique", "Chimie"]],
    ["LVA - Anglais", []],
    ["LVB - Espagnol", []],
    ["HGE", ["Histoire", "Géographie", "EMC"]],
    ["Option DNL Physique", []],
    ["Enseignement scientifique", ["ES - SVT", "ES - Physique-Chimie"]],
    ["EPS", []],
    ["Français", []]
]);
for (const subject of importSubjects.keys()) {
    importSubject.add(new Option(subject, subject));
}


// Reset the dependent selection and require it only for subjects with children.
function updateImportSubSubjects() {
    const choices = importSubjects.get(importSubject.value) ?? [];
    importSubSubject.options.length = 1;
    importSubSubject.value = "";
    importSubjectDetail.hidden = !choices.length;
    importSubSubject.disabled = !choices.length;
    importSubSubject.required = Boolean(choices.length);
    for (const choice of choices) {
        importSubSubject.add(new Option(choice, choice));
    }
}

importSubject.addEventListener("change", updateImportSubSubjects);

const importStatus = document.getElementById("photo-import-status");
const driveApi = "https://www.googleapis.com/drive/v3";
const driveUploadApi = "https://www.googleapis.com/upload/drive/v3";
const importFileFields = "id,name,parents,mimeType,appProperties,sha256Checksum";
const importDocuments = document.getElementById("import-documents");
const importFileOptions = document.getElementById("import-file-options");
const authorizePreservedButton = document.getElementById("authorize-preserved-files");


// Show one independent preservation checkbox for every selected file.
function updateImportFileOptions() {
    importFileOptions.replaceChildren();
    const files = importDocuments.files;
    importFileOptions.hidden = !files.length;
    for (const [index, file] of Array.from(files).entries()) {
        const item = document.createElement("li");
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.name = "keepOriginal";
        checkbox.value = String(index);
        label.append(checkbox, ` Keep original file — ${file.name}`);
        const bothLabel = document.createElement("label");
        const both = document.createElement("input");
        both.type = "checkbox";
        both.name = "alsoRegular";
        both.value = String(index);
        bothLabel.hidden = true;
        bothLabel.append(both, " Also import as regular");
        // Clear the extra copy when the file is switched back to regular-only.
        checkbox.addEventListener("change", () => {
            bothLabel.hidden = !checkbox.checked;
            if (!checkbox.checked) {
                both.checked = false;
            }
        });
        item.append(label, bothLabel);
        importFileOptions.appendChild(item);
    }
}

importDocuments.addEventListener("change", updateImportFileOptions);


const maxImportFileSize = 200_000_000;
const maxImportBatchSize = 500_000_000;
const authorizeImportButton = document.getElementById("authorize-import-folder");
const pickerConfig = {
    apiKey: "AIzaSyA6QDi4cy0OAqVta7VTnvBvB3DjZx9JBac",
    projectNumber: "45484178905"
};
let importPicker = null;
let pickerLoader;
const refreshImportAccessButton = document.getElementById("refresh-import-access");


// Keep authorization and retry controls in step with the active import operation.
function setImportAccessControlsDisabled(disabled) {
    authorizeImportButton.disabled = disabled;
    authorizePreservedButton.disabled = disabled;
    refreshImportAccessButton.disabled = disabled;
}


// Clear selected files and form state on sign-out.
function resetPhotoImport() {
    importPicker?.dispose();
    importPicker = null;
    authorizeImportButton.hidden = true;
    authorizePreservedButton.hidden = true;
    setImportAccessControlsDisabled(false);
    refreshImportAccessButton.hidden = true;
    importForm.reset();
    updateImportFileOptions();
    updateImportSubSubjects();
    submitImportButton.disabled = true;
    importForm.hidden = true;
    documentBrowser.hidden = false;
    openDocumentImportButton.hidden = true;
    importFields.disabled = false;
    importStatus.textContent = "";
}


// Read all matching files or stop when Drive fails to list them.
async function findImportFiles(query, fields, requestSession) {
    const files = await listDriveFiles(`${query} and trashed = false`, fields, requestSession);
    if (!files) {
        throw new Error("Could not check the import queue. Try again.");
    }
    return files;
}


// Resolve the exact folder under the current account's SchoolSync root.
async function findImportFolder(requestSession, parentOnly = false) {
    if (!requestSession.canUpload) {
        throw new Error("Document upload permission was not granted. Sign in again and allow file access.");
    }

    let parentId = requestSession.rootFolderId;
    let folder;
    for (const name of parentOnly ? ["__imports"] : ["__imports", "pending"]) {
        const folders = await findImportFiles(
            `'${parentId}' in parents and name = '${name}' and mimeType = '${folderMimeType}'`,
            "id,isAppAuthorized,capabilities(canAddChildren)", requestSession
        );
        if (folders.length !== 1) {
            throw new Error("Expected one SchoolSync/__imports/pending folder in Google Drive.");
        }
        folder = { ...folders[0], parentId };
        parentId = folder.id;
    }
    return folder;
}


// Show the action for the specific missing grant and enforce Drive write capabilities.
function updateImportAuthorization(target) {
    const canWrite = target.capabilities?.canAddChildren;
    session.importAuthorized = Boolean(canWrite && target.isAppAuthorized);
    submitImportButton.disabled = !session.importAuthorized;
    authorizeImportButton.hidden = Boolean(target.isAppAuthorized);
    if (!target.isAppAuthorized) {
        return false;
    }
    if (!canWrite) {
        refreshImportAccessButton.hidden = false;
        throw new Error("Ask the Drive owner for write access to this location, then select Recheck Drive access.");
    }
    return true;
}


// Resolve and verify the import folder in the background once per active session.
async function prepareImportDestination(requestSession) {
    if (!isSessionActive(requestSession) || requestSession.importDestinationLoading || requestSession.importDestination) {
        return;
    }
    requestSession.importDestinationLoading = true;
    importStatus.textContent = "Checking Drive upload access…";
    try {
        const folder = await findImportFolder(requestSession);
        if (!isSessionActive(requestSession)) {
            return;
        }
        requestSession.importDestination = { id: folder.id, parentId: folder.parentId };
        importStatus.textContent = updateImportAuthorization(folder)
            ? "" : "Authorize the import folder to upload documents.";
    } catch (error) {
        if (isSessionActive(requestSession)) {
            requestSession.importDestination = null;
            refreshImportAccessButton.hidden = false;
            importStatus.textContent = error.message;
        }
    } finally {
        if (isSessionActive(requestSession)) {
            requestSession.importDestinationLoading = false;
        }
    }
}


// Open the configured form immediately and retry a failed background lookup if needed.
openDocumentImportButton.addEventListener("click", () => {
    const requestSession = session;
    if (!isSessionActive(requestSession) || !requestSession.rootFolderId) {
        return;
    }
    documentBrowser.hidden = true;
    importForm.hidden = false;
    closeDocumentImportButton.focus();
    prepareImportDestination(requestSession);
});


// Return to the same folder without resetting a selection or an active import.
closeDocumentImportButton.addEventListener("click", () => {
    importForm.hidden = true;
    documentBrowser.hidden = false;
    openDocumentImportButton.focus();
});


// Revalidate the cached folder and its parent directly before granting or using access.
async function checkCachedImportFolder(requestSession) {
    const destination = requestSession.importDestination;
    if (!destination) {
        throw new Error("The import folder has not been resolved yet.");
    }
    const [folder, parent] = await Promise.all([
        requestImportDrive(
            `${driveApi}/files/${encodeURIComponent(destination.id)}?fields=id,name,mimeType,parents,trashed,isAppAuthorized,capabilities(canAddChildren)`,
            requestSession
        ),
        requestImportDrive(
            `${driveApi}/files/${encodeURIComponent(destination.parentId)}?fields=name,mimeType,parents,trashed`,
            requestSession
        )
    ]);
    if (folder.trashed || parent.trashed || folder.name !== "pending" || parent.name !== "__imports"
        || folder.mimeType !== folderMimeType || parent.mimeType !== folderMimeType
        || !folder.parents?.includes(destination.parentId) || !parent.parents?.includes(requestSession.rootFolderId)) {
        throw new Error("The import folder moved or changed. Reopen the import page to resolve it again.");
    }
    return folder;
}


// Require current write access and discard an invalid destination so it can be resolved again.
async function findImportDestination(requestSession) {
    let folder;
    try {
        folder = await checkCachedImportFolder(requestSession);
    } catch (error) {
        if (isSessionActive(requestSession)) {
            requestSession.importDestination = null;
            requestSession.importAuthorized = false;
            submitImportButton.disabled = true;
            refreshImportAccessButton.hidden = false;
        }
        throw error;
    }
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    if (!updateImportAuthorization(folder)) {
        throw new Error("Authorize SchoolSync/__imports/pending before uploading.");
    }
    return folder.id;
}


// Load the Google Picker library on demand and allow retrying a failed load.
function loadImportPicker() {
    if (!pickerLoader) {
        pickerLoader = new Promise((resolve, reject) => {
            const script = document.createElement("script");
            // Remove a failed loader so another click can retry.
            const fail = () => {
                script.remove();
                reject(new Error("Could not load Google Picker. Try again."));
            };
            script.src = "https://apis.google.com/js/api.js";
            script.onerror = fail;
            // Load the Picker module after Google's API loader becomes available.
            script.onload = () => {
                gapi.load("picker", { callback: resolve, onerror: fail, timeout: 10000, ontimeout: fail });
            };
            document.head.appendChild(script);
        // Keep only successful module loads cached.
        }).catch(error => {
            pickerLoader = null;
            throw error;
        });
    }
    return pickerLoader;
}


// Resolve the exact folder or registry for the requested Picker action.
async function findAuthorizationTarget(requestSession, preserved) {
    if (preserved) {
        const { folder, file } = await findPreservedRegistry(requestSession);
        return file ?? folder;
    }
    return checkCachedImportFolder(requestSession);
}


// Check the specific grant without changing regular upload availability.
function updateAuthorizationTarget(target, preserved) {
    if (!preserved) {
        return updateImportAuthorization(target);
    }
    authorizePreservedButton.hidden = Boolean(target.isAppAuthorized);
    if (!target.isAppAuthorized) {
        return false;
    }
    if (!(target.mimeType === "application/json" ? target.capabilities?.canEdit : target.capabilities?.canAddChildren)) {
        throw new Error("Ask the Drive owner for write access to the preserved files registry or its folder, then retry.");
    }
    return true;
}


// Validate the selected ID and verify the grant using Drive.
async function confirmImportFolder(requestSession, expectedId, selectedId, preserved = false) {
    if (selectedId !== expectedId) {
        throw new Error("Select the exact import location shown in Google Picker.");
    }
    const target = await findAuthorizationTarget(requestSession, preserved);
    if (!isSessionActive(requestSession)) {
        return;
    }
    if (target.id !== expectedId) {
        throw new Error("The import location changed. Try authorizing it again.");
    }
    if (!updateAuthorizationTarget(target, preserved)) {
        throw new Error("Drive has not confirmed access yet. Try again in a moment.");
    }
    await refreshImportAuthorization(requestSession, preserved);
}


// Open Picker with the existing access token and restrict the view to the resolved folder.
async function openImportAuthorization(preserved) {
    const requestSession = session;
    if (!isSessionActive(requestSession) || authorizeImportButton.disabled) {
        return;
    }
    setImportAccessControlsDisabled(true);
    importFields.disabled = true;

    try {
        const folder = await findAuthorizationTarget(requestSession, preserved);
        if (!isSessionActive(requestSession)) {
            return;
        }
        if (updateAuthorizationTarget(folder, preserved)) {
            await refreshImportAuthorization(requestSession, preserved);
            return;
        }
        if (!pickerConfig.apiKey || !pickerConfig.projectNumber) {
            throw new Error("Google Picker requires the browser API key and Google Cloud project number.");
        }
        importStatus.textContent = "Opening Google Picker…";
        await loadImportPicker();
        if (!isSessionActive(requestSession)) {
            return;
        }
        const picker = google.picker;
        const isFolder = folder.mimeType !== "application/json";
        const view = new picker.DocsView(isFolder ? picker.ViewId.FOLDERS : picker.ViewId.DOCS)
            .setIncludeFolders(isFolder)
            .setSelectFolderEnabled(isFolder)
            .setMimeTypes(isFolder ? folderMimeType : "application/json")
            .setFileIds(folder.id);
        const pickerDialog = new picker.PickerBuilder()
            .addView(view)
            .setOAuthToken(requestSession.token)
            .setDeveloperKey(pickerConfig.apiKey)
            .setAppId(pickerConfig.projectNumber)
            .setOrigin(location.origin)
            // Handle selection and cancellation for the session that opened Picker.
            .setCallback(async result => {
                if (!isSessionActive(requestSession) || importPicker !== pickerDialog) {
                    return;
                }
                const action = result[picker.Response.ACTION];
                if (action !== picker.Action.PICKED && action !== picker.Action.CANCEL && action !== "error") {
                    return;
                }
                importPicker.dispose();
                importPicker = null;
                try {
                    if (action === picker.Action.PICKED) {
                        const documents = result[picker.Response.DOCUMENTS];
                        const id = documents?.length === 1 ? documents[0][picker.Document.ID] : null;
                        await confirmImportFolder(requestSession, folder.id, id, preserved);
                    } else {
                        importStatus.textContent = action === picker.Action.CANCEL
                            ? "Import authorization canceled."
                            : "Google Picker could not authorize the import location. Try again.";
                    }
                } catch (error) {
                    if (isSessionActive(requestSession)) {
                        refreshImportAccessButton.hidden = false;
                        importStatus.textContent = error.message;
                    }
                } finally {
                    if (isSessionActive(requestSession)) {
                        setImportAccessControlsDisabled(false);
                        importFields.disabled = false;
                    }
                }
            })
            .build();
        importPicker = pickerDialog;
        importStatus.textContent = "Select the import location in Google Picker.";
        pickerDialog.setVisible(true);
    } catch (error) {
        if (isSessionActive(requestSession)) {
            importPicker?.dispose();
            importPicker = null;
            refreshImportAccessButton.hidden = false;
            importStatus.textContent = error.message;
        }
    } finally {
        if (isSessionActive(requestSession) && !importPicker) {
            setImportAccessControlsDisabled(false);
            importFields.disabled = false;
        }
    }
}

// Open Picker for the pending folder.
authorizeImportButton.addEventListener("click", () => openImportAuthorization(false));

// Open Picker for the preserved registry or its parent before creation.
authorizePreservedButton.addEventListener("click", () => openImportAuthorization(true));


// Refresh upload access without submitting the user's files.
async function refreshImportAuthorization(requestSession, preserved = false) {
    if (preserved) {
        await openPreservedRegistry(requestSession);
    } else {
        await findImportDestination(requestSession);
    }
    if (isSessionActive(requestSession)) {
        refreshImportAccessButton.hidden = true;
        importStatus.textContent = preserved
            ? "Preserved files authorized. Retry the upload."
            : "Import folder authorized. You can upload documents.";
    }
}


// Retry Drive checks without forcing the user to close or reset the form.
refreshImportAccessButton.addEventListener("click", async () => {
    const requestSession = session;
    if (!isSessionActive(requestSession) || refreshImportAccessButton.disabled) {
        return;
    }
    setImportAccessControlsDisabled(true);
    importFields.disabled = true;
    try {
        if (!requestSession.importDestination) {
            await prepareImportDestination(requestSession);
        }
        if (isSessionActive(requestSession) && requestSession.importDestination) {
            await refreshImportAuthorization(requestSession);
        }
    } catch (error) {
        if (isSessionActive(requestSession)) {
            refreshImportAccessButton.hidden = false;
            importStatus.textContent = error.message;
        }
    } finally {
        if (isSessionActive(requestSession)) {
            setImportAccessControlsDisabled(false);
            importFields.disabled = false;
        }
    }
});


// Compute a stable content fingerprint without changing the original bytes.
async function hashImportBytes(bytes) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}


// Send an authenticated import request and retain HTTP errors for safe retries.
async function requestImportDrive(url, requestSession, options = {}, expectedStatus) {
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    const response = await fetch(url, {
        ...options,
        headers: { ...options.headers, Authorization: `Bearer ${requestSession.token}` },
        signal: requestSession.controller.signal
    });
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    if (response.status === 401) {
        disconnect("Google Drive access ended. Sign in with Google again.");
        throw new Error("Sign in again to continue the import.");
    }
    if (response.status === expectedStatus) {
        return null;
    }
    if (response.status === 403 || response.status === 404) {
        throw new Error(`Drive could not access the import destination (HTTP ${response.status}). Check the folder authorization and try again.`);
    }
    if (!response.ok) {
        throw new Error(`Drive rejected an import request (HTTP ${response.status}). Try again with the same files.`);
    }
    const data = await response.json();
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    return data;
}


// Create a file using the same reserved ID when retrying an uncertain upload.
async function createImportFile(parentId, key, metadata, media, requestSession) {
    const reservation = `${parentId}/${key}`;
    let id = requestSession.reservedImportIds.get(reservation);
    if (!id) {
        const generated = await requestImportDrive(`${driveApi}/files/generateIds?count=1`, requestSession);
        [id] = generated.ids;
        requestSession.reservedImportIds.set(reservation, id);
    }

    const record = { ...metadata, id, parents: [parentId] };
    let url = `${driveApi}/files?fields=${importFileFields}`;
    let contentType = "application/json";
    let body = JSON.stringify(record);
    if (media) {
        const boundary = crypto.randomUUID();
        url = `${driveUploadApi}/files?uploadType=multipart&fields=${importFileFields}`;
        contentType = `multipart/related; boundary=${boundary}`;
        body = new Blob([
            `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${body}\r\n`,
            `--${boundary}\r\nContent-Type: ${metadata.mimeType}\r\n\r\n`,
            media,
            `\r\n--${boundary}--\r\n`
        ]);
    }

    const created = await requestImportDrive(url, requestSession, {
        method: "POST",
        headers: { "Content-Type": contentType },
        body
    }, 409);

    if (created) {
        return created;
    }

    const existing = await requestImportDrive(
        `${driveApi}/files/${id}?fields=${importFileFields},trashed`, requestSession
    );
    if (existing.trashed || !existing.parents?.includes(parentId)
        || Object.entries(metadata.appProperties).some(
            // Confirm that the reserved file belongs to this import.
            ([name, value]) => existing.appProperties?.[name] !== value
        )) {
        throw new Error("A reserved import file has changed in Drive. Check the queue before retrying.");
    }
    return { ...existing, recovered: true };
}


const sha256Pattern = /^[a-f0-9]{64}$/i;


const duplicateFileFields = "id,name,mimeType,size,sha256Checksum,appProperties,capabilities(canDownload)";


// Ignore internal entries, shortcuts and Drive-native documents without original bytes.
function isImportComparisonFile(file) {
    return !file.name.startsWith("__") && !file.name.startsWith(".")
        && !file.appProperties?.importRole && !file.mimeType.startsWith("application/vnd.google-apps.");
}


// Compare current Drive bytes, downloading only when a checksum is missing and sizes can match.
async function findMatchingFileHash(file, candidates, sizes, requestSession) {
    const checksum = file.sha256Checksum?.toLowerCase();
    if (checksum && sha256Pattern.test(checksum)) {
        return candidates.has(checksum) ? checksum : null;
    }
    if (!candidates.size || (file.size != null && !sizes.has(Number(file.size)))) {
        return null;
    }
    if (!file.capabilities?.canDownload) {
        throw new Error(`Drive could not verify ${file.name}. Allow downloads or contact the file owner before retrying.`);
    }
    const bytes = await readDrive(
        `${driveApi}/files/${encodeURIComponent(file.id)}?alt=media`,
        requestSession, "arrayBuffer", "Could not read a file for duplicate checking"
    );
    if (!bytes) {
        throw new Error(`Could not verify ${file.name} for duplicates. Check Drive access and try again.`);
    }
    if (!sizes.has(bytes.byteLength)) {
        return null;
    }
    const hash = await hashImportBytes(bytes);
    return candidates.has(hash) ? hash : null;
}


// Locate the registry in the existing internal folder, without creating it prematurely.
async function findPreservedRegistry(requestSession) {
    const folder = await findImportFolder(requestSession, true);
    const files = await findImportFiles(
        `'${folder.id}' in parents and name = 'preserved_files.json'`,
        "id,mimeType,isAppAuthorized,capabilities(canEdit)", requestSession
    );
    if (files.length > 1 || (files.length && files[0].mimeType !== "application/json")) {
        throw new Error("Check that SchoolSync/__imports contains at most one preserved_files.json registry.");
    }
    return { folder, file: files[0] };
}


// Require write access and read the registry only for preserved imports or their Picker action.
async function openPreservedRegistry(requestSession) {
    const { folder, file } = await findPreservedRegistry(requestSession);
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    if (!updateAuthorizationTarget(file ?? folder, true)) {
        throw new Error("Select Authorize preserved files, then choose the indicated item in Google Picker.");
    }
    const registry = { folder, file, hashes: new Set() };
    if (file) {
        await readPreservedHashes(registry, requestSession);
    }
    return registry;
}


// Validate all stored hashes before using or rewriting the registry.
async function readPreservedHashes(registry, requestSession) {
    const data = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(registry.file.id)}?alt=media`, requestSession
    );
    if (!Array.isArray(data?.sha256) || data.sha256.some(
        // A malformed registry cannot be used to approve or reject files.
        hash => typeof hash !== "string" || !sha256Pattern.test(hash)
    )) {
        throw new Error("The preserved files registry is malformed. Correct or restore preserved_files.json.");
    }
    for (const hash of data.sha256) {
        registry.hashes.add(hash.toLowerCase());
    }
}


// Record a confirmed preserved upload before continuing the batch.
async function recordPreservedFile(registry, hash, requestSession) {
    if (registry.hashes.has(hash)) {
        return;
    }
    registry.hashes.add(hash);
    if (!registry.file) {
        registry.file = await createImportFile(registry.folder.id, "preserved-files", {
            name: "preserved_files.json", mimeType: "application/json", appProperties: { importRole: "preservedFiles" }
        }, new Blob([JSON.stringify({ sha256: [...registry.hashes].sort() })]), requestSession);
        if (!registry.file.recovered) {
            return;
        }
    }

    await readPreservedHashes(registry, requestSession);
    await requestImportDrive(
        `${driveUploadApi}/files/${encodeURIComponent(registry.file.id)}?uploadType=media`, requestSession,
        {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sha256: [...registry.hashes].sort() })
        }
    );
}


// Use separate keys so identical bytes can appear once in each category.
function importFileKey(hash, keepOriginal) {
    return keepOriginal ? `preserved:${hash}` : hash;
}


const importMetadataKeys = ["subject", "subSubject", "chapter", "documentType", "documentDate", "comments"];


// Normalize only form metadata, retaining case and internal spacing.
function normalizeImportMetadata(entries) {
    const details = {};
    for (const key of importMetadataKeys) {
        const value = entries[key]?.replace(/\r\n?/g, "\n").trim().normalize("NFC");
        if (value) {
            details[key] = value;
        }
    }
    return details;
}


// Keep the full subject path for folder naming and older batch fingerprints.
function importSubjectPath(details) {
    return details.subSubject ? `${details.subject} / ${details.subSubject}` : details.subject;
}


// Allocate the next folder name for this local date and subject path.
function nextImportFolderName(batches, subject, date = new Date()) {
    const year = String(date.getFullYear()).padStart(4, "0");
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const safeSubject = subject.replace(/[\x00-\x1f\x7f/\\]/g, "-").replace(/\s*-\s*/g, "-");
    const prefix = `${year}-${month}-${day}_${safeSubject}_`;
    let last = 0;
    for (const { name } of batches) {
        if (name.startsWith(prefix)) {
            const suffix = name.slice(prefix.length);
            if (/^\d{2,}$/.test(suffix)) {
                last = Math.max(last, Number(suffix));
            }
        }
    }
    return `${prefix}${String(last + 1).padStart(2, "0")}`;
}


// Read the saved list of expected files before resuming an interrupted import.
async function readUploadPlan(file, requestSession) {
    const plan = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(file.id)}?alt=media`, requestSession
    );
    const keys = plan?.fileKeys ?? plan?.sha256;
    if (!Array.isArray(keys) || !keys.length
        || keys.some(key => typeof key !== "string" || !sha256Pattern.test(key.replace(/^preserved:/, "")))
        || new Set(keys).size !== keys.length) {
        throw new Error("The interrupted import has an invalid upload plan. Check its Drive folder.");
    }
    return keys;
}


// Verify the saved ticket against the plan and the confirmed originals before trashing the plan.
async function retireUploadPlan(batch, plan, ticket, originals, requestSession) {
    const expected = new Set(await readUploadPlan(plan, requestSession));
    const saved = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(ticket.id)}?alt=media`, requestSession
    );
    if (saved?.importId !== batch.id || !Array.isArray(saved.files) || saved.files.length !== expected.size) {
        throw new Error("The saved import metadata could not be verified. The upload plan was kept.");
    }
    const originalsById = new Map(originals.map(
        // Use the confirmed file metadata to verify preserved entries without exposing their hashes in the ticket.
        original => [original.id, original]
    ));
    for (const entry of saved.files) {
        const original = originalsById.get(entry?.fileId);
        const hash = original?.sha256Checksum?.toLowerCase()
            ?? original?.appProperties?.fileHash ?? original?.appProperties?.photoHash;
        const keepOriginal = original?.appProperties?.keepOriginal === "true";
        if (!hash || (entry.keepOriginal === true) !== keepOriginal
            || (keepOriginal ? entry.contentHash !== undefined : entry.contentHash !== hash)
            || !expected.delete(importFileKey(hash, keepOriginal))) {
            throw new Error("The saved import metadata could not be verified. The upload plan was kept.");
        }
    }

    const retired = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(plan.id)}?fields=id,trashed`, requestSession,
        { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) }
    );
    if (retired?.id !== plan.id || retired.trashed !== true) {
        throw new Error("The import metadata was verified, but Drive did not confirm plan cleanup. Retry with the same files.");
    }
}


// Locate an unfinished batch and inventory file hashes across the pending queue.
async function inspectImportQueue(destination, documents, contentHash, batchFingerprint, requestSession, previousFingerprint = null) {
    const batches = await findImportFiles(
        `'${destination}' in parents and mimeType = '${folderMimeType}'`,
        "id,name,appProperties", requestSession
    );
    const regular = documents.filter(document => !document.keepOriginal);
    const regularHashes = new Set(regular.map(({ hash }) => hash));
    const regularSizes = new Set(regular.map(({ file }) => file.size));
    const allHashes = new Set(documents.map(({ hash }) => hash));
    const allSizes = new Set(documents.map(({ file }) => file.size));
    const pendingRegular = new Set();
    let resume;
    let resumeFiles = new Map();
    let resumePlan;
    let resumePlanFile;

    for (const batch of batches) {
        const importHash = batch.appProperties?.importHash;
        const eligibleForResume = importHash === batchFingerprint
            || (contentHash && importHash === contentHash) || (previousFingerprint && importHash === previousFingerprint);
        if (!eligibleForResume && !regularHashes.size) {
            continue;
        }
        const files = await findImportFiles(`'${batch.id}' in parents`, duplicateFileFields, requestSession);
        const ticket = files.find(file => file.name === "metadata.json" && file.appProperties?.importRole === "ticket");
        const plan = files.find(file => file.name === "upload-plan.json" && file.appProperties?.importRole === "uploadPlan");
        if (eligibleForResume && ticket && plan) {
            await retireUploadPlan(batch, plan, ticket, files, requestSession);
        }
        const matching = !ticket && eligibleForResume;
        if (matching && resume) {
            throw new Error("More than one unfinished batch matches these files. Check the import queue before retrying.");
        }
        const expected = plan && matching ? await readUploadPlan(plan, requestSession) : null;
        const found = new Map();
        for (const file of files) {
            if (!isImportComparisonFile(file)) {
                continue;
            }
            const keepOriginal = file.appProperties?.keepOriginal === "true";
            if (!matching && keepOriginal) {
                continue;
            }
            const hash = await findMatchingFileHash(file, matching ? allHashes : regularHashes,
                matching ? allSizes : regularSizes, requestSession);
            if (hash) {
                found.set(importFileKey(hash, keepOriginal), file);
            }
        }
        if (matching) {
            resume = batch;
            resumeFiles = found;
            resumePlan = expected;
            resumePlanFile = plan;
        } else {
            for (const hash of found.keys()) {
                pendingRegular.add(hash);
            }
        }
    }
    return { batches, resume, resumeFiles, resumePlan, resumePlanFile, pendingRegular };
}


// Skip queued files and publish one ticket for the files owned by this batch.
async function uploadDocumentImport(destination, documents, selectedCount, details, contentHash, batchFingerprint, requestSession, previousFingerprint = null) {
    const { batches, resume, resumeFiles, resumePlan, resumePlanFile, pendingRegular } = await inspectImportQueue(
        destination, documents, contentHash, batchFingerprint, requestSession, previousFingerprint
    );
    const registry = documents.some(document => document.keepOriginal)
        ? await openPreservedRegistry(requestSession) : null;
    const expected = resumePlan && new Set(resumePlan);
    const remaining = documents.filter(
        // A previous upload in this batch can be finalized even if its hash is already registered.
        ({ hash, keepOriginal }) => {
            const key = importFileKey(hash, keepOriginal);
            return (!expected || expected.has(key)) && (resumeFiles.has(key)
                || (keepOriginal ? !registry.hashes.has(hash) : !pendingRegular.has(hash)));
        }
    );
    if (expected && remaining.length !== expected.size) {
        throw new Error("The interrupted batch has missing files or duplicates elsewhere in Drive. Check the original selection and pending folder before retrying.");
    }
    const skipped = selectedCount - remaining.length;
    const summary = `Imported: ${remaining.length}. Duplicates skipped: ${skipped}.`;
    if (!remaining.length) {
        return summary;
    }

    const bundle = resume ?? await createImportFile(destination, batchFingerprint, {
        name: nextImportFolderName(batches, importSubjectPath(details)),
        mimeType: folderMimeType,
        appProperties: { importHash: batchFingerprint }
    }, null, requestSession);

    let plan = resumePlanFile;
    if (!plan) {
        plan = await createImportFile(bundle.id, "upload-plan", {
            name: "upload-plan.json", mimeType: "application/json", appProperties: { importRole: "uploadPlan" }
        }, new Blob([JSON.stringify({
            // Keep the intended set separate from the final processing ticket.
            fileKeys: remaining.map(({ hash, keepOriginal }) => importFileKey(hash, keepOriginal)).sort()
        })]), requestSession);
        if (plan.recovered) {
            const saved = await readUploadPlan(plan, requestSession);
            if (saved.length !== remaining.length || !remaining.every(({ hash, keepOriginal }) => saved.includes(importFileKey(hash, keepOriginal)))) {
                throw new Error("The interrupted import has a different expected file set. Try again with the original selection.");
            }
        }
    }

    const originals = [];
    const confirmedFiles = [];
    for (const { file, hash, mimeType, keepOriginal } of remaining) {
        if (!isSessionActive(requestSession)) {
            throw new Error("Sign in again to continue the import.");
        }
        importStatus.textContent = `Uploading files… ${originals.length} of ${remaining.length} complete.`;
        const key = importFileKey(hash, keepOriginal);
        const original = resumeFiles.get(key)
            ?? await createImportFile(bundle.id, key, {
                name: file.name,
                mimeType,
                appProperties: keepOriginal ? { fileHash: hash, keepOriginal: "true" } : { fileHash: hash }
            }, file, requestSession);
        if (!original.id || (original.sha256Checksum?.toLowerCase() ?? original.appProperties?.fileHash ?? original.appProperties?.photoHash) !== hash) {
            throw new Error("Drive did not confirm an expected file. Retry with the same files.");
        }
        if (keepOriginal) {
            await recordPreservedFile(registry, hash, requestSession);
        }
        confirmedFiles.push(original);
        originals.push({
            fileId: original.id, name: original.name, mimeType: original.mimeType,
            ...(keepOriginal ? { keepOriginal: true } : { contentHash: hash })
        });
    }

    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    importStatus.textContent = `Finishing import… ${originals.length} of ${remaining.length} files complete.`;
    const regularHashes = originals.flatMap(
        // The ticket's aggregate checksum represents only regular imports.
        original => original.contentHash ? [original.contentHash] : []
    );
    const ticket = {
        importId: bundle.id,
        ...(regularHashes.length ? {
            contentHash: await hashImportBytes(new TextEncoder().encode(regularHashes.sort().join("\n")))
        } : {}),
        batchFingerprint,
        hashAlgorithm: "SHA-256",
        status: "pending",
        createdAt: new Date().toISOString(),
        ...details,
        files: originals
    };
    const savedTicket = await createImportFile(bundle.id, "ticket", {
        name: "metadata.json", mimeType: "application/json", appProperties: { importRole: "ticket" }
    }, new Blob([JSON.stringify(ticket, null, 2)]), requestSession);
    await retireUploadPlan(bundle, plan, savedTicket, confirmedFiles, requestSession);
    return summary;
}


const importMimeTypes = new Map([
    [".pdf", "application/pdf"],
    [".txt", "text/plain"],
    [".md", "text/markdown"],
    [".rtf", "application/rtf"],
    [".doc", "application/msword"],
    [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
    [".odt", "application/vnd.oasis.opendocument.text"],
    [".ppt", "application/vnd.ms-powerpoint"],
    [".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    [".odp", "application/vnd.oasis.opendocument.presentation"],
    [".xls", "application/vnd.ms-excel"],
    [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    [".ods", "application/vnd.oasis.opendocument.spreadsheet"],
    [".csv", "text/csv"],
    [".jpg", "image/jpeg"],
    [".jpeg", "image/jpeg"],
    [".png", "image/png"],
    [".gif", "image/gif"],
    [".webp", "image/webp"],
    [".avif", "image/avif"],
    [".bmp", "image/bmp"],
    [".tif", "image/tiff"],
    [".tiff", "image/tiff"],
    [".svg", "image/svg+xml"],
    [".ico", "image/vnd.microsoft.icon"],
    [".heic", "image/heic"],
    [".heif", "image/heif"],
    [".jxl", "image/jxl"]
]);
const supportedImportMimeTypes = new Set([
    ...importMimeTypes.values(), "text/rtf", "text/x-markdown", "application/csv"
]);
document.getElementById("import-documents").accept = [
    "image/*", ...importMimeTypes.keys(), ...supportedImportMimeTypes
].join(",");


// Preserve supported MIME types and infer a type from the extension only for generic files.
function getImportMimeType(file) {
    const mimeType = file.type.toLowerCase();
    if (/^image\/[a-z0-9!#$%&'*+.^_`|~-]+$/i.test(mimeType) || supportedImportMimeTypes.has(mimeType)) {
        return file.type;
    }

    if (!mimeType || mimeType === "application/octet-stream" || mimeType === "binary/octet-stream") {
        const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0];
        return importMimeTypes.get(extension) ?? null;
    }
    return null;
}


// Enforce exact byte limits before any file is read or uploaded.
function validateImportSizes(files) {
    let total = 0;
    for (const { file } of files) {
        if (file.size > maxImportFileSize) {
            throw new Error(`${file.name} exceeds the 200 MB per-file limit (200,000,000 bytes).`);
        }
        total += file.size;
    }
    if (total > maxImportBatchSize) {
        throw new Error("The selected files exceed the 500 MB batch limit (500,000,000 bytes).");
    }
}


// Validate the selection and serialize matching imports across tabs of this site.
importForm.addEventListener("submit", async event => {
    event.preventDefault();
    const requestSession = session;
    if (importFields.disabled || !isSessionActive(requestSession) || !requestSession.importAuthorized) {
        return;
    }
    const formData = new FormData(importForm);
    const preservedIndexes = new Set(formData.getAll("keepOriginal"));
    const regularCopies = new Set(formData.getAll("alsoRegular"));
    const files = formData.getAll("documents").flatMap((file, index) => {
        const keepOriginal = preservedIndexes.has(String(index));
        const entry = { file, mimeType: getImportMimeType(file), keepOriginal };
        return keepOriginal && regularCopies.has(String(index))
            ? [{ ...entry, keepOriginal: false }, entry] : [entry];
    });
    importFields.disabled = true;
    setImportAccessControlsDisabled(true);
    importStatus.textContent = "Checking the import folder and files…";

    try {
        // Reject unsupported types and empty files before contacting Drive.
        if (!files.length) {
            throw new Error("Select at least one file to import.");
        }
        const invalid = files.find(({ file, mimeType }) => !file.size || !mimeType);
        if (invalid) {
            throw new Error(invalid.file.size
                ? `Unsupported format: ${invalid.file.name}. Choose a supported image or document.`
                : `Empty file: ${invalid.file.name}. Select a nonempty file.`);
        }
        validateImportSizes(files);
        if (!crypto.subtle || !navigator.locks) {
            throw new Error("Document imports require a current browser and a secure connection.");
        }

        const destination = requestSession.importDestination.id;
        const filesByHash = new Map();
        const hashesByFile = new Map();
        for (const { file, mimeType, keepOriginal } of files) {
            if (!isSessionActive(requestSession)) {
                return;
            }
            let hash = hashesByFile.get(file);
            if (!hash) {
                const bytes = await file.arrayBuffer();
                if (!isSessionActive(requestSession)) {
                    return;
                }
                hash = await hashImportBytes(bytes);
                hashesByFile.set(file, hash);
            }
            const key = importFileKey(hash, keepOriginal);
            if (!filesByHash.has(key)) {
                filesByHash.set(key, { file, hash, mimeType, keepOriginal });
            }
        }
        const hashes = [...filesByHash.keys()].sort();
        const hasPreserved = [...filesByHash.values()].some(document => document.keepOriginal);
        const contentHash = hasPreserved ? null : await hashImportBytes(new TextEncoder().encode(hashes.join("\n")));
        const subject = formData.get("subject");
        const choices = importSubjects.get(subject);
        if (!choices) {
            throw new Error("Select a subject folder before uploading.");
        }
        const subSubject = formData.get("subSubject");
        if (choices.length && !choices.includes(subSubject)) {
            throw new Error("Select a sub-subject before uploading.");
        }
        const details = normalizeImportMetadata({
            ...Object.fromEntries(formData), subject, subSubject: choices.length ? subSubject : undefined
        });
        const batchFingerprint = await hashImportBytes(
            new TextEncoder().encode(JSON.stringify({ hashes, details }))
        );
        let previousFingerprint = null;
        if (details.subSubject && !hasPreserved) {
            const previousDetails = normalizeImportMetadata({
                ...details, subject: importSubjectPath(details), subSubject: undefined
            });
            previousFingerprint = await hashImportBytes(
                new TextEncoder().encode(JSON.stringify({ hashes, details: previousDetails }))
            );
        }

        const message = await navigator.locks.request(
            `document-import-queue-${requestSession.rootFolderId}`,
            { signal: requestSession.controller.signal },
            // Serialize queue inventory, folder naming and uploads across tabs.
            async () => {
                if (await findImportDestination(requestSession) !== destination) {
                    throw new Error("The import destination changed. Try uploading again.");
                }
                return uploadDocumentImport(destination, [...filesByHash.values()], files.length, details, contentHash, batchFingerprint, requestSession, previousFingerprint);
            }
        );
        if (isSessionActive(requestSession)) {
            importForm.reset();
            updateImportFileOptions();
            updateImportSubSubjects();
            importStatus.textContent = message;
        }
    } catch (error) {
        if (isSessionActive(requestSession)) {
            importStatus.textContent = error instanceof TypeError
                ? "The upload was interrupted. Try again with the same files." : error.message;
        }
    } finally {
        if (isSessionActive(requestSession)) {
            importFields.disabled = false;
            setImportAccessControlsDisabled(false);
        }
    }
});
