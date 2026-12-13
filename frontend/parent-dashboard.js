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

function getParentPage() {
    const pageClass = [...document.body.classList].find(
        name => name.startsWith("parent-page-")
    );

    return pageClass
        ? pageClass.slice("parent-page-".length)
        : "dashboard";
}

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

    const page = getParentPage();

    try {
        switch (page) {
            case "attendance":
                resetAttendance();
                await loadAttendance(studentUid, requestVersion);
                break;

            case "academics":
                resetResults();
                await loadExamResults(studentUid, requestVersion);
                break;

            case "fees":
                await loadParentFees(studentUid, requestVersion);
                break;

            case "timetable":
                await loadParentTimetable(studentUid, requestVersion);
                break;

            case "transport":
                await loadParentTransport(studentUid, requestVersion);
                break;

            case "notifications":
                await loadParentNotifications(studentUid, requestVersion);
                break;

            default:
                // Overview, Children and Profile need no child module request.
                break;
        }
    } catch (error) {
        console.error("Parent module loading error:", error);
    }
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


// ==========================================
// PARENT EXTENDED SECTIONS — READ ONLY
// ==========================================
function sectionMessage(id, message, error = false) {
    const el = $(id);
    if (!el) return;
    el.hidden = false;
    el.textContent = message;
    el.classList.toggle("error", error);
}

function resetSection(loadingId, contentId, message) {
    sectionMessage(loadingId, message);
    const content = $(contentId);
    if (content) content.replaceChildren();
}

function addSectionCard(containerId, heading, lines) {
    const container = $(containerId);
    if (!container) return;
    const card = document.createElement("article");
    card.className = "announcement-card";
    const title = document.createElement("h3");
    title.textContent = heading || "Details";
    card.appendChild(title);
    (lines || []).filter(Boolean).forEach(value => {
        const p = document.createElement("p");
        p.textContent = String(value);
        card.appendChild(p);
    });
    container.appendChild(card);
}

function formatRupees(paise) {
    return "₹" + (Number(paise || 0) / 100).toLocaleString("en-IN", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2
    });
}

async function loadParentFees(uid, version) {
    resetSection("feesLoading", "feesList", "Loading fee details...");
    try {
        const data = await parentApi(`/api/parent/children/${encodeURIComponent(uid)}/fees`);
        if (version !== childRequestVersion) return;
        $("feesLoading").hidden = true;
        const fees = Array.isArray(data.fees) ? data.fees : [];
        if (!fees.length) return sectionMessage("feesLoading", "No fee allocations available.");
        fees.forEach(fee => {
            const details = [
                fee.academicYear && `Academic year: ${fee.academicYear}`,
                fee.courseName && `Course: ${fee.courseName}`,
                fee.semester && `Semester: ${fee.semester}`,
                `Total allocated: ${formatRupees(fee.totalAmountPaise)}`,
                `Paid: ${formatRupees(fee.paidAmountPaise)}`,
                `Outstanding: ${formatRupees(fee.outstandingBalancePaise)}`,
                `Payment status: ${fee.paymentStatus || "Not specified"}`,
                "Fee item breakdown:"
            ];

            const feeItems = Array.isArray(fee.feeItems) ? fee.feeItems : [];
            if (feeItems.length) {
                feeItems.forEach(item => {
                    details.push(
                        `${item.name || "Fee item"}: ${formatRupees(item.amountPaise)}`
                    );
                });
            } else {
                details.push("No individual fee items recorded.");
            }

            details.push("Payment history:");
            const payments = Array.isArray(fee.paymentHistory)
                ? fee.paymentHistory
                : [];

            if (payments.length) {
                payments.forEach(payment => {
                    details.push(
                        `Payment: ${formatRupees(payment.amountPaise)}`
                    );
                    if (payment.paymentDate) {
                        details.push(`Date: ${formatDate(payment.paymentDate)}`);
                    }
                    if (payment.paymentMethod) {
                        details.push(`Method: ${payment.paymentMethod}`);
                    }
                    if (payment.transactionReference) {
                        details.push(`Reference: ${payment.transactionReference}`);
                    }
                    if (payment.remarks) {
                        details.push(`Remarks: ${payment.remarks}`);
                    }
                });
            } else {
                details.push("No payment transactions recorded.");
            }

            addSectionCard(
                "feesList",
                fee.feeStructureTitle || "Fee allocation",
                details
            );
        });
    } catch (e) {
        if (version === childRequestVersion) sectionMessage("feesLoading", e.message, true);
    }
}

