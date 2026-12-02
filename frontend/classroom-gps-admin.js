import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API_URL = window.location.origin;

const form = document.getElementById("classroomGpsForm");
const captureBtn = document.getElementById("captureClassroomGps");
const saveBtn = document.getElementById("saveClassroomGps");
const statusText = document.getElementById("classroomGpsStatus");
const coordinatesText = document.getElementById("classroomGpsCoordinates");
const accuracyText = document.getElementById("classroomGpsAccuracy");
const message = document.getElementById("classroomGpsMessage");
const list = document.getElementById("registeredClassroomsGps");
const refreshBtn = document.getElementById("refreshClassroomsGps");

const classroomSearch = document.getElementById("classroomGpsSearch");
const classroomTypeFilter = document.getElementById("classroomGpsTypeFilter");
const classroomBuildingFilter = document.getElementById("classroomGpsBuildingFilter");
const classroomFloorFilter = document.getElementById("classroomGpsFloorFilter");
const classroomStatusFilter = document.getElementById("classroomGpsStatusFilter");

let allClassrooms = [];


let currentAdmin = null;
let capturedGps = null;

function showMessage(text, success = false) {
    message.textContent = text;
    message.className = success ? "gps-message-success" : "gps-message-error";
}

function escapeText(value) {
    return String(value ?? "");
}

let campusAdminMap = null;
let campusAdminMarkers = null;

function initializeCampusAdminMap() {
  const container = document.getElementById("campusAdminMap");
  const mapStatus = document.getElementById("campusAdminMapStatus");

  if (!container || !window.L) {
    if (mapStatus) mapStatus.textContent = "Map library is unavailable.";
    return;
  }

  if (!campusAdminMap) {
    container.textContent = "";
    campusAdminMap = L.map(container).setView([12.88184, 77.44449], 17);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 20,
      attribution: "&copy; OpenStreetMap contributors"
    }).addTo(campusAdminMap);

    campusAdminMarkers = L.layerGroup().addTo(campusAdminMap);

    if ("ResizeObserver" in window) {
      const observer = new ResizeObserver(() => {
        if (container.getClientRects().length) {
          campusAdminMap.invalidateSize();
        }
      });
      observer.observe(container);
    }
  }

  requestAnimationFrame(() => campusAdminMap.invalidateSize());
}

async function apiRequest(endpoint, options = {}) {
    if (!currentAdmin) {
        throw new Error("Administrator login is required.");
    }

    const token = await currentAdmin.getIdToken();

    const response = await fetch(API_URL + endpoint, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
            ...(options.headers || {})
        }
    });

    const result = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(result.message || "Request failed.");
    }

    return result;
}

function captureGps() {
    if (!navigator.geolocation) {
        statusText.textContent = "GPS is not supported by this browser.";
        return;
    }

    capturedGps = null;
    saveBtn.disabled = true;
    captureBtn.disabled = true;

    statusText.textContent = "Requesting GPS permission and capturing location...";
    coordinatesText.textContent = "Coordinates: Waiting...";
    accuracyText.textContent = "Accuracy: Waiting...";

    navigator.geolocation.getCurrentPosition(
        position => {
            const latitude = position.coords.latitude;
            const longitude = position.coords.longitude;
            const accuracy = position.coords.accuracy;

            capturedGps = {
                latitude,
                longitude,
                accuracy,
                gpsTimestamp: Date.now()
            };

            coordinatesText.textContent =
                `Coordinates: ${latitude.toFixed(7)}, ${longitude.toFixed(7)}`;

            accuracyText.textContent =
                `Accuracy: ${Math.round(accuracy)} metres`;

            if (accuracy > 30) {
                statusText.textContent =
                    "GPS accuracy is insufficient. Move to a better location and retry.";
                capturedGps = null;
                saveBtn.disabled = true;
            } else {
                statusText.textContent =
                    "GPS captured. Confirm that you are standing inside the correct classroom.";
                saveBtn.disabled = false;
            }

            captureBtn.disabled = false;
        },
        error => {
            capturedGps = null;
            saveBtn.disabled = true;
            captureBtn.disabled = false;

            const errors = {
                1: "Location permission denied. Allow location access and retry.",
                2: "GPS position unavailable. Move near a window or retry outdoors.",
                3: "GPS request timed out. Please retry."
            };

            statusText.textContent =
                errors[error.code] || "Unable to capture GPS location.";
        },
        {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 0
        }
    );
}

