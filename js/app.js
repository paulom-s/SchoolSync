let session = null;
let expirationTimer;
let signInAttempt = 0;
let reconsiderDrivePermissions = false;
const googleConnectionPreference = "schoolsync.googleConnection";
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
const pdfControls = pdfViewer.querySelectorAll("[data-page-step], [data-zoom-step]");
const library = document.getElementById("library");
let activePdf = null;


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
    resetPhotoImport();
    currentFolderPath = [];
    document.getElementById("folder-path").textContent = "";
    document.getElementById("file-list").replaceChildren();
    document.getElementById("back-button").disabled = true;
    signInButton.disabled = false;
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
    grantDrivePermissionsButton.hidden = Boolean(session?.canUpload);
    grantDrivePermissionsButton.disabled = false;
    authStatus.textContent = !session?.canRead
        ? "Required Google Drive permissions were not granted. SchoolSync needs read access to open the library."
        : session.canUpload ? "Connected to Google Drive."
            : "Connected to Google Drive in read-only mode.";
}


// Request the two Drive scopes and replace session state only after a valid token response.
function requestDriveAuthorization(reconsider) {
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
                    authStatus.textContent = "Google sign-in failed. Try signing in again.";
                } else if (session?.canRead) {
                    authStatus.textContent = "Permission request declined. SchoolSync remains in read-only mode.";
                }
            } else {
                disconnect("Google sign-in failed. Try signing in again.");
            }
        }
    };

    try {
        const tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: "45484178905-2a4sv3tj63c7n2t1j35r2o5inh9pgo73.apps.googleusercontent.com",
            scope: `${driveReadScope} ${driveFileScope}`,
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
                const hasFileAccess = Boolean(response.scope) && google.accounts.oauth2.hasGrantedAllScopes(response, driveFileScope);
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
    disconnect("Revoking Google access…");
    signInButton.disabled = true;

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
        signInButton.disabled = false;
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
    if (destination.protocol !== "https:" || destination.origin !== "https://www.googleapis.com"
        || destination.username || destination.password || destination.hash
        || !allowedPath.test(destination.pathname)) {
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


// Find the unique SchoolSync root folder and open it.
async function findSchoolSyncFolder(reopenImports) {
    const requestSession = session;
    const query = `name = 'SchoolSync' and mimeType = '${folderMimeType}' and trashed = false`;
    const folders = await listDriveFiles(query, "id,name");

    if (!folders || !isSessionActive(requestSession)) {
        return;
    }
    if (folders.length !== 1) {
        driveError.textContent = folders.length === 0
            ? "The SchoolSync folder was not found in Google Drive."
            : "More than one SchoolSync folder was found in Google Drive.";
        return;
    }

    requestSession.rootFolderId = folders[0].id;
    openDocumentImportButton.hidden = false;
    if (requestSession.canUpload) {
        prepareImportDestination(requestSession);
    }
    if (reopenImports) {
        openDocumentImportButton.click();
    }
    return listFolderContents([folders[0]]);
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
    let files = await listDriveFiles(query, "id,name,mimeType", requestSession, navigationController.signal);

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

    currentFolderPath = folderPath;
    document.getElementById("folder-path").textContent = folderPath.map(
        // Use the display name for each folder in the path.
        (ancestor) => ancestor.name
    ).join(" / ");
    document.getElementById("back-button").disabled = folderPath.length === 1;
    const fileList = document.getElementById("file-list");

    fileList.replaceChildren();

    for (const file of files) {
        const item = document.createElement("li");

        if (file.mimeType === folderMimeType) {
            const button = document.createElement("button");
            button.textContent = file.name;

            // Open the subfolder with the path shown in this list.
            button.addEventListener("click", () => {
                listFolderContents([...folderPath, file]);
            });

            item.appendChild(button);
        } else if (file.mimeType === "application/pdf") {
            const button = document.createElement("button");
            button.textContent = file.name;

            // Open the selected PDF.
            button.addEventListener("click", () => {
                openPdf(file, button);
            });

            item.appendChild(button);
        } else {
            item.textContent = file.name;
        }

        fileList.appendChild(item);
    }
}


// Navigate back to the parent folder.
document.getElementById("back-button").addEventListener("click", () => {
    if (currentFolderPath.length > 1) {
        listFolderContents(currentFolderPath.slice(0, -1));
    }
});


// Update the page count, zoom and available controls.
function updatePdfControls(pdf) {
    document.getElementById("pdf-page-count").textContent = pdf.document
        ? `Page ${pdf.page} of ${pdf.document.numPages}` : "";
    document.getElementById("pdf-zoom").textContent = pdf.document
        ? `${Math.round(pdf.zoom * 100)}%` : "";

    for (const button of pdfControls) {
        const page = pdf.page + Number(button.dataset.pageStep ?? 0);
        const zoom = pdf.zoom + Number(button.dataset.zoomStep ?? 0);
        button.disabled = !pdf.document || pdf.rendering
            || page < 1 || page > pdf.document.numPages || zoom < 0.5 || zoom > 3;
    }
}


// Render one page at the selected zoom relative to the available width.
async function renderPdfPage(pdf) {
    pdf.rendering = true;
    updatePdfControls(pdf);
    pdfStatus.textContent = "Rendering page…";
    pdfPage.replaceChildren();

    try {
        const page = await pdf.document.getPage(pdf.page);
        if (activePdf !== pdf) {
            return;
        }

        const baseWidth = page.getViewport({ scale: 1 }).width;
        const fit = Math.min(1, Math.max(1, pdfPage.clientWidth) / baseWidth);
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

for (const button of pdfControls) {
    // Change the selected page or zoom and render it.
    button.addEventListener("click", () => {
        const pdf = activePdf;
        if (!pdf || button.disabled) {
            return;
        }
        pdf.page += Number(button.dataset.pageStep ?? 0);
        pdf.zoom += Number(button.dataset.zoomStep ?? 0);
        renderPdfPage(pdf);
    });
}


// Download a private Drive file and open it in the embedded PDF.js viewer.
async function openPdf(file, trigger) {
    const requestSession = session;
    if (!isSessionActive(requestSession) || !requestSession.canRead || activePdf) {
        return;
    }

    const pdf = { session: requestSession, trigger, download: new AbortController(), page: 1, zoom: 1 };
    activePdf = pdf;
    navigationRequest++;
    navigationController?.abort();
    driveError.textContent = "";
    library.hidden = true;
    pdfViewer.hidden = false;
    document.getElementById("pdf-title").textContent = file.name;
    pdfStatus.textContent = "Loading PDF…";
    updatePdfControls(pdf);
    pdfClose.focus();

    try {
        const pdfjs = await import(`${pdfDistribution}build/pdf.mjs`);
        if (activePdf !== pdf) {
            return;
        }
        pdfjs.GlobalWorkerOptions.workerSrc = `${pdfDistribution}build/pdf.worker.mjs`;

        const data = await readDrive(
            `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
            requestSession, "arrayBuffer", "Could not download the PDF", pdf.download.signal, pdfStatus
        );
        if (activePdf !== pdf) {
            return;
        }
        if (!data) {
            pdfStatus.textContent = "PDF unavailable.";
            return;
        }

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
        }
    } catch (error) {
        if (activePdf === pdf) {
            pdfStatus.textContent = error instanceof DriveRateLimitError
                ? error.message : "Could not open this PDF. Try closing and reopening it.";
        }
    }
}
