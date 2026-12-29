const librarySearch = document.getElementById("library-search");
const searchForm = document.getElementById("library-search-form");
const searchQuery = document.getElementById("library-search-query");
const searchStatus = document.getElementById("library-search-status");
const searchResults = document.getElementById("library-search-results");
const searchCount = document.getElementById("library-search-count");
const searchMore = document.getElementById("library-search-more");
const searchIssues = document.getElementById("library-search-issues");
const initialSearchResultCount = 15;
let searchRequest = 0;

// Clear the previous result count, validation details and expanded view.
function clearSearchResults() {
    searchCount.textContent = "";
    searchIssues.hidden = true;
    searchIssues.open = false;
    searchIssues.querySelector("ul").replaceChildren();
    searchResults.replaceChildren();
    searchResults.classList.remove("expanded");
    searchMore.hidden = true;
    searchMore.onclick = null;
}

// Clear private results and invalidate pending work when the library changes.
function resetLibrarySearch(visible = false) {
    searchRequest++;
    librarySearch.hidden = !visible;
    searchForm.reset();
    searchStatus.textContent = "";
    clearSearchResults();
}

// Fold case and diacritics before comparing labels and search terms.
function normalizeSearch(text) {
    return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
}

// Extract an opaque ID from supported Google file links without opening index URLs.
function searchTarget(value) {
    if (!googleFileLink(value, ["https://drive.google.com", "https://docs.google.com"])) return null;
    const url = new URL(value);
    const shareSource = url.searchParams.get("usp");
    // Discard only recognized sharing parameters before checking the URL structure.
    if (["sharing", "drive_link"].includes(shareSource) && url.searchParams.getAll("usp").length === 1) {
        url.searchParams.delete("usp");
    }
    if (url.origin === "https://docs.google.com") {
        const native = /^\/(document|spreadsheets|presentation)\/(?:u\/\d+\/)?d\/([\w-]+)\/(?:edit|view)\/?$/.exec(url.pathname);
        if (!native) return null;
        const [family, id] = native.slice(1);
        // Only allow navigation parameters belonging to this editor.
        const queries = {
            document: /^\?tab=t\.[\w-]+$/,
            spreadsheets: /^\?gid=\d+$/,
            presentation: /^\?slide=[\w.-]+$/
        };
        const fragments = {
            document: /^#(?:heading|bookmark)=[\w.-]+$/,
            spreadsheets: /^#gid=\d+$/,
            presentation: /^#slide=[\w.-]+$/
        };
        if ((url.search && !queries[family].test(url.search)) || (url.hash && !fragments[family].test(url.hash))) return null;
        return { id, folder: false };
    }
    if (url.hash) return null;
    const match = /^\/(?:drive\/folders\/([\w-]+)|file\/d\/([\w-]+)\/view)\/?$/.exec(url.pathname);
    if (match && !url.search) {
        return { id: match[1] ?? match[2], folder: Boolean(match[1]) };
    }
    const id = url.searchParams.get("id");
    if (url.pathname === "/open" && url.search === "?id=" + id && isLibraryId(id)) {
        return { id, folder: null };
    }
    return null;
}

// Parse current index entries and report why each malformed row was rejected.
function parseSearchIndex(data, structural) {
    const keys = structural ? ["version", "title", "instructions", "entries", "notes"] : ["version", "title", "instructions", "entries"];
    if (!hasLibraryKeys(data, keys)) throw new Error("Expected top-level fields: " + keys.join(", ") + ".");
    if (data.version !== 1) throw new Error("Expected version 1.");
    if (typeof data.title !== "string" || typeof data.instructions !== "string") {
        throw new Error("title and instructions must be strings.");
    }
    if (!Array.isArray(data.entries) || (structural && !Array.isArray(data.notes))) {
        throw new Error(structural ? "entries and notes must be arrays." : "entries must be an array.");
    }

    const entries = [];
    const issues = [];
    const seen = new Set();
    const labelKey = structural ? "label" : "section";
    const rowKeys = structural ? ["label", "depth", "url"] : ["section", "description", "url"];
    for (const [index, entry] of data.entries.entries()) {
        const label = entry?.[labelKey];
        const target = typeof entry?.url === "string" && searchTarget(entry.url);
        const hasNote = structural && entry != null && Object.hasOwn(entry, "note");
        let issue;
        if (!hasLibraryKeys(entry, hasNote ? [...rowKeys, "note"] : rowKeys)) {
            issue = "Expected " + rowKeys.join(", ") + (structural ? ", with optional note." : ".");
        } else if (typeof label !== "string" || !normalizeSearch(label)) issue = labelKey + " must be a nonempty string.";
        else if (structural && (!Number.isSafeInteger(entry.depth) || entry.depth < 0)) issue = "depth must be a nonnegative integer.";
        else if (hasNote && typeof entry.note !== "string") issue = "note must be a string when present.";
        else if (!structural && typeof entry.description !== "string") issue = "description must be a string.";
        else if (!target) issue = "url must be a supported direct HTTPS Drive, Docs, Sheets or Slides link.";
        else if (structural && seen.has(target.id)) issue = "Duplicate Drive ID.";
        if (issue) {
            issues.push("Entry " + (index + 1) + ": " + issue);
            continue;
        }
        if (structural) seen.add(target.id);
        entries.push(structural
            ? { ...target, label, depth: entry.depth, note: entry.note }
            : { ...target, section: label, description: entry.description });
    }
    return { entries, issues };
}

