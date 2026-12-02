import { auth } from "./firebase.js";
import {
    createCampusBusIcon,
    animateCampusBusMarker
} from "./bus-live-marker.js";
import { getRoadRoute } from "./bus-road-routing.js";
import { signOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API = "/api/bus";
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");

let assignedBus = null;
let assignedRoute = null;
let activeTrip = null;
let watchId = null;
let lastLocationSentAt = 0;
let locationRequestBusy = false;

// CAMPUSOS DRIVER MAP
let driverMap = null;
let driverRouteLine = null;
let driverRouteRenderRequestId = 0;
let driverBusMarker = null;
let driverRouteMarkers = [];

function updateDriverMapStatus(message) {
    setText("driverMapStatus", message);
}

function updateBusMapMarker(location) {
    if (!driverMap || !window.L || !location) return;

    const latitude = Number(location.latitude);
    const longitude = Number(location.longitude);

    if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 ||
        longitude < -180 || longitude > 180
    ) return;

    const position = [latitude, longitude];

    if (driverBusMarker) {
        animateCampusBusMarker(
            driverBusMarker,
            position,
            "driver-live-bus",
            1800
        );
    } else {
        driverBusMarker = L.marker(position, {
            icon: createCampusBusIcon(L),
            zIndexOffset: 1000
        }).addTo(driverMap);

        driverBusMarker.bindPopup("🚌 Your bus — latest GPS location");
    }

    updateDriverMapStatus(
        "Bus location updated. GPS accuracy: " +
        (Number.isFinite(Number(location.accuracy))
            ? Math.round(Number(location.accuracy)) + " metres."
            : "Unavailable.")
    );
}

