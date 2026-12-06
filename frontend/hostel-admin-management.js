const API_URL = `${window.location.origin}/api/hostel`;

const token = sessionStorage.getItem("token");

const form = document.getElementById("hostelWardenCreateForm");
const nameInput = document.getElementById("hostelWardenName");
const emailInput = document.getElementById("hostelWardenEmail");
const createButton = document.getElementById("hostelWardenCreateButton");
const message = document.getElementById("hostelWardenMessage");
const refreshButton = document.getElementById("hostelWardenRefresh");
const details = document.getElementById("hostelWardenDetails");
const revokeButton = document.getElementById("hostelWardenRevokeButton");

function showMessage(text, success = false) {
    message.textContent = text;
    message.style.color = success ? "#087443" : "#dc2626";
}

async function apiRequest(path, options = {}) {
    if (!token) {
        throw new Error("Administrator session missing. Please log in again.");
    }

    const response = await fetch(`${API_URL}${path}`, {
        ...options,
        headers: {
            ...(options.headers || {}),
            Authorization: `Bearer ${token}`
        }
    });

    const data = await response.json();

    if (!response.ok || !data.success) {
        throw new Error(data.message || "Request failed.");
    }

    return data;
}

function addDetail(container, label, value) {
    const paragraph = document.createElement("p");
    const strong = document.createElement("strong");

    strong.textContent = `${label}: `;
    paragraph.append(strong, document.createTextNode(value || "—"));
    container.appendChild(paragraph);
}

async function loadWarden() {
    refreshButton.disabled = true;
    details.textContent = "Loading Main Hostel Warden account...";
    revokeButton.hidden = true;

    try {
        const data = await apiRequest("/admin/warden");

        details.replaceChildren();

        if (!data.warden) {
            details.textContent = "No Main Hostel Warden account has been created.";
            return;
        }

        const warden = data.warden;

        addDetail(details, "Name", warden.name);
        addDetail(details, "Email", warden.email);
        addDetail(details, "Account Status", warden.accountStatus);
        addDetail(details, "Password Setup", warden.credentialStatus);

        revokeButton.hidden = warden.accountStatus !== "active";
    } catch (error) {
        details.textContent = error.message || "Unable to load Warden account.";
    } finally {
        refreshButton.disabled = false;
    }
}

form?.addEventListener("submit", async event => {
    event.preventDefault();

    const name = nameInput.value.trim();
    const email = emailInput.value.trim();

    if (!name || !email) {
        showMessage("Enter the Warden's name and email address.");
        return;
    }

    createButton.disabled = true;
    showMessage("Creating Main Hostel Warden account...");

    try {
        const data = await apiRequest("/admin/warden", {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ name, email })
        });

        form.reset();
        showMessage(
            data.message || "Main Hostel Warden account created successfully.",
            true
        );

        await loadWarden();
    } catch (error) {
        showMessage(error.message || "Unable to create Warden account.");
    } finally {
        createButton.disabled = false;
    }
});

refreshButton?.addEventListener("click", loadWarden);

revokeButton?.addEventListener("click", async () => {
    const confirmed = window.confirm(
        "Revoke Main Hostel Warden access? The Warden will lose access to Hostel Management."
    );

    if (!confirmed) return;

    revokeButton.disabled = true;

    try {
        const data = await apiRequest("/admin/warden", {
            method: "DELETE"
        });

        showMessage(
            data.message || "Main Hostel Warden access revoked.",
            true
        );

        await loadWarden();
    } catch (error) {
        showMessage(error.message || "Unable to revoke Warden access.");
    } finally {
        revokeButton.disabled = false;
    }
});


// HOSTEL GPS LOCATION REGISTRATION
const captureHostelGpsButton = document.getElementById("captureHostelGps");
const saveHostelGpsButton = document.getElementById("saveHostelGps");
const refreshHostelGpsButton = document.getElementById("refreshHostelGps");
const hostelGpsStatus = document.getElementById("hostelGpsStatus");
const hostelGpsCoordinates = document.getElementById("hostelGpsCoordinates");
const hostelGpsAccuracy = document.getElementById("hostelGpsAccuracy");
const hostelGpsRadius = document.getElementById("hostelGpsRadius");
const hostelGpsDetails = document.getElementById("hostelGpsDetails");
const hostelGpsMessage = document.getElementById("hostelGpsMessage");

let capturedHostelGps = null;

