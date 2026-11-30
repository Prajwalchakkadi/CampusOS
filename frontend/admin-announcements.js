import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

// ==========================================
// CAMPUSOS ADMIN ANNOUNCEMENTS MANAGEMENT
// ==========================================

const API_URL = window.location.origin;

const form = document.getElementById("adminAnnouncementForm");
const list = document.getElementById("adminAnnouncementsList");
const message = document.getElementById("adminAnnouncementsMessage");
const refreshButton = document.getElementById("adminAnnouncementsRefresh");

let adminAuthorized = false;
let announcements = [];

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#039;"
    })[character]);
}

function showMessage(text, error = false) {
    message.textContent = text;
    message.style.color = error ? "#b42318" : "#806000";
}

function formatDate(value) {
    if (!value) return "Not published";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "Date unavailable";

    return date.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short"
    });
}

async function getAdminToken() {
    const user = auth.currentUser;

    if (!user || !adminAuthorized) {
        throw new Error("Administrator login required.");
    }

    const result = await user.getIdTokenResult(true);

    if (result.claims.admin !== true) {
        adminAuthorized = false;
        throw new Error("Administrator permission required.");
    }

    return result.token;
}

async function apiRequest(endpoint, options = {}) {
    const token = await getAdminToken();

    const response = await fetch(API_URL + endpoint, {
        ...options,
        headers: {
            ...(options.headers || {}),
            Authorization: "Bearer " + token,
            "Content-Type": "application/json"
        }
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message || "Request failed.");
    }

    return result;
}

function renderAnnouncements() {
    if (!announcements.length) {
        list.textContent = "No announcements created yet.";
        return;
    }

    list.innerHTML = announcements.map(item => {
        const status = item.status || "draft";
        const isDraft = status === "draft";

        return `
            <article class="admin-announcement-card">
                <div class="admin-announcement-heading">
                    <h3>${escapeHTML(item.title)}</h3>
                    <span class="admin-announcement-status ${escapeHTML(status)}">
                        ${escapeHTML(status.toUpperCase())}
                    </span>
                </div>

                <p class="admin-announcement-message">
                    ${escapeHTML(item.message)}
                </p>

                <p><strong>Category:</strong> ${escapeHTML(item.type)}</p>
                <p><strong>Audience:</strong> All approved students</p>
                <p><strong>Created:</strong> ${escapeHTML(formatDate(item.createdAt))}</p>
                <p><strong>Published:</strong> ${escapeHTML(formatDate(item.publishedAt))}</p>
                <p><strong>Students notified:</strong> ${Number(item.recipientCount) || 0}</p>

                ${isDraft ? `
                    <button
                        type="button"
                        class="admin-announcement-publish"
                        data-action="publish"
                        data-id="${escapeHTML(item.id)}">
                        Publish to Students
                    </button>
                ` : ""}
            </article>
        `;
    }).join("");
}

async function loadAnnouncements() {
    list.textContent = "Loading announcements...";

    try {
        const result = await apiRequest("/api/announcements");

        announcements = Array.isArray(result.announcements)
            ? result.announcements
            : [];

        renderAnnouncements();
        showMessage("Loaded " + announcements.length + " announcements.");
    } catch (error) {
        list.textContent = "Unable to load announcements.";
        showMessage(error.message, true);
    }
}

// Save announcement as a draft.
form.addEventListener("submit", async event => {
    event.preventDefault();

    const submitButton = form.querySelector('button[type="submit"]');
    submitButton.disabled = true;

    try {
        const data = {
            title: form.elements.title.value.trim(),
            message: form.elements.message.value.trim(),
            type: form.elements.type.value,
            audience: "all"
        };

        if (!data.title || !data.message) {
            throw new Error("Enter both a title and announcement message.");
        }

        const result = await apiRequest("/api/announcements", {
            method: "POST",
            body: JSON.stringify(data)
        });

        form.reset();
        showMessage(result.message || "Announcement saved as draft.");
        await loadAnnouncements();

    } catch (error) {
        showMessage(error.message, true);
    } finally {
        submitButton.disabled = false;
    }
});

// Publish a selected draft.
list.addEventListener("click", async event => {
    const button = event.target.closest('button[data-action="publish"]');

    if (!button) return;

    const id = button.dataset.id;
    const selected = announcements.find(item => item.id === id);

    if (!selected || selected.status !== "draft") return;

    if (!window.confirm(
        "Publish this announcement to all approved students? This will send student notifications."
    )) {
        return;
    }

    button.disabled = true;
    button.textContent = "Publishing...";

    try {
        const result = await apiRequest(
            "/api/announcements/" + encodeURIComponent(id) + "/publish",
            { method: "POST" }
        );

        showMessage(
            (result.message || "Published successfully.") +
            " Students notified: " + Number(result.recipientCount || 0)
        );

        await loadAnnouncements();

    } catch (error) {
        showMessage(error.message, true);
        button.disabled = false;
        button.textContent = "Publish to Students";
    }
});

refreshButton.addEventListener("click", loadAnnouncements);

// Verify Firebase administrator access.
onAuthStateChanged(auth, async user => {
    adminAuthorized = false;

    if (!user) {
        list.textContent = "Administrator login required.";
        showMessage("Please log in as an administrator.", true);
        return;
    }

    try {
        const token = await user.getIdTokenResult(true);

        if (token.claims.admin !== true) {
            list.textContent = "Administrator access denied.";
            showMessage("Administrator permission required.", true);
            return;
        }

        adminAuthorized = true;
        await loadAnnouncements();

    } catch (error) {
        showMessage(error.message, true);
    }
});

console.log("CampusOS Admin Announcements module loaded.");
