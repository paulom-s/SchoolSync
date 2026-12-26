const driveFileScope = "https://www.googleapis.com/auth/drive.file";
const importForm = document.getElementById("photo-import");
const documentBrowser = document.getElementById("document-browser");
const openDocumentImportButton = document.getElementById("open-document-import");
const importReadOnlyMessage = document.getElementById("import-read-only");
const importManagementControls = document.getElementById("import-management-controls");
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
const importQueueFolderName = "__pendings";
const importFileFields = "id,name,parents,mimeType,appProperties,sha256Checksum";
const importDocuments = document.getElementById("import-documents");
const importFileOptions = document.getElementById("import-file-options");


// Allow preservation only for supported non-image files.
function canPreserveImportFile(mimeType) {
    return Boolean(mimeType && !mimeType.startsWith("image/"));
}


// Show preservation options only for eligible selected files.
function updateImportFileOptions() {
    importFileOptions.replaceChildren();
    const files = importDocuments.files;
    importFileOptions.hidden = !files.length;
    for (const [index, file] of Array.from(files).entries()) {
        const item = document.createElement("li");
        if (!canPreserveImportFile(getImportMimeType(file))) {
            item.textContent = file.name;
            importFileOptions.appendChild(item);
            continue;
        }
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
const setupImportButton = document.getElementById("setup-import-access");
const importAccessStatus = document.getElementById("import-access-status");
let importPicker = null;
let pickerLoader;
const checkUnfinishedImportsButton = document.getElementById("check-unfinished-imports");
const unfinishedImportRange = document.getElementById("unfinished-import-range");
const unfinishedImportSummary = document.getElementById("unfinished-import-summary");
const unfinishedImports = document.getElementById("unfinished-imports");


// Keep authorization and retry controls in step with the active import operation.
function setImportAccessControlsDisabled(disabled) {
    setupImportButton.disabled = disabled;
    checkUnfinishedImportsButton.disabled = disabled;
    unfinishedImportRange.disabled = disabled;
    document.getElementById("check-preserved-files").disabled = disabled;
    document.getElementById("preserved-maintenance").disabled = disabled;
}


// Clear selected files and form state on sign-out.
function resetPhotoImport() {
    importPicker?.dispose();
    importPicker = null;
    setupImportButton.hidden = true;
    importAccessStatus.textContent = "";
    setImportAccessControlsDisabled(false);
    importForm.reset();
    unfinishedImports.replaceChildren();
    unfinishedImportSummary.textContent = "";
    document.getElementById("preserved-maintenance").hidden = true;
    document.getElementById("preserved-file-list").replaceChildren();
    document.getElementById("preserved-summary").textContent = "";
    updateImportFileOptions();
    updateImportSubSubjects();
    submitImportButton.disabled = true;
    importForm.hidden = true;
    documentBrowser.hidden = false;
    openDocumentImportButton.hidden = true;
    importReadOnlyMessage.hidden = true;
    importManagementControls.disabled = false;
    importFields.disabled = false;
    importStatus.textContent = "";
}


// Read all matching files or stop when Drive fails to list them.
async function findImportFiles(query, fields, requestSession, errorMessage = "Could not check the import queue. Try again.", status = importStatus) {
    const files = await listDriveFiles(`${query} and trashed = false`, fields, requestSession, undefined,
        requestSession.importProgressStatus ?? status);
    if (!files) {
        throw new Error(errorMessage);
    }
    return files;
}


// Resolve one uniquely named folder beneath its expected parent.
async function findImportChildFolder(parentId, name, requestSession, status) {
    const folders = await findImportFiles(
        `'${parentId}' in parents and name = '${name}' and mimeType = '${folderMimeType}'`,
        "id,parents,isAppAuthorized,capabilities(canAddChildren)", requestSession, undefined, status
    );
    if (folders.length !== 1 || folders[0].parents?.length !== 1 || folders[0].parents[0] !== parentId) {
        throw new Error(`Expected one ${name} folder in the SchoolSync import hierarchy.`);
    }
    return { ...folders[0], parentId, name };
}


// Resolve the exact folder under the current account's SchoolSync root.
async function findImportFolder(requestSession, parentOnly = false, status) {
    if (!requestSession.canUpload) {
        throw new Error("Document upload permission was not granted. Sign in again and allow file access.");
    }

    const parent = await findImportChildFolder(requestSession.rootFolderId, "__imports", requestSession, status);
    return parentOnly ? parent : findImportChildFolder(parent.id, importQueueFolderName, requestSession, status);
}


// Enable regular uploads only when the pending folder has current write access.
function updateImportAuthorization(target) {
    const canWrite = target.capabilities?.canAddChildren;
    session.importAuthorized = Boolean(canWrite && target.isAppAuthorized);
    submitImportButton.disabled = !session.importAuthorized;
    if (!target.isAppAuthorized) {
        setupImportButton.hidden = false;
        return false;
    }
    if (!canWrite) {
        setupImportButton.hidden = false;
        throw new Error("Ask the Drive owner for write access to this location, then select Authorize import access.");
    }
    return true;
}


// Check the complete setup after sign-in without opening Picker.
async function prepareImportDestination(requestSession) {
    if (!isSessionActive(requestSession) || !requestSession.canUpload
        || requestSession.importDestinationLoading || requestSession.importDestination) {
        return;
    }
    requestSession.importDestinationLoading = true;
    importAccessStatus.textContent = "Checking Drive import access…";
    try {
        const setup = await readImportSetup(requestSession);
        if (isSessionActive(requestSession)) {
            showImportSetup(setup, "", false);
        }
    } catch (error) {
        if (isSessionActive(requestSession)) {
            setupImportButton.hidden = false;
            importAccessStatus.textContent = error.message;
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
    if (!isSessionActive(requestSession) || !requestSession.canRead
        || (requestSession.canUpload && !requestSession.rootFolderId)) {
        return;
    }
    importReadOnlyMessage.hidden = requestSession.canUpload;
    const configuredReadOnly = !googleCloudConfig?.apiKey;
    document.getElementById("import-configured-read-only").hidden = !configuredReadOnly;
    document.getElementById("import-missing-permissions").hidden = configuredReadOnly;
    document.getElementById("grant-import-permissions").hidden = configuredReadOnly;
    importManagementControls.disabled = !requestSession.canUpload;
    documentBrowser.hidden = true;
    importForm.hidden = false;
    closeDocumentImportButton.focus();
    if (requestSession.canUpload) {
        prepareImportDestination(requestSession);
    }
});


// Reuse the main permission request from the read-only import page.
document.getElementById("grant-import-permissions").addEventListener("click", () => grantDrivePermissionsButton.click());


// Return to the same folder without resetting a selection or an active import.
closeDocumentImportButton.addEventListener("click", () => {
    importForm.hidden = true;
    documentBrowser.hidden = false;
    openDocumentImportButton.focus();
});


// Build the expected queue path from the IDs resolved for this session.
function getImportQueuePath(requestSession) {
    const destination = requestSession.importDestination;
    if (!destination) {
        throw new Error("The import folder has not been resolved yet.");
    }
    return [
        { id: destination.parentId, name: "__imports", mimeType: folderMimeType },
        { id: destination.id, name: importQueueFolderName, mimeType: folderMimeType }
    ];
}


// Verify the identity and direct parent of one Drive item against the expected path.
async function checkImportItem(expected, parentId, requestSession) {
    const item = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(expected.id)}?fields=id,name,mimeType,parents,trashed,version,appProperties,isAppAuthorized,capabilities(canAddChildren,canEdit,canTrash)`,
        requestSession
    );
    if (item.id !== expected.id || item.trashed !== false
        || item.name !== expected.name || item.mimeType !== expected.mimeType
        || (parentId && (item.parents?.length !== 1 || item.parents[0] !== parentId))
        || Object.entries(expected.appProperties ?? {}).some(
            // Compare each expected marker, including an absent marker on a legacy registry.
            ([key, value]) => item.appProperties?.[key] !== value
        )) {
        throw new Error("An import item moved or changed in Drive. Check the import location before retrying.");
    }
    if (expected.version !== undefined && item.version !== expected.version) {
        throw new Error("Drive changed an import item's version during verification. The upload plan was kept.");
    }
    return item;
}


// Verify every link to the active root and require the target's current mutation permission.
async function checkImportPath(path, requestSession, capability) {
    const items = [{ id: requestSession.rootFolderId, name: "SchoolSync", mimeType: folderMimeType }, ...path];
    const checked = await Promise.all(items.map(
        // Check the whole path against its expected IDs without using previously read permissions.
        (item, index) => checkImportItem(item, items[index - 1]?.id, requestSession)
    ));
    const target = checked.at(-1);
    if (capability && (!requestSession.canUpload || !target.isAppAuthorized || !target.capabilities?.[capability])) {
        throw new Error("Drive no longer allows this import operation. Check the file or folder authorization and retry.");
    }
    return target;
}


// Revalidate the cached queue path before granting or using access.
async function checkCachedImportFolder(requestSession) {
    return checkImportPath(getImportQueuePath(requestSession), requestSession);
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
            setupImportButton.hidden = false;
            submitImportButton.disabled = true;
        }
        throw error;
    }
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    if (!updateImportAuthorization(folder)) {
        throw new Error("Select Authorize import access before uploading.");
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


// Read the current grant and capability of each setup item independently.
async function readImportSetup(requestSession) {
    const folder = await findImportFolder(requestSession, true, importAccessStatus);
    const [queueResult, registryResult] = await Promise.allSettled([
        findImportChildFolder(folder.id, importQueueFolderName, requestSession, importAccessStatus),
        findPreservedRegistry(requestSession, folder, importAccessStatus)
    ]);
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to set up Drive import access.");
    }

    if (queueResult.status === "rejected") {
        requestSession.importDestination = null;
        requestSession.importAuthorized = false;
        submitImportButton.disabled = true;
        throw queueResult.reason;
    }
    const queue = queueResult.value;
    requestSession.importDestination = { id: queue.id, parentId: folder.id };
    requestSession.importAuthorized = Boolean(queue.isAppAuthorized && queue.capabilities?.canAddChildren);
    submitImportButton.disabled = !requestSession.importAuthorized;
    // A registry lookup failure does not invalidate a verified regular upload destination.
    if (registryResult.status === "rejected") {
        throw registryResult.reason;
    }
    const { file } = registryResult.value;
    const items = [folder, queue];
    if (file) {
        items.push({ ...file, name: "preserved_files.json" });
    }
    // Ask Picker only for missing grants it can provide. Owner permissions require a separate change.
    const writable = items.filter(
        // Folders must accept children and an existing registry must be editable.
        item => item.capabilities?.[item.mimeType === "application/json" ? "canEdit" : "canAddChildren"]
    );
    return {
        items,
        pending: writable.filter(item => !item.isAppAuthorized),
        blocked: items.filter(item => !writable.includes(item))
    };
}


// Explain which items still need a Picker grant or a change by their owner.
function showImportSetup(setup, feedback = "", announceReady = true) {
    const messages = [];
    if (setup.pending.length) {
        messages.push(`Still needs authorization: ${setup.pending.map(item => item.name).join(", ")}. Select Authorize import access.`);
    }
    if (setup.blocked.length) {
        messages.push(`Ask the Drive owner for write access to ${setup.blocked.map(item => item.name).join(", ")}, then run setup again.`);
    }
    setupImportButton.hidden = !messages.length;
    const status = messages.length ? `Import access is incomplete. ${messages.join(" ")}`
        : !announceReady ? "" : setup.items.length === 2
            ? "Drive import access is ready. The preserved files registry will be created when needed."
            : "Drive import access is ready.";
    importAccessStatus.textContent = [feedback, status].filter(Boolean).join(" ");
}


// Open one Picker for the missing grants and verify the result with Drive.
async function openImportAuthorization() {
    const requestSession = session;
    if (!isSessionActive(requestSession) || !requestSession.canUpload
        || setupImportButton.disabled || requestSession.importDestinationLoading) {
        return;
    }
    setImportAccessControlsDisabled(true);
    importFields.disabled = true;

    let openingPicker = false;
    const pickerConfigError = "Google Picker rejected the request. Check the API key restrictions, enabled Picker API and project number in Google Cloud settings.";
    try {
        importAccessStatus.textContent = "Checking Drive import access…";
        const setup = await readImportSetup(requestSession);
        if (!setup.pending.length) {
            showImportSetup(setup);
            return;
        }
        const pickerConfig = googleCloudConfig;
        if (!pickerConfig?.apiKey || !pickerConfig.projectNumber) {
            throw new Error("Google Picker requires the browser API key and Google Cloud project number.");
        }
        importAccessStatus.textContent = "Opening Google Picker…";
        await loadImportPicker();
        if (!isSessionActive(requestSession)) {
            return;
        }
        openingPicker = true;
        const picker = google.picker;
        const expectedIds = new Set(setup.pending.map(item => item.id));
        const onlyFolders = setup.pending.every(item => item.mimeType !== "application/json");
        const onlyRegistry = setup.pending.length === 1 && !onlyFolders;
        const view = new picker.DocsView(onlyFolders ? picker.ViewId.FOLDERS : picker.ViewId.DOCS)
            .setIncludeFolders(!onlyRegistry)
            .setSelectFolderEnabled(!onlyRegistry)
            .setMimeTypes(onlyFolders ? folderMimeType : onlyRegistry ? "application/json" : `${folderMimeType},application/json`)
            .setFileIds([...expectedIds].join(","));
        const builder = new picker.PickerBuilder()
            .addView(view)
            .setOAuthToken(requestSession.token)
            .setDeveloperKey(pickerConfig.apiKey)
            .setAppId(pickerConfig.projectNumber)
            .setOrigin(location.origin);
        if (expectedIds.size > 1 && picker.Feature?.MULTISELECT_ENABLED) {
            builder.enableFeature(picker.Feature.MULTISELECT_ENABLED);
        }
        const pickerDialog = builder
            // Verify selected IDs and recheck all grants before reporting success.
            .setCallback(async result => {
                if (!isSessionActive(requestSession) || importPicker !== pickerDialog) {
                    return;
                }
                const action = result[picker.Response.ACTION];
                if (action !== picker.Action.PICKED && action !== picker.Action.CANCEL && action !== "error") {
                    return;
                }
                importPicker = null;
                pickerDialog.dispose();
                const documents = result[picker.Response.DOCUMENTS];
                const invalidSelection = action === picker.Action.PICKED
                    && (!documents?.length || documents.some(item => !expectedIds.has(item[picker.Document.ID])));
                const feedback = action === picker.Action.CANCEL ? "Import authorization canceled."
                    : action === "error" ? pickerConfigError
                        : invalidSelection ? "Select only the listed items in Google Picker." : "";
                try {
                    importAccessStatus.textContent = "Verifying Drive import access…";
                    const confirmed = await readImportSetup(requestSession);
                    if (confirmed.items.length !== setup.items.length
                        || confirmed.items.some((item, index) => item.id !== setup.items[index].id)) {
                        showImportSetup(confirmed, "The import location or registry changed.", false);
                    } else {
                        showImportSetup(confirmed, feedback);
                    }
                } catch (error) {
                    if (isSessionActive(requestSession)) {
                        importAccessStatus.textContent = [feedback, error.message].filter(Boolean).join(" ");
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
        importAccessStatus.textContent = `Select the available items in Google Picker: ${setup.pending.map(item => item.name).join(", ")}.`;
        pickerDialog.setVisible(true);
    } catch (error) {
        if (isSessionActive(requestSession)) {
            importPicker?.dispose();
            importPicker = null;
            importAccessStatus.textContent = openingPicker ? pickerConfigError : error.message;
        }
    } finally {
        if (isSessionActive(requestSession) && !importPicker) {
            setImportAccessControlsDisabled(false);
            importFields.disabled = false;
        }
    }
}

setupImportButton.addEventListener("click", openImportAuthorization);


// Send an authenticated import request and retain HTTP errors for safe retries.
async function requestImportDrive(url, requestSession, options = {}, expectedStatus) {
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    if (!requestSession.canUpload) {
        throw new Error("SchoolSync requires both Drive permissions to manage imports.");
    }
    const response = await fetchAuthenticatedDrive(url, requestSession, options,
        requestSession.importProgressStatus ?? importStatus);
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


// Reserve missing IDs together and keep each ID associated with its parent and import key.
async function reserveImportIds(destinationId, batchFingerprint, resumedBatchId, childKeys, registryFolderId, requestSession) {
    const reservations = requestSession.reservedImportIds;
    const batchKey = `${destinationId}/${batchFingerprint}`;
    let batchId = resumedBatchId ?? reservations.get(batchKey);
    const missingChildKeys = childKeys.filter(
        // Keep any ID already reserved for this child during a previous attempt.
        key => !batchId || !reservations.has(`${batchId}/${key}`)
    );
    const registryKey = registryFolderId && `${registryFolderId}/preserved-files`;
    const needsRegistryId = Boolean(registryKey) && !reservations.has(registryKey);
    const count = missingChildKeys.length + Number(!batchId) + Number(needsRegistryId);
    const ids = [];
    for (let remaining = count; remaining > 0; remaining -= 1000) {
        const requestCount = Math.min(remaining, 1000);
        const generated = await requestImportDrive(`${driveApi}/files/generateIds?count=${requestCount}`, requestSession);
        if (!Array.isArray(generated.ids) || generated.ids.length !== requestCount) {
            throw new Error("Drive did not reserve all expected import IDs. Try again with the same files.");
        }
        ids.push(...generated.ids);
    }
    if (new Set(ids).size !== count || ids.some(id => typeof id !== "string" || !id)) {
        throw new Error("Drive returned invalid import IDs. Try again with the same files.");
    }

    if (!batchId) {
        batchId = ids.pop();
        reservations.set(batchKey, batchId);
    }
    if (needsRegistryId) {
        reservations.set(registryKey, ids.pop());
    }
    for (const key of missingChildKeys) {
        reservations.set(`${batchId}/${key}`, ids.pop());
    }
}


// Create a file with its reserved ID, rechecking the parent unless the photo batch was already checked.
async function createImportFile(parentPath, key, metadata, media, requestSession, { recheckParent = true } = {}) {
    const parentId = parentPath.at(-1).id;
    const id = requestSession.reservedImportIds.get(`${parentId}/${key}`);
    if (!id) {
        throw new Error("The import file ID was not reserved. Try again with the same files.");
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

    if (recheckParent) {
        await checkImportPath(parentPath, requestSession, "canAddChildren");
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
        `${driveApi}/files/${encodeURIComponent(id)}?fields=${importFileFields},trashed`, requestSession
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


// Hash import bytes for duplicate detection and recovery.
async function hashImportBytes(bytes) {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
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
        requestSession, "arrayBuffer", "Could not read a file for duplicate checking", undefined, importStatus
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
async function findPreservedRegistry(requestSession, folder, status) {
    folder ??= await findImportFolder(requestSession, true);
    const files = await findImportFiles(
        `'${folder.id}' in parents and name = 'preserved_files.json'`,
        "id,parents,mimeType,appProperties,isAppAuthorized,capabilities(canEdit)", requestSession,
        "Could not locate the preserved files registry. Try again.", status
    );
    const file = files[0];
    const role = file?.appProperties?.importRole;
    if (files.length > 1 || (file && (file.mimeType !== "application/json"
        || file.parents?.length !== 1 || file.parents[0] !== folder.id))
        || (role !== undefined && role !== "preservedFiles")) {
        throw new Error("Check that SchoolSync/__imports contains at most one preserved_files.json registry.");
    }
    return { folder, file };
}


// Require the grant and capability for the registry, or its parent before creation.
async function openPreservedRegistry(requestSession) {
    const { folder, file } = await findPreservedRegistry(requestSession);
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    const target = file ?? folder;
    if (!target.isAppAuthorized || !target.capabilities?.[file ? "canEdit" : "canAddChildren"]) {
        setupImportButton.hidden = false;
        throw new Error("Select Authorize import access to verify access to preserved files.");
    }
    const registry = { folder, file, hashes: new Set() };
    if (file) {
        await readPreservedHashes(registry, requestSession);
    }
    return registry;
}


// Read the version 2 registry and validate its file entries.
async function readPreservedHashes(registry, requestSession) {
    const data = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(registry.file.id)}?alt=media`, requestSession
    );
    if (data?.version !== 2 || !Array.isArray(data.files) || Object.keys(data).length !== 2) {
        throw new Error("Unsupported preserved files registry. Expected only version 2 and a files array.");
    }
    registry.entries = new Map();
    const fileIds = new Set();
    for (const entry of data.files) {
        if (typeof entry?.sha256 !== "string" || !sha256Pattern.test(entry.sha256)
            || typeof entry.fileId !== "string" || !/^[A-Za-z0-9_-]+$/.test(entry.fileId)
            || typeof entry.batchId !== "string" || !/^[A-Za-z0-9_-]+$/.test(entry.batchId)
            || typeof entry.name !== "string" || !entry.name
            || typeof entry.subject !== "string" || !entry.subject
            || (entry.subSubject !== null && typeof entry.subSubject !== "string")) {
            throw new Error("The preserved files registry has an invalid entry.");
        }
        const hash = entry.sha256.toLowerCase();
        if (registry.entries.has(hash) || fileIds.has(entry.fileId)) {
            throw new Error("The preserved files registry has conflicting entries.");
        }
        registry.entries.set(hash, { ...entry, sha256: hash });
        fileIds.add(entry.fileId);
    }
    registry.hashes = new Set(registry.entries.keys());
}


// Serialize only the version and registered files.
function serializePreservedRegistry(registry) {
    return JSON.stringify({
        version: 2,
        files: [...registry.entries.values()]
    });
}


// Describe the registry and its parent for shared mutation safeguards.
function preservedRegistryPath(registry) {
    return [
        { id: registry.folder.id, name: "__imports", mimeType: folderMimeType },
        {
            id: registry.file.id, name: "preserved_files.json", mimeType: "application/json",
            appProperties: { importRole: registry.file.appProperties?.importRole }
        }
    ];
}


// Read a registry snapshot bracketed by the caller's final version check.
async function readPreservedRegistrySnapshot(registry, requestSession) {
    const [folder, item] = preservedRegistryPath(registry);
    const { version } = await checkImportItem(item, folder.id, requestSession);
    if (typeof version !== "string" || !version) {
        throw new Error("Drive did not provide a registry version. No changes were made to the registry.");
    }
    await readPreservedHashes(registry, requestSession);
    return version;
}


// Save one registry update only if the expected version and destination still match.
async function writePreservedRegistry(registry, version, requestSession) {
    const [folder, item] = preservedRegistryPath(registry);
    await checkImportPath([folder, { ...item, version }], requestSession, "canEdit");
    return requestImportDrive(
        `${driveUploadApi}/files/${encodeURIComponent(item.id)}?uploadType=media&fields=id,version`, requestSession,
        {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: serializePreservedRegistry(registry)
        }
    );
}


// Record a confirmed original using information already available during the upload.
async function recordPreservedFile(registry, entry, requestSession) {
    const registered = registry.entries?.get(entry.sha256);
    if (registered && (registered.fileId !== entry.fileId || registered.batchId !== entry.batchId)) {
        throw new Error("The preserved hash is already registered to another file.");
    }
    if (registry.hashes.has(entry.sha256)) {
        return;
    }
    if (!registry.file) {
        registry.entries = new Map([[entry.sha256, entry]]);
        registry.file = await createImportFile(
            [{ id: registry.folder.id, name: "__imports", mimeType: folderMimeType }],
            "preserved-files",
            { name: "preserved_files.json", mimeType: "application/json", appProperties: { importRole: "preservedFiles" } },
            new Blob([serializePreservedRegistry(registry)]), requestSession
        );
        if (!registry.file.recovered) {
            registry.hashes.add(entry.sha256);
            return;
        }
    }

    const version = await readPreservedRegistrySnapshot(registry, requestSession);
    const existing = registry.entries.get(entry.sha256);
    if (existing && (existing.fileId !== entry.fileId || existing.batchId !== entry.batchId)) {
        throw new Error("The preserved hash is already registered to another file.");
    }
    if (!registry.hashes.has(entry.sha256)) {
        registry.entries.set(entry.sha256, entry);
        await writePreservedRegistry(registry, version, requestSession);
        registry.hashes.add(entry.sha256);
    }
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


// Emit nulls in saved JSON without changing the existing import fingerprints.
function serializeImportDetails(details) {
    return Object.fromEntries(importMetadataKeys.map(
        // Older plans and fingerprints may omit optional values.
        key => [key, details[key] ?? null]
    ));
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


// Read the saved plan and normalize keys from older plans.
async function loadUploadPlan(file, requestSession) {
    const plan = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(file.id)}?alt=media`, requestSession
    );
    const keys = plan?.fileKeys ?? plan?.sha256;
    if (!Array.isArray(keys) || !keys.length
        || keys.some(key => typeof key !== "string" || !sha256Pattern.test(key.replace(/^preserved:/, "")))
        || new Set(keys).size !== keys.length) {
        throw new Error("The interrupted import has an invalid upload plan. Check its Drive folder.");
    }
    return { ...plan, fileKeys: keys };
}


// Read only the expected keys for existing automatic recovery.
async function readUploadPlan(file, requestSession) {
    return (await loadUploadPlan(file, requestSession)).fileKeys;
}


// Verify the saved ticket against the plan and the confirmed originals before trashing the plan.
async function retireUploadPlan(batchPath, plan, ticket, originals, requestSession, {
    verifyBeforeCleanup, checkVersions = true
} = {}) {
    const batch = batchPath.at(-1);
    const planItem = {
        id: plan.id, name: "upload-plan.json", mimeType: "application/json",
        version: checkVersions ? plan.version : undefined,
        appProperties: { importRole: "uploadPlan" }
    };
    const ticketItem = {
        id: ticket.id, name: "metadata.json", mimeType: "application/json",
        version: checkVersions ? ticket.version : undefined,
        appProperties: { importRole: "ticket" }
    };
    const [checkedPlan, checkedTicket] = await Promise.all([
        checkImportItem(planItem, batch.id, requestSession),
        checkImportItem(ticketItem, batch.id, requestSession)
    ]);
    const [planKeys, saved] = await Promise.all([
        readUploadPlan(plan, requestSession),
        requestImportDrive(`${driveApi}/files/${encodeURIComponent(ticket.id)}?alt=media`, requestSession)
    ]);
    const expected = new Set(planKeys);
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

    await verifyBeforeCleanup?.(saved);
    if (checkVersions) {
        planItem.version = checkedPlan.version;
        ticketItem.version = checkedTicket.version;
    }
    await Promise.all([
        checkImportItem(ticketItem, batch.id, requestSession),
        checkImportPath([...batchPath, planItem], requestSession, "canTrash")
    ]);
    const retired = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(plan.id)}?fields=id,trashed`, requestSession,
        { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) }
    );
    if (retired?.id !== plan.id || retired.trashed !== true) {
        throw new Error("The import metadata was verified, but Drive did not confirm plan cleanup. Retry with the same files.");
    }
}


