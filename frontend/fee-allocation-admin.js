import { auth } from "./firebase.js";
import { onAuthStateChanged } from
    "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API = `${window.location.origin}/api`;
const ENDPOINTS = {
    students: `${API}/fee-allocation/students`,
    structures: `${API}/fee-structures/structures`,
    allocations: `${API}/fee-allocation/allocations`
};

const accessMessage = document.getElementById("accessMessage");
const dashboardContent = document.getElementById("dashboardContent");
const studentSelect = document.getElementById("studentSelect");
const structureSelect = document.getElementById("structureSelect");
const allocationForm = document.getElementById("allocationForm");
const allocateButton = document.getElementById("allocateButton");
const refreshButton = document.getElementById("refreshButton");

let authorized = false;
let students = [];
let structures = [];
let allocations = [];

function setText(id, value) {
    document.getElementById(id).textContent = value ?? "";
}

function setMessage(message, type = "") {
    const element = document.getElementById("formMessage");
    element.textContent = message;
    element.className = `result-message ${type}`.trim();
}

function normalize(value) {
    return String(value || "").trim().toLowerCase();
}

function formatMoney(paise) {
    const amount = Number(paise);
    if (!Number.isSafeInteger(amount)) return "Invalid amount";

    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR"
    }).format(amount / 100);
}

function makeCell(value) {
    const cell = document.createElement("td");
    cell.textContent = value === null || value === undefined || value === ""
        ? "—"
        : String(value);
    return cell;
}

async function getToken() {
    if (!authorized || !auth.currentUser) {
        throw new Error("Administrator access is required.");
    }
    return auth.currentUser.getIdToken(true);
}

async function apiRequest(url, options = {}) {
    const token = await getToken();
    const response = await fetch(url, {
        ...options,
        headers: {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        },
        cache: "no-store"
    });

    let data;
    try {
        data = await response.json();
    } catch {
        throw new Error(`Server returned an invalid response (HTTP ${response.status}).`);
    }

    if (!response.ok || data.success !== true) {
        throw new Error(data.message || `Request failed (HTTP ${response.status}).`);
    }

    return data;
}

function selectedStudent() {
    return students.find(student =>
        student.applicationId === studentSelect.value
    ) || null;
}

function selectedStructure() {
    return structures.find(structure =>
        structure.id === structureSelect.value
    ) || null;
}

function matchingStructures(student) {
    if (!student) return [];

    return structures.filter(structure =>
        structure.active === true &&
        normalize(structure.courseName) === normalize(student.courseName) &&
        normalize(structure.semester) === normalize(student.semester)
    );
}

function renderStudents() {
    studentSelect.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Select an approved student";
    studentSelect.append(placeholder);

    for (const student of students) {
        const option = document.createElement("option");
        option.value = student.applicationId;
        option.textContent =
            `${student.name || "Unnamed student"} · ${student.registrationNumber || "No registration number"}`;
        studentSelect.append(option);
    }

    setText("studentCount", String(students.length));
}

function renderStudentDetails(student) {
    const details = document.getElementById("studentDetails");

    if (!student) {
        details.hidden = true;
        return;
    }

    details.hidden = false;
    setText("studentReg", student.registrationNumber);
    setText("studentCourse", student.courseName);
    setText("studentSemester", student.semester);
    setText("studentAdmission", student.admissionYear);
}

function renderStructureOptions(student) {
    structureSelect.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";

    const matches = matchingStructures(student);
    placeholder.textContent = student
        ? (matches.length ? "Select a fee structure" : "No matching active fee structure")
        : "Select a student first";

    structureSelect.append(placeholder);
    structureSelect.disabled = !student || matches.length === 0;

    for (const structure of matches) {
        const option = document.createElement("option");
        option.value = structure.id;
        option.textContent =
            `${structure.title || "Fee Structure"} · ${structure.academicYear || "Academic year not set"} · ${formatMoney(structure.totalAmountPaise)}`;
        structureSelect.append(option);
    }

    renderFeePreview(null);
}

function renderFeePreview(structure) {
    const preview = document.getElementById("feePreview");
    const rows = document.getElementById("feeItemRows");
    rows.replaceChildren();

    if (!structure) {
        preview.hidden = true;
        allocateButton.disabled = true;
        return;
    }

    preview.hidden = false;
    setText(
        "structureTitle",
        `${structure.title || "Fee Structure"} · ${structure.academicYear || "Academic year not set"}`
    );

    for (const item of structure.feeItems || []) {
        const row = document.createElement("tr");
        row.append(
            makeCell(item.name),
            makeCell(formatMoney(item.amountPaise))
        );
        rows.append(row);
    }

    setText("feeTotal", formatMoney(structure.totalAmountPaise));
    allocateButton.disabled = false;
}