// Locate both global indexes with scoped metadata queries and read each independently.
async function loadSearchIndexes(owner) {
    const names = ["__index.json", "__keyword_index.json"];
    const rootId = owner.rootFolderId;
    const parents = await initializationInventory(owner, rootId, ["__system"], searchStatus);
    const system = inventoryComponent(parents, rootId, "__system", folderMimeType);
    if (!system) return names.map(
        // Both index files require the global system folder.
        name => ({ warning: name + " is missing." })
    );
    const files = await initializationInventory(owner, system.id, names, searchStatus);
    return Promise.all(names.map(
        // A missing or malformed index can coexist with a usable sibling.
        async (name, index) => {
            try {
                const file = inventoryComponent(files, system.id, name, "application/json");
                if (!file) return { warning: name + " is missing." };
                const cached = owner.searchIndexes?.get(name);
                if (file.version && cached?.id === file.id && cached.version === file.version) return cached.result;
                const text = await readDrive(`${driveApi}/files/${file.id}?alt=media`, owner, "text",
                    "Could not read " + name, undefined, searchStatus);
                if (text === null) return { warning: name + " could not be read." };
                const { entries, issues } = parseSearchIndex(JSON.parse(text), index === 0);
                const result = { name, entries, issues };
                if (isSessionActive(owner) && file.version) {
                    owner.searchIndexes ??= new Map();
                    owner.searchIndexes.set(name, { id: file.id, version: file.version, result });
                }
                return result;
            } catch (error) {
                const detail = error instanceof SyntaxError ? "Invalid JSON syntax." : error.message;
                return { warning: error instanceof DriveRateLimitError ? detail : name + ": " + detail };
            }
        }
    ));
}

// Compute bounded Levenshtein distance with two rows and stop once no row can match.
function searchEditDistance(term, word, limit) {
    if (Math.abs(term.length - word.length) > limit) return Infinity;
    let previous = Array.from({ length: word.length + 1 },
        // Transforming an empty term takes one insertion per letter.
        (_, index) => index
    );
    let current = new Array(previous.length);
    for (let row = 1; row <= term.length; row++) {
        current[0] = row;
        let minimum = row;
        for (let column = 1; column <= word.length; column++) {
            const substitution = Number(term[row - 1] !== word[column - 1]);
            current[column] = Math.min(previous[column] + 1, current[column - 1] + 1,
                previous[column - 1] + substitution);
            minimum = Math.min(minimum, current[column]);
        }
        if (minimum > limit) return Infinity;
        [previous, current] = [current, previous];
    }
    return previous[word.length] <= limit ? previous[word.length] : Infinity;
}

// Rank literal matches against a set of fields and their word boundaries.
function scoreSearchText(term, words, fields) {
    if (words.includes(term) || fields.includes(term)) return 0;
    if (words.some(
        // Accept word prefixes in any indexed field.
        word => word.startsWith(term)
    ) || fields.some(
        // Also recognize prefixes spanning punctuation.
        field => field.startsWith(term)
    )) return 1;
    return fields.some(
        // Keep literal matching for punctuation in titles and paths.
        field => field.includes(term)
    ) ? 2 : Infinity;
}

