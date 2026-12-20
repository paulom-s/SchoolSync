let session = null;
let expirationTimer;
const signInButton = document.getElementById("google-sign-in");
const signOutButton = document.getElementById("google-sign-out");
const authStatus = document.getElementById("auth-status");
const driveError = document.getElementById("drive-error");
let currentFolderPath = [];
let navigationRequest = 0;
const folderMimeType = "application/vnd.google-apps.folder";
const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });


// Clear local authentication and library state, and cancel pending Drive requests.
function disconnect(message) {
    const previousSession = session;
    session = null;
    previousSession?.controller.abort();
    clearTimeout(expirationTimer);
    currentFolderPath = [];
    document.getElementById("folder-path").textContent = "";
    document.getElementById("file-list").replaceChildren();
    document.getElementById("back-button").disabled = true;
    signInButton.disabled = false;
    signOutButton.disabled = true;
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


// Authenticate the user and request Google Drive access.
signInButton.addEventListener("click", () => {
    signInButton.disabled = true;
    authStatus.textContent = "Signing in…";

    // Restore the sign-in button after an OAuth or popup error.
    const signInFailed = () => {
        disconnect("Google sign-in failed. Try signing in again.");
    };

    try {
        const tokenClient = google.accounts.oauth2.initTokenClient({
            client_id: "45484178905-2a4sv3tj63c7n2t1j35r2o5inh9pgo73.apps.googleusercontent.com",
            scope: "https://www.googleapis.com/auth/drive.readonly",
            error_callback: signInFailed,

            // Store the token and its deadline in memory, then load the library.
            callback: (response) => {
                const lifetime = Number(response.expires_in) * 1000;
                if (response.error || !response.access_token || !Number.isFinite(lifetime) || lifetime <= 0) {
                    signInFailed();
                    return;
                }

                session = {
                    token: response.access_token,
                    expiresAt: Date.now() + lifetime,
                    controller: new AbortController()
                };
                const authorizedSession = session;
                // Expire only the session that scheduled this timer.
                expirationTimer = setTimeout(() => {
                    isSessionActive(authorizedSession);
                }, lifetime);

                signOutButton.disabled = false;
                authStatus.textContent = "Connected to Google Drive.";
                findSchoolSyncFolder();
            }
        });

        tokenClient.requestAccessToken();
    } catch {
        signInFailed();
    }
});


// Sign out of SchoolSync and remove the current library from view.
signOutButton.addEventListener("click", () => {
    disconnect("Signed out. Sign in with Google to access your library.");
});


// Read a Drive response only while its session is active.
async function readDrive(url, requestSession, format, errorMessage) {
    if (!isSessionActive(requestSession)) {
        return null;
    }

    try {
        const response = await fetch(url, {
            headers: { Authorization: `Bearer ${requestSession.token}` },
            signal: requestSession.controller.signal
        });
        if (!isSessionActive(requestSession)) {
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
        return isSessionActive(requestSession) ? data : null;
    } catch {
        if (isSessionActive(requestSession)) {
            driveError.textContent = `${errorMessage}. Check your connection and try again.`;
        }
        return null;
    }
}


// Collect all Drive results, following a continuation token only when present.
async function listDriveFiles(query, fileFields) {
    const params = new URLSearchParams({ q: query, fields: `nextPageToken,files(${fileFields})` });
    const files = [];
    const requestSession = session;
    let pageToken;

    do {
        if (pageToken) {
            params.set("pageToken", pageToken);
        }

        const data = await readDrive(
            `https://www.googleapis.com/drive/v3/files?${params}`,
            requestSession, "json", "Could not load Google Drive files"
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
async function findSchoolSyncFolder() {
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

    return listFolderContents([folders[0]]);
}


// Load a folder and update its path and list together when the latest request succeeds.
async function listFolderContents(folderPath) {
    driveError.textContent = "";
    const request = ++navigationRequest;
    const requestSession = session;
    const folder = folderPath[folderPath.length - 1];
    const query = `'${folder.id}' in parents and trashed = false`;
    let files = await listDriveFiles(query, "id,name,mimeType");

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
                openPdf(file.id);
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


// Download a PDF from Google Drive and open it in a new tab.
async function openPdf(fileId) {
    const requestSession = session;
    if (!isSessionActive(requestSession)) {
        return;
    }

    driveError.textContent = "";
    const pdfTab = window.open("about:blank", "_blank");
    if (!pdfTab) {
        driveError.textContent = "Allow popups to open PDFs.";
        return;
    }

    const blob = await readDrive(
        `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
        requestSession, "blob", "Could not open the PDF"
    );
    if (!blob || !isSessionActive(requestSession)) {
        pdfTab.close();
        return;
    }

    pdfTab.location.href = URL.createObjectURL(blob);
}
