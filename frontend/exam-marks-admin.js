
import { auth } from "./firebase.js";
import {
    onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

// ==========================================
// CAMPUSOS EXAM MARKS ADMIN APPROVAL
// ==========================================

const API_URL = window.location.origin;

const examApprovalList = document.getElementById("examApprovalList");

let adminAuthorized = false;
let currentSubmissions = [];

// ==========================================
// DISPLAY MESSAGE
// ==========================================

function showMessage(message, color = "#8a6500") {
    examApprovalList.textContent = message;
    examApprovalList.style.color = color;
}

// ==========================================
// ADMIN AUTHENTICATION
// ==========================================

async function getAdminToken() {
    const user = auth.currentUser;

    if (!user || !adminAuthorized) {
        throw new Error("Administrator login required.");
    }

    showMessage("Checking administrator Firebase token...");

    const tokenResult = await user.getIdTokenResult(true);

    showMessage("Firebase token received. Checking admin permission...");

    if (tokenResult.claims.admin !== true) {
        adminAuthorized = false;
        throw new Error("Administrator permission required.");
    }

    return tokenResult.token;
}

// ==========================================
// API REQUEST
// ==========================================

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
// SAFE HTML HELPERS
// ==========================================

function escapeHTML(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

// ==========================================
// LOAD PENDING EXAM MARKS
// ==========================================

async function loadPendingExamMarks() {
    if (!adminAuthorized) {
        showMessage("Administrator access required.", "#b42318");
        return;
    }

    showMessage("Loading pending examination submissions...");

    try {
        const result = await apiRequest(
            "/api/admin/exam-marks/pending"
        );

        currentSubmissions = result.submissions || [];

        renderExamSubmissions();

    } catch (error) {
        console.error("Exam marks loading error:", error);
        showMessage(error.message, "#b42318");
    }
}

// ==========================================
// DISPLAY SUBMISSIONS
// ==========================================

function renderExamSubmissions() {
    if (!currentSubmissions.length) {
        examApprovalList.innerHTML = `
            <div class="exam-admin-empty">
                <h3>All caught up!</h3>
                <p>No pending examination submissions.</p>
            </div>
        `;
        return;
    }

    examApprovalList.innerHTML = `
        <div class="exam-admin-header">
            <h3>Pending Exam Submissions</h3>
            <span>${currentSubmissions.length} Pending</span>
            <button type="button" id="refreshExamMarksBtn">
                ↻ Refresh
            </button>
        </div>

        <div class="exam-admin-submissions">
            ${currentSubmissions.map(submission => `
                <article class="exam-admin-card"
                    data-id="${escapeHTML(submission.id)}">

                    <div class="exam-admin-card-header">
                        <div>
                            <h3>${escapeHTML(submission.examName)}</h3>
                            <p>${escapeHTML(submission.subject)}</p>
                        </div>

                        <span class="exam-pending-badge">
                            Pending Approval
                        </span>
                    </div>

                    <div class="exam-admin-details">
                        <p><strong>Teacher:</strong>
                            ${escapeHTML(submission.teacherName)}
                        </p>

                        <p><strong>Class:</strong>
                            ${escapeHTML(submission.className)}
                        </p>

                        <p><strong>Section:</strong>
                            ${escapeHTML(submission.section)}
                        </p>

                        <p><strong>Semester:</strong>
                            ${escapeHTML(submission.semester)}
                        </p>

                        <p><strong>Maximum Marks:</strong>
                            ${escapeHTML(submission.maxMarks)}
                        </p>

                        <p><strong>Students:</strong>
                            ${(submission.entries || []).length}
                        </p>
                    </div>

                    <div class="exam-admin-table-wrapper">
                        <table class="exam-admin-table">
                            <thead>
                                <tr>
                                    <th>Student</th>
                                    <th>Email</th>
                                    <th>Marks</th>
                                </tr>
                            </thead>

                            <tbody>
                                ${(submission.entries || []).map(student => `
                                    <tr>
                                        <td>${escapeHTML(student.studentName)}</td>
                                        <td>${escapeHTML(student.studentEmail)}</td>
                                        <td>
                                            <strong>
                                                ${escapeHTML(student.marks)}
                                                / ${escapeHTML(submission.maxMarks)}
                                            </strong>
                                        </td>
                                    </tr>
                                `).join("")}
                            </tbody>
                        </table>
                    </div>

                    <div class="exam-admin-actions">
                        <button
                            type="button"
                            class="exam-approve-btn"
                            data-action="approve"
                            data-id="${escapeHTML(submission.id)}">
                            ✓ Approve Marks
                        </button>

                        <button
                            type="button"
                            class="exam-reject-btn"
                            data-action="reject"
                            data-id="${escapeHTML(submission.id)}">
                            ✕ Reject Marks
                        </button>
                    </div>

                    <p class="exam-action-message" aria-live="polite"></p>

                </article>
            `).join("")}
        </div>
    `;

    document.getElementById("refreshExamMarksBtn")
        ?.addEventListener("click", loadPendingExamMarks);

    examApprovalList.querySelectorAll("[data-action]")
        .forEach(button => {
            button.addEventListener("click", handleExamAction);
        });
}

// ==========================================
// APPROVE OR REJECT
// ==========================================

async function handleExamAction(event) {
    const button = event.currentTarget;

    const submissionId = button.dataset.id;
    const action = button.dataset.action;

    const card = button.closest(".exam-admin-card");
    const message = card.querySelector(".exam-action-message");

    let rejectionReason = "";

    if (action === "reject") {
        rejectionReason = window.prompt(
            "Enter the reason for rejecting these marks:"
        );

        if (rejectionReason === null) return;

        rejectionReason = rejectionReason.trim();

        if (rejectionReason.length < 5) {
            message.textContent =
                "Please enter a reason containing at least 5 characters.";
            message.style.color = "#b42318";
            return;
        }

        if (rejectionReason.length > 500) {
            message.textContent =
                "Rejection reason cannot exceed 500 characters.";
            message.style.color = "#b42318";
            return;
        }
    }

    const confirmation = window.confirm(
        action === "approve"
            ? "Are you sure you want to approve these examination marks?"
            : "Are you sure you want to reject these examination marks?"
    );

    if (!confirmation) return;

    button.disabled = true;

    card.querySelectorAll("button").forEach(item => {
        item.disabled = true;
    });

    message.textContent = "Processing your request...";
    message.style.color = "#8a6500";

    try {
        const endpoint =
            `/api/admin/exam-marks/${encodeURIComponent(submissionId)}/${action}`;

        const options = {
            method: "PATCH"
        };

        if (action === "reject") {
            options.body = JSON.stringify({
                reason: rejectionReason
            });
        }

        const result = await apiRequest(endpoint, options);

        message.textContent =
            result.message ||
            (action === "approve"
                ? "Examination marks approved successfully."
                : "Examination marks rejected successfully.");

        message.style.color = "#16803c";

        await loadPendingExamMarks();

    } catch (error) {
        console.error("Exam approval action error:", error);
        message.textContent = error.message;
        message.style.color = "#b42318";

        card.querySelectorAll("button").forEach(item => {
            item.disabled = false;
        });
    }
}

// ==========================================
// VERIFY ADMIN AND INITIALIZE
// ==========================================

onAuthStateChanged(auth, async user => {
    adminAuthorized = false;

    if (!user) {
        showMessage(
            "Administrator login required. Please log in again.",
            "#b42318"
        );
        return;
    }

    try {
        const tokenResult = await user.getIdTokenResult(true);

        if (tokenResult.claims.admin !== true) {
            showMessage("Administrator permission required.", "#b42318");
            return;
        }

        adminAuthorized = true;

        console.log("Exam Marks Admin module authorized.");

        await loadPendingExamMarks();

    } catch (error) {
        console.error("Admin authentication error:", error);

        showMessage(
            "Unable to verify administrator access.",
            "#b42318"
        );
    }
});
