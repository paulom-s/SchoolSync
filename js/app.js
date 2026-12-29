let session = null;
let expirationTimer;
let signInAttempt = 0;
let revokingGoogleAccess = false;
let reconsiderDrivePermissions = false;
const googleConnectionPreference = "schoolsync.googleConnection";
const googleCloudStorageKey = "schoolsync.googleCloud";
const googleCloudSettingsButton = document.getElementById("google-cloud-settings");
const googleCloudDialog = document.getElementById("google-cloud-dialog");
const googleCloudError = document.getElementById("google-cloud-error");
const googleCloudFile = document.getElementById("google-cloud-file");
const exportGoogleCloudButton = document.getElementById("export-google-cloud");
const googleCloudMode = document.getElementById("google-cloud-mode");
const googleCloudPickerFields = document.getElementById("google-cloud-picker-fields");
const googleCloudFields = {
    clientId: {
        input: document.getElementById("google-cloud-client-id"),
        pattern: /^[0-9]+-[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/,
        message: "Enter the OAuth client ID ending in .apps.googleusercontent.com."
    },
    apiKey: {
        input: document.getElementById("google-cloud-api-key"),
        pattern: /^AIza[A-Za-z0-9_-]{35}$/,
        message: "Enter the 39-character Picker API key starting with AIza."
    },
    projectNumber: {
        input: document.getElementById("google-cloud-project-number"),
        pattern: /^[1-9][0-9]{0,18}$/,
        message: "Enter the numeric Google Cloud project number."
    }
};
let googleCloudConfig = null;
const signInButton = document.getElementById("google-sign-in");
const revokeAccessButton = document.getElementById("google-revoke-access");
const grantDrivePermissionsButton = document.getElementById("grant-drive-permissions");
const driveAuthorizationNotice = document.getElementById("drive-authorization-notice");
const driveReadScope = "https://www.googleapis.com/auth/drive.readonly";
const authStatus = document.getElementById("auth-status");
const driveError = document.getElementById("drive-error");
let currentFolderPath = [];
let navigationRequest = 0;
let navigationController;
const folderMimeType = "application/vnd.google-apps.folder";
const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });


const pdfDistribution = new URL("vendor/pdfjs/6.5.438/", window.location.href);
const pdfViewer = document.getElementById("pdf-viewer");
const pdfClose = document.getElementById("pdf-close");
const pdfStatus = document.getElementById("pdf-status");
const pdfPage = document.getElementById("pdf-page");
const pdfControls = pdfViewer.querySelectorAll("[data-page-step], [data-zoom-step], [data-fit]");
const library = document.getElementById("library");
let activePdf = null;


// Validate the exact fields allowed in a saved or imported configuration.
function validateGoogleCloudConfig(values) {
    if (!values || typeof values !== "object" || Array.isArray(values)) {
        return null;
    }
    const keys = Object.keys(values);
    if (keys.length !== 1 && keys.length !== 3) {
        return null;
    }
    const config = {};
    for (const [key, { pattern }] of Object.entries(googleCloudFields)) {
        if (keys.length === 1 && key !== "clientId") {
            continue;
        }
        const value = values[key];
        if (typeof value !== "string" || !pattern.test(value)) {
            return null;
        }
        config[key] = value;
    }
    return config;
}


// Load and validate the saved browser configuration.
function loadGoogleCloudConfig() {
    try {
        return validateGoogleCloudConfig(JSON.parse(localStorage.getItem(googleCloudStorageKey)));
    } catch {
        return null;
    }
}


// Determine the access mode from the validated fields.
function getGoogleCloudMode(config) {
    return config?.apiKey ? "full" : "read-only";
}


// Mask each identifier independently without changing its value.
function setCloudVisibility(button, visible) {
    const input = document.getElementById(button.getAttribute("aria-controls"));
    input.type = visible ? "text" : "password";
    button.setAttribute("aria-label", (visible ? "Hide " : "Show ") + input.labels[0].textContent);
}

const visibilityButtons = googleCloudDialog.querySelectorAll(".credential button");
for (const button of visibilityButtons) {
    // Toggle only the associated field.
    button.addEventListener("click", () => {
        setCloudVisibility(button, button.previousElementSibling.type === "password");
    });
}

// Enable the additional fields only when full access is selected.
function updateGoogleCloudMode() {
    const readOnly = googleCloudMode.value === "read-only";
    googleCloudPickerFields.disabled = readOnly;
    googleCloudError.textContent = "";
}

googleCloudMode.addEventListener("change", updateGoogleCloudMode);


// Show the current values as plain text in the first-run and settings form.
function openGoogleCloudSettings() {
    for (const button of visibilityButtons) setCloudVisibility(button, false);
    for (const [key, { input }] of Object.entries(googleCloudFields)) {
        input.value = googleCloudConfig?.[key] ?? "";
    }
    googleCloudMode.value = getGoogleCloudMode(googleCloudConfig);
    exportGoogleCloudButton.disabled = !googleCloudConfig;
    googleCloudFile.value = "";
    updateGoogleCloudMode();
    googleCloudDialog.showModal();
}


// End the old session when the settings change, including changes from another tab.
function applyGoogleCloudConfig(config) {
    if (JSON.stringify(config) === JSON.stringify(googleCloudConfig)) {
        return;
    }
    googleCloudConfig = config;
    cloudSetup.hidden = Boolean(config);
    exportGoogleCloudButton.disabled = !config;
    disconnect(config ? "Google Cloud settings updated. Sign in with Google." : "Set up Google Cloud to sign in.");
}


// Save or remove configuration before applying it to the current session.
function saveGoogleCloudConfig(config) {
    try {
        if (config) {
            localStorage.setItem(googleCloudStorageKey, JSON.stringify(config));
        } else {
            localStorage.removeItem(googleCloudStorageKey);
        }
    } catch {
        googleCloudError.textContent = "Could not update Google Cloud settings. Check your browser’s site storage permissions.";
        return;
    }
    if (!config || JSON.stringify(config) !== JSON.stringify(googleCloudConfig)) {
        rememberGoogleConnection(false);
    }
    applyGoogleCloudConfig(config);
    googleCloudDialog.close();
}


googleCloudSettingsButton.addEventListener("click", openGoogleCloudSettings);

// Validate the text fields before writing configuration.
document.getElementById("google-cloud-form").addEventListener("submit", (event) => {
    event.preventDefault();
    const config = {};
    for (const [key, { input, pattern, message }] of Object.entries(googleCloudFields)) {
        if (key !== "clientId" && googleCloudMode.value === "read-only") {
            continue;
        }
        const value = input.value.trim();
        if (!pattern.test(value)) {
            googleCloudError.textContent = message;
            input.focus();
            return;
        }
        config[key] = value;
    }
    saveGoogleCloudConfig(config);
});

