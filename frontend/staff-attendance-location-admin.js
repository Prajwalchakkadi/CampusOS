import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API_URL = window.location.origin;

const captureBtn = document.getElementById("captureStaffOfficeGps");
const saveBtn = document.getElementById("saveStaffOfficeGps");
const refreshBtn = document.getElementById("refreshStaffOfficeGps");

const statusText = document.getElementById("staffOfficeGpsStatus");
const coordinatesText = document.getElementById("staffOfficeGpsCoordinates");
const accuracyText = document.getElementById("staffOfficeGpsAccuracy");
const message = document.getElementById("staffOfficeGpsMessage");
const details = document.getElementById("staffOfficeGpsDetails");

let currentAdmin = null;
let capturedGps = null;

function showMessage(text, success = false) {
    message.textContent = text;
    message.className = success
        ? "gps-message-success"
        : "gps-message-error";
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
        showMessage("GPS is not supported by this browser.");
        return;
    }

    capturedGps = null;
    saveBtn.disabled = true;
    statusText.textContent = "Capturing College Office GPS...";

    navigator.geolocation.getCurrentPosition(
        position => {
            const gps = position.coords;

            capturedGps = {
                latitude: gps.latitude,
                longitude: gps.longitude,
                accuracy: gps.accuracy,
                gpsTimestamp: position.timestamp
            };

            coordinatesText.textContent =
                `Coordinates: ${gps.latitude.toFixed(7)}, ${gps.longitude.toFixed(7)}`;

            accuracyText.textContent =
                `Accuracy: ${Math.round(gps.accuracy)} metres`;

            statusText.textContent = "GPS captured successfully.";

            if (
                !Number.isFinite(gps.accuracy) ||
                gps.accuracy <= 0 ||
                gps.accuracy > 30
            ) {
                statusText.textContent =
                    "GPS captured, but accuracy is insufficient.";
                showMessage("GPS accuracy must be 30 metres or better. Try again.");
                return;
            }

            saveBtn.disabled = false;
            showMessage("GPS ready. Confirm you are physically at the College Office.", true);
        },
        error => {
            capturedGps = null;
            saveBtn.disabled = true;

            const messages = {
                1: "Location permission denied. Allow location access and retry.",
                2: "GPS position unavailable. Move to an area with better GPS reception.",
                3: "GPS request timed out. Please retry."
            };

            statusText.textContent = "GPS capture failed.";
            showMessage(messages[error.code] || "Unable to capture GPS location.");
        },
        {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 0
        }
    );
}

async function loadOfficeLocation() {
    try {
        details.textContent = "Loading registered College Office location...";

        const result = await apiRequest(
            "/api/admin/staff-attendance-location"
        );

        if (!result.location) {
            details.textContent =
                "No College Office GPS location has been registered yet.";
            return;
        }

        const location = result.location;

        details.textContent =
            `Registered location: ${location.name || "College Office"} | ` +
            `Coordinates: ${Number(location.latitude).toFixed(7)}, ` +
            `${Number(location.longitude).toFixed(7)} | ` +
            `Radius: ${location.radiusMetres || 50} metres | ` +
            `Status: ${location.active ? "Active" : "Inactive"}`;

    } catch (error) {
        details.textContent = error.message;
    }
}

captureBtn.addEventListener("click", captureGps);

saveBtn.addEventListener("click", async () => {
    if (!capturedGps) {
        showMessage("Capture GPS before saving.");
        return;
    }

    saveBtn.disabled = true;

    try {
        const result = await apiRequest(
            "/api/admin/staff-attendance-location",
            {
                method: "POST",
                body: JSON.stringify(capturedGps)
            }
        );

        showMessage(result.message || "College Office location saved.", true);
        statusText.textContent = "College Office GPS registered.";
        capturedGps = null;

        await loadOfficeLocation();

    } catch (error) {
        showMessage(error.message);
        saveBtn.disabled = false;
    }
});

refreshBtn.addEventListener("click", loadOfficeLocation);

onAuthStateChanged(auth, async user => {
    currentAdmin = null;
    saveBtn.disabled = true;

    if (!user) {
        details.textContent = "Please sign in as an administrator.";
        return;
    }

    try {
        const tokenResult = await user.getIdTokenResult(true);

        if (tokenResult.claims.admin !== true) {
            details.textContent = "Administrator access only.";
            return;
        }

        currentAdmin = user;
        await loadOfficeLocation();

    } catch (error) {
        details.textContent = "Unable to verify administrator access.";
        console.error("Staff Attendance Location Admin:", error);
    }
});

console.log("CampusOS College Office GPS Admin module loaded.");
