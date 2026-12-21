const unfinishedFileFields = `${duplicateFileFields},version`;


// Inspect one batch from fresh Drive data and match its originals by content.
async function inspectUnfinishedBatch(batch, requestSession, status) {
    if (!sha256Pattern.test(batch.appProperties?.importHash ?? "")) {
        throw new Error("The folder is not marked as a SchoolSync import batch.");
    }
    const files = await findImportFiles(`'${batch.id}' in parents`, unfinishedFileFields, requestSession);
    const plans = files.filter(file => file.name === "upload-plan.json" || file.appProperties?.importRole === "uploadPlan");
    const tickets = files.filter(file => file.name === "metadata.json" || file.appProperties?.importRole === "ticket");
    const [plan] = plans;
    const [ticket] = tickets;
    if (plans.length !== 1 || plan.name !== "upload-plan.json" || plan.mimeType !== "application/json"
        || plan.appProperties?.importRole !== "uploadPlan" || tickets.length > 1
        || (ticket && (ticket.name !== "metadata.json" || ticket.mimeType !== "application/json"
            || ticket.appProperties?.importRole !== "ticket"))) {
        throw new Error("The batch has missing or conflicting import metadata.");
    }
    status.textContent = "Reading upload plan…";
    const manifest = await loadUploadPlan(plan, requestSession);
    const specs = new Map();
    if (manifest.files !== undefined) {
        if (!Array.isArray(manifest.files) || manifest.files.length !== manifest.fileKeys.length
            || !manifest.details || !importSubjects.has(manifest.details.subject)
            || importMetadataKeys.some(
                // Reject malformed settings before passing them to the shared ticket writer.
                key => manifest.details[key] !== undefined && manifest.details[key] !== null && typeof manifest.details[key] !== "string"
            )) {
            throw new Error("The upload plan contains invalid file details or settings.");
        }
        for (const spec of manifest.files) {
            if (!manifest.fileKeys.includes(spec?.key) || specs.has(spec.key) || typeof spec.name !== "string"
                || !spec.name || !Number.isSafeInteger(spec.size) || spec.size <= 0 || spec.size > maxImportFileSize
                || typeof spec.mimeType !== "string" || getImportMimeType({ type: spec.mimeType, name: spec.name }) !== spec.mimeType) {
                throw new Error("The upload plan contains invalid file details.");
            }
            specs.set(spec.key, spec);
        }
        if ([...specs.values()].reduce(
            // Apply the original size limit across both preservation categories.
            (total, spec) => total + spec.size, 0
        ) > maxImportBatchSize) {
            throw new Error("The upload plan exceeds the batch size limit.");
        }
    }

    status.textContent = "Verifying uploaded files and calculating hashes where needed…";
    const expected = new Set(manifest.fileKeys);
    const valid = new Map();
    const invalid = new Map();
    let unexpected = false;
    for (const file of files) {
        if (file === plan || file === ticket) {
            continue;
        }
        const keepOriginal = file.appProperties?.keepOriginal === "true";
        const marker = file.appProperties?.fileHash ?? file.appProperties?.photoHash;
        const key = importFileKey(marker, keepOriginal);
        if (!expected.has(key) || file.appProperties?.importRole || file.mimeType.startsWith("application/vnd.google-apps.")
            || valid.has(key) || invalid.has(key)) {
            unexpected = true;
            continue;
        }
        const spec = specs.get(key);
        const size = Number(file.size);
        const hash = size > 0 && size <= maxImportFileSize
            ? await findMatchingFileHash(file, new Set([marker]), new Set([size]), requestSession) : null;
        if (hash && (!spec || (size === spec.size && file.name === spec.name && file.mimeType === spec.mimeType))) {
            valid.set(key, file);
        } else {
            invalid.set(key, file);
        }
    }

    return { batch, plan, ticket, manifest, specs, valid, invalid, unexpected, files };
}


// Verify both the batch and the unchanged plan before a manual write.
async function checkUnfinishedPlan(batchPath, plan, requestSession) {
    const batch = await checkImportPath(batchPath, requestSession);
    await checkImportItem(plan, batch.id, requestSession);
}


