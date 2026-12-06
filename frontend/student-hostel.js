// CAMPUSOS - STUDENT HOSTEL MANAGEMENT

const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");

const $ = (id) => document.getElementById(id);

let studentProfile = null;
let hostelApplications = [];
let hostelComplaints = [];
let hostelOutings = [];
let isHostelResident = false;
let activeHostelView = "overview";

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

function showHostelSection(target) {
    const residentOnlyViews = [
        "complaints", "complaint-history", "outing", "outing-history"
    ];

    if (residentOnlyViews.includes(target) && !isHostelResident) {
        target = "overview";
    }

    const views = document.querySelectorAll("[data-hostel-view]");
    const targetView = Array.from(views).find(
        (view) => view.dataset.hostelView === target
    );

    if (!targetView) target = "overview";

    activeHostelView = target;

    views.forEach((view) => {
        view.classList.toggle("active", view.dataset.hostelView === target);
    });

    document.querySelectorAll("[data-hostel-target]").forEach((button) => {
        const active = button.dataset.hostelTarget === target;
        button.classList.toggle("active", active);

        if (active) button.setAttribute("aria-current", "page");
        else button.removeAttribute("aria-current");
    });
}

function updateHostelNavigation(isResident) {
    isHostelResident = isResident;

    const residentOnlyViews = [
        "complaints", "complaint-history", "outing", "outing-history"
    ];

    residentOnlyViews.forEach((target) => {
        const button = document.querySelector(
            `[data-hostel-target="${target}"]`
        );
        if (button) button.hidden = !isResident;
    });

    if (!isResident && residentOnlyViews.includes(activeHostelView)) {
        showHostelSection("overview");
    }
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
        const error = new Error(result.message || "Request failed.");
        error.status = response.status;
        error.code = result.code || "";
        throw error;
    }

    return result;
}

async function loadStudentProfile() {
    const result = await apiRequest("/student/me");
    studentProfile = result.student || {};

    const fields = [
        ["Student Name", studentProfile.name],
        ["Registration Number", studentProfile.registrationNumber],
        ["Email Address", studentProfile.email],
        ["Student Account", "Verified"]
    ];

    $("studentProfile").innerHTML = fields.map(([label, value]) => `
        <div class="profile-item">
            <span>${escapeHtml(label)}</span>
            <strong>${escapeHtml(value || "Not available")}</strong>
        </div>
    `).join("");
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

function renderApplications() {
    const container = $("applicationHistory");

    if (!hostelApplications.length) {
        container.innerHTML = '<div class="empty-state">You have not submitted a hostel application yet.</div>';
        return;
    }

    container.innerHTML = hostelApplications.map((application, index) => {
        const status = ["pending", "approved", "rejected"].includes(application.status)
            ? application.status
            : "pending";

        return `
            <article class="application-card">
                <div class="application-card-top">
                    <h3>Application ${hostelApplications.length - index}</h3>
                    <span class="status-badge status-${status}">${escapeHtml(status)}</span>
                </div>
                <div class="application-meta">
                    Submitted: ${escapeHtml(formatDate(application.createdAt))}<br>
                    Preferred Block: ${escapeHtml(application.preferredBlock || "No preference")}<br>
                    Last Updated: ${escapeHtml(formatDate(application.updatedAt))}
                </div>
                <p class="application-reason"><strong>Your reason:</strong> ${escapeHtml(application.reason)}</p>
                ${application.wardenRemark ? `
                    <div class="warden-remark">
                        <strong>Warden's remarks:</strong><br>
                        ${escapeHtml(application.wardenRemark)}
                    </div>
                ` : ""}
            </article>
        `;
    }).join("");
}

function updateApplicationForm() {
    const form = $("hostelApplicationForm");
    const notice = $("applicationNotice");
    const button = $("submitApplicationButton");

    const latest = hostelApplications[0];
    const status = latest?.status;

    if (status === "pending" || status === "approved") {
        form.hidden = true;
        notice.hidden = false;
        notice.className = `application-notice ${status}`;

        notice.textContent = status === "pending"
            ? "Your hostel application is awaiting review by the Main Hostel Warden. You cannot submit another application while this one is pending."
            : "Your hostel application has been approved. Please contact the hostel administration for further instructions.";

        button.disabled = true;
        return;
    }

    form.hidden = false;
    notice.hidden = true;
    button.disabled = false;

    if (status === "rejected") {
        notice.hidden = false;
        notice.className = "application-notice rejected";
        notice.textContent = "Your previous application was rejected. You may submit a new application after reviewing the Warden's remarks.";
    }
}

async function loadApplications() {
    const result = await apiRequest("/student/applications/me");
    hostelApplications = Array.isArray(result.applications)
        ? result.applications
        : [];

    renderApplications();
    updateApplicationForm();
}

async function refreshPage() {
    $("applicationHistory").innerHTML =
        '<p class="loading-text">Loading application history...</p>';

    try {
        await loadStudentHostelNotices();
        await loadStudentProfile();
        await loadApplications();
        await loadHostelResidency();
    } catch (error) {
        console.error("Student hostel loading error:", error);
        showMessage(error.message, true);
        $("applicationHistory").innerHTML =
            '<p class="empty-state">Unable to load application details. Please refresh the page.</p>';
    }
}


function formatStudentHostelNoticeDate(value) {
    const seconds = value?._seconds ?? value?.seconds;
    if (!seconds) return "Date unavailable";

    const date = new Date(seconds * 1000);
    if (Number.isNaN(date.getTime())) return "Date unavailable";

    return date.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short"
    });
}