// Open the browser's file picker for a local configuration file.
document.getElementById("import-google-cloud").addEventListener("click", () => googleCloudFile.click());

// Accept only the current Google Cloud export envelope.
function parsePortableSchoolSyncConfig(json) {
    if (!hasLibraryKeys(json, ["googleCloud"])) return null;
    const { mode, ...values } = json.googleCloud ?? {};
    const config = validateGoogleCloudConfig(values);
    return config && mode === getGoogleCloudMode(config) ? config : null;
}

// Validate the selected file and use the normal save flow after confirmation.
googleCloudFile.addEventListener("change", async () => {
    const file = googleCloudFile.files[0];
    if (!file) {
        return;
    }
    let imported;
    try {
        if (file.size > 2_000_000) {
            throw new Error("Configuration file is too large.");
        }
        imported = parsePortableSchoolSyncConfig(JSON.parse(await file.text()));
    } catch {
        imported = null;
    }
    if (!googleCloudDialog.open || googleCloudFile.files[0] !== file) {
        return;
    }
    googleCloudFile.value = "";
    googleCloudError.textContent = "";
    if (!imported) {
        googleCloudError.textContent = "Invalid configuration file. Check the JSON format, access mode, and Google Cloud identifiers.";
        return;
    }
    if (googleCloudConfig && !window.confirm("Replace the saved Google Cloud configuration? Changing it ends your current SchoolSync session.")) {
        return;
    }
    saveGoogleCloudConfig(imported);
});

// Download only the saved Google Cloud settings.
exportGoogleCloudButton.addEventListener("click", () => {
    const config = validateGoogleCloudConfig(googleCloudConfig);
    if (!config) {
        return;
    }
    const json = JSON.stringify({
        googleCloud: { mode: getGoogleCloudMode(config), ...config }
    }, null, 2);
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "schoolsync-config.json";
    link.click();
    // Release the object URL after the download has started.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
});

// Remove the saved settings and the remembered authorization preference.
document.getElementById("reset-google-cloud").addEventListener("click", () => {
    if (window.confirm("Reset the saved Google Cloud settings and end the current SchoolSync session?")) {
        saveGoogleCloudConfig(null);
    }
});

// Close settings without saving edits.
document.getElementById("close-google-cloud").addEventListener("click", () => googleCloudDialog.close());

// Keep other tabs from using a session tied to an outdated configuration.
function syncGoogleCloudConfig(event) {
    if ((event.key === googleCloudStorageKey || event.key === null) && event.storageArea === localStorage) {
        applyGoogleCloudConfig(loadGoogleCloudConfig());
    }
}

const settingsMenu = document.getElementById("settings");
const themeControls = document.getElementById("theme-options");
const themeOptions = themeControls.querySelectorAll("[data-theme-option]");
const folderStatus = document.getElementById("folder-status");
const levelLinks = document.getElementById("level-links");
const cloudSetup = document.getElementById("setup-cloud");

// Follow the OS unless the user chooses a fixed palette.
function applyTheme(value) {
    const theme = ["light", "dark"].includes(value) ? value : "system";
    document.documentElement.dataset.theme = theme;
    for (const option of themeOptions) {
        const active = option.dataset.themeOption === theme;
        option.setAttribute("aria-pressed", active);
    }
}

try {
    applyTheme(localStorage.getItem("schoolsync.theme"));
} catch {
    applyTheme("system");
}

// Remember only the appearance preference, independently of Cloud configuration.
themeControls.addEventListener("click", event => {
    const theme = event.target.closest("button")?.dataset.themeOption;
    if (!theme || themeControls.disabled) return;
    settingsMenu.open = false;
    settingsMenu.querySelector("summary").focus();
    applyTheme(theme);
    if (session?.rootFolderId) {
        changeAppearance(null, theme);
        return;
    }
    try {
        localStorage.setItem("schoolsync.theme", theme);
    } catch {
        // The current page still uses the selected theme.
    }
});

const accentControls = document.getElementById("accent-options");
const accentOptions = accentControls.querySelectorAll("[data-accent-option]");
let favicon = document.querySelector('link[rel="icon"]');

// Use predefined CSS palettes and standalone same-origin SVG icons.
function applyAccent(value) {
    // Match only the options shipped with the application.
    const selected = Array.from(accentOptions).some(option => option.dataset.accentOption === value)
        ? value : "lavender";
    document.documentElement.dataset.accent = selected;
    const iconPath = selected === "lavender" ? "favicon.svg" : "icons/favicon-" + selected + ".svg";
    if (favicon.getAttribute("href") !== iconPath) {
        const icon = favicon.cloneNode(false);
        icon.href = iconPath;
        favicon.replaceWith(icon);
        favicon = icon;
    }
    for (const option of accentOptions) {
        option.setAttribute("aria-pressed", String(option.dataset.accentOption === selected));
    }
}

try {
    applyAccent(localStorage.getItem("schoolsync.accent"));
} catch {
    applyAccent("lavender");
}

// Save the accent for this browser, including when signed out.
accentControls.addEventListener("click", event => {
    const value = event.target.closest("button")?.dataset.accentOption;
    if (!value) return;
    applyAccent(value);
    try {
        localStorage.setItem("schoolsync.accent", value);
    } catch {
        // The current page still uses the selected accent.
    }
});

cloudSetup.addEventListener("click", openGoogleCloudSettings);

// Dismiss Settings on outside clicks and after choosing an action.
document.addEventListener("click", event => {
    if (!settingsMenu.contains(event.target) || (event.target.closest(".preferences-panel button")
        && !accentControls.contains(event.target))) settingsMenu.open = false;
});

// Support keyboard dismissal without interfering with native dialogs.
document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
    const menu = document.querySelector(".preferences-menu[open]");
    if (menu) {
        menu.open = false;
        menu.querySelector("summary").focus();
    } else if (activePdf) {
        closePdf();
    }
});

// Require configuration on first use, but leave sign-in as a separate user action.
document.addEventListener("DOMContentLoaded", () => {
    googleCloudConfig = loadGoogleCloudConfig();
    cloudSetup.hidden = Boolean(googleCloudConfig);
    window.addEventListener("storage", syncGoogleCloudConfig);
    googleCloudSettingsButton.disabled = false;
    signInButton.disabled = !googleCloudConfig;
    if (!googleCloudConfig) {
        authStatus.textContent = "Set up Google Cloud to sign in.";
        openGoogleCloudSettings();
    }
});


// Save or clear the non-sensitive authorization preference.
function rememberGoogleConnection(remember) {
    try {
        if (remember) {
            localStorage.setItem(googleConnectionPreference, "true");
        } else {
            localStorage.removeItem(googleConnectionPreference);
        }
    } catch {
        // Authorization still works when browser storage is unavailable.
    }
}


// Require a usable token with at least one of the requested Drive permissions.
function canRevokeGoogleAccess() {
    return Boolean(session?.token && session.hasGrantedPermission && Date.now() < session.expiresAt);
}