// Match reselected originals by content, including known duplicates skipped from the plan.
async function matchUnfinishedSelection(selection, state) {
    validateImportSizes(selection.map(
        // Reuse the normal file and selection limits before hashing.
        file => ({ file })
    ));
    const knownHashes = new Set(state.manifest.fileKeys.map(
        // A preserved and regular copy of the same original share the same hash.
        key => key.replace(/^preserved:/, "")
    ));
    if (Array.isArray(state.manifest.selectionHashes)) {
        for (const hash of state.manifest.selectionHashes) {
            knownHashes.add(hash);
        }
    }
    const matched = new Map();
    for (const file of selection) {
        const hash = await hashImportBytes(await file.arrayBuffer());
        if (!knownHashes.has(hash)) {
            throw new Error("A selected file does not match the SHA-256 of any known original.");
        }
        for (const keepOriginal of [false, true]) {
            const key = importFileKey(hash, keepOriginal);
            const spec = state.specs.get(key);
            if (spec && spec.size === file.size && !state.valid.has(key)) {
                matched.set(key, new File([file], spec.name, { type: spec.mimeType }));
            }
        }
    }
    return matched;
}


// Trash a verified item and require Drive to confirm the result.
async function trashUnfinishedItem(item, requestSession) {
    const trashed = await requestImportDrive(
        `${driveApi}/files/${encodeURIComponent(item.id)}?fields=id,trashed`, requestSession,
        { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ trashed: true }) }
    );
    if (trashed.id !== item.id || trashed.trashed !== true) {
        throw new Error("Drive did not confirm trashing the import item. Check unfinished imports again.");
    }
}


// Reject concurrent changes to the set of batch items or their versions.
async function checkUnfinishedContents(state, requestSession) {
    const snapshot = new Map(state.files.map(
        // Compare both membership and versions before relying on inspected contents.
        file => [file.id, file.version]
    ));
    const members = await findImportFiles(`'${state.batch.id}' in parents`, "id,version", requestSession);
    if (members.length !== snapshot.size || members.some(
        // A newly created ticket, changed original or unrelated file invalidates the snapshot.
        file => !snapshot.has(file.id) || snapshot.get(file.id) !== file.version
    )) {
        throw new Error("The batch contents changed. Check unfinished imports again.");
    }
}


// Confirm registry ownership before trashing a batch and remove only confirmed trashed originals.
async function deleteUnfinishedBatch(state, batchPath, requestSession) {
    if (state.ticket || state.unexpected) {
        throw new Error("Deletion is blocked because the batch has a ticket or contains unexpected items.");
    }
    const hashes = new Set(state.manifest.fileKeys.filter(
        // Regular entries do not participate in the preserved registry.
        key => key.startsWith("preserved:")
    ).map(key => key.slice("preserved:".length)));
    const owned = [];
    let registry;
    let version;
    if (hashes.size) {
        importStatus.textContent = "Verifying registry ownership before deletion…";
        const { folder, file } = await findPreservedRegistry(requestSession);
        if (file) {
            registry = { folder, file };
            version = await readPreservedRegistrySnapshot(registry, requestSession);
            const members = new Set(state.files.map(item => item.id));
            for (const entry of registry.entries.values()) {
                const original = state.valid.get(importFileKey(entry.sha256, true));
                if (entry.batchId === state.batch.id) {
                    if (!hashes.has(entry.sha256) || original?.id !== entry.fileId) {
                        throw new Error("Deletion is blocked because registry ownership could not be verified.");
                    }
                    owned.push(entry);
                } else if (members.has(entry.fileId) || (hashes.has(entry.sha256) && original)) {
                    throw new Error("Deletion is blocked because a preserved file is registered to another batch.");
                }
            }
            const [parent, item] = preservedRegistryPath(registry);
            await checkImportPath([parent, { ...item, version }], requestSession, owned.length ? "canEdit" : undefined);
        }
    }
    await checkImportItem(state.plan, state.batch.id, requestSession);
    await checkUnfinishedContents(state, requestSession);
    await checkImportPath(batchPath, requestSession, "canTrash");
    importStatus.textContent = "Moving the unfinished import to trash…";
    await trashUnfinishedItem(state.batch, requestSession);
    if (!owned.length) {
        return;
    }

    try {
        for (const entry of owned) {
            const file = await requestImportDrive(
                `${driveApi}/files/${encodeURIComponent(entry.fileId)}?fields=id,parents,trashed`, requestSession
            );
            if (file.id !== entry.fileId || file.trashed !== true || !file.parents?.includes(state.batch.id)) {
                throw new Error("Drive did not confirm trashing a registered original in the batch.");
            }
        }
        for (const entry of owned) {
            registry.entries.delete(entry.sha256);
        }
        importStatus.textContent = "Updating the preserved files registry…";
        await writePreservedRegistry(registry, version, requestSession);
    } catch {
        throw new Error("The batch was moved to trash, but registry cleanup could not be confirmed. Use Check preserved files to retry.");
    }
}