// Locate an unfinished batch and inventory file hashes across the pending queue.
async function inspectImportQueue(queuePath, documents, contentHash, batchFingerprint, requestSession, previousFingerprint = null, excludedBatchId = null) {
    const destination = queuePath.at(-1).id;
    const batches = await findImportFiles(
        `'${destination}' in parents and mimeType = '${folderMimeType}'`,
        "id,name,mimeType,appProperties", requestSession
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
        if (batch.id === excludedBatchId) {
            continue;
        }
        const importHash = batch.appProperties?.importHash;
        const eligibleForResume = !excludedBatchId && (importHash === batchFingerprint
            || (contentHash && importHash === contentHash) || (previousFingerprint && importHash === previousFingerprint));
        if (!eligibleForResume && !regularHashes.size) {
            continue;
        }
        const files = await findImportFiles(`'${batch.id}' in parents`, duplicateFileFields, requestSession);
        const ticket = files.find(file => file.name === "metadata.json" && file.appProperties?.importRole === "ticket");
        const plan = files.find(file => file.name === "upload-plan.json" && file.appProperties?.importRole === "uploadPlan");
        if (eligibleForResume && ticket && plan) {
            await retireUploadPlan([...queuePath, batch], plan, ticket, files, requestSession, { checkVersions: false });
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
async function uploadDocumentImport(queuePath, documents, selectedCount, details, contentHash, batchFingerprint, requestSession, previousFingerprint = null) {
    const { batches, resume, resumeFiles, resumePlan, resumePlanFile, pendingRegular } = await inspectImportQueue(
        queuePath, documents, contentHash, batchFingerprint, requestSession, previousFingerprint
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

    const childKeys = ["ticket"];
    if (!resumePlanFile) {
        childKeys.push("upload-plan");
    }
    for (const { hash, keepOriginal } of remaining) {
        const key = importFileKey(hash, keepOriginal);
        if (!resumeFiles.has(key)) {
            childKeys.push(key);
        }
    }
    const registryFolderId = registry && !registry.file && remaining.some(
        // Reserve a registry ID only if a preserved original still needs to be recorded.
        ({ hash, keepOriginal }) => keepOriginal && !registry.hashes.has(hash)
    ) ? registry.folder.id : null;
    await reserveImportIds(queuePath.at(-1).id, batchFingerprint, resume?.id, childKeys, registryFolderId, requestSession);

    const bundle = resume ?? await createImportFile(queuePath, batchFingerprint, {
        name: nextImportFolderName(batches, importSubjectPath(details)),
        mimeType: folderMimeType,
        appProperties: { importHash: batchFingerprint }
    }, null, requestSession);
    const batchPath = [...queuePath, bundle];

    let plan = resumePlanFile;
    if (plan) {
        await checkImportPath(batchPath, requestSession, "canAddChildren");
    } else {
        plan = await createImportFile(batchPath, "upload-plan", {
            name: "upload-plan.json", mimeType: "application/json", appProperties: { importRole: "uploadPlan" }
        }, new Blob([JSON.stringify({
            // Keep the intended set separate from the final processing ticket.
            fileKeys: remaining.map(({ hash, keepOriginal }) => importFileKey(hash, keepOriginal)).sort(),
            // Recognize the full original selection, including already skipped duplicates.
            selectionHashes: [...new Set(documents.map(({ hash }) => hash))].sort(),
            createdAt: new Date().toISOString(),
            details: serializeImportDetails(details),
            files: remaining.map(
                // Record the original selection so a manual resume can restore it exactly.
                ({ file, hash, keepOriginal, mimeType, alsoImportAsRegular }) => ({
                    key: importFileKey(hash, keepOriginal), name: file.name, size: file.size, mimeType,
                    keepOriginal, alsoImportAsRegular: alsoImportAsRegular ?? false
                })
            )
        })]), requestSession);
        if (plan.recovered) {
            const saved = await readUploadPlan(plan, requestSession);
            if (saved.length !== remaining.length || !remaining.every(({ hash, keepOriginal }) => saved.includes(importFileKey(hash, keepOriginal)))) {
                throw new Error("The interrupted import has a different expected file set. Try again with the original selection.");
            }
        }
    }

    await completeImportBatch(batchPath, plan, remaining, resumeFiles, registry, details, batchFingerprint, requestSession);
    return summary;
}


// Upload missing originals and record preserved files without publishing a ticket.
async function restoreImportOriginals(batchPath, remaining, resumeFiles, registry, details, requestSession, showRegistryProgress) {
    const bundle = batchPath.at(-1);
    const originals = [];
    const confirmedFiles = [];
    for (const { file, hash, mimeType, keepOriginal, alsoImportAsRegular } of remaining) {
        if (!isSessionActive(requestSession)) {
            throw new Error("Sign in again to continue the import.");
        }
        importStatus.textContent = `Uploading files… ${originals.length} of ${remaining.length} complete.`;
        const key = importFileKey(hash, keepOriginal);
        const original = resumeFiles.get(key)
            ?? await createImportFile(batchPath, key, {
                name: file.name,
                mimeType,
                appProperties: keepOriginal ? { fileHash: hash, keepOriginal: "true" } : { fileHash: hash }
            }, file, requestSession, { recheckParent: !mimeType.startsWith("image/") });
        if (!original.id || (original.sha256Checksum?.toLowerCase() ?? original.appProperties?.fileHash ?? original.appProperties?.photoHash) !== hash) {
            throw new Error("Drive did not confirm an expected file. Retry with the same files.");
        }
        if (keepOriginal) {
            if (showRegistryProgress) {
                importStatus.textContent = "Updating the preserved files registry…";
            }
            await recordPreservedFile(registry, {
                sha256: hash, fileId: original.id, batchId: bundle.id, name: original.name,
                subject: details.subject, subSubject: details.subSubject ?? null
            }, requestSession);
        }
        confirmedFiles.push(original);
        originals.push({
            fileId: original.id, name: original.name, mimeType: original.mimeType,
            keepOriginal, alsoImportAsRegular: alsoImportAsRegular ?? false,
            ...(!keepOriginal && { contentHash: hash })
        });
    }

    return { originals, confirmedFiles };
}


// Restore the full batch and publish the verified ticket.
async function completeImportBatch(batchPath, plan, remaining, resumeFiles, registry, details, batchFingerprint, requestSession, verifyBeforeTicket) {
    const bundle = batchPath.at(-1);
    const { originals, confirmedFiles } = await restoreImportOriginals(
        batchPath, remaining, resumeFiles, registry, details, requestSession, Boolean(verifyBeforeTicket)
    );
    if (!isSessionActive(requestSession)) {
        throw new Error("Sign in again to continue the import.");
    }
    importStatus.textContent = `Verifying ${originals.length} ${originals.length === 1 ? "file" : "files"}...`;
    await verifyBeforeTicket?.(confirmedFiles);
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
        createdAt: new Date().toISOString(),
        ...serializeImportDetails(details),
        files: originals
    };
    const savedTicket = await createImportFile(batchPath, "ticket", {
        name: "metadata.json", mimeType: "application/json", appProperties: { importRole: "ticket" }
    }, new Blob([JSON.stringify(ticket, null, 2)]), requestSession);
    await retireUploadPlan(batchPath, plan, savedTicket, confirmedFiles, requestSession, {
        checkVersions: Boolean(verifyBeforeTicket)
    });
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
    if (importFields.disabled || !isSessionActive(requestSession) || !requestSession.canUpload || !requestSession.importAuthorized) {
        return;
    }
    const formData = new FormData(importForm);
    const preservedIndexes = new Set(formData.getAll("keepOriginal"));
    const regularCopies = new Set(formData.getAll("alsoRegular"));
    const files = formData.getAll("documents").flatMap((file, index) => {
        const mimeType = getImportMimeType(file);
        const keepOriginal = canPreserveImportFile(mimeType) && preservedIndexes.has(String(index));
        const alsoImportAsRegular = keepOriginal && regularCopies.has(String(index));
        const entry = { file, mimeType, keepOriginal, alsoImportAsRegular };
        return alsoImportAsRegular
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

        const queuePath = getImportQueuePath(requestSession);
        const filesByHash = new Map();
        const hashesByFile = new Map();
        for (const { file, mimeType, keepOriginal, alsoImportAsRegular } of files) {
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
                filesByHash.set(key, { file, hash, mimeType, keepOriginal, alsoImportAsRegular });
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
                if (await findImportDestination(requestSession) !== queuePath.at(-1).id) {
                    throw new Error("The import destination changed. Try uploading again.");
                }
                return uploadDocumentImport(queuePath, [...filesByHash.values()], files.length, details, contentHash, batchFingerprint, requestSession, previousFingerprint);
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