function renderCampusAdminMarkers(classrooms) {
  initializeCampusAdminMap();
  if (!campusAdminMap || !campusAdminMarkers) return;

  campusAdminMarkers.clearLayers();
  const bounds = [];

  classrooms.forEach(classroom => {
    const lat = Number(classroom.latitude);
    const lng = Number(classroom.longitude);

    if (!Number.isFinite(lat) || !Number.isFinite(lng) ||
        lat < -90 || lat > 90 || lng < -180 || lng > 180) return;

    const active = classroom.active === true;
    const venue = L.circleMarker([lat, lng], {
      radius: 9,
      color: active ? "#047857" : "#64748B",
      fillColor: active ? "#10B981" : "#94A3B8",
      fillOpacity: 0.9,
      weight: 2
    }).addTo(campusAdminMarkers);

    const popup = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = classroom.classroomName || "Unnamed venue";
    const details = document.createElement("p");
    details.textContent =
      `${classroom.venueType || "Classroom"} · ${classroom.building || ""} · ${classroom.floor || ""}`;
    const status = document.createElement("p");
    status.textContent = active ? "Active" : "Inactive";
    popup.append(title, details, status);
    venue.bindPopup(popup);

    bounds.push([lat, lng]);
  });

  const status = document.getElementById("campusAdminMapStatus");
  if (status) {
    status.textContent = bounds.length
      ? `${bounds.length} registered venue location(s) displayed.`
      : "No registered venues with valid GPS coordinates yet.";
  }

  if (bounds.length) {
    campusAdminMap.fitBounds(bounds, { padding: [35, 35], maxZoom: 18 });
  }
}


async function editClassroom(classroom) {
    const classroomName = prompt("Classroom or venue name:", classroom.classroomName || "");
    if (classroomName === null) return;

    const building = prompt("Building:", classroom.building || "");
    if (building === null) return;

    const floor = prompt("Floor:", classroom.floor || "");
    if (floor === null) return;

    const venueType = prompt(
        "Venue type: Classroom, Laboratory or Auditorium",
        classroom.venueType || "Classroom"
    );
    if (venueType === null) return;

    try {
        await apiRequest(
            `/api/admin/classrooms/${encodeURIComponent(classroom.id)}`,
            {
                method: "PATCH",
                body: JSON.stringify({
                    classroomName,
                    building,
                    floor,
                    venueType
                })
            }
        );
        alert("Classroom details updated successfully.");
        await loadClassrooms();
    } catch (error) {
        alert(error.message);
    }
}

async function toggleClassroomStatus(classroom) {
    const nextStatus = classroom.active !== true;

    try {
        await apiRequest(
            `/api/admin/classrooms/${encodeURIComponent(classroom.id)}`,
            {
                method: "PATCH",
                body: JSON.stringify({ active: nextStatus })
            }
        );
        alert(nextStatus ? "Classroom activated." : "Classroom deactivated.");
        await loadClassrooms();
    } catch (error) {
        alert(error.message);
    }
}

async function deleteClassroom(classroom) {
    const confirmed = confirm(
        `Delete "${classroom.classroomName}" from the campus location directory? This cannot be undone.`
    );

    if (!confirmed) return;

    try {
        await apiRequest(
            `/api/admin/classrooms/${encodeURIComponent(classroom.id)}`,
            { method: "DELETE" }
        );
        alert("Classroom deleted successfully.");
        await loadClassrooms();
    } catch (error) {
        alert(error.message);
    }
}