// Finalize a complete batch or resume it with exactly the original missing files.
async function finishUnfinishedBatch(state, batchPath, selection, requestSession) {
    const { batch, plan, ticket, manifest, valid, invalid } = state;
    if (state.unexpected) {
        throw new Error("This batch contains unexpected or duplicate items. Review it in Drive.");
    }
    if (selection?.length) {
        importStatus.textContent = "Calculating hashes for the selected files…";
    }
    const selected = selection ? await matchUnfinishedSelection(selection, state) : new Map();
    importStatus.textContent = "Verifying files and finalizing the import…";
    const missing = manifest.fileKeys.filter(
        // Invalid originals also require the exact original selection.
        key => !valid.has(key)
    );
    if (missing.some(
        // Do not upload preserved photos from older plans that allowed them.
        key => key.startsWith("preserved:") && state.specs.has(key) && !canPreserveImportFile(state.specs.get(key).mimeType)
    )) {
        throw new Error("This older plan requests a preserved photo. Photos can only be uploaded as regular imports.");
    }
    if (missing.some(
        // A manual resume may only fill missing entries with matching original bytes.
        key => !selected.has(key)
    )) {
        throw new Error("The batch has missing or invalid originals. Select the matching original files using Resume.");
    }
    const hasPreserved = manifest.fileKeys.some(
        // Regular-only batches never access the registry.
        key => key.startsWith("preserved:")
    );
    if (ticket) {
        await retireUploadPlan(batchPath, plan, ticket, [...valid.values()], requestSession, {
            // Check the saved settings and registry before the shared cleanup step.
            async verifyBeforeCleanup(saved) {
                if (manifest.details
                    && importMetadataKeys.some(
                        // A stored ticket must agree with the original import settings.
                        key => (saved[key] ?? null) !== (manifest.details[key] ?? null)
                    )) {
                    throw new Error("The ticket settings do not match the unfinished import.");
                }
                const originals = new Map([...valid.values()].map(
                    // Confirm the ticket describes the actual original names and types.
                    file => [file.id, file]
                ));
                if (saved.files.some(
                    // The shared verifier has already confirmed that each file ID exists.
                    entry => entry.name !== originals.get(entry.fileId).name
                        || entry.mimeType !== originals.get(entry.fileId).mimeType
                )) {
                    throw new Error("The ticket file details do not match the originals.");
                }
                if (hasPreserved) {
                    importStatus.textContent = "Verifying the preserved files registry…";
                    const { folder, file } = await findPreservedRegistry(requestSession);
                    const registry = { folder, file, hashes: new Set() };
                    if (file) {
                        await readPreservedHashes(registry, requestSession);
                    }
                    for (const key of manifest.fileKeys) {
                        if (key.startsWith("preserved:")) {
                            const hash = key.slice("preserved:".length);
                            const entry = registry.entries?.get(hash);
                            if (!registry.hashes.has(hash)
                                || (entry && (entry.fileId !== valid.get(key)?.id || entry.batchId !== batch.id))) {
                                throw new Error("The existing ticket has an unverified preserved registry entry. The plan was kept.");
                            }
                        }
                    }
                }
                await checkUnfinishedContents(state, requestSession);
            }
        });
        return;
    }
    if (!manifest.details || !state.specs.size) {
        throw new Error("This older plan has no saved import settings. Use the normal upload form with the original files and settings.");
    }

    const registry = hasPreserved ? await openPreservedRegistry(requestSession) : null;
    for (const key of missing) {
        if (key.startsWith("preserved:") && registry.hashes.has(key.slice("preserved:".length))) {
            throw new Error("A missing or invalid preserved file is already registered. Its ownership cannot be verified safely.");
        }
    }
    const regular = missing.filter(
        // Only regular originals use queue-wide duplicate checking.
        key => !key.startsWith("preserved:")
    ).map(
        // The shared inventory uses the selected bytes' size and SHA-256.
        key => ({ file: selected.get(key), hash: key, keepOriginal: false })
    );
    if (regular.length) {
        const { pendingRegular } = await inspectImportQueue(batchPath.slice(0, -1), regular, null, null,
            requestSession, null, batch.id);
        if (pendingRegular.size) {
            throw new Error("Another pending batch already contains a missing regular file. This batch was kept.");
        }
    }
    await checkImportPath([...batchPath.slice(0, -1), batch], requestSession, "canAddChildren");
    await checkUnfinishedContents(state, requestSession);
    for (const [key, file] of invalid) {
        // A changed file is replaceable only when still identified as the planned original in this batch.
        await checkImportPath([...batchPath, file], requestSession, "canTrash");
        requestSession.reservedImportIds.delete(`${batch.id}/${key}`);
        await trashUnfinishedItem(file, requestSession);
    }

    const documents = manifest.fileKeys.map(key => {
        const keepOriginal = key.startsWith("preserved:");
        return {
            file: selected.get(key), hash: key.replace(/^preserved:/, ""), keepOriginal,
            mimeType: state.specs.get(key).mimeType,
            alsoImportAsRegular: state.specs.get(key).alsoImportAsRegular ?? (
                state.specs.has(key.replace(/^preserved:/, ""))
                    && state.specs.has(importFileKey(key.replace(/^preserved:/, ""), true))
            )
        };
    });
    const registryFolderId = registry && !registry.file ? registry.folder.id : null;
    await reserveImportIds(batchPath.at(-2).id, batch.appProperties.importHash, batch.id,
        ["ticket", ...missing], registryFolderId, requestSession);
    await completeImportBatch(batchPath, plan, documents, valid, registry, manifest.details,
        batch.appProperties.importHash, requestSession, async confirmed => {
            await checkUnfinishedPlan(batchPath, plan, requestSession);
            const originals = new Set(confirmed.map(
                // Identify the exact originals before creating the final ticket.
                file => file.id
            ));
            const currentFiles = await findImportFiles(`'${batch.id}' in parents`, "id", requestSession);
            if (currentFiles.length !== originals.size + 1 || currentFiles.some(
                // Reject a concurrent ticket, extra files or changes to batch membership.
                file => file.id !== plan.id && !originals.has(file.id)
            )) {
                throw new Error("The batch contents changed before finalization. Check unfinished imports again.");
            }
        });
}


