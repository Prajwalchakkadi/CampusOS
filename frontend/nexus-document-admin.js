import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API_URL = window.location.origin;

const form = document.getElementById("nexusDocumentForm");
const fileInput = document.getElementById("nexusDocumentFile");
const uploadButton = document.getElementById("nexusUploadButton");
const refreshButton = document.getElementById("nexusRefreshDocuments");
const message = document.getElementById("nexusUploadMessage");
const documentList = document.getElementById("nexusDocumentList");

let authorized = false;
let currentUser = null;

function showMessage(text, isError = false) {
    message.textContent = text;
    message.style.color = isError ? "#b91c1c" : "#047857";
}

async function getToken() {
    if (!authorized || !currentUser) {
        throw new Error("Main Administrator access required.");
    }

    const result = await currentUser.getIdTokenResult();
    if (result.claims.admin !== true) {
        authorized = false;
        throw new Error("Main Administrator access required.");
    }

    return currentUser.getIdToken();
}

async function apiRequest(endpoint, options = {}) {
    const token = await getToken();

    const response = await fetch(`${API_URL}/api/admin/nexus-documents${endpoint}`, {
        ...options,
        headers: {
            ...(options.headers || {}),
            Authorization: `Bearer ${token}`
        }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.message || `Request failed (${response.status}).`);
    }

    return data;
}

function formatSize(bytes) {
    if (bytes < 1024) return `${bytes} bytes`;
    return `${(bytes / 1024).toFixed(1)} KB`;
}

async function updateDocumentStatus(filename, status) {
    return apiRequest(`/${encodeURIComponent(filename)}/status`, {
        method: "PATCH",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ status })
    });
}

function renderDocuments(documents) {
    documentList.replaceChildren();

    if (!documents.length) {
        documentList.textContent = "No campus documents uploaded yet.";
        return;
    }

    documents.forEach(item => {
        const row = document.createElement("div");
        row.className = "nexus-document-row";

        const details = document.createElement("div");
        const name = document.createElement("strong");
        name.textContent = item.filename;

        const info = document.createElement("p");
        info.textContent = `${item.type.toUpperCase()} · ${formatSize(item.size)}`;

        details.append(name, info);

        const statusLabel = document.createElement("label");
        statusLabel.textContent = "Verification status: ";

        const statusSelect = document.createElement("select");
        statusSelect.setAttribute("aria-label", `Verification status for ${item.filename}`);

        const statuses = [
            ["pending", "Pending Review"],
            ["verified", "Verified Official"],
            ["sample", "Sample / Test"],
            ["rejected", "Rejected"]
        ];

        statuses.forEach(([value, label]) => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = label;
            statusSelect.appendChild(option);
        });

        statusSelect.value = statuses.some(([value]) => value === item.status)
            ? item.status
            : "pending";

        statusLabel.appendChild(statusSelect);

        const saveStatusButton = document.createElement("button");
        saveStatusButton.type = "button";
        saveStatusButton.textContent = "Save Status";

        saveStatusButton.addEventListener("click", async () => {
            saveStatusButton.disabled = true;
            statusSelect.disabled = true;

            try {
                await updateDocumentStatus(item.filename, statusSelect.value);
                showMessage(`Verification status updated: ${item.filename}`);
                await loadDocuments();
            } catch (error) {
                showMessage(error.message, true);
                saveStatusButton.disabled = false;
                statusSelect.disabled = false;
            }
        });

        details.append(statusLabel, saveStatusButton);

        const removeButton = document.createElement("button");
        removeButton.type = "button";
        removeButton.textContent = "Delete";
        removeButton.addEventListener("click", async () => {
            if (!window.confirm(`Delete "${item.filename}"?`)) return;

            removeButton.disabled = true;

            try {
                await apiRequest(`/${encodeURIComponent(item.filename)}`, {
                    method: "DELETE"
                });
                showMessage("Document deleted successfully.");
                await loadDocuments();
            } catch (error) {
                showMessage(error.message, true);
                removeButton.disabled = false;
            }
        });

        row.append(details, removeButton);
        documentList.appendChild(row);
    });
}

async function loadDocuments() {
    if (!authorized) return;

    documentList.textContent = "Loading campus documents...";

    try {
        const data = await apiRequest("");
        renderDocuments(data.documents || []);
    } catch (error) {
        documentList.textContent = error.message;
        showMessage(error.message, true);
    }
}

form.addEventListener("submit", async event => {
    event.preventDefault();

    if (!authorized) {
        showMessage("Main Administrator access required.", true);
        return;
    }

    const file = fileInput.files[0];

    if (!file) {
        showMessage("Please select a document first.", true);
        return;
    }

    if (file.size > 1024 * 1024) {
        showMessage("Maximum file size is 1 MB.", true);
        return;
    }

    uploadButton.disabled = true;
    showMessage("Uploading and validating document...");

    try {
        const body = new FormData();
        body.append("document", file);

        const data = await apiRequest("/upload", {
            method: "POST",
            body
        });

        showMessage(data.message || "Document uploaded successfully.");
        form.reset();
        await loadDocuments();
    } catch (error) {
        showMessage(error.message, true);
    } finally {
        uploadButton.disabled = false;
    }
});

refreshButton.addEventListener("click", loadDocuments);

onAuthStateChanged(auth, async user => {
    authorized = false;
    currentUser = null;

    if (!user) {
        showMessage("Administrator login required.", true);
        documentList.textContent = "Please sign in as the Main Administrator.";
        uploadButton.disabled = true;
        refreshButton.disabled = true;
        return;
    }

    try {
        const token = await user.getIdTokenResult(true);

        if (token.claims.admin !== true) {
            showMessage("Main Administrator access required.", true);
            documentList.textContent = "You do not have permission to manage campus documents.";
            uploadButton.disabled = true;
            refreshButton.disabled = true;
            return;
        }

        currentUser = user;
        authorized = true;
        uploadButton.disabled = false;
        refreshButton.disabled = false;

        showMessage("Main Administrator verified.");
        await loadDocuments();
    } catch (error) {
        showMessage("Unable to verify administrator access.", true);
        documentList.textContent = error.message;
        uploadButton.disabled = true;
        refreshButton.disabled = true;
    }
});

console.log("CampusOS Nexus AI document management ready.");