// Try bounded typo matches only after literal matching fails.
function scoreSearchTerm(term, words, fields) {
    const literal = scoreSearchText(term, words, fields);
    if (Number.isFinite(literal)) return literal;
    const letters = Array.from(term);
    if (letters.length < 4 || !/^\p{L}+$/u.test(term)) return Infinity;
    const limit = letters.length < 8 ? 1 : 2;
    let distance = Infinity;
    for (const word of words) {
        if (!/^\p{L}+$/u.test(word)) continue;
        const wordLetters = Array.from(word);
        let edits = searchEditDistance(letters, wordLetters, limit);
        // For long words, a single trailing plural s does not consume the typo budget.
        if (!Number.isFinite(edits) && Math.min(letters.length, wordLetters.length) >= 8
            && term.endsWith("s") !== word.endsWith("s")) {
            const singularTerm = term.endsWith("s") ? letters.slice(0, -1) : letters;
            const singularWord = word.endsWith("s") ? wordLetters.slice(0, -1) : wordLetters;
            edits = searchEditDistance(singularTerm, singularWord, limit);
        }
        distance = Math.min(distance, Math.max(1, edits));
        if (distance === 1) break;
    }
    return 2 + distance;
}

// Rebuild indexed locations and rank matches in titles, locations and keyword aliases.
function findSearchResults(indexes, levels, query) {
    const records = new Map();
    const path = [];
    const levelIds = new Set(levels);
    for (const entry of indexes[0].entries ?? []) {
        const depth = levelIds.has(entry.id) ? 0 : entry.depth + 1;
        path.length = Math.min(depth, path.length);
        records.set(entry.id, { ...entry, location: path.join(" / "), keywords: [] });
        if (entry.folder !== false) path.push(entry.label);
    }
    for (const entry of indexes[1].entries ?? []) {
        const record = records.get(entry.id) ?? { ...entry, label: entry.section, location: "", keywords: [] };
        record.keywords.push(entry.section, entry.description);
        records.set(entry.id, record);
    }

    const terms = query.split(/\s+/);
    const matches = [];
    for (const record of records.values()) {
        const title = normalizeSearch(record.label);
        const fields = [title, normalizeSearch(record.location), ...record.keywords.map(normalizeSearch)];
        const titleWords = title.match(/[\p{L}\p{N}]+/gu) ?? [];
        const words = fields.join(" ").match(/[\p{L}\p{N}]+/gu) ?? [];
        let worst = 0;
        let total = 0;
        let nameWorst = 0;
        let nameTotal = 0;
        for (const term of terms) {
            const score = scoreSearchTerm(term, words, fields);
            worst = Math.max(worst, score);
            if (!Number.isFinite(worst)) break;
            total += score;
            const nameScore = scoreSearchText(term, titleWords, [title]);
            nameWorst = Math.max(nameWorst, nameScore);
            nameTotal += nameScore;
        }
        if (!Number.isFinite(worst)) continue;
        const direct = record.depth !== undefined && Number.isFinite(nameWorst);
        const group = direct ? (record.folder === true ? 0 : 1) : worst < 3 ? 2 : 3;
        const exactField = direct ? title === query : fields.includes(query);
        matches.push({ ...record, group, exactField, worst: direct ? nameWorst : worst, total: direct ? nameTotal : total });
    }
    return matches.sort(
        // Use the source of the match first, then its strength within the group.
        (first, second) => first.group - second.group || Number(second.exactField) - Number(first.exactField)
            || first.worst - second.worst || first.total - second.total || nameCollator.compare(first.label, second.label)
    );
}

// Follow only the selected item's live parent chain to the connected library root.
async function resolveSearchPath(owner, match, request, status = searchStatus) {
    const path = [];
    const seen = new Set();
    const root = owner.root;
    let id = match.id;
    const fields = "id,name,parents,trashed,mimeType,size,webViewLink,webContentLink,capabilities(canDownload)";
    while (id !== root.id) {
        if (seen.has(id) || path.length === 64) return null;
        seen.add(id);
        const item = await readDrive(`${driveApi}/files/${id}?fields=${fields}`, owner, "json",
            "Could not verify the search result", undefined, status);
        if (request !== searchRequest || !isSessionActive(owner)) return null;
        if (item?.id !== id || item.trashed !== false || typeof item.name !== "string" || !item.name.trim()
            || item.name.startsWith("__") || !item.mimeType || item.parents?.length !== 1
            || !isLibraryId(item.parents[0])) return null;
        const expectedFolder = path.length ? true : match.folder;
        if (expectedFolder !== null && expectedFolder !== (item.mimeType === folderMimeType)) return null;
        path.unshift(item);
        id = item.parents[0];
    }
    return path.length ? [root, ...path] : null;
}

