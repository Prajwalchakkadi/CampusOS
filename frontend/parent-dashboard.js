// ==========================================
// CAMPUSOS - PARENT DASHBOARD
// ==========================================

const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");

const $ = (id) => document.getElementById(id);

let linkedChildren = [];
let selectedChildUid = "";
let childRequestVersion = 0;

// ==========================================
// PARENT LOGIN VERIFICATION
// ==========================================

if (!token || role !== "Parent") {
    alert("Please log in using your Parent account.");
    window.location.href = "index.html";
}

// ==========================================
// COMMON API REQUEST
// ==========================================

async function parentApi(path) {
    const response = await fetch(`${API_URL}${path}`, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${sessionStorage.getItem("token")}`,
            "Content-Type": "application/json"
        }
    });

    const result = await response.json();

    if (!response.ok || result.success === false) {
        throw new Error(result.message || "Unable to load information.");
    }

    return result;
}

// ==========================================
// CONNECTION STATUS
// ==========================================

function setConnectionStatus(message) {
    if ($("connectionLabel")) {
        $("connectionLabel").textContent = message;
    }
}

// ==========================================
// DATE FORMATTING
// ==========================================

function formatDate(value) {
    if (!value) return "—";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return String(value);
    }

    return date.toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
        year: "numeric"
    });
}

// ==========================================
// DISPLAY PARENT PROFILE
// ==========================================

function displayParent(parent) {
    const name =
        parent.name ||
        sessionStorage.getItem("userName") ||
        "Parent";

    const email =
        parent.email ||
        sessionStorage.getItem("userEmail") ||
        "—";

    if ($("welcomeName")) {
        $("welcomeName").textContent = name;
    }

    if ($("profileName")) {
        $("profileName").textContent = name;
    }

    if ($("profileEmail")) {
        $("profileEmail").textContent = email;
    }

    if ($("avatarInitial")) {
        $("avatarInitial").textContent =
            name.charAt(0).toUpperCase() || "P";
    }
}

// ==========================================
// DISPLAY SELECTED CHILD
// ==========================================

function displayChild(child) {
    if (!child) return;

    const name = child.name || "Student";

    $("childName").textContent = name;
    $("childAvatar").textContent =
        name.charAt(0).toUpperCase() || "S";

    $("childRegistration").textContent =
        child.registrationNumber
            ? `Registration No: ${child.registrationNumber}`
            : "Registration number unavailable";

    $("childSemester").textContent =
        child.semester ? `Semester ${child.semester}` : "Semester —";

    $("childSection").textContent =
        child.section ? `Section ${child.section}` : "Section —";

    $("childBranch").textContent =
        child.branch || "Branch —";

    $("childCard").hidden = false;
}

// ==========================================
// LOAD LINKED CHILDREN
// ==========================================

async function loadParentDashboard() {
    try {
        setConnectionStatus("Connecting...");

        $("childrenLoading").hidden = false;
        $("childrenEmpty").hidden = true;
        $("childSelectorWrap").hidden = true;
        $("childCard").hidden = true;

        const result = await parentApi("/api/parent/dashboard");

        displayParent(result.parent || {});

        linkedChildren = Array.isArray(result.children)
            ? result.children
            : [];

        $("childCount").textContent =
            `${linkedChildren.length} ${
                linkedChildren.length === 1 ? "child" : "children"
            }`;

        $("childrenLoading").hidden = true;

        if (linkedChildren.length === 0) {
            $("childrenEmpty").hidden = false;
            setConnectionStatus("Connected");
            return;
        }

        const selector = $("childSelector");
        selector.replaceChildren();

        linkedChildren.forEach((child) => {
            const option = document.createElement("option");

            option.value = child.uid;
            option.textContent =
                `${child.name || "Student"}${
                    child.registrationNumber
                        ? " — " + child.registrationNumber
                        : ""
                }`;

            selector.appendChild(option);
        });

        $("childSelectorWrap").hidden = linkedChildren.length <= 1;

        selector.value = linkedChildren[0].uid;
        selectedChildUid = linkedChildren[0].uid;

        displayChild(linkedChildren[0]);

        setConnectionStatus("Connected");

        await loadSelectedChildData(selectedChildUid);

    } catch (error) {
        console.error("Parent dashboard error:", error);

        $("childrenLoading").textContent = error.message;
        $("childrenLoading").classList.add("error");

        setConnectionStatus("Connection issue");
    }
}

// ==========================================
// LOAD SELECTED CHILD DATA
// ==========================================

async function loadSelectedChildData(studentUid) {
    // Only permit a UID returned by the authenticated dashboard API.
    const child = linkedChildren.find(
        item => item.uid === studentUid
    );

    if (!child) {
        console.warn("Unrecognized child selection.");
        return;
    }

    selectedChildUid = studentUid;

    const requestVersion = ++childRequestVersion;

    displayChild(child);
    resetAttendance();
    resetResults();

    await Promise.all([
        loadAttendance(studentUid, requestVersion),
        loadExamResults(studentUid, requestVersion)
    ]);
}

// ==========================================
// RESET ATTENDANCE DISPLAY
// ==========================================

function resetAttendance() {
    $("attendancePercentage").textContent = "—";
    $("presentClasses").textContent = "—";
    $("absentClasses").textContent = "—";

    $("attendanceDetail").textContent =
        "Loading attendance...";

    $("attendanceLoading").hidden = false;
    $("attendanceLoading").textContent =
        "Loading attendance records...";

    $("attendanceLoading").classList.remove("error");

    $("attendanceTable").replaceChildren();
}

// ==========================================
// LOAD CHILD ATTENDANCE
// ==========================================

async function loadAttendance(studentUid, requestVersion) {
    try {
        const result = await parentApi(
            `/api/parent/children/${encodeURIComponent(studentUid)}/attendance`
        );

        if (requestVersion !== childRequestVersion) return;

        const summary = result.summary || {};
        const records = Array.isArray(result.records)
            ? result.records
            : [];

        $("attendancePercentage").textContent =
            `${Number(summary.attendancePercentage) || 0}%`;

        $("presentClasses").textContent =
            Number(summary.presentClasses) || 0;

        $("absentClasses").textContent =
            Number(summary.absentClasses) || 0;

        $("attendanceDetail").textContent =
            `${Number(summary.totalClasses) || 0} total recorded classes`;

        $("attendanceLoading").hidden = true;

        const table = $("attendanceTable");
        table.replaceChildren();

        if (records.length === 0) {
            const row = document.createElement("tr");
            const cell = document.createElement("td");

            cell.colSpan = 4;
            cell.className = "empty-cell";
            cell.textContent = "No attendance records found.";

            row.appendChild(cell);
            table.appendChild(row);
            return;
        }

        records.slice(0, 20).forEach((record) => {
            const row = document.createElement("tr");

            const dateCell = document.createElement("td");
            dateCell.textContent =
                formatDate(record.date || record.markedAt);

            const subjectCell = document.createElement("td");
            subjectCell.textContent = record.subject || "—";

            const classCell = document.createElement("td");
            classCell.textContent =
                record.classType || record.classroom || "—";

            const statusCell = document.createElement("td");
            const badge = document.createElement("span");

            const status = String(record.status || "Unknown");
            badge.textContent = status;
            badge.className = "status-badge";

            if (status.toLowerCase() === "present") {
                badge.classList.add("status-present");
            } else if (status.toLowerCase() === "absent") {
                badge.classList.add("status-absent");
            }

            statusCell.appendChild(badge);

            row.append(
                dateCell,
                subjectCell,
                classCell,
                statusCell
            );

            table.appendChild(row);
        });

    } catch (error) {
        if (requestVersion !== childRequestVersion) return;

        console.error("Parent attendance error:", error);

        $("attendanceLoading").hidden = false;
        $("attendanceLoading").textContent = error.message;
        $("attendanceLoading").classList.add("error");
        $("attendanceDetail").textContent = "Unable to load attendance.";
    }
}

// ==========================================
// RESET EXAM RESULTS
// ==========================================

function resetResults() {
    $("resultsLoading").hidden = false;
    $("resultsLoading").textContent = "Loading approved results...";
    $("resultsLoading").classList.remove("error");

    $("resultsList").replaceChildren();
}

// ==========================================
// LOAD APPROVED EXAM RESULTS
// ==========================================

async function loadExamResults(studentUid, requestVersion) {
    try {
        const result = await parentApi(
            `/api/parent/children/${encodeURIComponent(studentUid)}/exam-marks`
        );

        if (requestVersion !== childRequestVersion) return;

        const results = Array.isArray(result.results)
            ? result.results
            : [];

        $("resultsLoading").hidden = true;

        const container = $("resultsList");
        container.replaceChildren();

        if (results.length === 0) {
            const empty = document.createElement("div");
            empty.className = "empty-cell";
            empty.textContent =
                "No approved examination results available yet.";

            container.appendChild(empty);
            return;
        }

        results.forEach((item) => {
            const card = document.createElement("article");
            card.className = "result-card";

            const title = document.createElement("h3");
            title.textContent =
                item.subject || item.examName || "Examination";

            const details = document.createElement("p");

            const detailParts = [
                item.examName,
                item.className,
                item.section,
                item.semester ? `Semester ${item.semester}` : ""
            ].filter(Boolean);

            details.textContent =
                detailParts.join(" • ") || "Examination result";

            const marks = document.createElement("span");
            marks.className = "result-marks";

            marks.textContent =
                item.marks === null || item.marks === undefined
                    ? "Marks unavailable"
                    : `${item.marks}${
                        item.maxMarks !== null &&
                        item.maxMarks !== undefined
                            ? " / " + item.maxMarks
                            : ""
                    } marks`;

            card.append(title, details, marks);

            if (item.approvedAt) {
                const date = document.createElement("p");
                date.textContent =
                    `Approved: ${formatDate(item.approvedAt)}`;
                card.appendChild(date);
            }

            container.appendChild(card);
        });

    } catch (error) {
        if (requestVersion !== childRequestVersion) return;

        console.error("Parent exam results error:", error);

        $("resultsLoading").hidden = false;
        $("resultsLoading").textContent = error.message;
        $("resultsLoading").classList.add("error");
    }
}

// ==========================================
// LOAD COLLEGE ANNOUNCEMENTS
// ==========================================

async function loadAnnouncements() {
    try {
        const result = await parentApi("/api/parent/announcements");

        $("announcementsLoading").hidden = true;

        const container = $("announcementsList");
        container.replaceChildren();

        const announcements = Array.isArray(result.announcements)
            ? result.announcements
            : [];

        if (announcements.length === 0) {
            const empty = document.createElement("div");
            empty.className = "status-message";
            empty.textContent = "No published announcements available.";

            container.appendChild(empty);
            return;
        }

        announcements.forEach((item) => {
            const card = document.createElement("article");
            card.className = "announcement-card";

            const title = document.createElement("h3");
            title.textContent = item.title || "College announcement";

            const message = document.createElement("p");
            message.textContent = item.message || "";

            card.append(title, message);

            if (item.publishedAt) {
                const date = document.createElement("time");
                date.textContent =
                    `Published: ${formatDate(item.publishedAt)}`;
                card.appendChild(date);
            }

            container.appendChild(card);
        });

    } catch (error) {
        console.error("Parent announcements error:", error);

        $("announcementsLoading").hidden = false;
        $("announcementsLoading").textContent = error.message;
        $("announcementsLoading").classList.add("error");
    }
}

// ==========================================
// CHILD SELECTOR
// ==========================================

const childSelector = $("childSelector");

if (childSelector) {
    childSelector.addEventListener("change", () => {
        const studentUid = childSelector.value;

        loadSelectedChildData(studentUid);
    });
}

// ==========================================
// MOBILE SIDEBAR
// ==========================================

const menuBtn = $("menuBtn");
const sidebar = $("sidebar");

if (menuBtn && sidebar) {
    menuBtn.addEventListener("click", () => {
        sidebar.classList.toggle("open");
    });
}

document.querySelectorAll(".nav-link").forEach((link) => {
    link.addEventListener("click", () => {
        document.querySelectorAll(".nav-link").forEach((item) => {
            item.classList.remove("active");
        });

        link.classList.add("active");

        if (sidebar) {
            sidebar.classList.remove("open");
        }
    });
});

// ==========================================
// LOGOUT
// ==========================================

const logoutBtn = $("logoutBtn");

if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
        if (confirm("Are you sure you want to log out?")) {
            sessionStorage.clear();
            window.location.href = "index.html";
        }
    });
}

// ==========================================
// START PARENT DASHBOARD
// ==========================================

if (token && role === "Parent") {
    loadParentDashboard();
    loadAnnouncements();
}
