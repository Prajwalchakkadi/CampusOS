// ==========================================
// CAMPUSOS - STUDENT PROFILE
// Read-only student profile
// ==========================================

const API_URL = window.location.origin;

const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");
const email = sessionStorage.getItem("userEmail");

const $ = (id) => document.getElementById(id);

function setProfileText(id, value, fallback = "Not available") {
    const element = $(id);
    if (!element) return;

    const text = value !== undefined && value !== null
        ? String(value).trim()
        : "";

    element.textContent = text || fallback;
}

function formatPhone(label, value) {
    return value ? `${label}: ${value}` : "";
}

function renderStudentProfile(student) {
    if (!student || typeof student !== "object") {
        throw new Error("Student profile information was not found.");
    }

    const name = student.name || "CampusOS Student";
    const initial = name.trim().charAt(0).toUpperCase() || "S";

    // Profile header
    setProfileText("profileName", name);
    setProfileText("profileInitial", initial);
    setProfileText("avatarInitial", initial);

    setProfileText(
        "profileCourse",
        student.course || student.department,
        "Course details not provided"
    );

    setProfileText(
        "profileUSN",
        student.registrationNumber
            ? `Registration number: ${student.registrationNumber}`
            : "",
        "Registration number: Not available"
    );

    // Personal information
    setProfileText("fullName", name);
    setProfileText("dateOfBirth", student.dob || student.dateOfBirth);
    setProfileText("gender", student.gender);
    setProfileText("bloodGroup", student.bloodGroup);

    // Academic information
    setProfileText("collegeName", student.collegeName);
    setProfileText("department", student.department);
    setProfileText("course", student.course);
    setProfileText("year", student.year);
    setProfileText("semester", student.semester);
    setProfileText("section", student.section);
    setProfileText("registrationNumber", student.registrationNumber);
    setProfileText("admissionYear", student.admissionYear);

    // Contact information
    setProfileText("email", student.email || email);
    setProfileText("phone", student.phone);

    const residentialDetails = [
        student.village ? `Native village: ${student.village}` : "",
        student.accommodation
            ? `Accommodation: ${student.accommodation}`
            : ""
    ].filter(Boolean).join(" | ");

    setProfileText("address", residentialDetails);

    // Parent information
    const parentNames = [
        student.fatherName ? `Father: ${student.fatherName}` : "",
        student.motherName ? `Mother: ${student.motherName}` : ""
    ].filter(Boolean).join(" | ");

    const parentPhones = [
        formatPhone("Father", student.fatherPhone),
        formatPhone("Mother", student.motherPhone)
    ].filter(Boolean).join(" | ");

    setProfileText("parentName", parentNames);
    setProfileText(
        "parentRelation",
        parentNames ? "Father and Mother" : ""
    );
    setProfileText("parentPhone", parentPhones);
    setProfileText("parentEmail", student.parentEmail);

    // Profile photo fallback: show initials when no photo exists
    const profilePhoto = $("profilePhoto");
    if (profilePhoto) {
        profilePhoto.textContent = initial;
    }

    setProfileText("connectionLabel", "Connected");
}

async function loadStudentProfile() {
    const connection = $("connectionLabel");

    try {
        if (connection) connection.textContent = "Connecting...";

        const response = await fetch(`${API_URL}/api/student/dashboard`, {
            method: "GET",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json"
            }
        });

        const data = await response.json();

        if (!response.ok) {
            throw new Error(
                data.message || "Unable to load student profile."
            );
        }

        if (!data.student) {
            throw new Error(
                "Approved student profile not found. Please contact the college administrator."
            );
        }

        renderStudentProfile(data.student);

    } catch (error) {
        console.error("Student profile loading error:", error);

        if (connection) {
            connection.textContent = "Connection issue";
        }

        setProfileText("profileName", "Profile unavailable");
        setProfileText("profileCourse", "Please try again later");
        setProfileText("profileUSN", "Registration number unavailable");

        const message = $("profileErrorMessage");

        if (message) {
            message.textContent = error.message;
            message.hidden = false;
        } else {
            console.error(error.message);
        }
    }
}

// ==========================================
// AUTHENTICATION
// ==========================================

if (!token || role !== "Student") {
    alert("Please log in using your student account.");
    window.location.href = "index.html";
} else {
    loadStudentProfile();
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
        if (sidebar) sidebar.classList.remove("open");
    });
});

// ==========================================
// LOGOUT
// ==========================================

const logoutBtn = $("logoutBtn");

if (logoutBtn) {
    logoutBtn.addEventListener("click", () => {
        sessionStorage.clear();
        window.location.href = "index.html";
    });
}