// Serialize manual actions with uploads and keep stale results out of a new session.
async function runImportManagementAction(action, status = importStatus, progress) {
    const requestSession = session;
    if (importFields.disabled || checkUnfinishedImportsButton.disabled || !isSessionActive(requestSession)
        || !requestSession.canUpload) {
        return;
    }
    importFields.disabled = true;
    setImportAccessControlsDisabled(true);
    if (progress) {
        status.textContent = progress;
    }
    try {
        await navigator.locks.request(
            `document-import-queue-${requestSession.rootFolderId}`,
            { signal: requestSession.controller.signal },
            // Resolve and validate the queue only once the shared import lock is held.
            async () => {
                requestSession.importProgressStatus = status;
                try {
                    await action(requestSession);
                } finally {
                    delete requestSession.importProgressStatus;
                }
            }
        );
    } catch (error) {
        if (isSessionActive(requestSession)) {
            status.textContent = error.message;
        }
    } finally {
        if (isSessionActive(requestSession)) {
            importFields.disabled = false;
            setImportAccessControlsDisabled(false);
        }
    }
}


// Show only text from Drive and keep each file input scoped to its own batch.
function renderUnfinishedBatch(state) {
    const { batch, manifest, specs, valid, invalid, ticket, unexpected } = state;
    const section = document.createElement("section");
    const title = document.createElement("h3");
    title.textContent = batch.name;
    const details = document.createElement("p");
    details.textContent = [
        manifest.createdAt?.slice?.(0, 10) ?? batch.name.slice(0, 10),
        manifest.details && importSubjectPath(manifest.details),
        ticket && "Ticket exists",
        unexpected && "Unexpected or duplicate items"
    ].filter(Boolean).join(" · ");
    const list = document.createElement("ul");
    for (const key of manifest.fileKeys) {
        const planned = specs.get(key);
        const file = planned ?? valid.get(key) ?? invalid.get(key);
        const item = document.createElement("li");
        const status = valid.has(key) ? "Verified" : invalid.has(key) ? "Invalid" : "Missing";
        item.textContent = [
            file?.name ?? "Original filename unavailable",
            file?.size != null && `${file.size} bytes`,
            key.startsWith("preserved:") ? "Keep original" : "Regular",
            status
        ].filter(Boolean).join(" · ");
        list.append(item);
    }
    section.append(title, details, list);
    if (!specs.size) {
        const message = document.createElement("p");
        message.textContent = "This older plan may not contain original filenames or settings. Use the normal upload form to retry if needed.";
        section.append(message);
    }

    const inputLabel = document.createElement("label");
    inputLabel.textContent = "Select the original files again ";
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = document.getElementById("import-documents").accept;
    input.disabled = !specs.size || Boolean(ticket);
    inputLabel.append(input);
    section.append(inputLabel);

    for (const label of ["Verify & finalize", "Resume", "Delete import"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = label;
        button.disabled = unexpected || (label === "Delete import" && Boolean(ticket))
            || (label === "Resume" && (!specs.size || Boolean(ticket)));
        // Confirm deletion explicitly and re-read the chosen batch before any mutation.
        button.addEventListener("click", () => {
            if (label === "Delete import" && !window.confirm(`Move unfinished import "${batch.name}" and its contents to the trash?`)) {
                return;
            }
            const selection = label === "Resume" ? [...input.files] : null;
            runImportManagementAction(async requestSession => {
                const queuePath = getImportQueuePath(requestSession);
                const current = await checkImportPath([...queuePath, batch], requestSession);
                const fresh = await inspectUnfinishedBatch(current, requestSession, importStatus);
                if (fresh.plan.id !== state.plan.id || fresh.plan.version !== state.plan.version) {
                    throw new Error("The upload plan changed. Check unfinished imports again.");
                }
                const batchPath = [...queuePath, label === "Delete import" ? current : batch];
                if (label === "Delete import") {
                    await deleteUnfinishedBatch(fresh, batchPath, requestSession);
                } else {
                    await finishUnfinishedBatch(fresh, batchPath, selection, requestSession);
                }
                if (isSessionActive(requestSession)) {
                    section.remove();
                    importStatus.textContent = label === "Delete import" ? "Unfinished import moved to trash." : "Import finalized.";
                }
            }, importStatus, "Checking the selected import…");
        });
        section.append(button);
    }
    return section;
}


// Find plans only after the user asks, querying groups of pending folder IDs.
checkUnfinishedImportsButton.addEventListener("click", () => {
    const hours = Number(unfinishedImportRange.value);
    const searchTime = Date.now();
    const dateFilter = hours
        ? ` and createdTime >= '${new Date(searchTime - hours * 60 * 60 * 1000).toISOString()}'`
            + ` and createdTime <= '${new Date(searchTime).toISOString()}'`
        : "";
    unfinishedImports.replaceChildren();
    runImportManagementAction(async requestSession => {
        const queuePath = getImportQueuePath(requestSession);
        await checkImportPath(queuePath, requestSession);
        const queue = queuePath.at(-1);
        unfinishedImportSummary.textContent = "Searching for batch folders…";
        const batches = await findImportFiles(
            `'${queue.id}' in parents and mimeType = '${folderMimeType}'${dateFilter}`, "id,name,mimeType,appProperties", requestSession
        );
        let count = 0;
        for (let offset = 0; offset < batches.length; offset += 20) {
            const group = batches.slice(offset, offset + 20);
            const parents = group.map(
                // Constrain the search to direct children of known pending batches.
                batch => `'${batch.id}' in parents`
            ).join(" or ");
            unfinishedImportSummary.textContent = "Searching for unfinished batches…";
            const plans = await findImportFiles(`(${parents}) and name = 'upload-plan.json'`, "parents", requestSession);
            const batchIds = new Set(plans.flatMap(
                // Handle multiple hits in a batch with a single detailed inspection.
                plan => plan.parents ?? []
            ));
            for (const batch of group) {
                if (!batchIds.has(batch.id)) {
                    continue;
                }
                try {
                    const state = await inspectUnfinishedBatch(batch, requestSession, unfinishedImportSummary);
                    if (isSessionActive(requestSession)) {
                        unfinishedImports.append(renderUnfinishedBatch(state));
                    }
                } catch (error) {
                    if (isSessionActive(requestSession)) {
                        const message = document.createElement("p");
                        message.textContent = `${batch.name}: ${error.message}`;
                        unfinishedImports.append(message);
                    }
                }
                count++;
            }
        }
        if (isSessionActive(requestSession)) {
            unfinishedImportSummary.textContent = count ? `Unfinished batches found: ${count}.` : "No unfinished imports found.";
        }
    }, unfinishedImportSummary, "Checking unfinished imports…");
});
