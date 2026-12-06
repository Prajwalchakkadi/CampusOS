import { auth } from "./firebase.js";
import { signOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API = "/api/hostel";
const token = sessionStorage.getItem("token");

function clearCampusSession() {
    [
        "token",
        "userRole",
        "userName",
        "userEmail",
        "userUid",
        "user"
    ].forEach(key => sessionStorage.removeItem(key));
}

async function apiRequest(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...(options.headers || {})
        }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success === false) {
        throw new Error(data.message || "Hostel service request failed.");
    }

    return data;
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[character]);
}

function showSection(sectionId) {
    document.querySelectorAll(".dashboard-section").forEach(section => {
        section.hidden = section.id !== sectionId;
    });

    document.querySelectorAll(".nav-item").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.section === sectionId
        );
    });

    const headings = {
        "overview-section": "Hostel Overview",
        "rooms-section": "Hostel Rooms",
        "applications-section": "Student Applications",
        "allocations-section": "Room Allocations",
        "complaints-section": "Student Complaints",
        "leaves-section": "Outing Register",
        "notices-section": "Hostel Notices",
        "profile-section": "Warden Profile"
    };

    const heading = document.getElementById("pageHeading");
    if (heading) heading.textContent = headings[sectionId] || "Hostel Management";

    if (sectionId === "rooms-section") {
        loadRooms();
    }

    if (sectionId === "applications-section") {
        loadApplications();
    }

    if (sectionId === "allocations-section") {
        loadAllocations();
    }

    if (sectionId === "complaints-section") {
        loadComplaints();
    }

    if (sectionId === "leaves-section") {
        loadOutings();
    }

    if (sectionId === "notices-section") {
        loadHostelNotices();
    }
}

document.querySelectorAll(".nav-item").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.section);
    });
});

document.querySelectorAll("[data-go-section]").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.goSection);
    });
});

// HOSTEL ROOMS MANAGEMENT

let hostelRooms = [];

async function loadRooms() {
    const loading = document.getElementById("roomsLoadingMessage");
    const tableBody = document.getElementById("hostelRoomsTableBody");

    if (!tableBody) return;

    if (loading) loading.textContent = "Loading room inventory...";

    try {
        const data = await apiRequest("/warden/rooms");
        hostelRooms = Array.isArray(data.rooms) ? data.rooms : [];

        renderRooms();

        const totalBedsAvailable = hostelRooms
            .filter(room => room.status === "active")
            .reduce((total, room) => total + Number(room.availableBeds || 0), 0);

        const totalRoomsElement = document.getElementById("totalHostelRooms");
        const availableBedsElement = document.getElementById("availableHostelBeds");

        if (totalRoomsElement) {
            totalRoomsElement.textContent = data.total ?? hostelRooms.length;
        }

        if (availableBedsElement) {
            availableBedsElement.textContent = totalBedsAvailable;
        }

        if (loading) {
            loading.textContent = hostelRooms.length
                ? `${hostelRooms.length} room(s) loaded successfully.`
                : "No hostel rooms added yet. Create your first room above.";
        }
    } catch (error) {
        if (loading) loading.textContent = error.message;
        tableBody.innerHTML =
            '<tr><td colspan="8">Unable to load room inventory.</td></tr>';
    }
}

function renderRooms() {
    const tableBody = document.getElementById("hostelRoomsTableBody");
    if (!tableBody) return;

    if (!hostelRooms.length) {
        tableBody.innerHTML =
            '<tr><td colspan="8">No rooms available. Add your first hostel room.</td></tr>';
        return;
    }

    tableBody.innerHTML = hostelRooms.map(room => {
        const id = escapeHtml(room.id);
        const active = room.status === "active";

        return `
            <tr>
                <td>${escapeHtml(room.block)}</td>
                <td>${escapeHtml(room.roomNumber)}</td>
                <td>${escapeHtml(room.floor)}</td>
                <td>${escapeHtml(room.capacity)}</td>
                <td>${escapeHtml(room.occupiedBeds ?? 0)}</td>
                <td>${escapeHtml(room.availableBeds ?? 0)}</td>
                <td class="${active ? "room-status-active" : "room-status-inactive"}">
                    ${active ? "Active" : "Inactive"}
                </td>
                <td>
                    <button type="button" class="room-action-button"
                        data-action="edit" data-room-id="${id}">Edit</button>
                    <button type="button" class="room-action-button"
                        data-action="toggle" data-room-id="${id}">
                        ${active ? "Deactivate" : "Activate"}
                    </button>
                    <button type="button" class="room-action-button"
                        data-action="delete" data-room-id="${id}">Delete</button>
                </td>
            </tr>
        `;
    }).join("");
}

