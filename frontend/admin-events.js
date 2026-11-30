import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API_URL = window.location.origin;

const form = document.getElementById("adminEventForm");
const list = document.getElementById("adminEventsList");
const message = document.getElementById("adminEventsMessage");
const registrationsBox = document.getElementById("adminEventRegistrations");

let adminAuthorized = false;
let editingEventId = null;
let events = [];

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;", "<": "&lt;", ">": "&gt;",
        '"': "&quot;", "'": "&#39;"
    })[character]);
}

function showMessage(text, error = false) {
    message.textContent = text;
    message.style.color = error ? "#b42318" : "#806000";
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

function formatDate(value) {
    if (!value) return "Not specified";

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? "Not specified"
        : date.toLocaleString();
}

function toLocalDateTime(value) {
    if (!value) return "";

    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";

    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
}

function renderEvents() {
    if (!events.length) {
        list.innerHTML = "<p>No events or notices have been created yet.</p>";
        return;
    }

    list.innerHTML = events.map(event => `
        <article class="admin-event-card">
            <div class="admin-event-heading">
                <h3>${escapeHTML(event.title)}</h3>
                <span class="admin-event-status">${escapeHTML(event.status)}</span>
            </div>

            <p><strong>Type:</strong> ${escapeHTML(event.type)}</p>
            <p><strong>Category:</strong> ${escapeHTML(event.category)}</p>
            <p><strong>Date:</strong> ${escapeHTML(formatDate(event.date))}</p>
            <p><strong>Venue:</strong> ${escapeHTML(event.venue || "Not specified")}</p>
            <p><strong>Registrations:</strong> ${Number(event.registrationCount || 0)}
                ${event.maxCapacity ? "/ " + Number(event.maxCapacity) : ""}
            </p>

            <p>${escapeHTML(event.description)}</p>

            <div class="admin-event-actions">
                <button type="button" data-action="edit" data-id="${escapeHTML(event.id)}">Edit</button>
                <button type="button" data-action="publish" data-id="${escapeHTML(event.id)}">
                    ${event.status === "published" ? "Unpublish" : "Publish"}
                </button>
                <button type="button" data-action="registrations" data-id="${escapeHTML(event.id)}">
                    View Registrations
                </button>
                <button type="button" data-action="cancel" data-id="${escapeHTML(event.id)}">
                    Cancel
                </button>
            </div>
        </article>
    `).join("");
}

async function loadEvents() {
    try {
        showMessage("Loading events and notices...");
        const result = await apiRequest("/api/events/admin");
        events = result.events || [];
        renderEvents();
        showMessage("Loaded " + events.length + " events and notices.");
    } catch (error) {
        showMessage(error.message, true);
        list.textContent = "Unable to load events.";
    }
}

function resetForm() {
    form.reset();
    editingEventId = null;
    document.getElementById("adminEventSubmit").textContent = "Create Event / Notice";
    document.getElementById("adminEventCancelEdit").hidden = true;
    document.getElementById("adminEventStatus").value = "draft";
}

function editEvent(event) {
    editingEventId = event.id;

    form.elements.title.value = event.title || "";
    form.elements.type.value = event.type || "event";
    form.elements.category.value = event.category || "General";
    form.elements.description.value = event.description || "";
    form.elements.venue.value = event.venue || "";
    form.elements.date.value = toLocalDateTime(event.date);
    form.elements.endDate.value = toLocalDateTime(event.endDate);
    form.elements.registrationDeadline.value = toLocalDateTime(event.registrationDeadline);
    form.elements.maxCapacity.value = event.maxCapacity || "";
    form.elements.registrationOpen.checked = event.registrationOpen !== false;
    form.elements.status.value = event.status === "cancelled" ? "draft" : (event.status || "draft");

    document.getElementById("adminEventSubmit").textContent = "Save Changes";
    document.getElementById("adminEventCancelEdit").hidden = false;

    showMessage("Editing: " + event.title);
    form.scrollIntoView({ behavior: "smooth", block: "start" });
}

form.addEventListener("submit", async event => {
    event.preventDefault();

    try {
        const data = {
            title: form.elements.title.value.trim(),
            type: form.elements.type.value,
            category: form.elements.category.value.trim(),
            description: form.elements.description.value.trim(),
            venue: form.elements.venue.value.trim(),
            date: form.elements.date.value || null,
            endDate: form.elements.endDate.value || null,
            registrationDeadline: form.elements.registrationDeadline.value || null,
            maxCapacity: form.elements.maxCapacity.value || null,
            registrationOpen: form.elements.registrationOpen.checked,
            status: form.elements.status.value
        };

        const endpoint = editingEventId
            ? "/api/events/admin/" + encodeURIComponent(editingEventId)
            : "/api/events/admin";

        const result = await apiRequest(endpoint, {
            method: editingEventId ? "PATCH" : "POST",
            body: JSON.stringify(data)
        });

        showMessage(result.message || "Saved successfully.");
        resetForm();
        await loadEvents();

    } catch (error) {
        showMessage(error.message, true);
    }
});

document.getElementById("adminEventCancelEdit").addEventListener("click", resetForm);

document.getElementById("adminEventsRefresh").addEventListener("click", loadEvents);

list.addEventListener("click", async event => {
    const button = event.target.closest("button[data-action]");
    if (!button) return;

    const id = button.dataset.id;
    const action = button.dataset.action;
    const selected = events.find(item => item.id === id);

    if (!selected) return;

    try {
        if (action === "edit") {
            editEvent(selected);
            return;
        }

        if (action === "publish") {
            const status = selected.status === "published" ? "draft" : "published";

            if (!confirm(status === "published"
                ? "Publish this item for students?"
                : "Unpublish this item?")) return;

            const result = await apiRequest(
                "/api/events/admin/" + encodeURIComponent(id),
                {
                    method: "PATCH",
                    body: JSON.stringify({ status })
                }
            );

            showMessage(result.message);
            await loadEvents();
        }

        if (action === "cancel") {
            if (!confirm("Cancel this event or notice?")) return;

            const result = await apiRequest(
                "/api/events/admin/" + encodeURIComponent(id),
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        status: "cancelled",
                        registrationOpen: false
                    })
                }
            );

            showMessage(result.message);
            await loadEvents();
        }

        if (action === "registrations") {
            const result = await apiRequest(
                "/api/events/admin/" + encodeURIComponent(id) + "/registrations"
            );

            if (!result.registrations.length) {
                registrationsBox.textContent = "No students have registered yet.";
                return;
            }

            registrationsBox.innerHTML = `
                <h3>${escapeHTML(result.event.title)} — Student Registrations</h3>
                <p>Total: ${Number(result.total)}</p>
                ${result.registrations.map(student => `
                    <div class="admin-event-registration">
                        <strong>${escapeHTML(student.studentName || "Student")}</strong>
                        <p>${escapeHTML(student.email)}</p>
                        <p>Status: ${escapeHTML(student.status)}</p>
                        <p>Registered: ${escapeHTML(formatDate(student.registeredAt))}</p>
                    </div>
                `).join("")}
            `;
            registrationsBox.scrollIntoView({ behavior: "smooth" });
        }

    } catch (error) {
        showMessage(error.message, true);
    }
});

onAuthStateChanged(auth, async user => {
    adminAuthorized = false;

    if (!user) {
        showMessage("Administrator login required. Please log in.", true);
        return;
    }

    try {
        const token = await user.getIdTokenResult(true);

        if (token.claims.admin !== true) {
            showMessage("Administrator permission required.", true);
            return;
        }

        adminAuthorized = true;
        await loadEvents();

    } catch (error) {
        showMessage(error.message, true);
    }
});

console.log("CampusOS Admin Events module loaded.");