// Clear any restored button state when the page has no eligible session.
window.addEventListener("pageshow", () => {
    if (!canRevokeGoogleAccess()) {
        revokeAccessButton.disabled = true;
    }
});


// Clear local authentication and library state, and cancel pending Drive requests.
function disconnect(message) {
    const previousSession = session;
    session = null;
    syncAssistantAvailability();
    revokeAccessButton.disabled = true;
    signInAttempt++;
    driveAuthorizationNotice.close();
    navigationRequest++;
    navigationController?.abort();
    closePdf();
    library.hidden = false;
    previousSession?.controller.abort();
    previousSession?.reservedImportIds.clear();
    if (previousSession) {
        previousSession.token = null;
        previousSession.importDestination = null;
        previousSession.importAuthorized = false;
    }
    clearTimeout(expirationTimer);
    resetWorkspace(previousSession);
    resetLibrarySearch();
    resetPhotoImport();
    currentFolderPath = [];
    document.getElementById("welcome").hidden = false;
    folderStatus.textContent = "";
    levelLinks.replaceChildren();
    subjectGrid.replaceChildren();
    iconPicker.close();
    closeDocumentImportButton.disabled = true;
    document.getElementById("folder-path").textContent = "";
    document.getElementById("file-list").replaceChildren();
    document.getElementById("back-button").disabled = true;
    signInButton.disabled = !googleCloudConfig || revokingGoogleAccess;
    grantDrivePermissionsButton.hidden = true;
    grantDrivePermissionsButton.disabled = false;
    authStatus.textContent = message;
    driveError.textContent = "";
}


// Reject stale requests and check the deadline even if the timer was delayed.
function isSessionActive(requestSession) {
    if (!requestSession || requestSession !== session) {
        return false;
    }
    if (Date.now() >= requestSession.expiresAt) {
        disconnect("Session expired. Sign in with Google again.");
        return false;
    }
    return true;
}


// Display the permissions currently available to the user.
function showDrivePermissions() {
    revokeAccessButton.disabled = !canRevokeGoogleAccess();
    grantDrivePermissionsButton.hidden = Boolean(session?.canUpload || (session?.canRead && !googleCloudConfig?.apiKey));
    grantDrivePermissionsButton.disabled = false;
    authStatus.textContent = !session?.canRead
        ? "Required Google Drive permissions were not granted. SchoolSync needs read access to open the library."
        : session.canUpload ? "Connected to Google Drive."
            : "Connected to Google Drive in read-only mode.";
}


// Request the Drive scopes allowed by the selected mode and replace session state only after a valid token response.
function requestDriveAuthorization(reconsider) {
    if (!googleCloudConfig || revokingGoogleAccess) {
        return;
    }
    const fullAccess = Boolean(googleCloudConfig.apiKey);
    const attempt = ++signInAttempt;
    const reopenImports = reconsider && !importForm.hidden;
    signInButton.disabled = true;
    revokeAccessButton.disabled = true;
    grantDrivePermissionsButton.disabled = true;
    authStatus.textContent = reconsider ? "Requesting Google Drive permissions…" : "Signing in…";

    // Restore the sign-in button after an OAuth or popup error.
    const signInFailed = (consentDenied = false) => {
        if (attempt === signInAttempt) {
            signInAttempt++;
            if (session || reconsider || consentDenied === true) {
                signInButton.disabled = Boolean(session);
                showDrivePermissions();
                if (consentDenied !== true) {
                    authStatus.textContent = "Google sign-in failed. Check your OAuth client ID, authorized origin and test account, then try again.";
                } else if (session?.canRead) {
                    authStatus.textContent = "Permission request declined. SchoolSync remains in read-only mode.";
                }
            } else {
                disconnect("Google sign-in failed. Check your OAuth client ID, authorized origin and test account, then try again.");
            }
        }
    };

    try {
        const tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: googleCloudConfig.clientId,
            scope: fullAccess ? `${driveReadScope} ${driveFileScope}` : driveReadScope,
            include_granted_scopes: false,
            error_callback: signInFailed,

            // Store the token and its deadline in memory, then load the library.
            callback: (response) => {
                if (attempt !== signInAttempt) {
                    return;
                }
                const lifetime = Number(response.expires_in) * 1000;
                if (response.error || !response.access_token || !Number.isFinite(lifetime) || lifetime <= 0) {
                    signInFailed(response.error === "access_denied");
                    return;
                }

                const canRead = Boolean(response.scope) && google.accounts.oauth2.hasGrantedAllScopes(response, driveReadScope);
                const hasFileAccess = fullAccess && Boolean(response.scope) && google.accounts.oauth2.hasGrantedAllScopes(response, driveFileScope);
                const canUpload = canRead && hasFileAccess;
                disconnect("");
                session = {
                    reservedImportIds: new Map(),
                    token: response.access_token,
                    canRead,
                    canUpload,
                    hasGrantedPermission: canRead || hasFileAccess,
                    expiresAt: Date.now() + lifetime,
                    controller: new AbortController()
                };
                rememberGoogleConnection(canRead);
                const authorizedSession = session;
                // Expire only the session that scheduled this timer.
                expirationTimer = setTimeout(() => {
                    isSessionActive(authorizedSession);
                }, lifetime);

                signInButton.disabled = true;
                library.hidden = !canRead;
                document.getElementById("welcome").hidden = true;
                showDrivePermissions();
                if (canRead) {
                    if (!canUpload) {
                        openDocumentImportButton.hidden = false;
                    }
                    findSchoolSyncFolder(reopenImports);
                }
            }
        });

        tokenClient.requestAccessToken({ prompt: reconsider ? "consent select_account" : "select_account" });
    } catch {
        signInFailed();
    }
}


// Show the privacy notice before starting a Google authorization request.
function showDriveAuthorizationNotice(reconsider) {
    reconsiderDrivePermissions = reconsider;
    document.getElementById("drive-write-notice").hidden = !googleCloudConfig?.apiKey;
    driveAuthorizationNotice.showModal();
}


// Show the notice unless a prior authorization is remembered in this browser.
signInButton.addEventListener("click", () => {
    let remembered = false;
    try {
        remembered = localStorage.getItem(googleConnectionPreference) === "true";
    } catch {
        // Show the notice when browser storage is unavailable.
    }
    if (remembered) {
        requestDriveAuthorization(false);
    } else {
        showDriveAuthorizationNotice(false);
    }
});


// Offer reauthorization through the same notice.
grantDrivePermissionsButton.addEventListener("click", () => showDriveAuthorizationNotice(true));


// Dismiss the notice without opening Google authorization.
document.getElementById("cancel-drive-authorization").addEventListener("click", () => driveAuthorizationNotice.close());