const roomForm = document.getElementById("addHostelRoomForm");

if (roomForm) {
    roomForm.addEventListener("submit", async event => {
        event.preventDefault();

        const button = document.getElementById("addRoomButton");
        const message = document.getElementById("roomFormMessage");

        button.disabled = true;
        message.textContent = "Creating hostel room...";

        const room = {
            block: document.getElementById("roomBlock").value.trim(),
            roomNumber: document.getElementById("roomNumber").value.trim(),
            floor: Number(document.getElementById("roomFloor").value),
            capacity: Number(document.getElementById("roomCapacity").value)
        };

        try {
            const data = await apiRequest("/warden/rooms", {
                method: "POST",
                body: JSON.stringify(room)
            });

            message.textContent = data.message || "Room created successfully.";
            roomForm.reset();
            document.getElementById("roomFloor").value = 0;

            await loadRooms();
        } catch (error) {
            message.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });
}

const refreshRoomsButton = document.getElementById("refreshRoomsButton");

if (refreshRoomsButton) {
    refreshRoomsButton.addEventListener("click", loadRooms);
}

const roomsTableBody = document.getElementById("hostelRoomsTableBody");

if (roomsTableBody) {
    roomsTableBody.addEventListener("click", async event => {
        const button = event.target.closest("button[data-action]");
        if (!button) return;

        const roomId = button.dataset.roomId;
        const action = button.dataset.action;
        const room = hostelRooms.find(item => item.id === roomId);

        if (!room) return;

        button.disabled = true;

        try {
            if (action === "edit") {
                const floorInput = prompt("Enter the new floor number:", room.floor);
                if (floorInput === null) return;

                const capacityInput = prompt(
                    "Enter the new bed capacity:",
                    room.capacity
                );
                if (capacityInput === null) return;

                const floor = Number(floorInput);
                const capacity = Number(capacityInput);

                if (
                    !Number.isInteger(floor) ||
                    !Number.isInteger(capacity)
                ) {
                    throw new Error("Floor and capacity must be whole numbers.");
                }

                const data = await apiRequest(
                    `/warden/rooms/${encodeURIComponent(roomId)}`,
                    {
                        method: "PATCH",
                        body: JSON.stringify({ floor, capacity })
                    }
                );

                alert(data.message || "Room updated successfully.");
            }

            if (action === "toggle") {
                const newStatus = room.status === "active" ? "inactive" : "active";

                const data = await apiRequest(
                    `/warden/rooms/${encodeURIComponent(roomId)}`,
                    {
                        method: "PATCH",
                        body: JSON.stringify({ status: newStatus })
                    }
                );

                alert(data.message || "Room status updated.");
            }

            if (action === "delete") {
                if (!confirm(
                    `Delete room ${room.roomNumber} in ${room.block}? This cannot be undone.`
                )) {
                    return;
                }

                const data = await apiRequest(
                    `/warden/rooms/${encodeURIComponent(roomId)}`,
                    { method: "DELETE" }
                );

                alert(data.message || "Room deleted successfully.");
            }

            await loadRooms();
        } catch (error) {
            alert(error.message);
        } finally {
            button.disabled = false;
        }
    });
}


// ==========================================
// HOSTEL STUDENT APPLICATION REVIEW
// ==========================================

let hostelApplications = [];

function formatApplicationDate(timestamp) {
    if (!timestamp) return "—";

    const seconds = timestamp._seconds ?? timestamp.seconds;
    const date = seconds
        ? new Date(seconds * 1000)
        : new Date(timestamp);

    return Number.isNaN(date.getTime())
        ? "—"
        : date.toLocaleDateString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric"
        });
}