function applyClassroomFilters() {
    const search = (classroomSearch?.value || "").trim().toLowerCase();
    const type = classroomTypeFilter?.value || "";
    const building = (classroomBuildingFilter?.value || "").trim().toLowerCase();
    const floor = (classroomFloorFilter?.value || "").trim().toLowerCase();
    const status = classroomStatusFilter?.value || "";

    const filtered = allClassrooms.filter(classroom => {
        const name = String(classroom.classroomName || "").toLowerCase();
        const buildingName = String(classroom.building || "").toLowerCase();
        const floorName = String(classroom.floor || "").toLowerCase();
        const venueType = classroom.venueType || "Classroom";
        const isActive = classroom.active === true;

        return (!search || name.includes(search) || buildingName.includes(search))
            && (!type || venueType === type)
            && (!building || buildingName.includes(building))
            && (!floor || floorName.includes(floor))
            && (!status || (status === "active" ? isActive : !isActive));
    });

    renderCampusAdminMarkers(filtered);
    list.replaceChildren();

    if (filtered.length === 0) {
        list.textContent = allClassrooms.length
            ? "No classrooms match these filters."
            : "No classrooms have been registered yet.";
        return;
    }

    filtered.forEach(classroom => {
        const card = document.createElement("div");
        card.className = "registered-gps-card";

        const heading = document.createElement("h4");
        heading.textContent = escapeText(classroom.classroomName);

        const venueTypeText = document.createElement("p");
        venueTypeText.textContent =
            `Venue Type: ${escapeText(classroom.venueType || "Classroom (legacy registration)")}`;

        const details = document.createElement("p");
        details.textContent =
            `${escapeText(classroom.building)} · ${escapeText(classroom.floor)}`;

        const radius = document.createElement("p");
        radius.textContent =
            `Verification radius: ${Number(classroom.radiusMetres)} metres`;

        const accuracy = document.createElement("p");
        accuracy.textContent =
            `Registration GPS accuracy: ${Number(classroom.gpsAccuracyMetres)} metres`;

        const active = document.createElement("p");
        active.textContent = classroom.active === true
            ? "Status: Active"
            : "Status: Inactive";

        const actions = document.createElement("div");
        actions.className = "classroom-management-actions";

        const editButton = document.createElement("button");
        editButton.type = "button";
        editButton.textContent = "✏️ Edit";
        editButton.addEventListener("click", () => editClassroom(classroom));

        const statusButton = document.createElement("button");
        statusButton.type = "button";
        statusButton.textContent = classroom.active === true
            ? "Deactivate"
            : "Activate";
        statusButton.addEventListener("click", () => toggleClassroomStatus(classroom));

        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.textContent = "🗑️ Delete";
        deleteButton.addEventListener("click", () => deleteClassroom(classroom));

        actions.append(editButton, statusButton, deleteButton);
        card.append(heading, venueTypeText, details, radius, accuracy, active, actions);
        list.appendChild(card);
    });
}

async function loadClassrooms() {
    list.textContent = "Loading registered classrooms...";

    try {
        const result = await apiRequest("/api/admin/classrooms");
        allClassrooms = Array.isArray(result.classrooms) ? result.classrooms : [];
        applyClassroomFilters();
    } catch (error) {
        allClassrooms = [];
        list.textContent = error.message;
        renderCampusAdminMarkers([]);
    }
}


[
    classroomSearch,
    classroomTypeFilter,
    classroomBuildingFilter,
    classroomFloorFilter,
    classroomStatusFilter
].forEach(control => {
    if (!control) return;
    control.addEventListener("input", applyClassroomFilters);
    control.addEventListener("change", applyClassroomFilters);
});

captureBtn.addEventListener("click", captureGps);

form.addEventListener("submit", async event => {
    event.preventDefault();

    if (!capturedGps) {
        showMessage("Capture a valid classroom GPS location first.");
        return;
    }

    saveBtn.disabled = true;
    showMessage("Saving classroom GPS location...");

    const payload = {
        venueType: document.getElementById("gpsVenueType").value,
        building: document.getElementById("gpsBuilding").value.trim(),
        floor: document.getElementById("gpsFloor").value.trim(),
        classroomName: document.getElementById("gpsClassroom").value.trim(),
        ...capturedGps
    };

    try {
        const result = await apiRequest("/api/admin/classrooms", {
            method: "POST",
            body: JSON.stringify(payload)
        });

        showMessage(result.message, true);

        form.reset();
        capturedGps = null;
        statusText.textContent = "GPS has not been captured yet.";
        coordinatesText.textContent = "Coordinates: Not available";
        accuracyText.textContent = "Accuracy: Not available";

        await loadClassrooms();

    } catch (error) {
        showMessage(error.message);
    } finally {
        saveBtn.disabled = !capturedGps;
    }
});

refreshBtn.addEventListener("click", loadClassrooms);

onAuthStateChanged(auth, async user => {
    currentAdmin = null;
    saveBtn.disabled = true;

    if (!user) {
        list.textContent = "Please sign in as an administrator.";
        return;
    }

    try {
        const tokenResult = await user.getIdTokenResult(true);

        if (tokenResult.claims.admin !== true) {
            list.textContent = "Administrator access only.";
            return;
        }

        currentAdmin = user;
        await loadClassrooms();

    } catch (error) {
        list.textContent = "Unable to verify administrator access.";
        console.error("Classroom GPS Admin:", error);
    }
});

console.log("CampusOS Classroom GPS Admin module loaded.");
