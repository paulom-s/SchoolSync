const preservedMaintenance = document.getElementById("preserved-maintenance");
const preservedSearch = document.getElementById("preserved-search");
const preservedSubject = document.getElementById("preserved-subject");
const preservedSubjectDetail = document.getElementById("preserved-subject-detail");
const preservedFileList = document.getElementById("preserved-file-list");
const preservedSummary = document.getElementById("preserved-summary");
const checkSelectedPreserved = document.getElementById("check-selected-preserved");
const checkAllPreserved = document.getElementById("check-all-preserved");


// Populate a local filter while retaining its current value when available.
function setPreservedFilter(select, values) {
    const current = select.value;
    select.replaceChildren(new Option("All", ""));
    for (const value of [...new Set(values)].sort(nameCollator.compare)) {
        select.add(new Option(value ?? "None", value ?? "-"));
    }
    select.value = [...select.options].some(
        // Clear only invalidated filter values.
        option => option.value === current
    ) ? current : "";
}


// Find visible entries locally using the saved subject and sub-subject.
function visiblePreservedEntries(state) {
    const search = preservedSearch.value.trim().toLocaleLowerCase();
    return [...state.registry.entries.values()].filter(
        // Case-insensitive filename search needs no Drive request.
        entry => (!preservedSubject.value || entry.subject === preservedSubject.value)
            && (!preservedSubjectDetail.value || (entry.subSubject ?? "-") === preservedSubjectDetail.value)
            && entry.name.toLocaleLowerCase().includes(search)
    );
}


// Render registry rows as text and retain selection across filter changes.
function renderPreservedMaintenance(state) {
    const entries = [...state.registry.entries.values()];
    setPreservedFilter(preservedSubject, entries.map(
        // Use the original import subject even after a Drive move.
        entry => entry.subject
    ));
    setPreservedFilter(preservedSubjectDetail, entries.filter(
        // Show only sub-subjects available under the selected subject.
        entry => !preservedSubject.value || entry.subject === preservedSubject.value
    ).map(entry => entry.subSubject));
    preservedFileList.replaceChildren();
    for (const entry of visiblePreservedEntries(state)) {
        const row = document.createElement("li");
        const label = document.createElement("label");
        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = state.selected.has(entry.sha256);
        // Keep the selection keyed by hash, independent of filters or filename changes.
        checkbox.addEventListener("change", () => {
            if (checkbox.checked) {
                state.selected.add(entry.sha256);
            } else {
                state.selected.delete(entry.sha256);
            }
            checkSelectedPreserved.disabled = !state.selected.size;
        });
        label.append(checkbox, ` ${entry.name} · ${entry.subject}${entry.subSubject ? ` / ${entry.subSubject}` : ""}`);
        row.append(label);
        preservedFileList.append(row);
    }
    checkSelectedPreserved.disabled = !state.selected.size;
    checkAllPreserved.disabled = !entries.length;
}


// Query a registered file directly and distinguish verified trash from ambiguous errors.
async function checkRegisteredFile(entry, requestSession) {
    try {
        const file = await requestImportDrive(
            `${driveApi}/files/${encodeURIComponent(entry.fileId)}?fields=id,name,trashed&supportsAllDrives=true`,
            requestSession
        );
        if (file.id !== entry.fileId || typeof file.trashed !== "boolean" || typeof file.name !== "string" || !file.name) {
            return { issue: "Drive did not confirm the file identity or status." };
        }
        return file;
    } catch (error) {
        return { issue: error.message };
    }
}


