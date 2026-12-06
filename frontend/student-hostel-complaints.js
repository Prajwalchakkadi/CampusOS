// CAMPUSOS - STUDENT HOSTEL COMPLAINTS

const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");
const $ = (id) => document.getElementById(id);

let hostelComplaints = [];

if (!token || role !== "Student") {
  alert("Please log in using your student account.");
  window.location.href = "index.html";
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character]);
}

function showMessage(message, isError = false) {
  const element = $("pageMessage");
  element.textContent = message;
  element.classList.toggle("error", isError);
  element.hidden = false;
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${API_URL}/api/hostel${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    throw new Error(result.message || "Request failed.");
  }

  return result;
}

function formatDate(timestamp) {
  if (!timestamp) return "Not available";

  let date;

  if (timestamp._seconds || timestamp.seconds) {
    date = new Date((timestamp._seconds || timestamp.seconds) * 1000);
  } else {
    date = new Date(timestamp);
  }

  if (Number.isNaN(date.getTime())) return "Not available";

  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatStatus(status) {
  if (status === "in_progress") return "In Progress";
  if (status === "resolved") return "Resolved";
  return "Pending";
}

function renderComplaints() {
  const container = $("complaintHistory");

  if (!hostelComplaints.length) {
    container.innerHTML =
      '<div class="empty-state">You have not submitted any hostel complaints yet.</div>';
    return;
  }

  container.innerHTML = hostelComplaints.map((complaint, index) => {
    const status = ["pending", "in_progress", "resolved"].includes(complaint.status)
      ? complaint.status
      : "pending";

    const history = Array.isArray(complaint.statusHistory)
      ? complaint.statusHistory
      : [];

    return `
      <article class="complaint-card">
        <div class="complaint-card-top">
          <div>
            <h3>${escapeHtml(complaint.subject || "Hostel Complaint")}</h3>
            <div class="complaint-meta">
              Complaint ${hostelComplaints.length - index}<br>
              Category: ${escapeHtml(complaint.category || "Other")}<br>
              Submitted: ${escapeHtml(formatDate(complaint.createdAt))}
            </div>
          </div>
          <span class="complaint-status status-${status}">
            ${formatStatus(status)}
          </span>
        </div>

        <p class="complaint-description">${escapeHtml(complaint.description || "")}</p>

        ${complaint.wardenRemark ? `
          <div class="warden-remark">
            <strong>Warden's remarks:</strong><br>
            ${escapeHtml(complaint.wardenRemark)}
          </div>
        ` : `
          <div class="complaint-meta">No Warden remarks yet.</div>
        `}

        ${history.length ? `
          <div class="status-history">
            <strong>Status history</strong>
            ${history.map(item => `
              <div>
                ${escapeHtml(formatStatus(item.status || item.previousStatus))} —
                ${escapeHtml(formatDate(item.changedAt))}
              </div>
              ${item.remark ? `<div>${escapeHtml(item.remark)}</div>` : ""}
            `).join("")}
          </div>
        ` : ""}
      </article>
    `;
  }).join("");
}

async function loadComplaints() {
  $("complaintHistory").innerHTML =
    '<p class="loading-text">Loading your complaints...</p>';

  const result = await apiRequest("/student/complaints/me");

  hostelComplaints = Array.isArray(result.complaints)
    ? result.complaints
    : [];

  renderComplaints();
}

$("complaintForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  const category = $("complaintCategory").value.trim();
  const subject = $("complaintSubject").value.trim();
  const description = $("complaintDescription").value.trim();
  const button = $("submitComplaintButton");
  const message = $("formMessage");

  if (!category || subject.length < 5 || subject.length > 120 ||
      description.length < 10 || description.length > 2000) {
    message.textContent =
      "Select a category. Subject must be 5–120 characters and description 10–2000 characters.";
    return;
  }

  button.disabled = true;
  message.textContent = "Submitting your complaint...";

  try {
    await apiRequest("/student/complaints", {
      method: "POST",
      body: JSON.stringify({ category, subject, description })
    });

    $("complaintForm").reset();
    message.textContent = "Complaint submitted successfully.";
    showMessage("Your complaint has been submitted to the Main Hostel Warden.");

    await loadComplaints();
  } catch (error) {
    message.textContent = error.message;
    showMessage(error.message, true);
  } finally {
    button.disabled = false;
  }
});

$("refreshComplaintsButton").addEventListener("click", async () => {
  try {
    await loadComplaints();
    showMessage("Your complaint history has been refreshed.");
  } catch (error) {
    showMessage(error.message, true);
  }
});

$("logoutButton").addEventListener("click", () => {
  if (confirm("Are you sure you want to log out?")) {
    sessionStorage.clear();
    window.location.href = "index.html";
  }
});

async function initializePage() {
  try {
    await loadComplaints();
  } catch (error) {
    console.error("Student complaints loading error:", error);
    showMessage(error.message, true);
    $("complaintHistory").innerHTML =
      '<p class="empty-state">Unable to load complaints. Please refresh the page.</p>';
  }
}

if (token && role === "Student") {
  initializePage();
}
