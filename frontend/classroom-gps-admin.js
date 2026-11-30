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

let currentAdmin = null;
let capturedGps = null;

function showMessage(text, success = false) {
    message.textContent = text;
    message.className = success ? "gps-message-success" : "gps-message-error";
}

function escapeText(value) {
    return String(value ?? "");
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

async function loadClassrooms() {
    list.textContent = "Loading registered classrooms...";

    try {
        const result = await apiRequest("/api/admin/classrooms");

        list.replaceChildren();

        if (!result.classrooms || result.classrooms.length === 0) {
            list.textContent = "No classrooms have been registered yet.";
            return;
        }

        result.classrooms.forEach(classroom => {
            const card = document.createElement("div");
            card.className = "registered-gps-card";

            const heading = document.createElement("h4");
            heading.textContent = escapeText(classroom.classroomName);

            const venueType = document.createElement("p");
            venueType.textContent =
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

            card.append(heading, details, radius, accuracy, active);
            list.appendChild(card);
        });

    } catch (error) {
        list.textContent = error.message;
    }
}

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
