
import { auth, db } from "./firebase.js";

import {
    onAuthStateChanged,
    sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

import {
    collection,
    query,
    where,
    getDocs,
    doc,
    updateDoc,
    serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";

const API_URL = window.location.origin;

const applicationList = document.getElementById("applicationList");
const pendingCount = document.getElementById("pendingCount");
const approvedCount = document.getElementById("approvedCount");
const rejectedCount = document.getElementById("rejectedCount");

const teacherForm = document.getElementById("teacherForm");
const teacherNameInput = document.getElementById("teacherName");
const teacherEmailInput = document.getElementById("teacherEmail");
const createTeacherBtn = document.getElementById("createTeacherBtn");
const teacherMessage = document.getElementById("teacherMessage");

let adminAuthorized = false;

// ==========================================
// DISPLAY APPLICATION MESSAGES
// ==========================================

function showMessage(message) {
    applicationList.textContent = message;
}

// ==========================================
// VERIFY ADMINISTRATOR
// ==========================================

onAuthStateChanged(auth, async (user) => {
    console.log("[ADMIN AUTH TEST] Current Firebase user:", user ? user.email : "NULL");
    console.log("[ADMIN AUTH TEST] Auth persistence:", auth.currentUser ? "SIGNED IN" : "SIGNED OUT");

    adminAuthorized = false;

    if (!user) {
        showMessage("Administrator login required. Please log in again.");
        return;
    }

    try {

        const token = await user.getIdTokenResult(true);

        if (token.claims.admin !== true) {
showMessage(
    "DEBUG | Account: " + user.email +
    " | Admin claim: " + String(token.claims.admin)
);            return;
        }

        adminAuthorized = true;

        await loadApplications();

    } catch (error) {

        console.error(error);
        showMessage("Unable to verify administrator access.");

    }

});

// ==========================================
// LOAD STUDENT APPLICATIONS
// ==========================================

async function loadApplications() {

    showMessage("Loading applications...");

    try {

        const applicationsRef = collection(db, "pendingRegistrations");

        const snapshot = await getDocs(applicationsRef);

        applicationList.innerHTML = "";

        let pending = 0;
        let approved = 0;
        let rejected = 0;

        if (snapshot.empty) {

            showMessage("No student applications found.");

            pendingCount.textContent = "0";
            approvedCount.textContent = "0";
            rejectedCount.textContent = "0";

            return;
        }

        snapshot.forEach((application) => {

            const student = application.data();
            const applicationId = application.id;

            const status = String(student.status || "pending").toLowerCase();

            if (status === "pending") pending++;
            if (status === "approved") approved++;
            if (status === "rejected") rejected++;

            const card = createApplicationCard(
                student,
                applicationId
            );

            applicationList.appendChild(card);

        });

        pendingCount.textContent = pending;
        approvedCount.textContent = approved;
        rejectedCount.textContent = rejected;

    } catch (error) {

        console.error("Application loading error:", error);

        showMessage(
            "Unable to load applications: " +
            (error.code || error.message)
        );

    }

}

// ==========================================
// CREATE STUDENT APPLICATION CARD
// ==========================================

function createApplicationCard(student, applicationId) {

    const card = document.createElement("div");

    card.style.cssText =
        "background:white;padding:18px;margin:15px 0;" +
        "border-radius:10px;border:1px solid #ddd;";

    const name = document.createElement("h3");

    name.textContent =
        student.studentName || "Unnamed Student";

    const email = document.createElement("p");

    email.textContent =
        "Email: " + (student.email || "Not provided");

    const registration = document.createElement("p");

    registration.textContent =
        "Registration number: " +
        (student.registrationNumber || "Not provided");

    const status = document.createElement("p");

    status.textContent =
        "Status: " + (student.status || "pending");


  const academic = document.createElement("p");
  academic.textContent =
    "College: " + (student.collegeName || "Not provided") +
    " | Course: " + (student.courseName || "Not provided") +
    " | Semester: " + (student.semester || "Not provided") +
    " | Class: " + (student.className || "Not provided") +
    " | Section: " + (student.section || "Not provided") +
    " | Joining: " + (student.dateOfJoining || "Not provided") +
    " | Father's occupation: " + (student.fatherOccupation || "Not provided") +
    " | Mother's occupation: " + (student.motherOccupation || "Not provided");

  card.append(name, email, registration, academic, status);

    const currentStatus =
        String(student.status || "pending").toLowerCase();

    const editButton = createButton(
        "Edit Registration",
        "#6c757d"
    );

    editButton.addEventListener("click", () => {
        if (!adminAuthorized) {
            alert("Administrator access required.");
            return;
        }

        window.location.href =
            "admin-registration-edit.html?applicationId=" +
            encodeURIComponent(applicationId);
    });

    card.appendChild(editButton);

    // REGISTRATION EDIT HISTORY
    const historyButton = createButton(
        "View Edit History",
        "#0d6efd"
    );

    const historyPanel = document.createElement("div");
    historyPanel.style.cssText =
        "display:none;margin-top:12px;padding:14px;" +
        "background:#f8f9fa;border:1px solid #ddd;border-radius:8px;";

    historyButton.addEventListener("click", async () => {
        if (!adminAuthorized) {
            alert("Administrator access required.");
            return;
        }

        const isVisible = historyPanel.style.display !== "none";

        if (isVisible) {
            historyPanel.style.display = "none";
            historyButton.textContent = "View Edit History";
            return;
        }

        historyPanel.style.display = "block";
        historyButton.disabled = true;
        historyButton.textContent = "Loading History...";
        historyPanel.textContent = "Loading registration edit history...";

        try {
            const user = auth.currentUser;
            if (!user) {
                throw new Error("Please log in again.");
            }

            const idToken = await user.getIdToken(true);

            const response = await fetch(
                `${API_URL}/api/registration/admin/applications/${encodeURIComponent(applicationId)}/audit`,
                {
                    method: "GET",
                    headers: {
                        "Authorization": "Bearer " + idToken
                    }
                }
            );

            const result = await response.json();

            if (!response.ok || !result.success) {
                throw new Error(
                    result.message || "Unable to load edit history."
                );
            }

            historyPanel.replaceChildren();

            if (!Array.isArray(result.audits) || result.audits.length === 0) {
                historyPanel.textContent = "No registration edit history found.";
            } else {
                const heading = document.createElement("h4");
                heading.textContent = "Registration Edit History";
                historyPanel.appendChild(heading);

                const displayValue = (value) => {
                    if (value === null || value === undefined) {
                        return "Not set";
                    }

                    if (typeof value === "object") {
                        return JSON.stringify(value);
                    }

                    return String(value);
                };

                for (const audit of result.audits) {
                    const entry = document.createElement("div");
                    entry.style.cssText =
                        "padding:12px;margin:10px 0;background:white;" +
                        "border:1px solid #ddd;border-radius:6px;";

                    const actor = document.createElement("p");
                    actor.textContent =
                        "Edited by: " +
                        (audit.actorEmail || audit.actorUid || "Administrator");

                    const created = document.createElement("p");
                    const timestamp = audit.createdAt;
                    let dateText = "Date unavailable";

                    if (timestamp) {
                        const dateValue =
                            timestamp.seconds
                                ? new Date(timestamp.seconds * 1000)
                                : timestamp._seconds
                                    ? new Date(timestamp._seconds * 1000)
                                    : new Date(timestamp);

                        if (!Number.isNaN(dateValue.getTime())) {
                            dateText = dateValue.toLocaleString();
                        }
                    }

                    created.textContent = "Edited on: " + dateText;
                    entry.append(actor, created);

                    const details = audit.details || {};
                    const fields = Array.isArray(details.changedFields)
                        ? details.changedFields
                        : [];

                    for (const field of fields) {
                        const change = document.createElement("p");
                        change.style.cssText =
                            "margin:8px 0;overflow-wrap:anywhere;";

                        change.textContent =
                            field +
                            " | Previous: " +
                            displayValue(details.previousValues?.[field]) +
                            " | Updated: " +
                            displayValue(details.updatedValues?.[field]);

                        entry.appendChild(change);
                    }

                    historyPanel.appendChild(entry);
                }
            }

            historyButton.textContent = "Hide Edit History";

        } catch (error) {
            console.error("Registration audit history error:", error);
            historyPanel.textContent =
                "Unable to load edit history: " + error.message;
            historyButton.textContent = "Retry Edit History";
        } finally {
            historyButton.disabled = false;
        }
    });

    card.append(historyButton, historyPanel);

    if (currentStatus === "pending") {

        const approveButton = createButton(
            "Approve",
            "#198754"
        );

        approveButton.addEventListener("click", () => {
            updateApplication(applicationId, "approved");
        });

        const rejectButton = createButton(
            "Reject",
            "#dc3545"
        );

        rejectButton.addEventListener("click", () => {
            updateApplication(applicationId, "rejected");
        });

        card.append(approveButton, rejectButton);

    }

    if (currentStatus === "approved") {

        if (student.credentialStatus === "issued") {

            const issued = document.createElement("p");
            issued.textContent = "Student account: Created";
            card.appendChild(issued);

        } else {

            const accountButton = createButton(
                "Create Student Account",
                "#0d6efd"
            );

            accountButton.addEventListener("click", () => {
                createStudentAccount(applicationId, accountButton);
            });

            card.appendChild(accountButton);

        }

    }

    if (
        currentStatus === "approved" &&
        student.studentUid &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(
            String(student.parentEmail || "").trim()
        )
    ) {
        if (student.parentCredentialStatus === "issued") {
            const parentIssued = document.createElement("p");
            parentIssued.textContent = "Parent account: Created and linked";
            card.appendChild(parentIssued);

            const updateParentButton = createButton(
                "Update Parent Email",
                "#2563eb"
            );

            updateParentButton.addEventListener("click", () => {
                updateParentEmail(applicationId, updateParentButton);
            });

            card.appendChild(updateParentButton);
        } else {
            const parentButton = createButton(
                "Create Parent Account",
                "#047857"
            );

            parentButton.addEventListener("click", () => {
                createParentAccount(applicationId, parentButton);
            });

            card.appendChild(parentButton);
        }
    }

    return card;

}

// ==========================================
// CREATE BUTTON
// ==========================================

function createButton(label, color) {

    const button = document.createElement("button");

    button.textContent = label;

    button.style.cssText =
        `padding:10px;margin:5px 5px 5px 0;` +
        `background:${color};color:white;border:0;` +
        `border-radius:6px;cursor:pointer;`;

    return button;

}

// ==========================================
// UPDATE STUDENT APPLICATION
// ==========================================

async function updateApplication(applicationId, newStatus) {

    if (!adminAuthorized) {
        alert("Administrator access required.");
        return;
    }

    if (!confirm("Are you sure you want to " + newStatus + " this application?")) {
        return;
    }

    try {

        const applicationRef = doc(
            db,
            "pendingRegistrations",
            applicationId
        );

        await updateDoc(applicationRef, {
            status: newStatus,
            reviewedAt: serverTimestamp()
        });

        alert("Application " + newStatus + " successfully!");

        await loadApplications();

    } catch (error) {

        console.error(error);

        alert(
            "Unable to update application: " +
            (error.code || error.message)
        );

    }

}

// ==========================================
// ==========================================
// CREATE OR LINK PARENT FIREBASE ACCOUNT
// ==========================================
async function createParentAccount(applicationId, button) {
    if (!adminAuthorized) {
        alert("Administrator access required.");
        return;
    }

    if (!confirm(
        "Create or link the Parent account and send an activation email if required?"
    )) return;

    button.disabled = true;
    button.textContent = "Creating Parent account...";

    try {
        const user = auth.currentUser;
        if (!user) throw new Error("Please log in again.");

        const idToken = await user.getIdToken(true);

        const response = await fetch(
            `${API_URL}/api/admin/applications/${encodeURIComponent(applicationId)}/create-parent-account`,
            {
                method: "POST",
                headers: {
                    "Authorization": "Bearer " + idToken,
                    "Content-Type": "application/json"
                }
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Parent account creation failed.");
        }

        let message = result.message + "\\nParent email: " + result.email;

        if (result.sendSetupEmail) {
            try {
                button.textContent = "Sending activation email...";
                await sendPasswordResetEmail(auth, result.email);
                message += "\\n\\nFirebase activation email sent successfully.";
            } catch (emailError) {
                console.error("Parent activation email error:", emailError);
                message +=
                    "\\n\\nParent account is created and linked, but the activation email could not be sent: " +
                    emailError.message +
                    "\\nPlease retry the Parent account action to send it again.";
            }
        }

        alert(message);
        await loadApplications();

    } catch (error) {
        console.error("Parent account error:", error);
        alert("Unable to create Parent account: " + error.message);
    } finally {
        button.disabled = false;
        button.textContent = "Create Parent Account";
    }
}

// ==========================================
// UPDATE EXISTING PARENT EMAIL
// ==========================================
async function updateParentEmail(applicationId, button) {
    if (!adminAuthorized) {
        alert("Administrator access required.");
        return;
    }

    if (!confirm(
        "Update the existing Parent account to the new email saved in this student application? The existing password and student links will be preserved."
    )) {
        return;
    }

    button.disabled = true;
    button.textContent = "Updating Parent Email...";

    try {
        const user = auth.currentUser;
        if (!user) {
            throw new Error("Please log in again.");
        }

        const idToken = await user.getIdToken(true);
        const response = await fetch(
            `${API_URL}/api/admin/applications/${encodeURIComponent(applicationId)}/update-parent-email`,
            {
                method: "POST",
                headers: {
                    "Authorization": "Bearer " + idToken,
                    "Content-Type": "application/json"
                }
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Parent email update failed.");
        }

        let message = result.message + "\nNew Parent email: " + result.email;

        try {
            button.textContent = "Sending password reset link...";
            await sendPasswordResetEmail(auth, result.email);
            message += "\n\nPassword reset link sent successfully. Ask the parent to check Gmail Inbox and Spam.";
        } catch (emailError) {
            console.error("Parent password reset email error:", emailError);
            message += "\n\nEmail update succeeded, but the reset link could not be sent: " + emailError.message;
        }

        alert(message);
        await loadApplications();

    } catch (error) {
        console.error("Parent email update error:", error);
        alert("Unable to update Parent email: " + error.message);
        button.disabled = false;
        button.textContent = "Update Parent Email";
    }
}

// CREATE STUDENT FIREBASE ACCOUNT
// ==========================================

async function createStudentAccount(applicationId, button) {
    if (!adminAuthorized) {
        alert("Administrator access required.");
        return;
    }

    if (!confirm(
        "Create or recover this student's Firebase account and send a password setup email?"
    )) {
        return;
    }

    button.disabled = true;
    button.textContent = "Creating account...";

    try {
        const user = auth.currentUser;

        if (!user) {
            throw new Error("Please log in again.");
        }

        const idToken = await user.getIdToken(true);
        const accountUrl =
            `${API_URL}/api/admin/applications/${encodeURIComponent(applicationId)}/create-account`;

        const response = await fetch(accountUrl, {
            method: "POST",
            headers: {
                "Authorization": "Bearer " + idToken,
                "Content-Type": "application/json"
            }
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Account creation failed.");
        }

        const studentEmail = String(result.email || "").trim();

        if (!studentEmail) {
            throw new Error("Student email was not returned by the server.");
        }

        button.textContent = "Sending setup email...";

        await sendPasswordResetEmail(auth, studentEmail);

        const confirmResponse = await fetch(
            `${API_URL}/api/admin/applications/${encodeURIComponent(applicationId)}/confirm-email`,
            {
                method: "POST",
                headers: {
                    "Authorization": "Bearer " + idToken,
                    "Content-Type": "application/json"
                }
            }
        );

        const confirmResult = await confirmResponse.json();

        if (!confirmResponse.ok || !confirmResult.success) {
            throw new Error(
                confirmResult.message ||
                "Email was requested, but account status could not be updated."
            );
        }

        alert(
            "Student account is ready. Firebase password setup email sent to " +
            studentEmail
        );

        await loadApplications();

    } catch (error) {
        console.error("Student account error:", error);

        alert(
            "Student account process: " + error.message +
            "\n\nThe Firebase account may already exist. You can safely retry."
        );

        button.disabled = false;
        button.textContent = "Create Student Account";
    }
}

// ==========================================
// CREATE TEACHER FIREBASE ACCOUNT
// ==========================================

teacherForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    if (!adminAuthorized) {
        teacherMessage.textContent =
            "Administrator access required.";
        return;
    }

    const name = teacherNameInput.value.trim();
    const email = teacherEmailInput.value.trim().toLowerCase();

    if (!name || !email) {
        teacherMessage.textContent =
            "Please enter teacher name and email.";
        return;
    }

    const user = auth.currentUser;

    if (!user) {
        teacherMessage.textContent =
            "Please log in again.";
        return;
    }

    createTeacherBtn.disabled = true;
    createTeacherBtn.textContent = "Creating account...";

    teacherMessage.textContent =
        "Creating Firebase Teacher account...";

    try {

        const idToken = await user.getIdToken(true);

        const response = await fetch(
            `${API_URL}/api/admin/teachers/create-account`,
            {
                method: "POST",

                headers: {
                    "Authorization": "Bearer " + idToken,
                    "Content-Type": "application/json"
                },

                body: JSON.stringify({
                    name,
                    email
                })
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || "Teacher account creation failed."
            );
        }

        teacherMessage.textContent =
            "Teacher account created successfully. Password setup email sent to " +
            result.email;

        teacherMessage.style.color = "green";

        teacherForm.reset();

    } catch (error) {

        console.error("Teacher account error:", error);

        teacherMessage.textContent =
            "Unable to create teacher account: " +
            error.message;

        teacherMessage.style.color = "red";

    } finally {

        createTeacherBtn.disabled = false;
        createTeacherBtn.textContent =
            "Create Teacher Account";

    }

});