// Reuse the library breadcrumb, reader and permission-aware actions after verification.
async function openSearchResult(owner, match, row, button) {
    const request = ++searchRequest;
    button.disabled = true;
    searchStatus.textContent = "Verifying result in Drive…";
    try {
        const path = await resolveSearchPath(owner, match, request);
        if (request !== searchRequest || !isSessionActive(owner)) return;
        if (!path) {
            searchStatus.textContent = "This result is no longer available in the library.";
            return;
        }
        const file = path.at(-1);
        searchStatus.textContent = "";
        if (file.mimeType === folderMimeType) {
            if (path.length === 2 && owner.libraryCatalog?.levels.some(
                // Match the standard workspace action for direct levels.
                level => level.id === file.id
            )) await refreshWorkspace(owner, false, file.id);
            else await listFolderContents(path);
            if (request === searchRequest && isSessionActive(owner)) resetLibrarySearch(true);
        } else if (viewerKind(file) && file.capabilities?.canDownload !== false) {
            openDocument(file, button, path[1].id);
        } else {
            const actions = document.createElement("div");
            renderFileActions(actions, file, path[1].id);
            row.lastElementChild.replaceWith(actions);
        }
    } catch (error) {
        if (request === searchRequest && isSessionActive(owner)) searchStatus.textContent = error.message;
    } finally {
        button.disabled = false;
    }
}

// Render index text as text nodes and wire validated target IDs to the existing browser.
function renderSearchResults(owner, matches) {
    const fragment = document.createDocumentFragment();
    for (const result of matches) {
        const row = document.createElement("li");
        const description = document.createElement("div");
        const title = document.createElement("strong");
        const location = document.createElement("small");
        const button = document.createElement("button");
        title.textContent = result.label;
        location.textContent = result.location || (result.depth === undefined ? "Location unavailable" : owner.root.name);
        button.textContent = result.folder === true ? "Open folder" : "Open";
        button.setAttribute("aria-label", button.textContent + " " + result.label);
        // Verify the live path before using a result.
        button.addEventListener("click", () => openSearchResult(owner, result, row, button));
        description.append(title, location);
        row.append(description, button);
        fragment.append(row);
    }
    searchResults.append(fragment);
}

// Query only after submission and share overlapping index requests within the session.
searchForm.addEventListener("submit", async event => {
    event.preventDefault();
    const request = ++searchRequest;
    const owner = session;
    clearSearchResults();
    const query = normalizeSearch(searchQuery.value);
    searchStatus.textContent = query ? "" : "Enter a search term.";
    if (!query || !isSessionActive(owner) || !owner.root) return;

    searchStatus.textContent = "Searching library…";
    try {
        if (!owner.searchLookup) {
            const lookup = loadSearchIndexes(owner);
            owner.searchLookup = lookup;
            // Keep a complete snapshot until the user refreshes the workspace.
            const release = () => { if (owner.searchLookup === lookup) owner.searchLookup = null; };
            lookup.then(
                // Allow incomplete searches to retry without redownloading unchanged files.
                indexes => {
                    if (indexes.some(
                        // Warnings indicate an incomplete snapshot.
                        index => index.warning
                    )) release();
                },
                release
            );
        }
        const indexes = await owner.searchLookup;
        if (request !== searchRequest || !isSessionActive(owner)) return;
        const levels = owner.rootFolders ?? owner.libraryCatalog?.levels ?? [];
        const matches = findSearchResults(indexes, levels.map(
            // Identify levels by ID since levels and subjects both start at depth zero.
            level => level.id
        ), query);
        renderSearchResults(owner, matches.slice(0, initialSearchResultCount));
        if (matches.length > initialSearchResultCount) {
            searchMore.hidden = false;
            // Expand locally and focus the first newly revealed action.
            searchMore.onclick = () => {
                searchResults.classList.add("expanded");
                renderSearchResults(owner, matches.slice(initialSearchResultCount));
                searchMore.hidden = true;
                searchMore.onclick = null;
                searchResults.children[initialSearchResultCount]?.querySelector("button")?.focus();
            };
        }
        searchCount.textContent = matches.length + (matches.length === 1 ? " result." : " results.");
        const warnings = [];
        const issueList = searchIssues.querySelector("ul");
        for (const index of indexes) {
            if (index.warning) warnings.push(index.warning);
            if (!index.issues?.length) continue;
            warnings.push(index.name + " contains invalid entries (" + index.issues.length + ").");
            for (const issue of index.issues) {
                const row = document.createElement("li");
                row.textContent = index.name + " — " + issue;
                issueList.append(row);
            }
        }
        searchIssues.hidden = !issueList.children.length;
        searchStatus.textContent = warnings.join(" ");
    } catch (error) {
        if (request === searchRequest && isSessionActive(owner)) searchStatus.textContent = error.message;
    }
});

// Refresh invalidates the search snapshot without downloading indexes in the background.
document.getElementById("reload-workspace").addEventListener("click", () => {
    if (!session?.root) return;
    session.searchLookup = null;
    resetLibrarySearch(true);
});