function renderApplications() {
    const tableBody = document.getElementById("hostelApplicationsTableBody");
    const filter = document.getElementById("applicationStatusFilter");
    const summary = document.getElementById("applicationsSummary");

    if (!tableBody) return;

    const selectedStatus = filter?.value || "pending";
    const visibleApplications = hostelApplications.filter(application =>
        selectedStatus === "all" || application.status === selectedStatus
    );

    if (summary) {
        const pending = hostelApplications.filter(item => item.status === "pending").length;
        const approved = hostelApplications.filter(item => item.status === "approved").length;
        const rejected = hostelApplications.filter(item => item.status === "rejected").length;

        summary.textContent =
            `${hostelApplications.length} total · ${pending} pending · ${approved} approved · ${rejected} rejected`;
    }

    if (!visibleApplications.length) {
        tableBody.innerHTML =
            '<tr><td colspan="8">No applications found for this filter.</td></tr>';
        return;
    }

    tableBody.innerHTML = visibleApplications.map(application => {
        const id = escapeHtml(application.id);
        const status = ["pending", "approved", "rejected"].includes(application.status)
            ? application.status
            : "pending";

        const actions = status === "pending"
            ? `
                <button type="button"
                    class="application-decision-button application-approve-button"
                    data-application-action="approved"
                    data-application-id="${id}">Approve</button>
                <button type="button"
                    class="application-decision-button application-reject-button"
                    data-application-action="rejected"
                    data-application-id="${id}">Reject</button>
              `
            : `<span>${status === "approved" ? "Approved" : "Rejected"}</span>`;

        const remark = application.wardenRemark
            ? `<p><strong>Warden remark:</strong> ${escapeHtml(application.wardenRemark)}</p>`
            : "";

        return `
            <tr>
                <td>
                    <strong>${escapeHtml(application.studentName || "Student")}</strong>
                    <br>${escapeHtml(application.email || "")}
                </td>
                <td>${escapeHtml(application.registrationNumber || "—")}</td>
                <td>${escapeHtml(application.phone || "—")}</td>
                <td>${escapeHtml(application.reason || "—")}${remark}</td>
                <td>${escapeHtml(application.preferredBlock || "No preference")}</td>
                <td>${formatApplicationDate(application.createdAt)}</td>
                <td>
                    <span class="application-status application-status-${status}">
                        ${status}
                    </span>
                </td>
                <td>${actions}</td>
            </tr>
        `;
    }).join("");
}

async function loadApplications() {
    const loading = document.getElementById("applicationsLoadingMessage");
    const tableBody = document.getElementById("hostelApplicationsTableBody");

    if (!tableBody) return;

    if (loading) loading.textContent = "Loading student applications...";

    try {
        const data = await apiRequest("/warden/applications");
        hostelApplications = Array.isArray(data.applications)
            ? data.applications
            : [];

        renderApplications();

        if (loading) {
            loading.textContent = `${hostelApplications.length} application(s) loaded.`;
        }
    } catch (error) {
        if (loading) loading.textContent = error.message;
        tableBody.innerHTML =
            '<tr><td colspan="8">Unable to load student applications.</td></tr>';
    }
}

const refreshApplicationsButton =
    document.getElementById("refreshApplicationsButton");

if (refreshApplicationsButton) {
    refreshApplicationsButton.addEventListener("click", loadApplications);
}

const applicationStatusFilter =
    document.getElementById("applicationStatusFilter");

if (applicationStatusFilter) {
    applicationStatusFilter.addEventListener("change", renderApplications);
}

const applicationsTableBody =
    document.getElementById("hostelApplicationsTableBody");

if (applicationsTableBody) {
    applicationsTableBody.addEventListener("click", async event => {
        const button = event.target.closest("button[data-application-action]");
        if (!button || button.disabled) return;

        const applicationId = button.dataset.applicationId;
        const status = button.dataset.applicationAction;

        if (!applicationId || !["approved", "rejected"].includes(status)) return;

        const application = hostelApplications.find(item => item.id === applicationId);
        if (!application || application.status !== "pending") return;

        const decision = status === "approved" ? "approve" : "reject";

        if (!confirm(`Are you sure you want to ${decision} this hostel application?`)) {
            return;
        }

        const remark = prompt("Enter an optional decision remark (maximum 500 characters):");
        if (remark === null) return;

        if (remark.trim().length > 500) {
            alert("Remark cannot exceed 500 characters.");
            return;
        }

        button.disabled = true;

        try {
            const data = await apiRequest(
                `/warden/applications/${encodeURIComponent(applicationId)}`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        status,
                        remark: remark.trim()
                    })
                }
            );

            alert(data.message || "Application decision saved.");
            await loadApplications();
        } catch (error) {
            alert(error.message);
            button.disabled = false;
        }
    });
}


// ==========================================
// HOSTEL ROOM ALLOCATIONS
// ==========================================

let hostelAllocations = [];

function renderAllocationForm() {
    const applicationSelect = document.getElementById("allocationApplicationSelect");
    const roomSelect = document.getElementById("allocationRoomSelect");

    if (!applicationSelect || !roomSelect) return;

    const activeStudentUids = new Set(
        hostelAllocations
            .filter(item => item.status === "active")
            .map(item => item.studentUid)
    );

    const approvedApplications = hostelApplications.filter(application =>
        application.status === "approved" &&
        application.allocationStatus !== "allocated" &&
        !activeStudentUids.has(application.studentUid)
    );

    applicationSelect.innerHTML = approvedApplications.length
        ? '<option value="">Select an approved student</option>' +
          approvedApplications.map(application =>
              `<option value="${escapeHtml(application.id)}">` +
              `${escapeHtml(application.studentName || "Student")} — ` +
              `${escapeHtml(application.registrationNumber || "No registration number")}` +
              `</option>`
          ).join("")
        : '<option value="">No eligible approved students</option>';

    const availableRooms = hostelRooms.filter(room =>
        room.status === "active" && Number(room.availableBeds || 0) > 0
    );

    roomSelect.innerHTML = availableRooms.length
        ? '<option value="">Select an available room</option>' +
          availableRooms.map(room =>
              `<option value="${escapeHtml(room.id)}">` +
              `${escapeHtml(room.block || "Block")} / ` +
              `${escapeHtml(room.roomNumber || "Room")} — ` +
              `${Number(room.availableBeds)} bed(s) available` +
              `</option>`
          ).join("")
        : '<option value="">No available rooms</option>';
}