// Open Google authorization directly from the user's Continue click.
document.getElementById("continue-drive-authorization").addEventListener("click", () => {
    driveAuthorizationNotice.close();
    requestDriveAuthorization(reconsiderDrivePermissions);
});


// End the local session and wait for Google to confirm revocation.
revokeAccessButton.addEventListener("click", async () => {
    if (!isSessionActive(session) || !canRevokeGoogleAccess()) {
        revokeAccessButton.disabled = true;
        return;
    }
    if (revokeAccessButton.disabled || !window.confirm(
        "SchoolSync’s Google permissions will be revoked and your current session will end. "
        + "You’ll need to grant consent again the next time you sign in. No Drive documents will be deleted."
    )) {
        return;
    }

    rememberGoogleConnection(false);
    if (!isSessionActive(session) || !canRevokeGoogleAccess()) {
        revokeAccessButton.disabled = true;
        return;
    }
    const token = session.token;
    revokingGoogleAccess = true;
    googleCloudSettingsButton.disabled = true;
    disconnect("Revoking Google access…");

    let confirmed = false;
    let revocationTimer;
    try {
        // Treat a missing callback as an unconfirmed revocation after 30 seconds.
        confirmed = await new Promise((resolve) => {
            revocationTimer = setTimeout(() => resolve(false), 30_000);
            // Only an explicit success response confirms revocation.
            google.accounts.oauth2.revoke(token, (response) => resolve(response?.successful === true));
        });
    } catch {
        // A missing SDK or a synchronous SDK error leaves revocation unconfirmed.
    } finally {
        clearTimeout(revocationTimer);
        authStatus.textContent = confirmed
            ? "Google access revoked. Sign in again to grant new permissions."
            : "SchoolSync is disconnected. Google access may still be authorized. To remove it manually, "
                + "open Third-party connections in your Google Account, select SchoolSync and choose Remove access.";
        revokingGoogleAccess = false;
        googleCloudSettingsButton.disabled = false;
        signInButton.disabled = !googleCloudConfig;
    }
});


const driveRateLimitReasons = new Set(["rateLimitExceeded", "userRateLimitExceeded", "RATE_LIMIT_EXCEEDED"]);
const driveMaxAttempts = 4;
const driveMaxRetryDelay = 30_000;
const driveRetryWaits = new WeakMap();

class DriveRateLimitError extends Error {}


// Recognize temporary rate limits without interpreting Google's free-form messages.
async function isDriveRateLimited(response) {
    if (response.status !== 429 && response.status !== 403) {
        return false;
    }
    let error;
    try {
        ({ error } = await response.json());
    } catch {
        return response.status === 429;
    }
    const reasons = [
        ...(Array.isArray(error?.errors) ? error.errors : []),
        ...(Array.isArray(error?.details) ? error.details : [])
    ].map(item => item?.reason).filter(Boolean);
    return reasons.length
        ? reasons.every(reason => driveRateLimitReasons.has(reason))
        : response.status === 429;
}


// Combine the exponential delay with Retry-After, in seconds or HTTP-date format.
function driveRetryDelay(response, attempt) {
    const header = response.headers.get("Retry-After")?.trim() ?? "";
    const retryAfter = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
    return Math.max(1000 * 2 ** (attempt - 1) + Math.random() * 250, retryAfter || 0);
}


// Show the next retry and count simultaneous waits without replacing operation progress.
function renderDriveRetryStatus(status, waits) {
    const next = [...waits].reduce(
        // Show only the request scheduled to retry first in this status area.
        (earliest, wait) => !earliest || wait.until < earliest.until ? wait : earliest, null
    );
    const remaining = next && Math.max(1, Math.ceil((next.until - Date.now()) / 1000));
    const label = waits.size > 1 ? `Rate limit (${waits.size} requests waiting): Next attempt` : "Rate limit: Attempt";
    status.nextElementSibling.textContent = next
        ? `${status.textContent ? " | " : ""}${label} ${next.attempt}/${driveMaxAttempts} — Retrying in ${remaining}s…` : "";
}


// Wait without issuing requests, and clear the timer and suffix immediately on cancellation.
function waitForDriveRetry(delay, attempt, status, signal) {
    signal.throwIfAborted();
    const waits = driveRetryWaits.get(status) ?? new Set();
    driveRetryWaits.set(status, waits);
    const wait = { until: Date.now() + delay, attempt };
    waits.add(wait);
    renderDriveRetryStatus(status, waits);
    return new Promise((resolve, reject) => {
        // Update the countdown independently of the network request.
        const countdown = setInterval(() => renderDriveRetryStatus(status, waits), 1000);
        // Remove only this request's timers and status entry.
        const finish = () => {
            clearInterval(countdown);
            clearTimeout(timer);
            signal.removeEventListener("abort", finish);
            waits.delete(wait);
            renderDriveRetryStatus(status, waits);
            if (signal.aborted) {
                reject(signal.reason);
            } else {
                resolve();
            }
        };
        const timer = setTimeout(finish, delay);
        signal.addEventListener("abort", finish, { once: true });
    });
}


// Attach the token only to approved Drive URLs and retry temporary errors on safe reads.
async function fetchAuthenticatedDrive(url, requestSession, options, status) {
    const destination = new URL(url);
    const allowedPath = /^\/(?:upload\/)?drive\/v3\/files(?:\/[A-Za-z0-9_-]+)?$/;
    const allowedAccountRead = destination.pathname === "/drive/v3/about"
        && destination.search === "?fields=user(permissionId),storageQuota(usage,limit)" && (options.method ?? "GET") === "GET";
    if (destination.protocol !== "https:" || destination.origin !== "https://www.googleapis.com"
        || destination.username || destination.password || destination.hash
        || (!allowedPath.test(destination.pathname) && !allowedAccountRead)) {
        throw new Error("Blocked an unexpected Google Drive request destination.");
    }

    const sessionSignal = requestSession.controller.signal;
    const signal = options.signal && options.signal !== sessionSignal
        ? AbortSignal.any([options.signal, sessionSignal]) : sessionSignal;
    const headers = new Headers(options.headers);
    const method = options.method ?? "GET";
    const safeRead = method === "GET" && destination.pathname !== "/drive/v3/files/generateIds";
    for (let attempt = 1; ; attempt++) {
        if (!isSessionActive(requestSession)) {
            throw new DOMException("Drive session ended.", "AbortError");
        }
        signal.throwIfAborted();
        headers.set("Authorization", `Bearer ${requestSession.token}`);
        const response = await fetch(destination.href, { ...options, headers, signal, redirect: "error" });
        if ((response.status !== 429 && response.status !== 403) || !await isDriveRateLimited(response)) {
            return response;
        }
        signal.throwIfAborted();
        if (!safeRead) {
            throw new DriveRateLimitError("Google Drive is temporarily rate-limiting this change. Wait and use "
                + "Check unfinished imports or retry with the same files to recover safely.");
        }
        const delay = driveRetryDelay(response, attempt);
        if (attempt === driveMaxAttempts || delay > driveMaxRetryDelay) {
            throw new DriveRateLimitError("Google Drive is still rate-limiting requests. Wait before trying again. "
                + "For an interrupted import, use Check unfinished imports or retry with the same files.");
        }
        await waitForDriveRetry(delay, attempt + 1, status, signal);
    }
}


