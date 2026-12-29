const assistantPrompt = "Read the project instructions and process all pending SchoolSync imports.";
const assistantSettingsButton = document.getElementById("open-ai-assistant-settings");
const assistantSettings = document.getElementById("ai-assistant-settings");
const assistantForm = document.getElementById("ai-assistant-form");
const assistantUrlInput = document.getElementById("ai-assistant-url");
const projectInstructions = document.getElementById("ai-project-instructions");
const copyProjectInstructions = document.getElementById("copy-ai-project-instructions");
const projectCopyStatus = document.getElementById("copy-ai-project-status");
const assistantError = document.getElementById("ai-assistant-error");
const processImportsButton = document.getElementById("process-imports");
const processImportsStatus = document.getElementById("process-imports-status");

// Use only the verified Drive account and the root attached to the active session.
function assistantStorageKey() {
    const owner = session;
    const rootId = owner?.root?.id;
    if (!isSessionActive(owner) || !owner.canRead || !isLibraryId(owner.accountId) || !isLibraryId(rootId)) return null;
    return `schoolsync.aiAssistantUrl.${owner.accountId}.${rootId}`;
}

// Reset the visible configuration whenever the account or library changes.
function syncAssistantAvailability() {
    assistantSettings.close();
    assistantUrlInput.value = "";
    assistantError.textContent = "";
    processImportsStatus.textContent = "";
    const unavailable = !assistantStorageKey();
    assistantSettingsButton.disabled = unavailable;
    processImportsButton.disabled = unavailable;
    assistantSettingsButton.title = !unavailable ? ""
        : !session?.root ? "Open a SchoolSync library first."
        : session.accountId === null ? "Google Drive account verification failed. Check Drive access and refresh the workspace."
        : "Waiting for Google Drive account verification.";
}

// Require an HTTPS project link and validate the home path for ChatGPT.
function validateAssistantUrl(value) {
    if (!/^https:\/\/[^/]/i.test(value) || /[\s\\]/u.test(value)) return null;
    try {
        const url = new URL(value);
        if (url.protocol !== "https:" || !url.hostname || url.username || url.password) return null;
        if (["chatgpt.com", "www.chatgpt.com"].includes(url.hostname) && !/^\/g\/g-p-[A-Za-z0-9_-]+\/project\/?$/.test(url.pathname)) {
            return null;
        }
        return url;
    } catch {
        return null;
    }
}

// Show the stored link for editing, even if it needs correction.
assistantSettingsButton.addEventListener("click", async () => {
    const key = assistantStorageKey();
    if (!key) return;
    assistantError.textContent = "";
    projectCopyStatus.textContent = "";
    assistantUrlInput.value = "";
    try {
        assistantUrlInput.value = localStorage.getItem(key) ?? "";
    } catch {
        assistantError.textContent = "Could not read the project URL. Check your browser’s site storage permissions.";
    }
    assistantSettings.showModal();
    if (projectInstructions.value || projectInstructions.getAttribute("aria-busy") === "true") return;
    projectInstructions.setAttribute("aria-busy", "true");
    try {
        const response = await fetch("templates/project_instructions.txt");
        if (!response.ok) throw new Error("Project instructions unavailable.");
        const instructions = (await response.text()).trim();
        if (!instructions) throw new Error("Project instructions are empty.");
        projectInstructions.value = instructions;
        copyProjectInstructions.disabled = false;
    } catch {
        projectCopyStatus.textContent = "Could not load the project instructions. Reopen these settings to try again.";
    } finally {
        projectInstructions.removeAttribute("aria-busy");
    }
});

// Close the settings dialog without saving.
document.getElementById("close-ai-assistant-settings").addEventListener("click", () => assistantSettings.close());

// Validate and save the local preference, or remove it when cleared.
assistantForm.addEventListener("submit", event => {
    event.preventDefault();
    const key = assistantStorageKey();
    if (!key || !assistantSettings.open) return;
    const value = assistantUrlInput.value.trim();
    const url = validateAssistantUrl(value);
    if (value && !url) {
        assistantError.textContent = "Enter an HTTPS link to the project home.";
        assistantUrlInput.focus();
        return;
    }
    try {
        if (url) localStorage.setItem(key, url.href);
        else localStorage.removeItem(key);
    } catch {
        assistantError.textContent = "Could not save the project URL. Check your browser’s site storage permissions.";
        return;
    }
    processImportsStatus.textContent = "";
    assistantSettings.close();
});

// Copy the project instructions or select them for manual copying.
copyProjectInstructions.addEventListener("click", async () => {
    try {
        await navigator.clipboard.writeText(projectInstructions.value);
        projectCopyStatus.textContent = "Project instructions copied.";
    } catch {
        projectInstructions.focus();
        projectInstructions.select();
        projectCopyStatus.textContent = "Could not access the clipboard. Copy the selected instructions manually.";
    }
});

// Open the project home with the processing prompt in a new tab.
processImportsButton.addEventListener("click", () => {
    const key = assistantStorageKey();
    if (!key) return;
    let savedUrl;
    try {
        savedUrl = localStorage.getItem(key);
    } catch {
        processImportsStatus.textContent = "Could not read the project URL. Check your browser’s site storage permissions.";
        return;
    }
    const url = validateAssistantUrl(savedUrl ?? "");
    if (!url) {
        processImportsStatus.textContent = savedUrl
            ? "The saved project URL is invalid. Enter a valid HTTPS URL in Settings → AI assistant."
            : "Set a project URL in Settings → AI assistant first.";
        return;
    }

    processImportsStatus.textContent = "";
    url.searchParams.set("q", assistantPrompt);
    window.open(url.href, "_blank", "noopener,noreferrer");
});
