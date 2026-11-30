const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");

const statusMessage = document.getElementById("status");
const sessionMessage = document.getElementById("sessionMessage");

let countdownInterval = null;

if (!token) {
    alert("Please login as a teacher first!");
    window.location.href = "index.html";
}

// LOAD TEACHER DASHBOARD
async function loadTeacherDashboard() {
    try {
        const response = await fetch(
            `${API_URL}/api/teacher/sessions`,
            {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Unable to load sessions");
        }

        const teacherName =
            sessionStorage.getItem("userName") || "Teacher";

        document.getElementById("teacherName").textContent = teacherName;

        document.getElementById("teacherEmail").textContent =
            sessionStorage.getItem("userEmail") || "Not available";

        document.getElementById("teacherRole").textContent = "Teacher";

        statusMessage.textContent = "Connected successfully";

        displaySessions(data.sessions || []);

    } catch (error) {
        statusMessage.textContent = "Connection error";
        console.error(error);
        document.getElementById("sessionsList").textContent =
            error.message;
    }
}

// TEACHER QR FORM: ASSIGNMENTS AND REGISTERED VENUES

let teacherAssignments = [];
let teacherVenues = [];

function setOptions(select, placeholder, items) {
    select.innerHTML = "";

    const first = document.createElement("option");
    first.value = "";
    first.textContent = placeholder;
    select.appendChild(first);

    items.forEach(item => {
        const option = document.createElement("option");
        option.value = item.value;
        option.textContent = item.label;
        select.appendChild(option);
    });

    select.disabled = items.length === 0;
}

function uniqueValues(values) {
    return [...new Set(values.filter(value =>
        value !== undefined && value !== null && String(value).trim() !== ""
    ).map(String))].sort();
}

function getSelectedAssignments() {
    const className = document.getElementById("qrClassName").value;
    const section = document.getElementById("qrSection").value;
    const semester = document.getElementById("qrSemester").value;

    return teacherAssignments.filter(item =>
        String(item.className) === className &&
        String(item.section) === section &&
        String(item.semester) === semester
    );
}

function updateSections() {
    const className = document.getElementById("qrClassName").value;
    const sectionSelect = document.getElementById("qrSection");

    const sections = uniqueValues(
        teacherAssignments
            .filter(item => String(item.className) === className)
            .map(item => item.section)
    );

    setOptions(sectionSelect, "Select section",
        sections.map(value => ({ value, label: value }))
    );

    setOptions(document.getElementById("qrSemester"), "Select semester", []);
    setOptions(document.getElementById("qrSubject"), "Select subject", []);
    updateClassStrength();
}

function updateSemesters() {
    const assignments = teacherAssignments.filter(item =>
        String(item.className) === document.getElementById("qrClassName").value &&
        String(item.section) === document.getElementById("qrSection").value
    );

    const semesters = uniqueValues(assignments.map(item => item.semester));

    setOptions(
        document.getElementById("qrSemester"),
        "Select semester",
        semesters.map(value => ({ value, label: "Semester " + value }))
    );

    setOptions(document.getElementById("qrSubject"), "Select subject", []);
    updateClassStrength();
}

function updateSubjects() {
    const assignments = getSelectedAssignments();
    const subjects = uniqueValues(assignments.map(item => item.subject));

    setOptions(
        document.getElementById("qrSubject"),
        "Select subject",
        subjects.map(value => ({ value, label: value }))
    );

    updateClassStrength();
}

function updateClassStrength() {
    const assignments = getSelectedAssignments();
    const subject = document.getElementById("qrSubject").value;

    const matching = assignments.filter(item =>
        String(item.subject) === subject
    );

    const studentIds = new Set(
        matching.map(item => item.studentUid).filter(Boolean)
    );

    const strength = studentIds.size;
    const info = document.getElementById("qrClassStrength");
    const countInput = document.getElementById("teacherReportedPresentCount");

    if (!subject || strength === 0) {
        info.textContent = "Select an assigned subject to view its class strength.";
        countInput.removeAttribute("max");
        return;
    }

    info.textContent = "Assigned class strength: " + strength + " students.";
    countInput.max = String(strength);

    if (Number(countInput.value) > strength) {
        countInput.value = "";
    }
}

function updateVenueTypes() {
    const classType = document.getElementById("classType").value;
    const venueTypeSelect = document.getElementById("qrVenueType");

    let allowedTypes = [];

    if (classType === "Lecture") {
        allowedTypes = ["Classroom", "Auditorium"];
    } else if (classType === "Lab") {
        allowedTypes = ["Laboratory"];
    }

    setOptions(
        venueTypeSelect,
        "Select venue type",
        allowedTypes.map(value => ({ value, label: value }))
    );

    setOptions(
        document.getElementById("classroom"),
        "Select registered venue",
        []
    );
}

function updateVenues() {
    const venueType = document.getElementById("qrVenueType").value;

    const venues = teacherVenues.filter(venue =>
        venue.venueType === venueType
    );

    setOptions(
        document.getElementById("classroom"),
        "Select registered venue",
        venues.map(venue => ({
            value: venue.id,
            label: [
                venue.classroomName,
                venue.building,
                venue.floor
            ].filter(Boolean).join(" | ")
        }))
    );
}

async function loadSessionFormOptions() {
    const classSelect = document.getElementById("qrClassName");
    const info = document.getElementById("qrClassStrength");

    try {
        info.textContent = "Loading your assignments and registered venues...";

        const [assignmentResponse, venueResponse] = await Promise.all([
            fetch(`${API_URL}/api/teacher/assignments`, {
                headers: { Authorization: `Bearer ${token}` }
            }),
            fetch(`${API_URL}/api/teacher/classrooms`, {
                headers: { Authorization: `Bearer ${token}` }
            })
        ]);

        const [assignmentData, venueData] = await Promise.all([
            assignmentResponse.json(),
            venueResponse.json()
        ]);

        if (!assignmentResponse.ok || !assignmentData.success) {
            throw new Error(assignmentData.message || "Could not load teacher assignments.");
        }

        if (!venueResponse.ok || !venueData.success) {
            throw new Error(venueData.message || "Could not load registered venues.");
        }

        teacherAssignments = (assignmentData.assignments || []).filter(item =>
            item.status === "active"
        );

        teacherVenues = (venueData.venues || []).filter(venue =>
            venue.id && venue.venueType && venue.classroomName
        );

        const classes = uniqueValues(
            teacherAssignments.map(item => item.className)
        );

        setOptions(
            classSelect,
            "Select assigned class",
            classes.map(value => ({ value, label: value }))
        );

        if (classes.length === 0) {
            info.textContent = "No active class assignments found.";
        } else if (teacherVenues.length === 0) {
            info.textContent = "No active registered venues found. Contact the Admin.";
        } else {
            info.textContent = "Select your assigned class to view its strength.";
        }

    } catch (error) {
        console.error("QR form options error:", error);
        setOptions(classSelect, "Unable to load classes", []);
        info.textContent = error.message;
    }
}

document.getElementById("qrClassName")
    .addEventListener("change", updateSections);

document.getElementById("qrSection")
    .addEventListener("change", updateSemesters);

document.getElementById("qrSemester")
    .addEventListener("change", updateSubjects);

document.getElementById("qrSubject")
    .addEventListener("change", updateClassStrength);

document.getElementById("classType")
    .addEventListener("change", updateVenueTypes);

document.getElementById("qrVenueType")
    .addEventListener("change", updateVenues);

// CREATE ATTENDANCE SESSION
document.getElementById("sessionForm")
.addEventListener("submit", async function(event) {
    event.preventDefault();

    const className = document.getElementById("qrClassName").value;
    const section = document.getElementById("qrSection").value;
    const semester = document.getElementById("qrSemester").value;
    const subject = document.getElementById("qrSubject").value;
    const classType = document.getElementById("classType").value;
    const venueType = document.getElementById("qrVenueType").value;
    const venueId = document.getElementById("classroom").value;
    const countInput = document.getElementById("teacherReportedPresentCount");
    const teacherReportedPresentCount = Number(countInput.value);

    const matchingAssignments = getSelectedAssignments().filter(item =>
        String(item.subject) === subject
    );

    const assignedStrength = new Set(
        matchingAssignments.map(item => item.studentUid).filter(Boolean)
    ).size;

    if (!className || !section || !semester || !subject ||
        !classType || !venueType || !venueId) {
        sessionMessage.textContent = "Please complete all class and venue selections.";
        return;
    }

    if (!Number.isInteger(teacherReportedPresentCount) ||
        teacherReportedPresentCount < 0 ||
        teacherReportedPresentCount > assignedStrength) {
        sessionMessage.textContent =
            "Enter a valid present count between 0 and " + assignedStrength + ".";
        return;
    }

    const createBtn = document.getElementById("createBtn");
    createBtn.disabled = true;
    createBtn.textContent = "GENERATING QR...";
    sessionMessage.textContent = "";

    try {
        const response = await fetch(
            `${API_URL}/api/teacher/sessions`,
            {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${token}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    className,
                    section,
                    semester,
                    subject,
                    classType,
                    venueType,
                    venueId,
                    teacherReportedPresentCount
                })
            }
        );

        const data = await response.json();

        if (!response.ok) {
            throw new Error(data.message || "Session creation failed.");
        }

        sessionMessage.textContent =
            "✓ Attendance session created successfully!";

        document.getElementById("sessionForm").reset();

        setOptions(document.getElementById("qrSection"), "Select section", []);
        setOptions(document.getElementById("qrSemester"), "Select semester", []);
        setOptions(document.getElementById("qrSubject"), "Select subject", []);
        setOptions(document.getElementById("qrVenueType"), "Select venue type", []);
        setOptions(document.getElementById("classroom"), "Select registered venue", []);

        document.getElementById("qrClassStrength").textContent =
            "Select your assigned class to view its strength.";

        await loadTeacherDashboard();

    } catch (error) {
        sessionMessage.textContent = error.message;
        console.error("Create attendance session error:", error);

    } finally {
        createBtn.disabled = false;
        createBtn.innerHTML = "<span>＋</span> GENERATE ATTENDANCE QR";
    }
});