// Read a Drive response only while its session is active.
async function readDrive(url, requestSession, format, errorMessage, signal = requestSession?.controller.signal, status = authStatus) {
    if (!isSessionActive(requestSession) || !requestSession.canRead) {
        return null;
    }

    try {
        const response = await fetchAuthenticatedDrive(url, requestSession, { signal }, status);
        if (signal.aborted || !isSessionActive(requestSession)) {
            return null;
        }
        if (response.status === 401) {
            disconnect("Google Drive access ended. Sign in with Google again.");
            return null;
        }
        if (!response.ok) {
            driveError.textContent = `${errorMessage} (HTTP ${response.status}).`;
            return null;
        }

        const data = await response[format]();
        return !signal.aborted && isSessionActive(requestSession) ? data : null;
    } catch (error) {
        if (!signal.aborted && isSessionActive(requestSession)) {
            if (error instanceof DriveRateLimitError && status !== authStatus) {
                throw error;
            }
            driveError.textContent = error instanceof DriveRateLimitError
                ? error.message : `${errorMessage}. Check your connection and try again.`;
        }
        return null;
    }
}


// Collect all Drive results, following a continuation token only when present.
async function listDriveFiles(query, fileFields, requestSession = session, signal, status) {
    const params = new URLSearchParams({ q: query, fields: `nextPageToken,files(${fileFields})` });
    const files = [];
    let pageToken;

    do {
        if (pageToken) {
            params.set("pageToken", pageToken);
        }

        const data = await readDrive(
            `https://www.googleapis.com/drive/v3/files?${params}`,
            requestSession, "json", "Could not load Google Drive files", signal, status
        );
        if (!data || !isSessionActive(requestSession)) {
            return null;
        }

        files.push(...(data.files ?? []));
        pageToken = data.nextPageToken;
    } while (pageToken);

    return files;
}


// Public metadata identifies the library across OAuth projects without depending on its display name.
const libraryMarker = Object.freeze({ schoolSyncLibrary: "paulom-s.github.io/SchoolSync/" });

// Validate a marked folder and its public setup state.
function isMarkedLibraryRoot(item) {
    return Boolean(item && isLibraryId(item.id) && item.mimeType === folderMimeType && item.trashed === false
        && item.parents?.length === 1 && item.properties?.schoolSyncLibrary === libraryMarker.schoolSyncLibrary
        && ["pending", "complete"].includes(item.properties.schoolSyncState));
}

// Search only direct My Drive children; an unrelated folder with the same name is not a library.
async function listSchoolSyncRoots(requestSession, status) {
    const query = `'root' in parents and mimeType = '${folderMimeType}' and trashed = false and properties has { key='schoolSyncLibrary' and value='${libraryMarker.schoolSyncLibrary}' }`;
    const items = await listDriveFiles(query, initializationFields, requestSession, undefined, status);
    if (!items || items.some(item => !isMarkedLibraryRoot(item))) {
        if (items) (status ?? librarySetupStatus).textContent = "Invalid SchoolSync library metadata. No changes were made.";
        return null;
    }
    return items;
}


// Open an existing library or offer safe initialization when no root exists.
async function findSchoolSyncFolder(reopenImports) {
    const requestSession = session;
    const folders = await listSchoolSyncRoots(requestSession);
    if (!folders || !isSessionActive(requestSession)) {
        return;
    }
    if (folders.length > 1) {
        librarySetupStatus.textContent = "More than one marked SchoolSync library was found in My Drive.";
        return;
    }
    const root = folders[0];
    if (!root || root.properties.schoolSyncState === "pending") {
        await offerLibraryInitialization(requestSession, root);
        return;
    }
    return openSchoolSyncLibrary(requestSession, root, reopenImports);
}


// Connect the verified root to library browsing and the existing import flow.
function openSchoolSyncLibrary(requestSession, root, reopenImports = false, seed = null) {
    requestSession.rootFolderId = root.id;
    requestSession.root = root;
    syncAssistantAvailability();
    // Verify the account independently of catalog and workspace loading.
    void identifyLibraryAccount(requestSession);
    resetLibrarySearch(true);
    openDocumentImportButton.hidden = false;
    if (requestSession.canUpload) {
        prepareImportDestination(requestSession);
    }
    if (reopenImports) {
        openDocumentImportButton.click();
    }
    const listing = listFolderContents([root]);
    themeControls.disabled = true;
    updateLibraryCatalog(requestSession, false, seed, listing).then(
        // Resolve defaults only after discovering the live workspace IDs.
        () => refreshWorkspace(requestSession, true)
    );
    loadDestinationRules(requestSession).then(
        // The catalogue can finish before the Drive rule snapshot.
        () => {
            if (isSessionActive(requestSession) && visibleDestinationRule(requestSession, importSubjects.get(importSubject.value))) {
                updateImportSubSubjects();
            }
        }
    ).catch(
        // Report unavailable rules without preventing library browsing or import recovery.
        error => { if (isSessionActive(requestSession)) destinationStatus.textContent = error.message; }
    );
    return listing;
}


// Keep the workspace selection independent of the global library breadcrumb.
function renderLevelLinks() {
    levelLinks.replaceChildren();
    if (!session?.libraryCatalog) return;
    const label = document.createElement("label");
    label.textContent = "Workspace";
    const select = document.createElement("select");
    select.id = "workspace-select";
    select.add(new Option("Global library", ""));
    for (const level of session.libraryCatalog.levels) select.add(new Option(level.name, level.id));
    select.value = session.level?.id ?? "";
    select.disabled = Boolean(session.workspaceBusy || session.catalogLoading || session.importSelectionBusy || session.uploading);
    // Switch through the same verified path as opening a level from the root.
    select.addEventListener("change", () => refreshWorkspace(session, false, select.value));
    label.append(select);
    levelLinks.append(label);
}

// Make each parent accessible without parsing Drive names as markup.
function renderFolderPath(path) {
    const trail = document.getElementById("folder-path");
    trail.replaceChildren();
    for (const [index, folder] of path.entries()) {
        const current = index === path.length - 1;
        const part = document.createElement(current ? "h2" : "button");
        part.textContent = index ? folder.name : "Library";
        if (!current) {
            // Return to the selected ancestor.
            part.addEventListener("click", () => listFolderContents(path.slice(0, index + 1)));
        } else {
            part.tabIndex = -1;
        }
        trail.append(part);
    }
    renderLevelLinks();
    if (documentBrowser.contains(document.activeElement) || document.activeElement === document.body) {
        trail.lastElementChild.focus();
    }
}