function renderAllocations() {
    const tableBody = document.getElementById("hostelAllocationsTableBody");
    const summary = document.getElementById("allocationsSummary");

    if (!tableBody) return;

    const active = hostelAllocations.filter(item => item.status === "active").length;
    const released = hostelAllocations.filter(item => item.status === "released").length;

    if (summary) {
        summary.textContent =
            `${hostelAllocations.length} total · ${active} active · ${released} released`;
    }

    if (!hostelAllocations.length) {
        tableBody.innerHTML =
            '<tr><td colspan="7">No room allocation records found.</td></tr>';
        return;
    }

    tableBody.innerHTML = hostelAllocations.map(allocation => {
        const id = escapeHtml(allocation.id);
        const isActive = allocation.status === "active";

        const actions = isActive
            ? `<button type="button"
                    class="allocation-action-button allocation-transfer-button"
                    data-allocation-action="transfer"
                    data-allocation-id="${id}">Transfer</button>
               <button type="button"
                    class="allocation-action-button allocation-release-button"
                    data-allocation-action="release"
                    data-allocation-id="${id}">Release</button>`
            : '<span>—</span>';

        return `
            <tr>
                <td><strong>${escapeHtml(allocation.studentName || "Student")}</strong></td>
                <td>${escapeHtml(allocation.registrationNumber || "—")}</td>
                <td>${escapeHtml(allocation.block || "—")}</td>
                <td>${escapeHtml(allocation.roomNumber || "—")}</td>
                <td>${formatApplicationDate(allocation.allocatedAt)}</td>
                <td>
                    <span class="application-status application-status-${isActive ? "approved" : "rejected"}">
                        ${escapeHtml(allocation.status || "unknown")}
                    </span>
                </td>
                <td>${actions}</td>
            </tr>
        `;
    }).join("");
}

async function loadAllocations() {
    const loading = document.getElementById("allocationsLoadingMessage");
    const tableBody = document.getElementById("hostelAllocationsTableBody");

    if (!tableBody) return;

    if (loading) loading.textContent = "Loading room allocations...";

    try {
        const [allocationData, applicationData, roomData] = await Promise.all([
            apiRequest("/warden/allocations"),
            apiRequest("/warden/applications"),
            apiRequest("/warden/rooms")
        ]);

        hostelAllocations = Array.isArray(allocationData.allocations)
            ? allocationData.allocations
            : [];

        hostelApplications = Array.isArray(applicationData.applications)
            ? applicationData.applications
            : [];

        hostelRooms = Array.isArray(roomData.rooms) ? roomData.rooms : [];

        renderAllocations();
        renderAllocationForm();

        if (loading) {
            loading.textContent = `${hostelAllocations.length} allocation record(s) loaded.`;
        }
    } catch (error) {
        if (loading) loading.textContent = error.message;
        tableBody.innerHTML =
            '<tr><td colspan="7">Unable to load room allocations.</td></tr>';

        const message = document.getElementById("allocationFormMessage");
        if (message) message.textContent = error.message;
    }
}

const allocationForm = document.getElementById("hostelAllocationForm");

if (allocationForm) {
    allocationForm.addEventListener("submit", async event => {
        event.preventDefault();

        const applicationId =
            document.getElementById("allocationApplicationSelect")?.value;
        const roomId =
            document.getElementById("allocationRoomSelect")?.value;
        const button = document.getElementById("allocateRoomButton");
        const message = document.getElementById("allocationFormMessage");

        if (!applicationId || !roomId) {
            if (message) message.textContent = "Select both an approved student and an available room.";
            return;
        }

        if (button) button.disabled = true;
        if (message) message.textContent = "Allocating room...";

        try {
            const data = await apiRequest("/warden/allocations", {
                method: "POST",
                body: JSON.stringify({ applicationId, roomId })
            });

            if (message) message.textContent =
                data.message || "Room allocated successfully.";

            allocationForm.reset();
            await loadAllocations();
        } catch (error) {
            if (message) message.textContent = error.message;
        } finally {
            if (button) button.disabled = false;
        }
    });
}