async function loadParentTimetable(uid, version) {
    resetSection("timetableLoading", "timetableTable", "Loading timetable...");
    try {
        const data = await parentApi(`/api/parent/children/${encodeURIComponent(uid)}/timetable`);
        if (version !== childRequestVersion) return;
        $("timetableLoading").hidden = true;
        const body = $("timetableTable");
        const entries = Array.isArray(data.entries) ? data.entries : [];
        if (!entries.length) {
            const row = body.insertRow();
            const cell = row.insertCell();
            cell.colSpan = 5;
            cell.className = "empty-cell";
            cell.textContent = "No published timetable available.";
            return;
        }
        entries.forEach(entry => {
            const row = body.insertRow();
            [
                entry.day,
                [entry.startTime, entry.endTime].filter(Boolean).join(" - "),
                entry.subject || entry.subjectName,
                entry.teacherName || entry.facultyName,
                entry.classroom || entry.room || entry.roomNumber
            ].forEach(value => {
                row.insertCell().textContent = value == null ? "" : String(value);
            });
        });
    } catch (e) {
        if (version === childRequestVersion) sectionMessage("timetableLoading", e.message, true);
    }
}

async function loadParentTransport(uid, version) {
    resetSection("transportLoading", "transportDetails", "Loading transport details...");
    try {
        const data = await parentApi(`/api/parent/children/${encodeURIComponent(uid)}/transport`);
        if (version !== childRequestVersion) return;
        $("transportLoading").hidden = true;
        if (!data.assigned) return sectionMessage("transportLoading", data.message || "No active bus assignment.");
        const bus = data.bus || {};
        const route = data.route || {};
        const driver = data.driver || {};
        const stops = Array.isArray(route.stops) ? route.stops.map(stop =>
            typeof stop === "string" ? stop : (stop.name || stop.stopName || stop.location || "")
        ).filter(Boolean).join(", ") : "";
        addSectionCard("transportDetails", "Assigned Bus", [
            bus.busName && `Bus: ${bus.busName}`,
            bus.registrationNumber && `Registration: ${bus.registrationNumber}`,
            route.routeName && `Route: ${route.routeName}`,
            route.startPoint && `Start: ${route.startPoint}`,
            route.endPoint && `End: ${route.endPoint}`,
            stops && `Stops: ${stops}`,
            driver.name && `Driver: ${driver.name}`,
            driver.phone && `Driver phone: ${driver.phone}`
        ]);
    } catch (e) {
        if (version === childRequestVersion) sectionMessage("transportLoading", e.message, true);
    }
}

async function loadParentNotifications(uid, version) {
    resetSection("notificationsLoading", "notificationsList", "Loading notifications...");
    try {
        const data = await parentApi(`/api/parent/children/${encodeURIComponent(uid)}/notifications`);
        if (version !== childRequestVersion) return;
        $("notificationsLoading").hidden = true;
        const items = Array.isArray(data.notifications) ? data.notifications : [];
        if (!items.length) return sectionMessage("notificationsLoading", "No notifications available.");
        items.forEach(item => addSectionCard("notificationsList", item.title || "Notification", [
            item.message,
            item.type && `Type: ${item.type}`,
            item.createdAt && `Date: ${formatDate(item.createdAt)}`,
            item.read ? "Status: Read" : "Status: Unread"
        ]));
    } catch (e) {
        if (version === childRequestVersion) sectionMessage("notificationsLoading", e.message, true);
    }
}

async function loadParentEvents() {
    resetSection("eventsLoading", "eventsList", "Loading published events...");
    try {
        const data = await parentApi("/api/parent/events");
        $("eventsLoading").hidden = true;
        const items = Array.isArray(data.events) ? data.events : [];
        if (!items.length) return sectionMessage("eventsLoading", "No published college events.");
        items.forEach(item => addSectionCard("eventsList", item.title || "College event", [
            item.description,
            item.date && `Date: ${formatDate(item.date)}`,
            item.endDate && `End date: ${formatDate(item.endDate)}`,
            item.venue && `Venue: ${item.venue}`,
            item.category && `Category: ${item.category}`,
            item.registrationOpen ? "Registration: Open" : "Registration: Not open"
        ]));
    } catch (e) {
        sectionMessage("eventsLoading", e.message, true);
    }
}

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

    const page = getParentPage();

    if (page === "announcements") {
        loadAnnouncements();
    }

    if (page === "events") {
        loadParentEvents();
    }
}