// Check selected IDs in groups of four and commit confirmed changes together.
async function maintainPreservedEntries(state, entries, requestSession) {
    if (!state.version) {
        throw new Error("Open Check preserved files again before making more changes.");
    }
    const registry = { ...state.registry, entries: new Map(state.registry.entries) };
    let renamed = 0;
    let removed = 0;
    let issues = 0;
    const issueMessages = new Set();
    for (let offset = 0; offset < entries.length && isSessionActive(requestSession); offset += 4) {
        const group = entries.slice(offset, offset + 4);
        const results = await Promise.all(group.map(
            // Limit parallel Drive requests and keep each result paired with its registered entry.
            entry => checkRegisteredFile(entry, requestSession)
        ));
        for (const [index, result] of results.entries()) {
            const entry = group[index];
            if (result.issue) {
                issues++;
                issueMessages.add(result.issue);
            } else if (result.trashed) {
                registry.entries.delete(entry.sha256);
                removed++;
            } else if (entry.name !== result.name) {
                registry.entries.set(entry.sha256, { ...entry, name: result.name });
                renamed++;
            }
        }
    }
    if (!isSessionActive(requestSession)) {
        return;
    }
    if (renamed || removed) {
        preservedSummary.textContent = "Updating the preserved files registry…";
        const version = state.version;
        state.version = null;
        const saved = await writePreservedRegistry(registry, version, requestSession);
        state.version = saved.id === registry.file.id ? saved.version : null;
        state.registry = registry;
        for (const hash of state.selected) {
            if (!registry.entries.has(hash)) {
                state.selected.delete(hash);
            }
        }
    }
    preservedSummary.textContent =
        `Checked: ${entries.length}. Renamed: ${renamed}. Trashed entries removed: ${removed}. Issues retained: ${issues}.`
        + (issues ? ` ${[...issueMessages].join(" ")}` : "");
    renderPreservedMaintenance(state);
}


// Open the maintenance panel and read its snapshot only on request.
document.getElementById("check-preserved-files").addEventListener("click", () => {
    preservedMaintenance.hidden = true;
    runImportManagementAction(async requestSession => {
        requestSession.preservedMaintenance = null;
        const { folder, file } = await findPreservedRegistry(requestSession);
        const registry = { folder, file, entries: new Map() };
        const version = file ? await readPreservedRegistrySnapshot(registry, requestSession) : null;
        if (!isSessionActive(requestSession)) {
            return;
        }
        if (file && !file.isAppAuthorized && file.capabilities?.canEdit) {
            authorizePreservedButton.hidden = false;
        }
        const state = { registry, version, selected: new Set() };
        requestSession.preservedMaintenance = state;
        preservedSearch.value = "";
        preservedSubject.value = "";
        preservedSubjectDetail.value = "";
        preservedMaintenance.hidden = false;
        preservedSummary.textContent = registry.entries.size
            ? `Registered files: ${registry.entries.size}.`
            : "No preserved files found.";
        renderPreservedMaintenance(state);
    }, preservedSummary, "Loading preserved_files.json...");
});

for (const filter of [preservedSearch, preservedSubject, preservedSubjectDetail]) {
    // Update the visible list without querying Drive.
    filter.addEventListener("input", () => {
        const state = session?.preservedMaintenance;
        if (state) {
            renderPreservedMaintenance(state);
        }
    });
}

// Keep Enter in the local search from submitting the surrounding upload form.
preservedSearch.addEventListener("keydown", event => {
    if (event.key === "Enter") {
        event.preventDefault();
    }
});

// Add all visible files to the current selection.
document.getElementById("select-visible-preserved").addEventListener("click", () => {
    const state = session?.preservedMaintenance;
    if (state) {
        for (const entry of visiblePreservedEntries(state)) {
            state.selected.add(entry.sha256);
        }
        renderPreservedMaintenance(state);
    }
});

for (const button of [checkSelectedPreserved, checkAllPreserved]) {
    // Run maintenance only after the user explicitly requests a check.
    button.addEventListener("click", () => {
        runImportManagementAction(async requestSession => {
            const state = requestSession.preservedMaintenance;
            if (state) {
                const entries = [...state.registry.entries.values()].filter(
                    // Check all includes entries hidden by the local filters.
                    entry => button === checkAllPreserved || state.selected.has(entry.sha256)
                );
                await maintainPreservedEntries(state, entries, requestSession);
            }
        }, preservedSummary, "Checking preserved files...");
    });
}