const refreshAllocationsButton =
    document.getElementById("refreshAllocationsButton");

if (refreshAllocationsButton) {
    refreshAllocationsButton.addEventListener("click", loadAllocations);
}

const allocationsTableBody =
    document.getElementById("hostelAllocationsTableBody");

if (allocationsTableBody) {
    allocationsTableBody.addEventListener("click", async event => {
        const button = event.target.closest("button[data-allocation-action]");
        if (!button || button.disabled) return;

        const allocationId = button.dataset.allocationId;
        const action = button.dataset.allocationAction;

        const allocation = hostelAllocations.find(item => item.id === allocationId);
        if (!allocation || allocation.status !== "active") return;

        let path = "";
        let body;

        if (action === "release") {
            if (!confirm(
                `Release ${allocation.studentName || "this student's"} current room allocation?`
            )) return;

            path = `/warden/allocations/${encodeURIComponent(allocationId)}/release`;
        } else if (action === "transfer") {
            const availableRooms = hostelRooms.filter(room =>
                room.status === "active" &&
                Number(room.availableBeds || 0) > 0 &&
                room.id !== allocation.roomId
            );

            if (!availableRooms.length) {
                alert("No other rooms have available beds.");
                return;
            }

            const choices = availableRooms.map((room, index) =>
                `${index + 1}. ${room.block || "Block"} / ${room.roomNumber || "Room"} — ${room.availableBeds} bed(s)`
            ).join("\n");

            const answer = prompt(
                `Choose a destination room by number:\n\n${choices}`
            );

            if (answer === null) return;

            const choice = Number(answer.trim());
            if (!Number.isInteger(choice) || choice < 1 || choice > availableRooms.length) {
                alert("Invalid room selection.");
                return;
            }

            const newRoom = availableRooms[choice - 1];

            if (!confirm(
                `Transfer ${allocation.studentName || "this student"} to ${newRoom.block} / ${newRoom.roomNumber}?`
            )) return;

            path = `/warden/allocations/${encodeURIComponent(allocationId)}/transfer`;
            body = JSON.stringify({ roomId: newRoom.id });
        } else {
            return;
        }

        button.disabled = true;

        try {
            const data = await apiRequest(path, {
                method: "PATCH",
                ...(body ? { body } : {})
            });

            alert(data.message || "Allocation updated successfully.");
            await loadAllocations();
            await loadRooms();
        } catch (error) {
            alert(error.message);
            button.disabled = false;
        }
    });
}


// WARDEN HOSTEL OUTING REGISTER - READ ONLY

let hostelOutings = [];

function renderOutings() {
    const body = document.getElementById("hostelOutingsTableBody");
    const filter = document.getElementById("outingStatusFilter");
    if (!body || !filter) return;

    const filtered = hostelOutings.filter(item =>
        filter.value === "all" || item.status === filter.value
    );

    const count = status =>
        hostelOutings.filter(item => item.status === status).length;

    document.getElementById("totalHostelOutings").textContent =
        hostelOutings.length;
    document.getElementById("outsideHostelOutings").textContent =
        count("outside");
    document.getElementById("returnedHostelOutings").textContent =
        count("returned");

    if (!filtered.length) {
        body.innerHTML =
            '<tr><td colspan="9">No outing records found.</td></tr>';
        return;
    }

    body.innerHTML = filtered.map(item => {
        const status = item.status === "returned" ? "returned" : "outside";
        const room = [
            item.allocationBlock || item.block,
            item.allocationRoomNumber || item.roomNumber
        ].filter(Boolean).join(" / ") || "—";

        return '<tr>' +
            '<td>' + escapeHtml(item.studentName || "Student") + '</td>' +
            '<td>' + escapeHtml(item.registrationNumber || "—") + '</td>' +
            '<td>' + escapeHtml(room) + '</td>' +
            '<td>' + escapeHtml(item.outingDate || "—") + '</td>' +
            '<td>' + escapeHtml(item.departureTime || "—") + '</td>' +
            '<td><strong>' + escapeHtml(item.destination || "—") +
                '</strong><br>' + escapeHtml(item.reason || "—") + '</td>' +
            '<td>' + escapeHtml(item.returnDate || "—") + '</td>' +
            '<td>' + escapeHtml(item.returnTime || "—") + '</td>' +
            '<td><span class="status-badge status-' + status + '">' +
                (status === "returned" ? "Returned" : "Outside") +
            '</span></td>' +
            '</tr>';
    }).join("");
}

