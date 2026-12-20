let accessToken = null;
let currentFolderId = null;
const folderHistory = [];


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


// Find the SchoolSync root folder on Google Drive.
async function findSchoolSyncFolder() {
    const query = "name = 'SchoolSync' and mimeType = 'application/vnd.google-apps.folder' and trashed = false";

    const response = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name)`,
        {
            headers: {
                Authorization: `Bearer ${accessToken}`
            }
        }
    );

    if (!response.ok) {
        console.error("Drive API error:", response.status);
        return;
    }

    const data = await response.json();
    if (data.files.length !== 1) {
    console.error("Expected exactly one SchoolSync folder");
    return;
}

listFolderContents(data.files[0].id);
}


// Retrieve and display the contents of a folder.
async function listFolderContents(folderId) {
    const query = `'${folderId}' in parents and trashed = false`;

    const response = await fetch(
        `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(query)}&fields=files(id,name,mimeType)`,
        {
            headers: {
                Authorization: `Bearer ${accessToken}`
            }
        }
    );

    if (!response.ok) {
        console.error("Drive API error:", response.status);
        return;
    }

    const data = await response.json();
    currentFolderId = folderId;
    document.getElementById("back-button").disabled = folderHistory.length === 0;
    const fileList = document.getElementById("file-list");

    fileList.replaceChildren();

    for (const file of data.files) {
    const item = document.createElement("li");

    if (file.mimeType === "application/vnd.google-apps.folder") {
        const button = document.createElement("button");
        button.textContent = file.name;

        // Open a subfolder and save the current folder in history.
        button.addEventListener("click", () => {
            folderHistory.push(currentFolderId);
            listFolderContents(file.id);
        });

        item.appendChild(button);

    } else if (file.mimeType === "application/pdf") {
    const button = document.createElement("button");
    button.textContent = file.name;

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


// Navigate back to the previous folder.
document.getElementById("back-button").addEventListener("click", () => {
    if (folderHistory.length > 0) {
        listFolderContents(folderHistory.pop());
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