// DISPLAY SESSIONS
function displaySessions(sessions) {
    const sessionsList = document.getElementById("sessionsList");

    sessionsList.innerHTML = "";

    if (countdownInterval) {
        clearInterval(countdownInterval);
        countdownInterval = null;
    }

    const totalSessions = sessions.length;

    const activeSessions = sessions.filter(
        session => session.status === "Active"
    ).length;

    const studentsVerified = sessions.reduce(
        (total, session) =>
            total + Number(session.attendanceCount || 0),
        0
    );

    document.getElementById("totalSessions").textContent =
        totalSessions;

    document.getElementById("activeSessions").textContent =
        activeSessions;

    document.getElementById("studentsVerified").textContent =
        studentsVerified;

    if (sessions.length === 0) {
        const empty = document.createElement("div");
        empty.className = "empty-state";
        empty.textContent =
            "No sessions yet. Create your first lecture or lab session.";
        sessionsList.appendChild(empty);
        return;
    }

    // Newest sessions first
    sessions = [...sessions].reverse();

    sessions.forEach(session => {
        const card = document.createElement("article");
        card.className = "session-card";

        const title = document.createElement("h3");
        title.textContent = session.subject || "Untitled Subject";

        const type = document.createElement("p");
        type.textContent = `Class Type: ${session.classType || "Unknown"}`;

        const room = document.createElement("p");
        room.textContent = `Classroom: ${session.classroom || "Not specified"}`;

        const created = document.createElement("p");
        created.textContent =
            `Created: ${formatDate(session.createdAt)}`;

        const status = document.createElement("span");
        status.className = "session-status";

        const isExpired =
            !session.expiresAt ||
            Date.now() >= new Date(session.expiresAt).getTime();

        status.textContent = isExpired ? "EXPIRED" : "ACTIVE";

        if (isExpired) {
            status.classList.add("expired");
        }

        const attendance = document.createElement("p");
        attendance.textContent =
            `Students scanned: ${Number(session.attendanceCount || 0)}`;

        card.append(
            title,
            type,
            room,
            created,
            status,
            attendance
        );

        if (session.qrCodeDataUrl) {
            const qrHeading = document.createElement("div");
            qrHeading.className = "qr-heading";
            qrHeading.textContent = "STUDENT ATTENDANCE QR";

            const qrImage = document.createElement("img");
            qrImage.src = session.qrCodeDataUrl;
            qrImage.alt = "Attendance QR Code";
            qrImage.className = "attendance-qr";

            const countdown = document.createElement("p");
            countdown.className = "qr-countdown";
            countdown.dataset.expiry = session.expiresAt || "";

            card.append(qrHeading, qrImage, countdown);
        } else {
            const noQR = document.createElement("p");
            noQR.textContent = "QR code is not available.";
            card.appendChild(noQR);
        }

        sessionsList.appendChild(card);
    });

    updateCountdowns();
    countdownInterval = setInterval(updateCountdowns, 1000);
}