async function loadOutings() {
    const loading = document.getElementById("outingsLoadingMessage");
    const body = document.getElementById("hostelOutingsTableBody");

    if (loading) loading.textContent = "Loading hostel outing records...";
    if (body) body.innerHTML = '<tr><td colspan="9">Loading...</td></tr>';

    try {
        const data = await apiRequest("/warden/outings");
        hostelOutings = Array.isArray(data.outings) ? data.outings : [];

        renderOutings();

        if (loading) {
            loading.textContent = hostelOutings.length
                ? "Loaded " + hostelOutings.length + " outing record(s)."
                : "No hostel outing records have been submitted yet.";
        }
    } catch (error) {
        console.error("Outing register loading error:", error);
        if (loading) {
            loading.textContent =
                error.message || "Unable to load outing records.";
        }
        if (body) {
            body.innerHTML =
                '<tr><td colspan="9">Unable to load. Please refresh.</td></tr>';
        }
    }
}

document.getElementById("refreshOutingsButton")
    ?.addEventListener("click", loadOutings);

document.getElementById("outingStatusFilter")
    ?.addEventListener("change", renderOutings);

// WARDEN HOSTEL COMPLAINT MANAGEMENT
let hostelComplaints = [];

function renderComplaints() {
    const tableBody = document.getElementById("hostelComplaintsTableBody");
    const filter = document.getElementById("complaintStatusFilter");
    if (!tableBody || !filter) return;

    const selectedStatus = filter.value;
    const filtered = hostelComplaints.filter(item =>
        selectedStatus === "all" || item.status === selectedStatus
    );

    const counts = {
        pending: hostelComplaints.filter(item => item.status === "pending").length,
        in_progress: hostelComplaints.filter(item => item.status === "in_progress").length,
        resolved: hostelComplaints.filter(item => item.status === "resolved").length
    };

    document.getElementById("totalHostelComplaints").textContent = hostelComplaints.length;
    document.getElementById("pendingHostelComplaints").textContent = counts.pending;
    document.getElementById("progressHostelComplaints").textContent = counts.in_progress;
    document.getElementById("resolvedHostelComplaints").textContent = counts.resolved;

    if (!filtered.length) {
        tableBody.innerHTML = '<tr><td colspan="7">No complaints found for this filter.</td></tr>';
        return;
    }

    tableBody.innerHTML = filtered.map(item => {
        const status = ["pending", "in_progress", "resolved"].includes(item.status)
            ? item.status : "pending";
        const label = status === "in_progress" ? "In Progress"
            : status.charAt(0).toUpperCase() + status.slice(1);

        return '<tr>' +
            '<td>' + escapeHtml(item.studentName || "Student") + '</td>' +
            '<td>' + escapeHtml(item.registrationNumber || "—") + '</td>' +
            '<td>' + escapeHtml(item.category || "—") + '</td>' +
            '<td class="complaint-subject">' + escapeHtml(item.subject || "—") + '</td>' +
            '<td>' + formatApplicationDate(item.createdAt) + '</td>' +
            '<td><span class="status-badge complaint-status-' + status + '">' + label + '</span></td>' +
            '<td>' +
            '<button type="button" class="complaint-action-button complaint-view-button" data-complaint-action="view" data-complaint-id="' + escapeHtml(item.id) + '">View</button>' +
            '<button type="button" class="complaint-action-button complaint-update-button" data-complaint-action="update" data-complaint-id="' + escapeHtml(item.id) + '"' + (status === "resolved" ? " disabled" : "") + '>Update</button>' +
            '</td></tr>';
    }).join("");
}

async function loadComplaints() {
    const loading = document.getElementById("complaintsLoadingMessage");
    const tableBody = document.getElementById("hostelComplaintsTableBody");

    if (loading) loading.textContent = "Loading hostel complaints...";
    if (tableBody) tableBody.innerHTML = '<tr><td colspan="7">Loading complaints...</td></tr>';

    try {
        const data = await apiRequest("/warden/complaints");
        hostelComplaints = Array.isArray(data.complaints) ? data.complaints : [];
        renderComplaints();
        if (loading) {
            loading.textContent = hostelComplaints.length
                ? "Loaded " + hostelComplaints.length + " complaint(s)."
                : "No hostel complaints have been submitted yet.";
        }
    } catch (error) {
        console.error("Hostel complaints loading error:", error);
        if (loading) loading.textContent = error.message || "Unable to load hostel complaints.";
        if (tableBody) tableBody.innerHTML =
            '<tr><td colspan="7">Unable to load complaints. Please refresh.</td></tr>';
    }
}

document.getElementById("refreshComplaintsButton")?.addEventListener("click", loadComplaints);
document.getElementById("complaintStatusFilter")?.addEventListener("change", renderComplaints);

