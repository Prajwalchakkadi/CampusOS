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
    createBtn.textContent = "STARTING SESSION...";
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
        createBtn.innerHTML = "<span>＋</span> START ATTENDANCE SESSION";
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


            status.textContent = session.status === "Closed"
                ? "CLOSED"
                : (isExpired ? "EXPIRED" : "ACTIVE");

            if (isExpired || session.status === "Closed") {
                status.classList.add("expired");
            }

            attendance.textContent =
                `Student verifications: ${Number(session.attendanceCount || 0)}`;

            const expiry = document.createElement("p");
            expiry.textContent = `Session expires: ${formatDate(session.expiresAt)}`;

            card.append(title, type, room, created, status, attendance, expiry);

            if (!isExpired && session.status !== "Closed") {
                const closeButton = document.createElement("button");
                closeButton.type = "button";
                closeButton.textContent = "CLOSE SESSION";

                closeButton.addEventListener("click", async () => {
                    if (!confirm("Close this classroom attendance session?")) return;

                    closeButton.disabled = true;
                    try {
                        const response = await fetch(
                            `${API_URL}/api/teacher/sessions/${encodeURIComponent(session.id)}/close`,
                            {
                                method: "POST",
                                headers: { Authorization: `Bearer ${token}` }
                            }
                        );

                        const result = await response.json();
                        if (!response.ok) {
                            throw new Error(result.message || "Could not close session.");
                        }

                        sessionMessage.textContent = "Classroom session closed.";
                        await loadTeacherDashboard();
                    } catch (error) {
                        sessionMessage.textContent = error.message;
                        closeButton.disabled = false;
                    }
                });

                card.appendChild(closeButton);
            }

            sessionsList.appendChild(card);

    });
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


// ==========================================
// CAMPUSOS TEACHER TIMETABLES
// ==========================================

const TIMETABLE_DAYS = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday"
];

function renderTeacherTimetable(containerId, entries, emptyMessage) {
    const container = document.getElementById(containerId);

    if (!container) return;

    container.innerHTML = "";

    if (!Array.isArray(entries) || entries.length === 0) {
        const message = document.createElement("p");
        message.textContent = emptyMessage;
        container.appendChild(message);
        return;
    }

    TIMETABLE_DAYS.forEach(day => {
        const dayEntries = entries.filter(entry => entry.day === day);

        if (dayEntries.length === 0) return;

        const daySection = document.createElement("div");
        daySection.className = "timetable-day";

        const heading = document.createElement("h3");
        heading.className = "timetable-day-title";
        heading.textContent = day;

        daySection.appendChild(heading);

        dayEntries.forEach(entry => {
            const card = document.createElement("article");
            card.className = "session-card timetable-entry";

            const subject = document.createElement("h3");
            subject.textContent =
                `${entry.subject || "Subject"} (${entry.subjectCode || "-"})`;

            const details = [
                `Time: ${entry.startTime || "-"} - ${entry.endTime || "-"}`,
                `Class: ${entry.className || "-"}`,
                `Section: ${entry.section || "-"}`,
                `Semester: ${entry.semester || "-"}`,
                `Classroom: ${entry.classroom || "-"}`,
                `Type: ${entry.classType || "-"}`
            ];

            const information = document.createElement("p");
            information.textContent = details.join(" | ");

            card.append(subject, information);
            daySection.appendChild(card);
        });

        container.appendChild(daySection);
    });
}

async function loadTeacherTimetable(
    endpoint,
    containerId,
    emptyMessage
) {
    const container = document.getElementById(containerId);

    if (!container) return;

    container.textContent = "Loading timetable...";

    try {
        const response = await fetch(`${API_URL}${endpoint}`, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(
                data.message || "Unable to load timetable."
            );
        }

        renderTeacherTimetable(
            containerId,
            data.entries || [],
            emptyMessage
        );

    } catch (error) {
        console.error(`Timetable error (${endpoint}):`, error);

        container.textContent =
            "Unable to load timetable. Please refresh and try again.";
    }
}

function loadTeacherTimetables() {
    loadTeacherTimetable(
        "/api/teacher/class-timetable",
        "teacherClassTimetable",
        "No published timetables found for your assigned classes."
    );

    loadTeacherTimetable(
        "/api/teacher/timetable",
        "teacherPersonalTimetable",
        "No published teaching timetable found for your account."
    );
}

// REFRESH ASSIGNED STUDENTS
document.getElementById("refreshAssignmentsBtn")
    ?.addEventListener("click", loadAssignedStudents);

// INITIAL LOAD
if (token) {
    loadTeacherDashboard();
    loadAssignedStudents();
    loadSessionFormOptions();
    loadTeacherTimetables();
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