const subjectGrid = document.getElementById("subject-grid");
const iconPicker = document.getElementById("icon-picker");
const customIcon = document.getElementById("custom-icon");
const iconError = document.getElementById("icon-error");
let iconTarget;

// Accept a single emoji grapheme, including joined emoji and flags.
function isSubjectEmoji(value) {
    return value.length <= 32 && /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(value)
        && [...new Intl.Segmenter().segment(value)].length === 1;
}

// Save only the active account's local display preference.
function saveSubjectIcon(value) {
    if (!iconTarget || !isSessionActive(iconTarget.session)) return;
    if (value !== null && !isSubjectEmoji(value)) {
        iconError.textContent = "Enter one emoji.";
        return;
    }
    changeAppearance(iconTarget.key, value);
    iconPicker.close();
}

for (const emoji of "📚 📐 🔬 🌍 🎨 🎵 🧪 💻 🏛️ ⚽ 📝 🧠 🧬 🔭 🌱 💡 🎭 📊 🗺️ 🧩 ⭐ 🚀 📖 🎓".split(" ")) {
    const option = document.createElement("button");
    option.type = "button";
    option.textContent = emoji;
    // Apply a suggested emoji immediately.
    option.addEventListener("click", () => saveSubjectIcon(emoji));
    document.getElementById("emoji-options").append(option);
}

// Allow a pasted or typed emoji as well as the suggested icons.
iconPicker.addEventListener("submit", event => {
    event.preventDefault();
    saveSubjectIcon(customIcon.value.trim());
});
// Restore the standard folder without a stored override.
document.getElementById("reset-icon").addEventListener("click", () => saveSubjectIcon(null));
// Discard changes without writing a preference.
document.getElementById("cancel-icon").addEventListener("click", () => iconPicker.close());
// Release private references when the dialog closes.
iconPicker.addEventListener("close", () => {
    iconTarget = null;
    customIcon.value = "";
    document.getElementById("icon-title").textContent = "Subject icon";
});

// Add an account-scoped icon and its contextual action to a subject.
function decorateSubject(item, file, requestSession) {
    const icon = document.createElement("span");
    icon.setAttribute("aria-hidden", "true");
    item.firstElementChild.prepend(icon);
    if (!requestSession.accountId || !isLibraryId(file.id)) return;
    const key = file.id;
    icon.dataset.subject = key;
    icon.textContent = subjectIcon(key);
    const menu = document.createElement("button");
    menu.textContent = "•••";
    menu.title = "Change subject icon";
    menu.setAttribute("aria-label", "Change icon for " + file.name);
    menu.setAttribute("aria-haspopup", "dialog");
    // Open the icon choices without navigating into the folder.
    menu.addEventListener("click", () => {
        iconTarget = { key, icon, session: requestSession };
        document.getElementById("icon-title").textContent = "Subject icon · " + file.name;
        iconError.textContent = "";
        customIcon.value = icon.textContent;
        iconPicker.showModal();
    });
    item.append(menu);
}

// Load a folder and update its path and list together when the latest request succeeds.
async function listFolderContents(folderPath) {
    driveError.textContent = "";
    const request = ++navigationRequest;
    navigationController?.abort();
    navigationController = new AbortController();
    const requestSession = session;
    const folder = folderPath[folderPath.length - 1];
    const query = `'${folder.id}' in parents and trashed = false`;
    folderStatus.textContent = "Loading folder…";
    let files = await listDriveFiles(query, "id,name,mimeType,size,webViewLink,webContentLink,capabilities(canDownload)", requestSession, navigationController.signal);
    let naming;
    if (files && folderPath.length === 2 && request === navigationRequest) {
        try {
            ({ naming } = await loadLibraryManifest());
            if (!isDiscoverableLibraryName(folder.name, naming)) naming = null;
            if (naming && !requestSession.accountId) await identifyLibraryAccount(requestSession);
        } catch {
            // Browsing remains available if the catalog or account lookup fails.
        }
    }
    if (request === navigationRequest) folderStatus.textContent = "";

    if (!files || request !== navigationRequest || !isSessionActive(requestSession)) {
        return;
    }

    // Exclude internal files and folders starting with "__" from library display
    files = files.filter(file => !file.name.startsWith("__"));

    // Group folders first and compare names naturally within each group.
    files.sort((first, second) => {
        const firstIsFolder = first.mimeType === folderMimeType;
        const secondIsFolder = second.mimeType === folderMimeType;
        return Number(secondIsFolder) - Number(firstIsFolder)
            || nameCollator.compare(first.name, second.name);
    });

    if (folderPath.length === 1) {
        // Keep only visible root folders for the current session.
        requestSession.rootFolders = files.filter(file => file.mimeType === folderMimeType);
    }
    currentFolderPath = folderPath;
    closeDocumentImportButton.disabled = false;
    renderFolderPath(folderPath);
    if (!files.length) folderStatus.textContent = "This folder is empty.";
    document.getElementById("back-button").disabled = folderPath.length === 1;
    const fileList = document.getElementById("file-list");

    subjectGrid.replaceChildren();
    fileList.replaceChildren();

    for (const file of files) {
        const item = document.createElement("li");

        if (file.mimeType === folderMimeType) {
            const button = document.createElement("button");
            button.textContent = file.name;

            item.className = file.name === ".Ressources" ? "folder resources" : "folder";
            // Open the subfolder with the path shown in this list.
            button.addEventListener("click", () => {
                if (folderPath.length === 1 && session.libraryCatalog?.levels.some(
                    // Only direct discovered levels can become workspaces.
                    level => level.id === file.id
                )) refreshWorkspace(session, false, file.id);
                else listFolderContents([...folderPath, file]);
            });

            item.appendChild(button);
            if (naming && requestSession.level?.id === folder.id && isDiscoverableLibraryName(file.name, naming)) {
                decorateSubject(item, file, requestSession);
                addStar(item, file, folderPath[1]?.id);
                subjectGrid.append(item);
                continue;
            }
        } else if (viewerKind(file) && file.capabilities?.canDownload !== false) {
            const button = document.createElement("button");
            button.textContent = file.name;

            item.className = viewerKind(file);
            // Open the selected supported document.
            button.addEventListener("click", () => {
                openDocument(file, button, folderPath[1]?.id);
            });

            item.appendChild(button);
        } else {
            renderFileActions(item, file, folderPath[1]?.id);
        }

        addStar(item, file, folderPath[1]?.id);
        fileList.appendChild(item);
    }
}


// Navigate back to the parent folder.
document.getElementById("back-button").addEventListener("click", () => {
    if (currentFolderPath.length > 1) {
        listFolderContents(currentFolderPath.slice(0, -1));
    }
});