document.getElementById("hostelComplaintsTableBody")?.addEventListener("click", async event => {
    const button = event.target.closest("[data-complaint-action]");
    if (!button) return;

    const complaint = hostelComplaints.find(item => item.id === button.dataset.complaintId);
    if (!complaint) return;

    if (button.dataset.complaintAction === "view") {
        const history = Array.isArray(complaint.statusHistory)
            ? complaint.statusHistory.map(entry =>
                "• " + entry.status + ": " + (entry.remark || "No remark") +
                " — " + (entry.changedByName || "User")
            ).join("\n")
            : "No status history available.";

        alert(
            "Student: " + (complaint.studentName || "—") +
            "\nRegistration: " + (complaint.registrationNumber || "—") +
            "\nCategory: " + (complaint.category || "—") +
            "\nSubject: " + (complaint.subject || "—") +
            "\n\nDescription:\n" + (complaint.description || "—") +
            "\n\nCurrent Warden Remark: " + (complaint.wardenRemark || "None") +
            "\n\nStatus History:\n" + history
        );
        return;
    }

    if (button.dataset.complaintAction === "update") {
        if (complaint.status === "resolved") return;

        const choice = prompt(
            "Choose complaint status:\n1. Pending\n2. In Progress\n3. Resolved",
            complaint.status === "in_progress" ? "2" : "1"
        );
        if (choice === null) return;

        const statuses = { "1": "pending", "2": "in_progress", "3": "resolved" };
        const status = statuses[choice.trim()];
        if (!status) {
            alert("Please enter 1, 2, or 3.");
            return;
        }

        const remark = prompt("Enter a Warden remark (optional, maximum 500 characters):", "");
        if (remark === null) return;
        if (remark.trim().length > 500) {
            alert("Warden remark cannot exceed 500 characters.");
            return;
        }

        if (!confirm("Save this complaint status update?")) return;

        button.disabled = true;
        try {
            const result = await apiRequest(
                "/warden/complaints/" + encodeURIComponent(complaint.id),
                {
                    method: "PATCH",
                    body: JSON.stringify({ status: status, remark: remark.trim() })
                }
            );
            alert(result.message || "Complaint updated successfully.");
            await loadComplaints();
        } catch (error) {
            alert(error.message || "Unable to update complaint.");
            button.disabled = false;
        }
    }
});


// HOSTEL NOTICE MANAGEMENT

let hostelNotices = [];

function formatHostelNoticeDate(value) {
    const seconds = value?._seconds ?? value?.seconds;
    if (!seconds) return "Date unavailable";

    const date = new Date(seconds * 1000);
    if (Number.isNaN(date.getTime())) return "Date unavailable";

    return date.toLocaleString("en-IN", {
        dateStyle: "medium",
        timeStyle: "short"
    });
}

function renderHostelNotices() {
    const container = document.getElementById("hostelNoticesList");
    const summary = document.getElementById("hostelNoticesSummary");
    if (!container) return;

    const published = hostelNotices.filter(n => n.status === "published").length;
    const drafts = hostelNotices.filter(n => n.status === "draft").length;
    const archived = hostelNotices.filter(n => n.status === "archived").length;

    if (summary) {
        summary.textContent =
            `${hostelNotices.length} total · ${published} published · ${drafts} drafts · ${archived} archived`;
    }

    if (!hostelNotices.length) {
        container.innerHTML = '<p class="room-message">No hostel notices created yet.</p>';
        return;
    }

    container.innerHTML = hostelNotices.map(notice => {
        const status = ["draft", "published", "archived"].includes(notice.status)
            ? notice.status : "unknown";

        let actions = "";
        if (status === "draft") {
            actions = `
                <button type="button" class="room-primary-button"
                    data-notice-action="publish"
                    data-notice-id="${escapeHtml(notice.id)}">Publish</button>
                <button type="button" class="room-secondary-button"
                    data-notice-action="archive"
                    data-notice-id="${escapeHtml(notice.id)}">Archive</button>`;
        } else if (status === "published") {
            actions = `
                <button type="button" class="room-secondary-button"
                    data-notice-action="archive"
                    data-notice-id="${escapeHtml(notice.id)}">Archive</button>`;
        }

        return `
            <article class="content-card">
                <div class="application-toolbar">
                    <div>
                        <p><strong>${escapeHtml(notice.category || "General")}</strong></p>
                        <h3>${escapeHtml(notice.title)}</h3>
                    </div>
                    <span class="status-${status}">${escapeHtml(status.toUpperCase())}</span>
                </div>
                <p>${escapeHtml(notice.message)}</p>
                <p class="room-message">
                    Created by ${escapeHtml(notice.createdByName || "Main Hostel Warden")}
                    · ${escapeHtml(formatHostelNoticeDate(notice.createdAt))}
                </p>
                ${notice.publishedAt
                    ? `<p class="room-message">Published: ${escapeHtml(formatHostelNoticeDate(notice.publishedAt))}</p>`
                    : ""}
                <div>${actions}</div>
            </article>`;
    }).join("");
}