function renderDriverMap() {
    const mapElement = document.getElementById("driverRouteMap");
    if (!mapElement) return;

    if (!window.L) {
        updateDriverMapStatus("Map library unavailable. Check your internet connection.");
        return;
    }

    const points = Array.isArray(assignedRoute?.routePoints)
        ? assignedRoute.routePoints.filter(point => {
            const lat = Number(point.latitude);
            const lng = Number(point.longitude);

            return Number.isFinite(lat) &&
                Number.isFinite(lng) &&
                lat >= -90 && lat <= 90 &&
                lng >= -180 && lng <= 180;
        })
        : [];

    if (points.length < 2) {
        updateDriverMapStatus(
            "Your assigned route needs at least two GPS points to display."
        );
        return;
    }

    if (!driverMap) {
        driverMap = L.map("driverRouteMap");

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            maxZoom: 19,
            attribution: "&copy; OpenStreetMap contributors"
        }).addTo(driverMap);
    }

    if (driverRouteLine) {
        driverRouteLine.remove();
        driverRouteLine._campusOutline?.remove();
    }

    driverRouteMarkers.forEach(marker => marker.remove());
    driverRouteMarkers = [];

    const renderRequestId = ++driverRouteRenderRequestId;

    const coordinates = points.map(point => [
        Number(point.latitude),
        Number(point.longitude)
    ]);

    // Draw a temporary route while the road geometry is loading.
    const temporaryOutline = L.polyline(coordinates, {
        color: "#ffffff",
        weight: 12,
        opacity: 0.95,
        lineCap: "round",
        lineJoin: "round"
    }).addTo(driverMap);

    driverRouteLine = L.polyline(coordinates, {
        color: "#047857",
        weight: 7,
        opacity: 0.75,
        dashArray: "8 7",
        lineCap: "round",
        lineJoin: "round"
    }).addTo(driverMap);

    driverRouteLine._campusOutline = temporaryOutline;

    getRoadRoute(points.map(point => ({
        latitude: Number(point.latitude),
        longitude: Number(point.longitude)
    }))).then(roadRoute => {
        if (renderRequestId !== driverRouteRenderRequestId ||
            !driverMap) return;

        driverRouteLine?.remove();
        driverRouteLine?._campusOutline?.remove();

        const roadOutline = L.polyline(roadRoute.coordinates, {
            color: "#ffffff",
            weight: 12,
            opacity: 0.95,
            lineCap: "round",
            lineJoin: "round"
        }).addTo(driverMap);

        driverRouteLine = L.polyline(roadRoute.coordinates, {
            color: "#047857",
            weight: 7,
            opacity: 1,
            lineCap: "round",
            lineJoin: "round"
        }).addTo(driverMap);

        driverRouteLine._campusOutline = roadOutline;
        driverMap.fitBounds(driverRouteLine.getBounds(), {
            padding: [45, 45],
            maxZoom: 16
        });

        updateDriverMapStatus(
            "Road route loaded: " +
            (roadRoute.distance / 1000).toFixed(2) +
            " km · approximately " +
            Math.round(roadRoute.duration / 60) +
            " minutes."
        );
    }).catch(error => {
        if (renderRequestId !== driverRouteRenderRequestId) return;
        console.warn("Driver road routing failed:", error);
        updateDriverMapStatus(
            "Road routing unavailable. Showing the temporary route."
        );
    });

    points.forEach((point, index) => {
        const type = String(point.type || "stop").toLowerCase();
        const colors = {
            start: "#059669",
            stop: "#f59e0b",
            destination: "#dc2626"
        };
        const labels = {
            start: "Starting point",
            stop: "Intermediate stop",
            destination: "Destination"
        };
        const color = colors[type] || colors.stop;
        const symbol = type === "start"
            ? "S"
            : type === "destination"
                ? "D"
                : String(index + 1);

        const icon = L.divIcon({
            className: "campus-driver-route-pin",
            html: `<div style="width:34px;height:34px;border:3px solid #fff;border-radius:50% 50% 50% 8px;transform:rotate(-45deg);background:${color};box-shadow:0 3px 10px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;"><span style="transform:rotate(45deg);color:#fff;font-size:12px;font-weight:800;">${symbol}</span></div>`,
            iconSize: [34, 42],
            iconAnchor: [17, 42]
        });

        const marker = L.marker(coordinates[index], { icon })
            .addTo(driverMap);

        marker.bindPopup(
            `<strong>${index + 1}. ${String(point.name || "Route point")}</strong><br>${labels[type] || labels.stop}`
        );

        driverRouteMarkers.push(marker);
    });


    if (activeTrip?.latestLocation) {
        updateBusMapMarker(activeTrip.latestLocation);
    } else {
        updateDriverMapStatus(
            "Showing " + (assignedRoute.routeName || "your assigned route") +
            ". Bus GPS location will appear during an active trip."
        );
    }

    setTimeout(() => {
        if (driverMap) driverMap.invalidateSize();
    }, 200);
}

const sections = {
    overview: "Driver Overview",
    bus: "My Assigned Bus",
    route: "My Route",
    trip: "Trip Control",
    history: "Trip History",
    profile: "My Profile"
};

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
}

async function apiRequest(path, method = "GET", body = null) {
    const options = {
        method,
        headers: { Authorization: `Bearer ${token}` }
    };

    if (body !== null) {
        options.headers["Content-Type"] = "application/json";
        options.body = JSON.stringify(body);
    }

    const response = await fetch(`${API}${path}`, options);
    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success !== true) {
        throw new Error(data.message || "CampusOS request failed.");
    }

    return data;
}

function showSection(sectionName) {
    if (!sections[sectionName]) return;

    document.querySelectorAll(".driver-section").forEach(section => {
        section.classList.toggle(
            "active",
            section.id === `${sectionName}-section`
        );
    });

    document.querySelectorAll(".driver-nav").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.section === sectionName
        );
    });

    setText("driverPageTitle", sections[sectionName]);

    if (sectionName === "route" && driverMap) {
        setTimeout(() => driverMap.invalidateSize(), 200);
    }
}

document.querySelectorAll(".driver-nav").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.section);
    });
});

document.querySelectorAll("[data-open-section]").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.openSection);
    });
});