async function loadStudentHostelNotices() {
    const container = $("studentHostelNotices");
    if (!container) return;

    container.innerHTML = '<p class="loading-text">Loading hostel notices...</p>';

    try {
        const result = await apiRequest("/student/notices");
        const notices = Array.isArray(result.notices) ? result.notices : [];

        if (!notices.length) {
            container.innerHTML =
                '<p class="empty-state">There are no published hostel notices right now.</p>';
            return;
        }

        container.innerHTML = notices.map(notice => `
            <article class="content-card">
                <div class="section-heading">
                    <div>
                        <p class="eyebrow">${escapeHtml(notice.category || "General")}</p>
                        <h3>${escapeHtml(notice.title || "Hostel Notice")}</h3>
                    </div>
                    <span class="form-icon">📌</span>
                </div>
                <p>${escapeHtml(notice.message || "")}</p>
                <p class="loading-text">
                    Published: ${escapeHtml(formatStudentHostelNoticeDate(notice.publishedAt))}
                </p>
            </article>
        `).join("");
    } catch (error) {
        container.innerHTML =
            `<p class="empty-state">${escapeHtml(error.message || "Unable to load hostel notices.")}</p>`;
    }
}

$("refreshStudentHostelNoticesButton")
    ?.addEventListener("click", loadStudentHostelNotices);

async function loadHostelResidency() {
    const complaintsSection = $("hostelComplaintsSection");
    const outingSection = $("hostelOutingSection");
    const notice = $("hostelResidentNotice");
    const outingNotice = $("hostelOutingNotice");

    complaintsSection.hidden = true;
    outingSection.hidden = true;
    updateHostelNavigation(false);
    notice.hidden = true;
    outingNotice.hidden = true;
    hostelComplaints = [];
    hostelOutings = [];

    try {
        const result = await apiRequest("/student/residency/me");

        if (result.isHostelResident === true) {
            updateHostelNavigation(true);
            notice.hidden = true;
            outingNotice.hidden = true;
            complaintsSection.hidden = false;
            outingSection.hidden = false;

            await Promise.all([
                loadHostelComplaints(),
                loadHostelOutings()
            ]);
        } else {
            updateHostelNavigation(false);
            notice.hidden = false;
            outingNotice.hidden = false;

            $("hostelComplaintHistory").innerHTML =
                '<p class="empty-state">An active hostel room allocation is required to access complaints.</p>';

            $("hostelOutingHistory").innerHTML =
                '<p class="empty-state">An active hostel room allocation is required to access outing passes.</p>';
        }
    } catch (error) {
        updateHostelNavigation(false);
        notice.hidden = false;
        outingNotice.hidden = false;

        notice.textContent =
            `Hostel verification failed (HTTP ${error.status || "NETWORK"}): ${error.message || "Unknown error"}`;

        outingNotice.textContent = notice.textContent;
        console.error("Hostel residency check error:", error);
    }
}

function formatComplaintStatus(status) {
    const labels = {
        pending: "Pending",
        in_progress: "In Progress",
        resolved: "Resolved"
    };

    const value = String(status || "pending").toLowerCase();
    return labels[value] || value.replace(/[_-]/g, " ");
}

function renderHostelComplaints() {
    const container = $("hostelComplaintHistory");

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
                    <span class="status-badge status-${status}">
                        ${formatComplaintStatus(status)}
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
                    <div class="complaint-status-history">
                        <strong>Status history</strong>
                        ${history.map(item => `
                            <div>
                                ${escapeHtml(formatComplaintStatus(item.status || item.previousStatus))}
                                — ${escapeHtml(formatDate(item.changedAt))}
                            </div>
                            ${item.remark ? `<div>${escapeHtml(item.remark)}</div>` : ""}
                        `).join("")}
                    </div>
                ` : ""}
            </article>
        `;
    }).join("");
}