// Allow only HTTPS links supplied by Drive for the matching Google service.
function googleFileLink(value, hosts) {
    if (!value) return null;
    try {
        const url = new URL(value);
        return hosts.includes(url.origin) && !url.username && !url.password ? url.href : null;
    } catch {
        return null;
    }
}

// Use Drive's browser links without exposing access tokens or attempting Office conversion.
function renderFileActions(item, file, levelId) {
    const owner = session;
    const apps = new Map([
        ["application/vnd.google-apps.document", "Docs"],
        ["application/vnd.google-apps.spreadsheet", "Sheets"],
        ["application/vnd.google-apps.presentation", "Slides"]
    ]);
    const app = apps.get(file.mimeType);
    const open = googleFileLink(file.webViewLink, ["https://drive.google.com", "https://docs.google.com",
        "https://sheets.google.com", "https://slides.google.com"]);
    const download = file.capabilities?.canDownload === true && googleFileLink(file.webContentLink,
        ["https://drive.google.com", "https://drive.usercontent.google.com"]);
    const label = document.createElement("span");
    label.textContent = file.name;
    item.className = "external-file";
    item.append(label);
    for (const [href, text] of [[open, "Open in Google " + (app ?? "Drive")], [download, "Download"]]) {
        if (!href) continue;
        const link = document.createElement("a");
        link.href = href;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = text;
        // Only opening a document counts as a visit.
        if (href === open) link.addEventListener("click", () => rememberDocument(owner, file, levelId));
        item.append(link);
    }
    if (!open && !download) item.append("Preview and actions unavailable");
}

// Allow only plain text, PDF and known raster media in the local reader.
function viewerKind(file) {
    if (file.mimeType === "application/pdf") return "pdf";
    if (["text/plain","text/markdown","text/x-markdown"].includes(file.mimeType)
        || (file.mimeType === "application/octet-stream" && /\.(txt|md|markdown)$/i.test(file.name))) return "text";
    if (["image/png", "image/jpeg", "image/webp", "image/gif"].includes(imageMime(file))) return "image";
    return null;
}

// Normalize common JPEG aliases while retaining the binary signature check.
function imageMime(file) {
    const mime = file.mimeType?.split(";")[0].trim().toLowerCase();
    if (["image/jpg","image/pjpeg"].includes(mime)
        || (mime === "application/octet-stream" && /\.jpe?g$/i.test(file.name))) return "image/jpeg";
    return mime;
}

// Read JPEG frame dimensions before decoding to keep large photographs within canvas limits.
function jpegOptions(data) {
    const bytes = new DataView(data);
    let offset = 2;
    while (offset + 9 < data.byteLength && bytes.getUint8(offset++) === 255) {
        const marker = bytes.getUint8(offset++);
        if (marker === 218 || marker === 217) break;
        const length = bytes.getUint16(offset);
        if (length < 2) break;
        if ([192,193,194].includes(marker)) {
            const height = bytes.getUint16(offset + 3);
            const width = bytes.getUint16(offset + 5);
            const ratio = Math.min(1, 8192 / Math.max(width,height), Math.sqrt(32000000 / (width * height)));
            if (ratio < 1) return { resizeWidth: Math.max(1, Math.floor(width * ratio)) };
            break;
        }
        offset += length;
    }
    return {};
}

// Check raster signatures before passing bytes to a browser decoder.
function rasterSignature(data, type) {
    const header = String.fromCharCode(...new Uint8Array(data, 0, Math.min(12, data.byteLength)));
    if (type === "image/png") return header.startsWith("\x89PNG\r\n\x1a\n");
    if (type === "image/jpeg") return header.startsWith("\xff\xd8\xff");
    if (type === "image/gif") return /^GIF8[79]a/.test(header);
    return type === "image/webp" && header.startsWith("RIFF") && header.endsWith("WEBP");
}

// Resize the original bitmap without allocating another canvas at each zoom step.
function resizeImage(reader) {
    const canvas = reader.image;
    const width = (pdfPage.clientWidth - 1) / canvas.width;
    const height = (pdfPage.clientHeight - 1) / canvas.height;
    const fit = reader.fit === "page" ? Math.min(width, height) : width;
    canvas.style.width = Math.max(1, Math.floor(canvas.width * fit * reader.zoom)) + "px";
    updatePdfControls(reader);
}

// Use plain text nodes and a local raster canvas, never document markup.
async function renderPreview(reader, file, data) {
    if (reader.kind === "text") {
        const text = document.createElement("pre");
        text.textContent = new TextDecoder().decode(data) || "Empty text file.";
        pdfPage.replaceChildren(text);
    } else {
        const type = imageMime(file);
        if (!rasterSignature(data, type)) throw new Error("Drive returned unexpected image data.");
        const blob = new Blob([data], { type });
        const bitmap = await createImageBitmap(blob, type === "image/jpeg" ? jpegOptions(data) : {});
        try {
            if (reader !== activePdf) return;
            if (bitmap.width * bitmap.height > 40000000) {
                pdfStatus.textContent = "Decoded image exceeds the 40 megapixel preview limit.";
                return;
            }
            const canvas = document.createElement("canvas");
            canvas.width = bitmap.width;
            canvas.height = bitmap.height;
            canvas.setAttribute("aria-label", file.name);
            canvas.getContext("2d").drawImage(bitmap, 0, 0);
            reader.image = canvas;
            pdfPage.replaceChildren(canvas);
            resizeImage(reader);
        } finally {
            bitmap.close();
        }
    }
    pdfStatus.textContent = "";
}

// Update the page count, zoom and available controls.
function updatePdfControls(pdf) {
    document.getElementById("pdf-page-count").textContent = pdf.document
        ? `Page ${pdf.page} of ${pdf.document.numPages}` : "";
    document.getElementById("pdf-zoom").textContent = pdf.document || pdf.image
        ? `${Math.round(pdf.zoom * 100)}%` : "";

    for (const button of pdfControls) {
        if (button.dataset.fit) button.setAttribute("aria-pressed", String(button.dataset.fit === pdf.fit));
        const page = pdf.page + Number(button.dataset.pageStep ?? 0);
        const zoom = pdf.zoom + Number(button.dataset.zoomStep ?? 0);
        button.hidden = pdf.kind === "text" || (pdf.kind === "image" && button.hasAttribute("data-page-step"));
        button.disabled = (!pdf.document && !pdf.image) || pdf.rendering
            || page < 1 || page > (pdf.document?.numPages ?? 1) || zoom < 0.5 || zoom > 3;
    }
}