function updateTripUI() {
    const startButton = document.getElementById("startTripButton");
    const endButton = document.getElementById("endTripButton");

    if (!startButton || !endButton) return;

    if (activeTrip) {
        setText(
            "tripIndicator",
            watchId !== null
                ? "● GPS sharing active"
                : "● Trip active — GPS sharing paused"
        );

        setText("overviewTripStatus", "Trip active");

        startButton.textContent =
            watchId !== null ? "GPS Sharing Active" : "Resume GPS Sharing";

        startButton.disabled = watchId !== null;
        endButton.disabled = false;
    } else {
        setText("tripIndicator", "● Trip not started");
        setText("overviewTripStatus", "Not started");

        startButton.textContent = "▶ Start Trip";
        startButton.disabled = !assignedBus || !assignedRoute;
        endButton.disabled = true;
    }
}

async function sendLocation(position) {
    if (!activeTrip || locationRequestBusy) return;

    const now = Date.now();

    if (now - lastLocationSentAt < 8000) return;

    const coords = position.coords;

    if (
        !Number.isFinite(coords.latitude) ||
        !Number.isFinite(coords.longitude) ||
        !Number.isFinite(coords.accuracy) ||
        coords.accuracy > 100
    ) {
        setText(
            "tripMessage",
            "GPS accuracy is low. Waiting for a better location signal."
        );
        return;
    }

    locationRequestBusy = true;

    try {
        await apiRequest(
            `/trips/${encodeURIComponent(activeTrip.tripId)}/location`,
            "POST",
            {
                latitude: coords.latitude,
                longitude: coords.longitude,
                accuracy: coords.accuracy
            }
        );

        lastLocationSentAt = now;

        updateBusMapMarker({
            latitude: coords.latitude,
            longitude: coords.longitude,
            accuracy: coords.accuracy
        });

        setText("tripMessage", "Your live GPS location is being shared.");
    } catch (error) {
        console.error("GPS update error:", error);
        setText("tripMessage", error.message);
    } finally {
        locationRequestBusy = false;
    }
}

function stopGpsSharing() {
    if (watchId !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchId);
    }

    watchId = null;
    locationRequestBusy = false;
    updateTripUI();
}

function startGpsSharing() {
    if (!activeTrip) {
        setText("tripMessage", "Start a trip before sharing GPS.");
        return;
    }

    if (!navigator.geolocation) {
        setText("tripMessage", "Location services are not supported by this browser.");
        return;
    }

    if (watchId !== null) return;

    lastLocationSentAt = 0;
    setText("tripMessage", "Requesting location permission. Please allow GPS access.");

    watchId = navigator.geolocation.watchPosition(
        position => {
            sendLocation(position);
        },
        error => {
            console.error("GPS permission/location error:", error);

            if (watchId !== null) {
                navigator.geolocation.clearWatch(watchId);
            }

            watchId = null;
            updateTripUI();

            const messages = {
                1: "Location permission denied. Allow location access in browser settings and try again.",
                2: "GPS location unavailable. Check your device location settings.",
                3: "GPS request timed out. Please try again."
            };

            setText(
                "tripMessage",
                messages[error.code] || "Unable to access GPS location."
            );
        },
        {
            enableHighAccuracy: true,
            maximumAge: 5000,
            timeout: 20000
        }
    );

    updateTripUI();
}

async function loadCurrentTrip() {
    const data = await apiRequest("/driver/trip");

    activeTrip = data.trip || null;

    updateTripUI();

    if (activeTrip) {
        setText(
            "tripMessage",
            "Your trip is still active. Tap Resume GPS Sharing when you are ready to share your location."
        );
    }
}

async function startTrip() {
    const button = document.getElementById("startTripButton");
    button.disabled = true;

    try {
        if (!assignedBus || !assignedRoute) {
            throw new Error("Your Bus Admin must assign a bus and route first.");
        }

        if (!activeTrip) {
            setText("tripMessage", "Starting your trip...");

            const data = await apiRequest("/trips/start", "POST");
            activeTrip = { tripId: data.tripId };

            setText("tripMessage", data.message);
        }

        startGpsSharing();
    } catch (error) {
        console.error("Start trip error:", error);
        setText("tripMessage", error.message);
    } finally {
        updateTripUI();
    }
}