async function loadHostelComplaints() {
    $("hostelComplaintHistory").innerHTML =
        '<p class="loading-text">Loading your complaints...</p>';

    const result = await apiRequest("/student/complaints/me");

    hostelComplaints = Array.isArray(result.complaints)
        ? result.complaints
        : [];

    renderHostelComplaints();
}

// HOSTEL OUTING PASSES AND GPS RETURN CHECK-IN

function getIndiaToday() {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());

    const values = {};
    parts.forEach(part => {
        values[part.type] = part.value;
    });

    return `${values.year}-${values.month}-${values.day}`;
}

function formatOutingStatus(status) {
    return status === "returned" ? "Returned" : "Outside";
}

function renderHostelOutings() {
    const container = $("hostelOutingHistory");
    const form = $("hostelOutingForm");

    const activeOuting = hostelOutings.find(
        outing => outing.status === "outside"
    );

    form.hidden = Boolean(activeOuting);

    if (activeOuting) {
        $("outingFormMessage").textContent =
            "You are currently marked Outside. Complete GPS Return Check-in before requesting another pass.";
    } else {
        $("outingFormMessage").textContent = "";
    }

    if (!hostelOutings.length) {
        container.innerHTML =
            '<div class="empty-state">You have not issued an outing pass yet.</div>';
        return;
    }

    container.innerHTML = hostelOutings.map((outing, index) => {
        const status = outing.status === "returned" ? "returned" : "outside";

        return `
            <article class="complaint-card leave-request-card outing-pass-card">
                <div class="complaint-card-top">
                    <div>
                        <p class="eyebrow">DIGITAL HOSTEL OUTING PASS</p>
                        <h3>${escapeHtml(outing.outingType || "Hostel Outing")}</h3>
                        <div class="complaint-meta">
                            Pass ${hostelOutings.length - index}<br>
                            Pass code: <strong>${escapeHtml(outing.passCode || "Unavailable")}</strong><br>
                            Outing date: ${escapeHtml(outing.outingDate || "Not available")}<br>
                            Departure: ${escapeHtml(outing.departureTime || "Not available")}<br>
                            Destination: ${escapeHtml(outing.destination || "Not available")}<br>
                            Issued: ${escapeHtml(formatDate(outing.createdAt))}
                        </div>
                    </div>
                    <span class="status-badge status-${status}">
                        ${formatOutingStatus(status)}
                    </span>
                </div>

                <p class="complaint-description">
                    <strong>Reason:</strong> ${escapeHtml(outing.reason || "")}
                </p>

                <div class="warden-remark">
                    <strong>Actual hostel return:</strong><br>
                    ${status === "returned"
                        ? `${escapeHtml(outing.returnDate || "Date unavailable")} at ${escapeHtml(outing.returnTime || "Time unavailable")}`
                        : "Not yet recorded"}
                </div>

                ${status === "outside" ? `
                    <button
                        class="primary-button outing-checkin-button"
                        type="button"
                        data-outing-id="${escapeHtml(outing.id)}">
                        GPS Return Check-in
                    </button>
                    <p class="form-message" data-checkin-message="${escapeHtml(outing.id)}" role="status"></p>
                ` : ""}
            </article>
        `;
    }).join("");

    container.querySelectorAll(".outing-checkin-button").forEach(button => {
        button.addEventListener("click", async () => {
            await checkInHostelOuting(button);
        });
    });
}

async function loadHostelOutings() {
    $("hostelOutingHistory").innerHTML =
        '<p class="loading-text">Loading your outing passes...</p>';

    const result = await apiRequest("/student/outings/me");

    hostelOutings = Array.isArray(result.outings)
        ? result.outings
        : [];

    renderHostelOutings();
}

function captureReturnLocation() {
    return new Promise((resolve, reject) => {
        if (!navigator.geolocation) {
            reject(new Error("GPS location is not supported by this device."));
            return;
        }

        navigator.geolocation.getCurrentPosition(
            position => {
                resolve({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                    accuracy: position.coords.accuracy,
                    gpsTimestamp: Date.now()
                });
            },
            error => {
                if (error.code === 1) {
                    reject(new Error("Location permission denied. Allow location access and try again."));
                } else if (error.code === 2) {
                    reject(new Error("Your location is unavailable. Please try again outside."));
                } else {
                    reject(new Error("GPS request timed out. Please try again."));
                }
            },
            {
                enableHighAccuracy: true,
                timeout: 20000,
                maximumAge: 0
            }
        );
    });
}