// Render one page at the selected zoom relative to the available width.
async function renderPdfPage(pdf) {
    if (pdf.image) return resizeImage(pdf);
    previewActions.hidden = true;
    pdf.rendering = true;
    updatePdfControls(pdf);
    pdfStatus.textContent = "Rendering page…";
    pdfPage.replaceChildren();

    try {
        const page = await pdf.document.getPage(pdf.page);
        if (activePdf !== pdf) {
            return;
        }

        const base = page.getViewport({ scale: 1 });
        const widthScale = Math.max(1, pdfPage.clientWidth - 1) / base.width;
        const heightScale = Math.max(1, pdfPage.clientHeight - 1) / base.height;
        const fit = pdf.fit === "page" ? Math.min(widthScale, heightScale) : widthScale;
        const viewport = page.getViewport({ scale: fit * pdf.zoom });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        pdf.renderTask = page.render({ canvas, viewport });
        await pdf.renderTask.promise;

        if (activePdf === pdf && isSessionActive(pdf.session)) {
            pdfPage.appendChild(canvas);
            pdfStatus.textContent = "";
        }
    } catch {
        if (activePdf === pdf) {
            pdfStatus.textContent = "Could not render this page.";
            showPreviewActions(pdf.file);
        }
    } finally {
        pdf.renderTask = null;
        pdf.rendering = false;
        if (activePdf === pdf) {
            updatePdfControls(pdf);
        }
    }
}


// Cancel pending work, destroy the PDF worker and restore the current folder.
function closePdf() {
    const pdf = activePdf;
    if (!pdf) {
        return;
    }

    activePdf = null;
    previewActions.hidden = true;
    previewActions.replaceChildren();
    pdf.download.abort();
    pdf.renderTask?.cancel();
    // A worker teardown failure should not prevent the library from reopening.
    pdf.loadingTask?.destroy().catch(() => {
        console.warn("Could not release the PDF worker.");
    });
    pdfPage.replaceChildren();
    pdfStatus.textContent = "";
    document.getElementById("pdf-title").textContent = "";
    pdfViewer.hidden = true;
    library.hidden = false;
    driveError.textContent = "";
    if (session) {
        pdf.trigger.focus();
    }
}

pdfClose.addEventListener("click", closePdf);

// Refit on layout changes without overlapping PDF.js rendering tasks.
let resizeTimer;
const readerResize = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    const pdf = activePdf;
    if (!pdf?.document && !pdf?.image) return;
    // Wait for the viewport to settle after rotation or resizing.
    resizeTimer = setTimeout(() => {
        if (pdf === activePdf && !pdf.rendering) renderPdfPage(pdf);
    }, 150);
});
readerResize.observe(pdfPage);

for (const button of pdfControls) {
    // Change the selected page or zoom and render it.
    button.addEventListener("click", () => {
        const pdf = activePdf;
        if (!pdf || button.disabled) {
            return;
        }
        pdf.page += Number(button.dataset.pageStep ?? 0);
        if (button.dataset.fit) {
            pdf.fit = button.dataset.fit;
            pdf.zoom = 1;
        }
        pdf.zoom += Number(button.dataset.zoomStep ?? 0);
        renderPdfPage(pdf);
    });
}


const previewActions = document.getElementById("preview-actions");

// Reuse the same permission-aware links on failed previews.
function showPreviewActions(file) {
    previewActions.replaceChildren();
    renderFileActions(previewActions, file, activePdf?.levelId);
    previewActions.hidden = false;
}

// Download a supported Drive document into the shared reader.
async function openDocument(file, trigger, levelId) {
    const requestSession = session;
    if (!isSessionActive(requestSession) || !requestSession.canRead || activePdf) {
        return;
    }

    const pdf = { session: requestSession, trigger, download: new AbortController(), page: 1, zoom: 1, fit: "page" };
    pdf.kind = viewerKind(file);
    if (!pdf.kind) return;
    pdfClose.textContent = pdf.kind === "pdf" ? "Close PDF" : "Close";
    activePdf = pdf;
    pdf.file = file;
    pdf.levelId = levelId;
    navigationRequest++;
    navigationController?.abort();
    driveError.textContent = "";
    folderStatus.textContent = "";
    library.hidden = true;
    pdfViewer.hidden = false;
    document.getElementById("pdf-title").textContent = file.name;
    pdfStatus.textContent = "Loading document…";
    updatePdfControls(pdf);
    pdfClose.focus();
    // Move the mobile navigation above the reading area while keeping it scrollable.
    pdfViewer.closest("main").scrollIntoView({ block: "start" });

    try {
        const limit = { text: 5000000, image: 40000000, pdf: 200000000 }[pdf.kind];
        if (Number(file.size) > limit) {
            pdfStatus.textContent = "File exceeds the " + limit / 1000000 + " MB preview limit.";
            return;
        }
        const data = await readDrive(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
            requestSession, "arrayBuffer", "Could not download the document", pdf.download.signal, pdfStatus
        );
        if (activePdf !== pdf) {
            return;
        }
        if (!data) {
            pdfStatus.textContent = "Document unavailable.";
            return;
        }

        if (data.byteLength > limit) {
            pdfStatus.textContent = "File too large to preview.";
            return;
        }
        if (pdf.kind !== "pdf") {
            await renderPreview(pdf, file, data);
            if (activePdf === pdf && !pdfStatus.textContent) rememberDocument(requestSession, file, levelId);
            return;
        }
        const pdfjs = await import(`${pdfDistribution}build/pdf.mjs`);
        if (activePdf !== pdf) {
            return;
        }
        pdfjs.GlobalWorkerOptions.workerSrc = `${pdfDistribution}build/pdf.worker.mjs`;

        pdf.loadingTask = pdfjs.getDocument({
            data,
            cMapUrl: `${pdfDistribution}web/cmaps/`,
            cMapPacked: true,
            iccUrl: `${pdfDistribution}web/iccs/`,
            standardFontDataUrl: `${pdfDistribution}web/standard_fonts/`,
            wasmUrl: `${pdfDistribution}web/wasm/`
        });
        pdf.document = await pdf.loadingTask.promise;
        if (activePdf === pdf && isSessionActive(requestSession)) {
            await renderPdfPage(pdf);
            if (activePdf === pdf && !pdfStatus.textContent) rememberDocument(requestSession, file, levelId);
        }
    } catch (error) {
        if (activePdf === pdf) {
            pdfStatus.textContent = error instanceof DriveRateLimitError
                ? error.message : pdf.kind === "image"
                    ? "Unable to decode this image. Check the file format and image dimensions."
                    : "Could not preview this document.";
        }
    } finally {
        if (activePdf === pdf && pdfStatus.textContent) showPreviewActions(file);
    }
}


// Reflect existing operation messages without replacing live regions or retry countdowns.
const activityObserver = new MutationObserver(records => {
    for (const record of records) {
        const status = record.target.closest('[role="status"]');
        if (status) status.setAttribute("data-loading", String(/…|\.\.\.$|^Setting up library \(/.test(status.textContent)));
    }
});
for (const status of document.querySelectorAll('[role="status"]')) {
    activityObserver.observe(status, { childList: true, subtree: true });
}