async function loadHostelNotices() {
    const loading = document.getElementById("hostelNoticesLoadingMessage");
    const container = document.getElementById("hostelNoticesList");

    if (loading) loading.textContent = "Loading hostel notices...";

    try {
        const data = await apiRequest("/warden/notices");
        hostelNotices = Array.isArray(data.notices) ? data.notices : [];
        renderHostelNotices();
        if (loading) loading.textContent = `${hostelNotices.length} notice record(s) loaded.`;
    } catch (error) {
        if (loading) loading.textContent = error.message;
        if (container) {
            container.innerHTML =
                `<p class="room-message">${escapeHtml(error.message)}</p>`;
        }
    }
}

const hostelNoticeForm = document.getElementById("hostelNoticeForm");

if (hostelNoticeForm) {
    hostelNoticeForm.addEventListener("submit", async event => {
        event.preventDefault();

        const button = document.getElementById("saveHostelNoticeButton");
        const message = document.getElementById("hostelNoticeFormMessage");
        const title = document.getElementById("hostelNoticeTitle").value.trim();
        const category = document.getElementById("hostelNoticeCategory").value;
        const noticeMessage =
            document.getElementById("hostelNoticeMessage").value.trim();

        if (title.length < 3 || title.length > 150 ||
            noticeMessage.length < 10 || noticeMessage.length > 5000) {
            message.textContent = "Please check the title and message length.";
            return;
        }

        button.disabled = true;
        message.textContent = "Saving notice draft...";

        try {
            const result = await apiRequest("/warden/notices", {
                method: "POST",
                body: JSON.stringify({
                    title,
                    category,
                    message: noticeMessage
                })
            });

            hostelNoticeForm.reset();
            message.textContent = result.message || "Notice draft saved.";
            await loadHostelNotices();
        } catch (error) {
            message.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });
}

document.getElementById("refreshHostelNoticesButton")
    ?.addEventListener("click", loadHostelNotices);

document.getElementById("hostelNoticesList")
    ?.addEventListener("click", async event => {
        const button = event.target.closest("[data-notice-action]");
        if (!button || button.disabled) return;

        const action = button.dataset.noticeAction;
        const noticeId = button.dataset.noticeId;
        if (!["publish", "archive"].includes(action) || !noticeId) return;

        const notice = hostelNotices.find(item => item.id === noticeId);
        if (!notice) return;

        const prompt = action === "publish"
            ? `Publish "${notice.title}" for hostel students?`
            : `Archive "${notice.title}"?`;

        if (!confirm(prompt)) return;

        button.disabled = true;

        try {
            const result = await apiRequest(
                `/warden/notices/${encodeURIComponent(noticeId)}/${action}`,
                { method: "PATCH" }
            );
            alert(result.message || "Notice updated successfully.");
            await loadHostelNotices();
        } catch (error) {
            alert(error.message || "Unable to update notice.");
            button.disabled = false;
        }
    });

// WARDEN AUTHENTICATION

async function verifyHostelWarden() {
    if (!token || sessionStorage.getItem("userRole") !== "Warden") {
        window.location.replace("index.html");
        return;
    }

    try {
        const data = await apiRequest("/warden/me");

        if (!data.success || !data.warden) {
            throw new Error("Main Hostel Warden account could not be verified.");
        }

        const name =
            data.warden.name ||
            sessionStorage.getItem("userName") ||
            "Main Hostel Warden";

        const email =
            data.warden.email ||
            sessionStorage.getItem("userEmail") ||
            "";

        document.getElementById("sidebarWardenName").textContent = name;
        document.getElementById("welcomeWardenName").textContent = name;
        document.getElementById("profileWardenName").textContent = name;
        document.getElementById("profileWardenEmail").textContent = email;

        document.getElementById("dashboardStatus").textContent =
            "Your Main Hostel Warden account is verified. Welcome to CampusOS Hostel Management.";

        await loadRooms();
    } catch (error) {
        alert(error.message);
        clearCampusSession();

        if (auth.currentUser) {
            await signOut(auth).catch(() => {});
        }

        window.location.replace("index.html");
    }
}

const logoutButton = document.getElementById("wardenLogoutButton");

if (logoutButton) {
    logoutButton.addEventListener("click", async () => {
        logoutButton.disabled = true;

        try {
            await signOut(auth);
        } catch (error) {
            console.error("Firebase logout error:", error);
        }

        clearCampusSession();
        window.location.replace("index.html");
    });
}

showSection("overview-section");
verifyHostelWarden();