async function checkInHostelOuting(button) {
    const outingId = button.dataset.outingId;
    const message = document.querySelector(
        `[data-checkin-message="${CSS.escape(outingId)}"]`
    );

    button.disabled = true;
    message.textContent = "Checking your current GPS location...";

    try {
        const location = await captureReturnLocation();

        if (location.accuracy > 30) {
            throw new Error(
                `GPS accuracy is ${Math.round(location.accuracy)} metres. Move to an open area and try again.`
            );
        }

        message.textContent = "Verifying your location with the registered hostel entrance...";

        const result = await apiRequest(
            `/student/outings/${encodeURIComponent(outingId)}/check-in`,
            {
                method: "POST",
                body: JSON.stringify(location)
            }
        );

        message.textContent = result.message || "Hostel return recorded successfully.";
        showMessage("GPS return check-in completed successfully.");
        await loadHostelOutings();
    } catch (error) {
        message.textContent = error.message;
        showMessage(error.message, true);
        button.disabled = false;
    }
}

$("hostelOutingForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const outingType = $("outingType").value;
    const outingDate = $("outingDate").value;
    const departureTime = $("outingDepartureTime").value;
    const destination = $("outingDestination").value.trim();
    const reason = $("outingReason").value.trim();
    const button = $("submitOutingButton");
    const message = $("outingFormMessage");

    if (!outingType || !outingDate || !departureTime ||
        destination.length < 2 || destination.length > 200 ||
        reason.length < 10 || reason.length > 1000) {
        message.textContent =
            "Complete all fields. Destination must contain 2–200 characters and reason 10–1000 characters.";
        return;
    }

    if (outingDate !== getIndiaToday()) {
        message.textContent = "Only today's date is allowed for a one-day outing pass.";
        return;
    }

    button.disabled = true;
    message.textContent = "Issuing your one-day outing pass...";

    try {
        await apiRequest("/student/outings", {
            method: "POST",
            body: JSON.stringify({
                outingType,
                outingDate,
                departureTime,
                destination,
                reason
            })
        });

        $("hostelOutingForm").reset();
        message.textContent = "Your outing pass has been issued. Your status is now Outside.";
        showMessage("Your digital hostel outing pass has been issued.");
        await loadHostelOutings();
    } catch (error) {
        message.textContent = error.message;
        showMessage(error.message, true);
    } finally {
        button.disabled = false;
    }
});

$("refreshOutingsButton").addEventListener("click", async () => {
    try {
        await loadHostelOutings();
        showMessage("Your outing pass history has been refreshed.");
    } catch (error) {
        showMessage(error.message, true);
    }
});

const outingDateInput = $("outingDate");
if (outingDateInput) {
    const today = getIndiaToday();
    outingDateInput.min = today;
    outingDateInput.max = today;
    outingDateInput.value = today;
}

$("hostelComplaintForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const category = $("complaintCategory").value.trim();
    const subject = $("complaintSubject").value.trim();
    const description = $("complaintDescription").value.trim();
    const button = $("submitComplaintButton");
    const message = $("complaintFormMessage");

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

        $("hostelComplaintForm").reset();
        message.textContent = "Complaint submitted successfully.";
        showMessage("Your complaint has been submitted to the Main Hostel Warden.");

        await loadHostelComplaints();
    } catch (error) {
        message.textContent = error.message;
        showMessage(error.message, true);
    } finally {
        button.disabled = false;
    }
});

$("refreshComplaintsButton").addEventListener("click", async () => {
    try {
        await loadHostelComplaints();
        showMessage("Your complaint history has been refreshed.");
    } catch (error) {
        showMessage(error.message, true);
    }
});

$("hostelApplicationForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const reason = $("applicationReason").value.trim();
    const preferredBlock = $("preferredBlock").value.trim();
    const button = $("submitApplicationButton");
    const message = $("formMessage");

    if (reason.length < 10 || reason.length > 1000) {
        message.textContent = "Reason must contain 10 to 1000 characters.";
        return;
    }

    button.disabled = true;
    message.textContent = "Submitting your application...";

    try {
        await apiRequest("/student/applications", {
            method: "POST",
            body: JSON.stringify({ reason, preferredBlock })
        });

        $("hostelApplicationForm").reset();
        message.textContent = "Application submitted successfully.";
        showMessage("Your hostel application has been submitted successfully.");

        await loadApplications();
    } catch (error) {
        message.textContent = error.message;
        showMessage(error.message, true);
    } finally {
        button.disabled = false;
        updateApplicationForm();
    }
});

$("refreshApplicationsButton").addEventListener("click", async () => {
    try {
        await loadApplications();
        showMessage("Application status refreshed.");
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

document.querySelectorAll("[data-hostel-target]").forEach((button) => {
    button.addEventListener("click", () => {
        showHostelSection(button.dataset.hostelTarget);
    });
});

updateHostelNavigation(false);
showHostelSection("overview");

if (token && role === "Student") {
    refreshPage();
}