async function endTrip() {
    if (!activeTrip) return;

    const button = document.getElementById("endTripButton");
    button.disabled = true;

    try {
        setText("tripMessage", "Ending your trip...");

        await apiRequest(
            `/trips/${encodeURIComponent(activeTrip.tripId)}/end`,
            "POST"
        );

        stopGpsSharing();
        activeTrip = null;

        setText("tripMessage", "Trip ended. GPS sharing has stopped.");
        updateTripUI();
    } catch (error) {
        console.error("End trip error:", error);
        setText("tripMessage", error.message);
        updateTripUI();
    }
}

document.getElementById("startTripButton")
    .addEventListener("click", startTrip);

document.getElementById("endTripButton")
    .addEventListener("click", endTrip);

async function loadDriverProfile() {
    if (!token || role !== "BusDriver") {
        window.location.replace("index.html");
        return;
    }

    try {
        const data = await apiRequest("/driver/me");
        const driver = data.busDriver;

        const name =
            driver.name || sessionStorage.getItem("userName") || "Driver";

        const email =
            driver.email || sessionStorage.getItem("userEmail") || "—";

        setText("driverName", name);
        setText("welcomeDriverName", name);
        setText("profileDriverName", name);
        setText("profileDriverEmail", email);
        setText("profileDriverPhone", driver.phone || "Not provided");
        setText("profileDriverStatus", "Active");

        assignedBus = driver.assignedBus;
        assignedRoute = driver.assignedRoute;

        if (assignedBus) {
            const busName =
                assignedBus.registrationNumber ||
                assignedBus.busName ||
                "Assigned Bus";

            setText("overviewBus", busName);

            setText(
                "assignedBusDetails",
                `Bus: ${assignedBus.busName || "—"} | Registration: ${assignedBus.registrationNumber || "—"} | Model: ${assignedBus.model || "—"}`
            );
        } else {
            setText("overviewBus", "Not assigned");
        }

        if (assignedRoute) {
            setText("overviewRoute", assignedRoute.routeName || "Assigned");

            const points = assignedRoute.routePoints || [];
            const routeDescription = points.length
                ? points.map(point =>
                    `${point.order}. ${point.name} (${point.type})`
                ).join("\n")
                : `${assignedRoute.startPoint} → ${assignedRoute.endPoint}`;

            setText(
                "assignedRouteDetails",
                `Route: ${assignedRoute.routeName}\n${routeDescription}`
            );
        } else {
            setText("overviewRoute", "Not assigned");
        }

        await loadCurrentTrip();
        renderDriverMap();

        if (!assignedBus || !assignedRoute) {
            setText(
                "tripMessage",
                "Your Bus Admin must assign a bus and GPS route before you can start a trip."
            );
        } else if (!activeTrip) {
            setText(
                "tripMessage",
                "Ready to depart? Tap Start Trip to begin. GPS sharing starts only after you grant location permission."
            );
        }
    } catch (error) {
        console.error("Driver profile error:", error);
        setText("tripMessage", error.message || "Unable to load your driver profile.");

        if (
            error.message?.toLowerCase().includes("token") ||
            error.message?.toLowerCase().includes("permission") ||
            error.message?.toLowerCase().includes("authentication")
        ) {
            sessionStorage.clear();
            window.location.replace("index.html");
        }
    }
}

document.getElementById("driverLogout").addEventListener("click", async () => {
    stopGpsSharing();

    try {
        await signOut(auth);
    } catch (error) {
        console.warn("Firebase sign-out:", error);
    }

    [
        "token",
        "userRole",
        "userName",
        "userEmail",
        "userUid",
        "user"
    ].forEach(key => sessionStorage.removeItem(key));

    window.location.replace("index.html");
});

// Stop this browser tab's GPS watcher when it is closed or refreshed.
// An active trip remains on the server and requires explicit GPS resumption.
window.addEventListener("pagehide", stopGpsSharing);

document.getElementById("startTripButton").disabled = true;
document.getElementById("endTripButton").disabled = true;

loadDriverProfile();
