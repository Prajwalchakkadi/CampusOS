import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const form = document.getElementById("adminRegistrationForm");
const statusBox = document.getElementById("applicationStatus");
const message = document.getElementById("message");
const saveButton = document.getElementById("saveButton");
const courseSelect = document.getElementById("courseName");
const semesterSelect = document.getElementById("semester");
const classInput = document.getElementById("className");

const applicationId = new URLSearchParams(location.search).get("applicationId");
let adminToken = null;

function updateAcademicFields(selectedSemester = "") {
    const total = courseSelect.value === "MBA" ? 4 : 8;
    semesterSelect.innerHTML = '<option value="">Select semester</option>';
    for (let i = 1; i <= total; i++) {
        const option = document.createElement("option");
        option.value = String(i);
        option.textContent = "Semester " + i;
        semesterSelect.appendChild(option);
    }
    if (selectedSemester && Number(selectedSemester) <= total) {
        semesterSelect.value = String(selectedSemester);
    }
    updateClassYear();
}

function updateClassYear() {
    const semester = Number(semesterSelect.value);
    const years = ["", "1st Year", "2nd Year", "3rd Year", "4th Year"];
    classInput.value = semester ? (years[Math.ceil(semester / 2)] || "") : "";
}

courseSelect.addEventListener("change", () => updateAcademicFields());
semesterSelect.addEventListener("change", updateClassYear);

async function api(path, options = {}) {
    const response = await fetch(path, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + adminToken,
            ...(options.headers || {})
        }
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
        throw new Error(result.message || "Request failed.");
    }
    return result;
}

function populate(application) {
    for (const [name, value] of Object.entries(application)) {
        const field = form.elements.namedItem(name);
        if (!field || value === null || value === undefined) continue;
        if (name === "courseName") {
            field.value = value;
            updateAcademicFields(application.semester || "");
        } else if (name !== "semester" && name !== "className") {
            field.value = String(value);
        }
    }
    if (application.semester) {
        semesterSelect.value = String(application.semester);
        updateClassYear();
    }
}

onAuthStateChanged(auth, async user => {
    if (!user) {
        statusBox.textContent = "Please sign in with an administrator account.";
        return;
    }

    try {
        const tokenResult = await user.getIdTokenResult(true);
        if (tokenResult.claims.admin !== true) {
            statusBox.textContent = "Access denied. Administrator permission is required.";
            return;
        }
        if (!applicationId) {
            statusBox.textContent = "Missing application ID.";
            return;
        }

        adminToken = await user.getIdToken(true);
        const result = await api(
            "/api/registration/admin/applications/" + encodeURIComponent(applicationId)
        );
        populate(result.application);
        statusBox.textContent =
            "Loaded application. Current status: " +
            (result.application.status || "pending");
        form.hidden = false;
    } catch (error) {
        statusBox.textContent = error.message;
    }
});

form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!form.reportValidity()) return;

    const data = new FormData(form);
    const application = {};
    for (const [key, value] of data.entries()) {
        application[key] = String(value).trim();
    }

    if (![application.phone, application.fatherPhone, application.motherPhone]
        .every(value => /^[0-9]{10}$/.test(value))) {
        message.textContent = "Enter valid 10-digit phone numbers.";
        return;
    }

    saveButton.disabled = true;
    message.textContent = "Saving registration changes...";
    try {
        const result = await api(
            "/api/registration/admin/applications/" + encodeURIComponent(applicationId),
            { method: "PUT", body: JSON.stringify(application) }
        );
        message.textContent = result.message;
    } catch (error) {
        message.textContent = "Save failed: " + error.message;
    } finally {
        saveButton.disabled = false;
    }
});

document.getElementById("backButton").addEventListener("click", () => {
    location.href = "admin.html";
});
