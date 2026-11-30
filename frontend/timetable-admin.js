import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API_URL = window.location.origin;

const form = document.getElementById("timetableForm");
const teacherSelect = document.getElementById("timetableTeacher");
const entryList = document.getElementById("timetableList");
const message = document.getElementById("timetableMessage");
const loadButton = document.getElementById("loadTimetableBtn");
const saveButton = document.getElementById("saveTimetableBtn");
const cancelButton = document.getElementById("cancelTimetableEdit");

let adminAuthorized = false;
let editingId = null;

function showMessage(text, color = "#334155") {
    message.textContent = text;
    message.style.color = color;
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

    return user.getIdToken(true);
}

async function apiRequest(endpoint, options = {}) {
    const token = await getAdminToken();

    const response = await fetch(`${API_URL}${endpoint}`, {
        ...options,
        headers: {
            ...(options.headers || {}),
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        }
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
        throw new Error(result.message || "Request failed.");
    }

    return result;
}

// ==========================================
// LOAD TEACHERS
// ==========================================

async function loadTeachers() {
    const result = await apiRequest("/api/teachers");

    teacherSelect.innerHTML =
        '<option value="">Select teacher</option>';

    result.teachers.forEach(teacher => {
        const option = document.createElement("option");

        option.value = teacher.uid;
        option.textContent = `${teacher.name} (${teacher.email})`;

        teacherSelect.appendChild(option);
    });
}

// ==========================================
// READ FORM DATA
// ==========================================

function getFormData() {
    return {
        subject: document.getElementById("timetableSubject").value.trim(),
        subjectCode: document.getElementById("timetableCode").value.trim(),
        teacherUid: teacherSelect.value,
        classroom: document.getElementById("timetableClassroom").value.trim(),
        day: document.getElementById("timetableDay").value,
        startTime: document.getElementById("timetableStart").value,
        endTime: document.getElementById("timetableEnd").value,
        classType: document.getElementById("timetableType").value,
        className: document.getElementById("timetableClass").value.trim(),
        section: document.getElementById("timetableSection").value.trim(),
        semester: document.getElementById("timetableSemester").value.trim()
    };
}

// ==========================================
// LOAD TIMETABLE ENTRIES
// ==========================================

async function loadTimetable() {
    loadButton.disabled = true;
    entryList.textContent = "Loading timetable...";

    try {
        const result = await apiRequest("/api/admin/timetable");

        entryList.innerHTML = "";

        if (!result.entries.length) {
            entryList.textContent = "No timetable entries created yet.";
            return;
        }

        result.entries.sort((a, b) =>
            a.day.localeCompare(b.day) ||
            a.startTime.localeCompare(b.startTime)
        );

        result.entries.forEach(entry => {
            const card = document.createElement("article");
            card.className = "timetable-admin-card";

            const heading = document.createElement("h3");
            heading.textContent = `${entry.subject} (${entry.subjectCode})`;

            const details = document.createElement("p");
            details.textContent =
                `${entry.day} | ${entry.startTime}–${entry.endTime} | ` +
                `${entry.classType} | ${entry.classroom}`;

            const teacher = document.createElement("p");
            teacher.textContent = `Teacher: ${entry.teacherName}`;

            const classDetails = document.createElement("p");
            classDetails.textContent =
                `Class: ${entry.className} | Section: ${entry.section} | ` +
                `Semester: ${entry.semester}`;

            const status = document.createElement("p");
            status.textContent = entry.published
                ? "Status: Published"
                : "Status: Draft";

            const editButton = document.createElement("button");
            editButton.type = "button";
            editButton.textContent = "Edit";
            editButton.addEventListener("click", () => editEntry(entry));

            const publishButton = document.createElement("button");
            publishButton.type = "button";
            publishButton.textContent = entry.published
                ? "Unpublish"
                : "Publish";

            publishButton.addEventListener("click", () =>
                changePublishStatus(entry.id, !entry.published)
            );

            const deleteButton = document.createElement("button");
            deleteButton.type = "button";
            deleteButton.textContent = "Delete";

            deleteButton.addEventListener("click", () =>
                deleteEntry(entry.id)
            );

            card.append(
                heading,
                details,
                teacher,
                classDetails,
                status,
                editButton,
                publishButton,
                deleteButton
            );

            entryList.appendChild(card);
        });

        showMessage(
            `${result.entries.length} timetable entries loaded.`,
            "#047857"
        );

    } catch (error) {
        console.error("Timetable loading error:", error);
        entryList.textContent = error.message;
        showMessage(error.message, "#dc2626");
    } finally {
        loadButton.disabled = false;
    }
}

// ==========================================
// CREATE OR UPDATE ENTRY
// ==========================================

form.addEventListener("submit", async event => {
    event.preventDefault();

    if (!adminAuthorized) {
        showMessage("Administrator access required.", "#dc2626");
        return;
    }

    const data = getFormData();

    if (Object.values(data).some(value => !value)) {
        showMessage("Please complete every field.", "#dc2626");
        return;
    }

    saveButton.disabled = true;

    try {
        const result = await apiRequest(
            editingId
                ? `/api/admin/timetable/${editingId}`
                : "/api/admin/timetable",
            {
                method: editingId ? "PUT" : "POST",
                body: JSON.stringify(data)
            }
        );

        showMessage(result.message, "#047857");

        resetForm();
        await loadTimetable();

    } catch (error) {
        console.error("Timetable save error:", error);
        showMessage(error.message, "#dc2626");
    } finally {
        saveButton.disabled = false;
    }
});

// ==========================================
// EDIT ENTRY
// ==========================================

function editEntry(entry) {
    editingId = entry.id;

    document.getElementById("timetableSubject").value = entry.subject;
    document.getElementById("timetableCode").value = entry.subjectCode;
    teacherSelect.value = entry.teacherUid;
    document.getElementById("timetableClassroom").value = entry.classroom;
    document.getElementById("timetableDay").value = entry.day;
    document.getElementById("timetableStart").value = entry.startTime;
    document.getElementById("timetableEnd").value = entry.endTime;
    document.getElementById("timetableType").value = entry.classType;
    document.getElementById("timetableClass").value = entry.className;
    document.getElementById("timetableSection").value = entry.section;
    document.getElementById("timetableSemester").value = entry.semester;

    saveButton.textContent = "Update Timetable Entry";
    cancelButton.hidden = false;

    showMessage("Editing timetable entry.");
    form.scrollIntoView({ behavior: "smooth", block: "start" });
}

// ==========================================
// RESET FORM
// ==========================================

function resetForm() {
    form.reset();
    editingId = null;

    saveButton.textContent = "Save Timetable Entry";
    cancelButton.hidden = true;
}

cancelButton.addEventListener("click", resetForm);

// ==========================================
// PUBLISH / UNPUBLISH
// ==========================================

async function changePublishStatus(id, published) {
    try {
        const result = await apiRequest(
            `/api/admin/timetable/${id}/publish`,
            {
                method: "PATCH",
                body: JSON.stringify({ published })
            }
        );

        showMessage(result.message, "#047857");
        await loadTimetable();

    } catch (error) {
        showMessage(error.message, "#dc2626");
    }
}

// ==========================================
// DELETE ENTRY
// ==========================================

async function deleteEntry(id) {
    if (!confirm("Are you sure you want to delete this timetable entry?")) {
        return;
    }

    try {
        const result = await apiRequest(
            `/api/admin/timetable/${id}`,
            { method: "DELETE" }
        );

        showMessage(result.message, "#047857");

        if (editingId === id) {
            resetForm();
        }

        await loadTimetable();

    } catch (error) {
        showMessage(error.message, "#dc2626");
    }
}

// ==========================================
// BUTTON EVENTS
// ==========================================

loadButton.addEventListener("click", loadTimetable);

// ==========================================
// ADMIN AUTHENTICATION
// ==========================================

onAuthStateChanged(auth, async user => {
    adminAuthorized = false;

    loadButton.disabled = true;
    saveButton.disabled = true;
    cancelButton.disabled = true;

    if (!user) {
        showMessage("Please log in as administrator.", "#dc2626");
        return;
    }

    try {
        const token = await user.getIdTokenResult(true);

        if (token.claims.admin !== true) {
            showMessage("Access denied: administrator only.", "#dc2626");
            return;
        }

        adminAuthorized = true;

        await loadTeachers();

        loadButton.disabled = false;
        saveButton.disabled = false;
        cancelButton.disabled = false;

        showMessage(
            "Administrator verified. Timetable manager ready.",
            "#047857"
        );

        await loadTimetable();

    } catch (error) {
        console.error("Timetable admin authentication error:", error);
        showMessage(error.message, "#dc2626");
    }
});