function showHostelGpsMessage(text, success = false) {
    hostelGpsMessage.textContent = text;
    hostelGpsMessage.style.color = success ? "#087443" : "#dc2626";
}

captureHostelGpsButton?.addEventListener("click", () => {
    if (!navigator.geolocation) {
        hostelGpsStatus.textContent = "GPS is not supported by this browser.";
        return;
    }

    captureHostelGpsButton.disabled = true;
    saveHostelGpsButton.disabled = true;
    capturedHostelGps = null;
    hostelGpsStatus.textContent = "Capturing fresh GPS location. Please wait...";
    showHostelGpsMessage("");

    navigator.geolocation.getCurrentPosition(
        position => {
            const { latitude, longitude, accuracy } = position.coords;

            if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 30) {
                hostelGpsStatus.textContent =
                    "GPS accuracy is not sufficient. Required: 30 metres or better.";
                hostelGpsAccuracy.textContent =
                    `Accuracy: ${Math.round(accuracy)} metres`;
                captureHostelGpsButton.disabled = false;
                return;
            }

            capturedHostelGps = {
                latitude,
                longitude,
                accuracy,
                gpsTimestamp: Date.now()
            };

            hostelGpsCoordinates.textContent =
                `Coordinates: ${latitude.toFixed(7)}, ${longitude.toFixed(7)}`;
            hostelGpsAccuracy.textContent =
                `Accuracy: ${Math.round(accuracy)} metres`;
            hostelGpsStatus.textContent =
                "Fresh GPS location captured successfully.";
            saveHostelGpsButton.disabled = false;
            captureHostelGpsButton.disabled = false;
        },
        error => {
            const messages = {
                1: "Location permission denied. Allow location access and try again.",
                2: "GPS location unavailable. Check your device location settings.",
                3: "GPS request timed out. Please try again."
            };

            hostelGpsStatus.textContent =
                messages[error.code] || "Unable to capture GPS location.";
            captureHostelGpsButton.disabled = false;
        },
        {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 0
        }
    );
});

saveHostelGpsButton?.addEventListener("click", async () => {
    if (!capturedHostelGps) {
        showHostelGpsMessage("Capture the hostel GPS location first.");
        return;
    }

    const radiusMetres = Number(hostelGpsRadius.value);

    if (!Number.isFinite(radiusMetres) || radiusMetres < 10 || radiusMetres > 200) {
        showHostelGpsMessage("Enter a radius between 10 and 200 metres.");
        return;
    }

    saveHostelGpsButton.disabled = true;
    showHostelGpsMessage("Saving hostel GPS location...");

    try {
        const data = await apiRequest("/admin/location", {
            method: "PUT",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                ...capturedHostelGps,
                radiusMetres
            })
        });

        capturedHostelGps = null;
        saveHostelGpsButton.disabled = true;
        showHostelGpsMessage(
            data.message || "Hostel GPS location saved successfully.",
            true
        );

        await loadHostelGpsLocation();
    } catch (error) {
        showHostelGpsMessage(error.message || "Unable to save hostel GPS location.");
        saveHostelGpsButton.disabled = false;
    }
});

async function loadHostelGpsLocation() {
    refreshHostelGpsButton.disabled = true;
    hostelGpsDetails.textContent = "Loading registered hostel GPS location...";

    try {
        const data = await apiRequest("/admin/location");
        hostelGpsDetails.replaceChildren();

        if (!data.location || data.location.active !== true) {
            hostelGpsDetails.textContent = "No active hostel GPS location is registered.";
            return;
        }

        const location = data.location;

        addDetail(
            hostelGpsDetails,
            "Registered coordinates",
            `${Number(location.latitude).toFixed(7)}, ${Number(location.longitude).toFixed(7)}`
        );
        addDetail(hostelGpsDetails, "GPS accuracy", `${location.accuracy} metres`);
        addDetail(hostelGpsDetails, "Return check-in radius", `${location.radiusMetres} metres`);

        hostelGpsRadius.value = location.radiusMetres || 50;
        hostelGpsStatus.textContent = "Registered hostel GPS location loaded.";
    } catch (error) {
        hostelGpsDetails.textContent =
            error.message || "Unable to load registered hostel GPS location.";
    } finally {
        refreshHostelGpsButton.disabled = false;
    }
}

refreshHostelGpsButton?.addEventListener("click", loadHostelGpsLocation);

console.log("CampusOS Main Hostel Warden management ready.");
