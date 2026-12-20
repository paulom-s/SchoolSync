let accessToken = null;
let currentFolderPath = [];
let navigationRequest = 0;
const folderMimeType = "application/vnd.google-apps.folder";
const nameCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });


// Authenticate the user and request Google Drive access.
document.getElementById("google-sign-in").addEventListener("click", () => {

    const tokenClient = google.accounts.oauth2.initTokenClient({
        client_id: "45484178905-2a4sv3tj63c7n2t1j35r2o5inh9pgo73.apps.googleusercontent.com",
        scope: "https://www.googleapis.com/auth/drive.readonly",

        // Store the access token and load the SchoolSync folder.
        callback: (response) => {
            if (response.error) {
                console.error(response.error);
                return;
            }

            accessToken = response.access_token;
            document.getElementById("auth-status").textContent = "Connected";
            findSchoolSyncFolder();
        }
    });

    tokenClient.requestAccessToken();
});


// Collect all Drive results, following a continuation token only when present.
async function listDriveFiles(query, fileFields) {
    const params = new URLSearchParams({ q: query, fields: `nextPageToken,files(${fileFields})` });
    const files = [];
    const token = accessToken;
    let pageToken;

    do {
        if (pageToken) {
            params.set("pageToken", pageToken);
        }

        const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
            headers: { Authorization: `Bearer ${token}` }
        });

        if (!response.ok) {
            console.error("Drive API error:", response.status);
            return null;
        }

        const data = await response.json();
        files.push(...(data.files ?? []));
        pageToken = data.nextPageToken;
    } while (pageToken);

    return files;
}


// Find the unique SchoolSync root folder and open it.
async function findSchoolSyncFolder() {
    const token = accessToken;
    const query = `name = 'SchoolSync' and mimeType = '${folderMimeType}' and trashed = false`;
    const folders = await listDriveFiles(query, "id,name");

    if (!folders || token !== accessToken) {
        return;
    }
    if (folders.length !== 1) {
        console.error("Expected exactly one SchoolSync folder");
        return;
    }

    return listFolderContents([folders[0]]);
}


// Load a folder and update its path and list together when the latest request succeeds.
async function listFolderContents(folderPath) {
    const request = ++navigationRequest;
    const token = accessToken;
    const folder = folderPath[folderPath.length - 1];
    const query = `'${folder.id}' in parents and trashed = false`;
    let files = await listDriveFiles(query, "id,name,mimeType");

    if (!files || request !== navigationRequest || token !== accessToken) {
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
    const pdfTab = window.open("about:blank", "_blank");

    if (!pdfTab) {
        console.error("Popup blocked");
        return;
    }

    const response = await fetch(
        `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
        {
            headers: {
                Authorization: `Bearer ${accessToken}`
            }
        }
    );

    if (!response.ok) {
        console.error("PDF loading error:", response.status);
        pdfTab.close();
        return;
    }

    const blob = await response.blob();
    const pdfUrl = URL.createObjectURL(blob);

    pdfTab.location.href = pdfUrl;
}