function renderAllocations() {
    const rows = document.getElementById("allocationRows");
    rows.replaceChildren();

    setText("allocationCount", String(allocations.length));

    if (!allocations.length) {
        const row = document.createElement("tr");
        const cell = makeCell("No fee allocations have been created yet.");
        cell.colSpan = 8;
        row.append(cell);
        rows.append(row);
        setText("allocationMessage", "No student fee allocations found.");
        return;
    }

    for (const allocation of allocations) {
        const row = document.createElement("tr");
        row.append(
            makeCell(allocation.studentName),
            makeCell(allocation.registrationNumber),
            makeCell(allocation.courseName),
            makeCell(allocation.semester),
            makeCell(allocation.feeStructureTitle),
            makeCell(allocation.academicYear),
            makeCell(formatMoney(allocation.totalAmountPaise)),
            makeCell(allocation.status)
        );
        rows.append(row);
    }

    setText(
        "allocationMessage",
        `Showing ${allocations.length} recorded student fee allocations.`
    );
}

async function loadStudents() {
    const data = await apiRequest(ENDPOINTS.students);
    students = Array.isArray(data.students) ? data.students : [];
    renderStudents();
}

async function loadStructures() {
    const data = await apiRequest(ENDPOINTS.structures);
    structures = Array.isArray(data.structures) ? data.structures : [];

    structures = structures.filter(structure =>
        structure.active === true
    );

    setText("structureCount", String(structures.length));
    renderStructureOptions(selectedStudent());
}

async function loadAllocations() {
    setText("allocationMessage", "Loading allocation records...");
    const data = await apiRequest(ENDPOINTS.allocations);
    allocations = Array.isArray(data.allocations) ? data.allocations : [];
    renderAllocations();
}

async function loadDashboard() {
    refreshButton.disabled = true;
    setMessage("Loading fee allocation information...");

    try {
        await Promise.all([
            loadStudents(),
            loadStructures(),
            loadAllocations()
        ]);
        setMessage("Student fee allocation data loaded successfully.", "success");
    } catch (error) {
        setMessage(error.message || "Unable to load fee allocation data.", "error");
        setText("allocationMessage", "Unable to load allocation records.");
    } finally {
        refreshButton.disabled = false;
    }
}

studentSelect.addEventListener("change", () => {
    const student = selectedStudent();
    renderStudentDetails(student);
    renderStructureOptions(student);
    setMessage("");
});

structureSelect.addEventListener("change", () => {
    renderFeePreview(selectedStructure());
    setMessage("");
});

allocationForm.addEventListener("submit", async event => {
    event.preventDefault();

    const student = selectedStudent();
    const structure = selectedStructure();

    if (!student || !structure) {
        setMessage("Select a student and a matching fee structure.", "error");
        return;
    }

    const alreadyAllocated = allocations.some(allocation =>
        allocation.applicationId === student.applicationId &&
        allocation.feeStructureId === structure.id
    );

    if (alreadyAllocated) {
        setMessage("This fee structure is already allocated to this student.", "error");
        return;
    }

    const confirmed = window.confirm(
        `Allocate ${formatMoney(structure.totalAmountPaise)} to ${student.name} using "${structure.title}"?`
    );

    if (!confirmed) return;

    allocateButton.disabled = true;
    setMessage("Creating student fee allocation...");

    try {
        const data = await apiRequest(ENDPOINTS.allocations, {
            method: "POST",
            body: JSON.stringify({
                applicationId: student.applicationId,
                feeStructureId: structure.id
            })
        });

        setMessage(data.message || "Student fee allocated successfully.", "success");
        await loadAllocations();
    } catch (error) {
        setMessage(error.message || "Unable to allocate fees.", "error");
    } finally {
        allocateButton.disabled = !selectedStructure();
    }
});

refreshButton.addEventListener("click", loadDashboard);

onAuthStateChanged(auth, async user => {
    authorized = false;
    dashboardContent.hidden = true;

    if (!user) {
        accessMessage.textContent = "Please sign in with the Main Administrator account.";
        return;
    }

    try {
        const tokenResult = await user.getIdTokenResult(true);

        if (tokenResult.claims.admin !== true) {
            accessMessage.textContent = "Access denied. Main Administrator permission is required.";
            return;
        }

        authorized = true;
        accessMessage.textContent = "Main Administrator verified.";
        dashboardContent.hidden = false;

        await loadDashboard();
    } catch (error) {
        authorized = false;
        accessMessage.textContent =
            error.message || "Unable to verify administrator access.";
    }
});