// FORMAT DATE
function formatDate(value) {
    if (!value) return "Not available";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
        return "Not available";
    }

    return date.toLocaleString();
}

// UPDATE QR EXPIRY COUNTDOWN
function updateCountdowns() {
    document.querySelectorAll(".qr-countdown").forEach(countdown => {
        const expiry = new Date(countdown.dataset.expiry).getTime();

        if (!Number.isFinite(expiry)) {
            countdown.textContent = "Expiry unavailable";
            return;
        }

        const remaining = expiry - Date.now();

        if (remaining <= 0) {
            countdown.textContent = "QR EXPIRED — CREATE A NEW SESSION";
            countdown.classList.add("expired");
            return;
        }

        const minutes = Math.floor(remaining / 60000);
        const seconds = Math.floor((remaining % 60000) / 1000);

        countdown.textContent =
            `QR EXPIRES IN ${minutes}:${String(seconds).padStart(2, "0")}`;

        countdown.classList.remove("expired");
    });
}

// REFRESH
document.getElementById("refreshBtn")
.addEventListener("click", loadTeacherDashboard);

// LOGOUT
document.getElementById("logoutBtn")
.addEventListener("click", () => {
    sessionStorage.removeItem("token");
    sessionStorage.removeItem("user");
    sessionStorage.removeItem("userName");
    sessionStorage.removeItem("userEmail");
    sessionStorage.removeItem("userRole");

    window.location.href = "index.html";
});
// LOAD TEACHER'S ASSIGNED STUDENTS
async function loadAssignedStudents() {
    const status = document.getElementById("assignmentStatus");
    const list = document.getElementById("assignedStudentsList");
    const refresh = document.getElementById("refreshAssignmentsBtn");

    if (!status || !list || !token) return;

    refresh.disabled = true;
    status.textContent = "Loading assigned students...";
    list.textContent = "";

    try {
        const response = await fetch(
            `${API_URL}/api/teacher/assignments`,
            {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${token}`
                }
            }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to load students.");
        }

        const assignments = data.assignments || [];

        status.textContent =
            `${assignments.length} assignment(s) found.`;

        if (assignments.length === 0) {
            list.textContent = "No students assigned yet.";
            return;
        }

        assignments.forEach(assignment => {
            const card = document.createElement("article");
            card.className = "session-card";

            const title = document.createElement("h3");
            title.textContent = assignment.studentName || "Student";

            const email = document.createElement("p");
            email.textContent =
                `Email: ${assignment.studentEmail || "Not available"}`;

            const subject = document.createElement("p");
            subject.textContent =
                `Subject: ${assignment.subject || "Not specified"}`;

            const classInfo = document.createElement("p");
            classInfo.textContent =
                `Class: ${assignment.className || "-"} | Section: ${assignment.section || "-"} | Semester: ${assignment.semester || "-"}`;

            card.append(title, email, subject, classInfo);
            list.appendChild(card);
        });

    } catch (error) {
        console.error("Assigned students error:", error);
        status.textContent = error.message;
        list.textContent = "Could not load assigned students.";
    } finally {
        refresh.disabled = false;
    }
}

// REFRESH ASSIGNED STUDENTS
document.getElementById("refreshAssignmentsBtn")
    ?.addEventListener("click", loadAssignedStudents);

// INITIAL LOAD
if (token) {
    loadTeacherDashboard();
    loadAssignedStudents();
    loadSessionFormOptions();
}



// CAMPUSOS TEACHER MODULE NAVIGATION
document.addEventListener("DOMContentLoaded", function () {
    const home = document.getElementById("home");
    const profile = document.getElementById("profile");

    if (!home || !profile) return;

    const stats = home.querySelector(".stats-grid");
    const featureArea = home.querySelector(".feature-area");
    const modules = home.querySelectorAll(".module-panel");
    const navLinks = document.querySelectorAll(".nav-link");

    function updateNav(active) {
        navLinks.forEach(link => {
            link.classList.toggle(
                "active",
                link.getAttribute("href") === active
            );
        });
    }

    function showHome() {
        profile.hidden = true;
        home.hidden = false;

        if (stats) stats.hidden = false;
        if (featureArea) featureArea.hidden = false;

        modules.forEach(module => {
            module.hidden = true;
        });

        updateNav("#home");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function showProfile() {
        home.hidden = true;
        profile.hidden = false;

        updateNav("#profile");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function showModule(id) {
        const selected = document.getElementById(id);

        if (!selected || !selected.classList.contains("module-panel")) {
            return;
        }

        profile.hidden = true;
        home.hidden = false;

        if (stats) stats.hidden = true;
        if (featureArea) featureArea.hidden = true;

        modules.forEach(module => {
            module.hidden = module !== selected;
        });

        updateNav("#home");
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    modules.forEach(module => {
        if (!module.querySelector(".module-back-btn")) {
            const back = document.createElement("button");
            back.type = "button";
            back.className = "module-back-btn";
            back.textContent = "← Back to Home";
            back.addEventListener("click", showHome);
            module.insertBefore(back, module.firstChild);
        }
    });

    document.querySelectorAll('a[href^="#"]').forEach(link => {
        link.addEventListener("click", function (event) {
            const id = this.getAttribute("href").slice(1);

            if (id === "home") {
                event.preventDefault();
                showHome();
            } else if (id === "profile") {
                event.preventDefault();
                showProfile();
            } else {
                const target = document.getElementById(id);

                if (target && target.classList.contains("module-panel")) {
                    event.preventDefault();
                    showModule(id);
                }
            }
        });
    });

    showHome();
});
