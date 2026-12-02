import { auth } from "./firebase.js";
import {
    createCampusBusIcon,
    animateCampusBusMarker
} from "./bus-live-marker.js";
import { getRoadRoute } from "./bus-road-routing.js";

import {
    signOut
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API = "/api/bus";
let routeMapInstance = null;
let routeRenderRequestId = 0;
const token = sessionStorage.getItem("token");

const logoutButton = document.getElementById("busAdminLogout");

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

async function apiRequest(path) {
    const response = await fetch(`${API}${path}`, {
        method: "GET",
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json"
        }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success !== true) {
        throw new Error(data.message || "Request failed.");
    }

    return data;
}


// CAMPUSOS LIVE BUS MONITORING
let liveTripsMap = null;
let liveTripsLayer = null;
let liveBusMarkerLayer = null;
let liveHistoryLayer = null;
let liveBusMarkers = new Map();
let liveBusAnimationFrames = new Map();
let liveTripsRefreshTimer = null;
let liveTripsRenderRequestId = 0;

function initializeLiveTripsMap() {
    const element = document.getElementById("liveTripsMap");
    if (!element || liveTripsMap) return;

    if (!window.L) {
        document.getElementById("liveMapStatus").textContent = "Map unavailable";
        document.getElementById("liveTripsMapMessage").textContent =
            "Map library could not load. Check your internet connection and reload.";
        return;
    }

    liveTripsMap = window.L.map(element).setView([12.9716, 77.5946], 11);

    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(liveTripsMap);

    liveTripsLayer = window.L.layerGroup().addTo(liveTripsMap);
    liveBusMarkerLayer = window.L.layerGroup().addTo(liveTripsMap);
    liveHistoryLayer = window.L.layerGroup().addTo(liveTripsMap);
}

function animateLiveBus(marker, target, key) {
    animateCampusBusMarker(marker, target, key, 2200);
}

function updateLiveBusMarker(trip, position) {
    if (!liveBusMarkerLayer) return;

    const key = trip.tripId || trip.busId ||
        trip.busRegistrationNumber || trip.routeName || "campus-bus";

    let marker = liveBusMarkers.get(key);

    const popup = document.createElement("div");
    popup.className = "live-bus-popup";

    const busName = document.createElement("strong");
    busName.textContent = trip.busRegistrationNumber || "Campus Bus";
    popup.appendChild(busName);

    const location = trip.latestLocation || null;

    const popupDetails = [
        `Driver: ${trip.driverName || "Not available"}`,
        `Route: ${trip.routeName || "Not available"}`,
        `Status: ${trip.status || "Unknown"}`
    ];

    if (
        location &&
        Number.isFinite(Number(location.latitude)) &&
        Number.isFinite(Number(location.longitude))
    ) {
        popupDetails.push(
            `Latitude: ${Number(location.latitude).toFixed(6)}`,
            `Longitude: ${Number(location.longitude).toFixed(6)}`
        );

        if (
            location.accuracy != null &&
            Number.isFinite(Number(location.accuracy))
        ) {
            popupDetails.push(
                `GPS accuracy: ${Math.round(Number(location.accuracy))} m`
            );
        }

        const recordedAt = location.recordedAt;
        const updatedAt = recordedAt
            ? (typeof recordedAt.toDate === "function"
                ? recordedAt.toDate()
                : recordedAt._seconds != null
                    ? new Date(recordedAt._seconds * 1000)
                    : new Date(recordedAt))
            : null;

        if (updatedAt && !Number.isNaN(updatedAt.getTime())) {
            popupDetails.push(
                `Last GPS update: ${updatedAt.toLocaleString()}`
            );
        } else {
            popupDetails.push("Last GPS update: Not available");
        }
    } else {
        popupDetails.push("GPS: Waiting for location");
    }

    popupDetails.forEach(value => {
        const line = document.createElement("p");
        line.textContent = value;
        popup.appendChild(line);
    });

    if (!marker) {
        const icon = createCampusBusIcon(window.L);

        marker = window.L.marker(position, {
            icon,
            zIndexOffset: 1000
        }).addTo(liveBusMarkerLayer);

        marker.bindPopup(popup);
        liveBusMarkers.set(key, marker);
    } else {
        marker.setPopupContent(popup);
        animateLiveBus(marker, position, key);
    }
}

async function loadTripJourneyHistory(trip, button) {
    if (!trip.tripId || !liveHistoryLayer || !liveTripsMap) return;

    button.disabled = true;
    button.textContent = "Loading journey...";

    try {
        const data = await apiRequest(
            `/admin/trips/${encodeURIComponent(trip.tripId)}/history`
        );

        const locations = (Array.isArray(data.locations) ? data.locations : [])
            .filter(point =>
                Number.isFinite(Number(point.latitude)) &&
                Number.isFinite(Number(point.longitude))
            );

        liveHistoryLayer.clearLayers();

        if (!locations.length) {
            button.textContent = "No history yet";
            document.getElementById("liveTripsMapMessage").textContent =
                "No saved GPS history is available for this trip yet. Wait for another 30-second sample.";
            return;
        }

        const coordinates = locations.map(point => [
            Number(point.latitude),
            Number(point.longitude)
        ]);

        window.L.polyline(coordinates, {
            color: "#047857",
            weight: 5,
            opacity: 0.9
        }).addTo(liveHistoryLayer);

        locations.forEach((point, index) => {
            const position = coordinates[index];

            const sample = window.L.circleMarker(position, {
                radius: 5,
                color: "#047857",
                fillColor: "#FACC15",
                fillOpacity: 1,
                weight: 2
            });

            sample.bindTooltip(`Journey sample ${index + 1}`);
            sample.addTo(liveHistoryLayer);
        });

        liveTripsMap.fitBounds(coordinates, {
            padding: [35, 35],
            maxZoom: 16
        });

        button.textContent = "Journey displayed";
        document.getElementById("liveTripsMapMessage").textContent =
            `Showing ${locations.length} saved GPS points for ${trip.busRegistrationNumber || "this bus"}.`;
    } catch (error) {
        console.error("Journey history loading error:", error);
        button.textContent = "Retry journey";
        document.getElementById("liveTripsMapMessage").textContent =
            error.message || "Unable to load journey history.";
    } finally {
        button.disabled = false;
    }
}

function addLiveTripCard(trip, container) {
    const card = document.createElement("article");
    card.className = "live-trip-card";

    const heading = document.createElement("h4");
    heading.textContent = trip.busRegistrationNumber || "Bus";
    card.appendChild(heading);

    const details = [
        `Driver: ${trip.driverName || "Not available"}`,
        `Route: ${trip.routeName || "Not available"}`,
        `Status: ${trip.status || "Unknown"}`
    ];

    const location = trip.latestLocation;
    if (location &&
        Number.isFinite(Number(location.latitude)) &&
        Number.isFinite(Number(location.longitude))) {
        details.push(
            `GPS: ${Number(location.latitude).toFixed(5)}, ${Number(location.longitude).toFixed(5)}`
        );
        if (location.accuracy != null) {
            details.push(`GPS accuracy: ${Math.round(Number(location.accuracy))} m`);
        }
    } else {
        details.push("Waiting for GPS signal");
    }

    if (trip.updatedAt) {
        const updated = trip.updatedAt.toDate
            ? trip.updatedAt.toDate()
            : trip.updatedAt._seconds != null
                ? new Date(trip.updatedAt._seconds * 1000)
                : new Date(trip.updatedAt);

        if (!Number.isNaN(updated.getTime())) {
            details.push(`Last GPS update: ${updated.toLocaleTimeString()}`);
        }
    }

    details.forEach(value => {
        const line = document.createElement("p");
        line.textContent = value;
        card.appendChild(line);
    });

    const actions = document.createElement("div");
    actions.className = "live-trip-actions";

    const journeyButton = document.createElement("button");
    journeyButton.type = "button";
    journeyButton.className = "live-journey-button";
    journeyButton.textContent = "View Journey";
    journeyButton.addEventListener("click", () => {
        loadTripJourneyHistory(trip, journeyButton);
    });

    const hideButton = document.createElement("button");
    hideButton.type = "button";
    hideButton.className = "live-journey-hide-button";
    hideButton.textContent = "Hide Journey";
    hideButton.addEventListener("click", () => {
        liveHistoryLayer?.clearLayers();
        document.getElementById("liveTripsMapMessage").textContent =
            "Journey trail hidden. Saved GPS history has not been deleted.";
    });

    actions.append(journeyButton, hideButton);
    card.appendChild(actions);

    container.appendChild(card);
}

async function renderLiveTripRoad(routeCoordinates, renderRequestId) {
    if (!liveTripsLayer || routeCoordinates.length < 2) return;

    const drawRoadLines = coordinates => {
        const outline = window.L.polyline(coordinates, {
            color: "#ffffff",
            weight: 10,
            opacity: 0.95,
            lineCap: "round",
            lineJoin: "round"
        }).addTo(liveTripsLayer);

        const line = window.L.polyline(coordinates, {
            color: "#047857",
            weight: 6,
            opacity: 0.95,
            lineCap: "round",
            lineJoin: "round"
        }).addTo(liveTripsLayer);

        return { outline, line };
    };

    // Keep a temporary route visible while OSRM calculates road geometry.
    const temporaryLines = drawRoadLines(routeCoordinates);

    try {
        const roadRoute = await getRoadRoute(
            routeCoordinates.map(([latitude, longitude]) => ({
                latitude,
                longitude
            }))
        );

        // Ignore results belonging to an older 10-second refresh.
        if (renderRequestId !== liveTripsRenderRequestId ||
            !liveTripsLayer) return;

        if (liveTripsLayer.hasLayer(temporaryLines.outline)) {
            liveTripsLayer.removeLayer(temporaryLines.outline);
        }
        if (liveTripsLayer.hasLayer(temporaryLines.line)) {
            liveTripsLayer.removeLayer(temporaryLines.line);
        }

        drawRoadLines(roadRoute.coordinates);
    } catch (error) {
        if (renderRequestId === liveTripsRenderRequestId) {
            console.warn("Live Trips road routing failed:", error);
        }
        // The temporary route remains visible if routing fails.
    }
}

async function loadLiveTrips() {
    const renderRequestId = ++liveTripsRenderRequestId;
    const list = document.getElementById("liveTripsList");
    const message = document.getElementById("liveTripsMapMessage");
    const status = document.getElementById("liveMapStatus");

    if (!list || !message || !status) return;

    try {
        const data = await apiRequest("/admin/trips/active");
        if (renderRequestId !== liveTripsRenderRequestId) return;
        const trips = Array.isArray(data.trips) ? data.trips : [];

        if (liveTripsLayer) liveTripsLayer.clearLayers();

        const visibleBusKeys = new Set();
        list.replaceChildren();

        let gpsCount = 0;
        const allCoordinates = [];

        trips.forEach(trip => {
            const points = Array.isArray(trip.routePoints)
                ? trip.routePoints
                : [];

            const routeCoordinates = points
                .filter(point =>
                    Number.isFinite(Number(point.latitude)) &&
                    Number.isFinite(Number(point.longitude))
                )
                .map(point => [
                    Number(point.latitude),
                    Number(point.longitude)
                ]);

            if (routeCoordinates.length && liveTripsLayer) {
                // Calculate road geometry without blocking live GPS updates.
                void renderLiveTripRoad(routeCoordinates, renderRequestId);

                points.forEach(point => {
                    if (!Number.isFinite(Number(point.latitude)) ||
                        !Number.isFinite(Number(point.longitude))) return;

                    const position = [
                        Number(point.latitude),
                        Number(point.longitude)
                    ];

                    allCoordinates.push(position);

                    const pointColors = {
                        start: "#059669",
                        stop: "#f59e0b",
                        destination: "#dc2626"
                    };
                    const pointColor = pointColors[point.type] || "#047857";

                    window.L.circleMarker(position, {
                        radius: point.type === "start" || point.type === "destination" ? 8 : 6,
                        color: "#ffffff",
                        fillColor: pointColor,
                        fillOpacity: 1,
                        weight: 3
                    }).bindTooltip(
                        `${point.type || "Stop"}: ${point.name || "Route point"}`
                    ).addTo(liveTripsLayer);
                });
            }

            const location = trip.latestLocation;

            if (location &&
                Number.isFinite(Number(location.latitude)) &&
                Number.isFinite(Number(location.longitude))) {
                gpsCount++;

                const position = [
                    Number(location.latitude),
                    Number(location.longitude)
                ];

                allCoordinates.push(position);

                const busKey = trip.tripId || trip.busId ||
                    trip.busRegistrationNumber || trip.routeName || "campus-bus";

                visibleBusKeys.add(busKey);
                updateLiveBusMarker(trip, position);
            }

            addLiveTripCard(trip, list);
        });

        for (const [key, marker] of liveBusMarkers) {
            if (!visibleBusKeys.has(key)) {
                const frame = liveBusAnimationFrames.get(key);
                if (frame) cancelAnimationFrame(frame);
                liveBusAnimationFrames.delete(key);
                liveBusMarkerLayer?.removeLayer(marker);
                liveBusMarkers.delete(key);
            }
        }

        document.getElementById("activeTripCount").textContent = trips.length;
        document.getElementById("gpsSharingCount").textContent = gpsCount;
        document.getElementById("liveTripsUpdated").textContent =
            new Date().toLocaleTimeString();

        if (!trips.length) {
            const empty = document.createElement("p");
            empty.className = "live-trip-empty";
            empty.textContent = "No active bus trips at the moment.";
            list.appendChild(empty);
            message.textContent = "No active trips to display.";
        } else {
            message.textContent =
                `${gpsCount} of ${trips.length} active buses currently have GPS coordinates.`;
        }

        status.textContent = "Connected";

        if (liveTripsMap && allCoordinates.length) {
            if (!liveTripsMap._campusOSInitialFit) {
                liveTripsMap.fitBounds(allCoordinates, { padding: [30, 30], maxZoom: 14 });
                liveTripsMap._campusOSInitialFit = true;
            }
        }
    } catch (error) {
        console.error("Live Trips loading error:", error);
        status.textContent = "Connection error";
        message.textContent = error.message || "Unable to load live bus locations.";
    }
}

function startLiveTripsRefresh() {
    if (liveTripsRefreshTimer) return;

    window.setTimeout(() => {
        initializeLiveTripsMap();
        if (liveTripsMap) liveTripsMap.invalidateSize();
        loadLiveTrips();
    }, 200);

    liveTripsRefreshTimer = window.setInterval(loadLiveTrips, 10000);
}

function stopLiveTripsRefresh() {
    if (liveTripsRefreshTimer) {
        window.clearInterval(liveTripsRefreshTimer);
        liveTripsRefreshTimer = null;
    }
}

window.addEventListener("pagehide", () => {
    stopLiveTripsRefresh();

    for (const frame of liveBusAnimationFrames.values()) {
        cancelAnimationFrame(frame);
    }

    liveBusAnimationFrames.clear();
});

document.getElementById("refreshLiveTrips")?.addEventListener("click", () => {
    loadLiveTrips();
});

function showSection(sectionName) {
    document.querySelectorAll(".dashboard-section").forEach(section => {
        section.classList.toggle(
            "active",
            section.id === `${sectionName}-section`
        );
    });

    document.querySelectorAll(".nav-link").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.section === sectionName
        );
    });

    const titles = {
        overview: "Transport Overview",
        buses: "Manage Buses",
        "driver-create": "Create Driver Account",
        "registered-drivers": "Registered Drivers",
        "driver-assignment": "Driver Bus Assignment",
        routes: "Routes & Stops",
        "student-assignment": "Student Bus Assignment",
        schedules: "Bus Schedules",
        "live-trips": "Live Trip Monitoring"
    };

    document.getElementById("pageTitle").textContent =
        titles[sectionName] || "Transport Overview";

    if (sectionName === "routes") {
        window.setTimeout(() => {
            initializeRouteMap();
            if (routeMapInstance) routeMapInstance.invalidateSize();
        }, 150);
    }

    if (sectionName === "live-trips") {
        startLiveTripsRefresh();
    } else {
        stopLiveTripsRefresh();
    }
}

document.querySelectorAll(".nav-link").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.section);
    });
});

document.querySelectorAll("[data-open-section]").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.openSection);
    });
});

async function verifyBusAdmin() {
    if (
        !token ||
        sessionStorage.getItem("userRole") !== "BusAdmin"
    ) {
        window.location.replace("bus-admin-login.html");
        return;
    }

    try {
        const data = await apiRequest("/admin/me");

        if (!data.busAdmin || data.busAdmin.accountStatus !== "active") {
            throw new Error("Bus Admin account could not be verified.");
        }

        const name =
            data.busAdmin.name ||
            sessionStorage.getItem("userName") ||
            "Bus Administrator";

        document.getElementById("busAdminName").textContent = name;

        console.log("CampusOS Bus Admin dashboard authenticated.");

    } catch (error) {
        console.error("Bus Admin verification error:", error);

        alert(error.message);

        clearCampusSession();

        if (auth.currentUser) {
            await signOut(auth).catch(() => {});
        }

        window.location.replace("bus-admin-login.html");
    }
}

if (logoutButton) {
    logoutButton.addEventListener("click", async () => {
        logoutButton.disabled = true;
        logoutButton.textContent = "Signing out...";

        try {
            await signOut(auth);
        } catch (error) {
            console.error("Bus Admin logout error:", error);
        }

        clearCampusSession();
        window.location.replace("bus-admin-login.html");
    });
}

showSection("overview");
verifyBusAdmin();

// BUS DRIVER ACCOUNT MANAGEMENT

const createDriverForm = document.getElementById("createDriverForm");
const refreshDriversButton = document.getElementById("refreshDrivers");
const driversList = document.getElementById("driversList");
const driverFormMessage = document.getElementById("driverFormMessage");
const createDriverButton = document.getElementById("createDriverButton");

async function driverApiRequest(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success !== true) {
        throw new Error(data.message || "Driver management request failed.");
    }

    return data;
}

function showDriverMessage(message, success = false) {
    if (!driverFormMessage) return;

    driverFormMessage.textContent = message;
    driverFormMessage.style.color = success ? "#047857" : "#dc2626";
}

async function loadDrivers() {
    if (!driversList) return;

    driversList.textContent = "Loading drivers...";

    try {
        const data = await driverApiRequest("/drivers");

        driversList.replaceChildren();

        if (!data.drivers || data.drivers.length === 0) {
            const empty = document.createElement("p");
            empty.textContent = "No drivers registered yet.";
            driversList.appendChild(empty);
            return;
        }

        data.drivers.forEach(driver => {
            const card = document.createElement("article");
            card.className = "driver-account-card";

            const name = document.createElement("h4");
            name.textContent = driver.name;

            const email = document.createElement("p");
            email.textContent = `Email: ${driver.email}`;

            const phone = document.createElement("p");
            phone.textContent = `Phone: ${driver.phone || "Not provided"}`;

            const status = document.createElement("p");
            status.textContent = `Status: ${driver.accountStatus}`;

            card.append(name, email, phone, status);
            driversList.appendChild(card);
        });
    } catch (error) {
        console.error("Driver list error:", error);
        driversList.textContent = error.message;
    }
}

if (createDriverForm) {
    createDriverForm.addEventListener("submit", async event => {
        event.preventDefault();

        if (createDriverButton) {
            createDriverButton.disabled = true;
            createDriverButton.textContent = "Creating account...";
        }

        showDriverMessage("Creating Driver account...");

        const formData = new FormData(createDriverForm);

        try {
            const data = await driverApiRequest("/drivers", {
                method: "POST",
                body: JSON.stringify({
                    name: formData.get("name"),
                    email: formData.get("email"),
                    phone: formData.get("phone")
                })
            });

            showDriverMessage(data.message, true);
            createDriverForm.reset();
            await loadDrivers();
        } catch (error) {
            console.error("Driver creation error:", error);
            showDriverMessage(error.message);
        } finally {
            if (createDriverButton) {
                createDriverButton.disabled = false;
                createDriverButton.textContent = "Create Driver Account";
            }
        }
    });
}

if (refreshDriversButton) {
    refreshDriversButton.addEventListener("click", loadDrivers);
}

loadDrivers();


// BUS FLEET, ROUTE AND DRIVER ASSIGNMENT MANAGEMENT

const createBusForm = document.getElementById("createBusForm");
const refreshBusesButton = document.getElementById("refreshBuses");
const busesList = document.getElementById("busesList");
const busFormMessage = document.getElementById("busFormMessage");
const createBusButton = document.getElementById("createBusButton");

const createRouteForm = document.getElementById("createRouteForm");
const refreshRoutesButton = document.getElementById("refreshRoutes");
const routesList = document.getElementById("routesList");
const routeFormMessage = document.getElementById("routeFormMessage");
const createRouteButton = document.getElementById("createRouteButton");

const assignDriverForm = document.getElementById("assignDriverForm");
const assignmentMessage = document.getElementById("assignmentMessage");
const assignDriverButton = document.getElementById("assignDriverButton");

const assignStudentForm = document.getElementById("assignStudentForm");
const assignStudentButton = document.getElementById("assignStudentButton");
const studentAssignmentMessage = document.getElementById("studentAssignmentMessage");
let fleetStudents = [];


let fleetBuses = [];
let fleetRoutes = [];
let fleetDrivers = [];

function showFleetMessage(element, message, success = false) {
    if (!element) return;
    element.textContent = message;
    element.style.color = success ? "#047857" : "#dc2626";
}

async function fleetApiRequest(path, options = {}) {
    return driverApiRequest(path, options);
}

function addOption(select, value, label) {
    if (!select) return;
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    select.appendChild(option);
}

async function loadBuses() {
    if (busesList) busesList.textContent = "Loading buses...";

    try {
        const data = await fleetApiRequest("/buses");
        fleetBuses = data.buses || [];

        if (busesList) {
            busesList.replaceChildren();

            if (!fleetBuses.length) {
                const empty = document.createElement("p");
                empty.textContent = "No buses registered yet.";
                busesList.appendChild(empty);
            }

            fleetBuses.forEach(bus => {
                const card = document.createElement("article");
                card.className = "driver-account-card";

                const heading = document.createElement("h4");
                heading.textContent = `${bus.busName} · ${bus.registrationNumber}`;

                const capacity = document.createElement("p");
                capacity.textContent = `Capacity: ${bus.capacity}`;

                const model = document.createElement("p");
                model.textContent = `Model: ${bus.model || "Not provided"}`;

                const color = document.createElement("p");
                color.textContent = `Colour: ${bus.color || "Not provided"}`;

                const assignedDriver = fleetDrivers.find(
                    driver => driver.uid === bus.assignedDriverId
                );
                const driverInfo = document.createElement("p");
                driverInfo.textContent = `Assigned driver: ${
                    assignedDriver ? assignedDriver.name : (bus.assignedDriverId ? "Driver details unavailable" : "Not assigned")
                }`;

                const assignedRoute = fleetRoutes.find(
                    route => route.routeId === bus.assignedRouteId
                );
                const routeInfo = document.createElement("p");
                routeInfo.textContent = `Assigned route: ${
                    assignedRoute ? assignedRoute.routeName : (bus.assignedRouteId ? "Route details unavailable" : "Not assigned")
                }`;

                const status = document.createElement("p");
                status.textContent = `Status: ${bus.accountStatus}`;

                card.append(heading, capacity, model, color, driverInfo, routeInfo, status);
                busesList.appendChild(card);
            });
        }

        updateAssignmentOptions();
    } catch (error) {
        console.error("Bus list error:", error);
        if (busesList) busesList.textContent = error.message;
    }
}

async function loadRoutes() {
    if (routesList) routesList.textContent = "Loading routes...";

    try {
        const data = await fleetApiRequest("/routes");
        fleetRoutes = data.routes || [];

        if (routesList) {
            routesList.replaceChildren();

            if (!fleetRoutes.length) {
                const empty = document.createElement("p");
                empty.textContent = "No routes created yet.";
                routesList.appendChild(empty);
            }

            fleetRoutes.forEach(route => {
                const card = document.createElement("article");
                card.className = "driver-account-card";

                const heading = document.createElement("h4");
                heading.textContent = route.routeName;

                const journey = document.createElement("p");
                journey.textContent = `${route.startPoint} → ${route.endPoint}`;

                const stops = document.createElement("p");
                stops.textContent = "Stops: " +
                    ((route.stops || []).map(stop => stop.name).join(" · ") || "No intermediate stops");

                const status = document.createElement("p");
                status.textContent = `Status: ${route.accountStatus}`;

                card.append(heading, journey, stops, status);
                routesList.appendChild(card);
            });
        }

        updateAssignmentOptions();
    } catch (error) {
        console.error("Route list error:", error);
        if (routesList) routesList.textContent = error.message;
    }
}

function updateAssignmentOptions() {
    const driverSelect = document.getElementById("assignmentDriver");
    const busSelect = document.getElementById("assignmentBus");
    const routeSelect = document.getElementById("assignmentRoute");

    if (driverSelect) {
        driverSelect.replaceChildren();
        addOption(driverSelect, "", "Select a driver");
        fleetDrivers.forEach(driver => {
            const assignedBus = fleetBuses.find(
                bus => bus.busId === driver.assignedBusId
            );
            const assignedRoute = fleetRoutes.find(
                route => route.routeId === driver.assignedRouteId
            );

            const currentAssignment = assignedBus
                ? ` | Current: ${assignedBus.registrationNumber}${assignedRoute ? " - " + assignedRoute.routeName : ""}`
                : " | No bus assigned";

            addOption(
                driverSelect,
                driver.uid,
                `${driver.name} (${driver.email})${currentAssignment}`
            );
        });
    }

    if (busSelect) {
        busSelect.replaceChildren();
        addOption(busSelect, "", "Select a bus");
        fleetBuses.filter(bus => bus.accountStatus === "active").forEach(bus => {
            addOption(
                busSelect,
                bus.busId,
                `${bus.busName} - ${bus.registrationNumber}`
            );
        });
    }

    if (routeSelect) {
        routeSelect.replaceChildren();
        addOption(routeSelect, "", "Select a route");
        fleetRoutes.filter(route => route.accountStatus === "active").forEach(route => {
            addOption(routeSelect, route.routeId, route.routeName);
        });
    }
}


function updateStudentAssignmentOptions() {
    const studentSelect = document.getElementById("assignmentStudent");
    const busSelect = document.getElementById("studentAssignmentBus");
    const routeSelect = document.getElementById("studentAssignmentRoute");

    if (studentSelect) {
        const selectedValue = studentSelect.value;
        studentSelect.replaceChildren();
        addOption(studentSelect, "", "Select an approved student");

        fleetStudents.forEach(student => {
            const label = `${student.name} (${student.registrationNumber || "No USN"})`;
            addOption(studentSelect, student.applicationId, label);
        });

        if (fleetStudents.some(student => student.applicationId === selectedValue)) {
            studentSelect.value = selectedValue;
        }
    }

    if (busSelect) {
        const selectedValue = busSelect.value;
        busSelect.replaceChildren();
        addOption(busSelect, "", "Select a bus");

        fleetBuses.filter(bus => bus.accountStatus === "active").forEach(bus => {
            addOption(busSelect, bus.busId, `${bus.busName} - ${bus.registrationNumber}`);
        });

        if (fleetBuses.some(bus => bus.busId === selectedValue && bus.accountStatus === "active")) {
            busSelect.value = selectedValue;
        }
    }

    if (routeSelect) {
        const selectedValue = routeSelect.value;
        routeSelect.replaceChildren();
        addOption(routeSelect, "", "Select a route");

        fleetRoutes.filter(route => route.accountStatus === "active").forEach(route => {
            addOption(routeSelect, route.routeId, route.routeName);
        });

        if (fleetRoutes.some(route => route.routeId === selectedValue && route.accountStatus === "active")) {
            routeSelect.value = selectedValue;
        }
    }
}

function updateStudentAssignmentPreview() {
    const studentSelect = document.getElementById("assignmentStudent");
    const busSelect = document.getElementById("studentAssignmentBus");
    const routeSelect = document.getElementById("studentAssignmentRoute");
    const preview = document.getElementById("studentAssignmentPreview");

    if (!studentSelect || !preview) return;

    const student = fleetStudents.find(
        item => item.applicationId === studentSelect.value
    );

    preview.replaceChildren();

    if (!student) {
        preview.textContent = "Select a student to view their current assignment.";
        if (busSelect) busSelect.value = "";
        if (routeSelect) routeSelect.value = "";
        return;
    }

    const bus = fleetBuses.find(item => item.busId === student.assignedBusId);
    const route = fleetRoutes.find(item => item.routeId === student.assignedRouteId);

    if (busSelect) busSelect.value = bus ? bus.busId : "";
    if (routeSelect) routeSelect.value = route ? route.routeId : "";

    const heading = document.createElement("strong");
    heading.textContent = "Current Student Assignment";

    const details = document.createElement("p");
    details.textContent = [
        `Student: ${student.name}`,
        `USN: ${student.registrationNumber || "Not available"}`,
        `Bus: ${bus ? bus.registrationNumber : "Not assigned"}`,
        `Route: ${route ? route.routeName : "Not assigned"}`
    ].join(" | ");

    preview.append(heading, details);
}

async function loadApprovedStudents() {
    const studentSelect = document.getElementById("assignmentStudent");

    if (studentSelect) {
        studentSelect.replaceChildren();
        addOption(studentSelect, "", "Loading approved students...");
    }

    try {
        const data = await fleetApiRequest("/students/approved");
        fleetStudents = data.students || [];

        updateStudentAssignmentOptions();
        updateStudentAssignmentPreview();

        if (!fleetStudents.length && studentSelect) {
            studentSelect.replaceChildren();
            addOption(studentSelect, "", "No approved students available");
        }
    } catch (error) {
        console.error("Approved student list error:", error);

        if (studentSelect) {
            studentSelect.replaceChildren();
            addOption(studentSelect, "", "Unable to load students");
        }

        showFleetMessage(studentAssignmentMessage, error.message);
    }
}

const studentAssignmentStudentSelect = document.getElementById("assignmentStudent");

if (studentAssignmentStudentSelect) {
    studentAssignmentStudentSelect.addEventListener(
        "change",
        updateStudentAssignmentPreview
    );
}

const studentAssignmentRouteSelect = document.getElementById("studentAssignmentRoute");

if (studentAssignmentRouteSelect) {
    studentAssignmentRouteSelect.addEventListener(
        "change",
        updateStudentAssignmentOptions
    );
}

if (assignStudentForm) {
    assignStudentForm.addEventListener("submit", async event => {
        event.preventDefault();

        const formData = new FormData(assignStudentForm);
        const applicationId = formData.get("applicationId");
        const busId = formData.get("busId");
        const routeId = formData.get("routeId");

        if (!applicationId || !busId || !routeId) {
            showFleetMessage(
                studentAssignmentMessage,
                "Please select a student, bus and route."
            );
            return;
        }

        if (assignStudentButton) {
            assignStudentButton.disabled = true;
            assignStudentButton.textContent = "Assigning...";
        }

        try {
            const data = await fleetApiRequest(
                `/students/${encodeURIComponent(applicationId)}/assignment`,
                {
                    method: "PATCH",
                    body: JSON.stringify({ busId, routeId })
                }
            );

            const student = fleetStudents.find(
                item => item.applicationId === applicationId
            );

            if (student) {
                student.assignedBusId = busId;
                student.assignedRouteId = routeId;
            }

            updateStudentAssignmentPreview();
            showFleetMessage(studentAssignmentMessage, data.message, true);
        } catch (error) {
            showFleetMessage(studentAssignmentMessage, error.message);
        } finally {
            if (assignStudentButton) {
                assignStudentButton.disabled = false;
                assignStudentButton.textContent = "Assign Bus to Student";
            }
        }
    });
}

function updateDriverAssignmentPreview() {
    const driverSelect = document.getElementById("assignmentDriver");
    const busSelect = document.getElementById("assignmentBus");
    const routeSelect = document.getElementById("assignmentRoute");
    const preview = document.getElementById("driverAssignmentPreview");

    if (!driverSelect || !preview) return;

    const driver = fleetDrivers.find(
        item => item.uid === driverSelect.value
    );

    preview.replaceChildren();

    const heading = document.createElement("strong");
    heading.textContent = "Current Assignment";
    preview.appendChild(heading);

    const details = document.createElement("p");

    if (!driver) {
        if (busSelect) busSelect.value = "";
        if (routeSelect) routeSelect.value = "";
        details.textContent = "Select a driver to view their current bus and route.";
    } else {
        const bus = fleetBuses.find(
            item => item.busId === driver.assignedBusId
        );
        const route = fleetRoutes.find(
            item => item.routeId === driver.assignedRouteId
        );

        if (busSelect) {
            busSelect.value = bus ? driver.assignedBusId : "";
        }

        if (routeSelect) {
            routeSelect.value = route ? driver.assignedRouteId : "";
        }

        details.textContent = [
            `Bus: ${bus ? bus.registrationNumber : "Not assigned"}`,
            `Route: ${route ? route.routeName : "Not assigned"}`
        ].join(" | ");
    }

    preview.appendChild(details);
}

const assignmentDriverSelect = document.getElementById("assignmentDriver");

if (assignmentDriverSelect) {
    assignmentDriverSelect.addEventListener(
        "change",
        updateDriverAssignmentPreview
    );
}

async function loadAssignmentDrivers() {
    try {
        const data = await fleetApiRequest("/drivers");
        fleetDrivers = data.drivers || [];
        updateAssignmentOptions();
    } catch (error) {
        console.error("Assignment driver list error:", error);
        showFleetMessage(assignmentMessage, error.message);
    }
}

if (createBusForm) {
    createBusForm.addEventListener("submit", async event => {
        event.preventDefault();

        if (createBusButton) {
            createBusButton.disabled = true;
            createBusButton.textContent = "Registering...";
        }

        const formData = new FormData(createBusForm);

        try {
            const data = await fleetApiRequest("/buses", {
                method: "POST",
                body: JSON.stringify({
                    registrationNumber: formData.get("registrationNumber"),
                    busName: formData.get("busName"),
                    capacity: Number(formData.get("capacity")),
                    model: formData.get("model"),
                    color: formData.get("color")
                })
            });

            showFleetMessage(busFormMessage, data.message, true);
            createBusForm.reset();
            await loadBuses();
        } catch (error) {
            showFleetMessage(busFormMessage, error.message);
        } finally {
            if (createBusButton) {
                createBusButton.disabled = false;
                createBusButton.textContent = "Register Bus";
            }
        }
    });
}


// INTERACTIVE BUS ROUTE MAP EDITOR
const routePoints = [];
let routePointSequence = 0;
let routePolyline = null;
let routeMapMarkers = [];

function orderedRoutePoints() {
    const rank = { start: 0, stop: 1, destination: 2 };
    return [...routePoints].sort(
        (a, b) => rank[a.type] - rank[b.type] || a.sequence - b.sequence
    );
}

function updateRouteMapDisplay() {
    const list = document.getElementById("routePointsList");
    const startInput = document.getElementById("routeStartPoint");
    const endInput = document.getElementById("routeEndPoint");
    const stopsInput = document.getElementById("routeStops");
    const coordinatesInput = document.getElementById("routeCoordinates");
    if (!list) return;

    const points = orderedRoutePoints();
    list.replaceChildren();

    if (!points.length) {
        const empty = document.createElement("li");
        empty.textContent = "No points selected yet.";
        list.appendChild(empty);
    }

    points.forEach((point, index) => {
        const item = document.createElement("li");
        const row = document.createElement("div");
        row.className = "route-point-row";

        const details = document.createElement("div");
        details.className = "route-point-details";

        const name = document.createElement("strong");
        const labels = {
            start: "🟢 Starting Point",
            stop: "📍 Intermediate Stop",
            destination: "🏁 Destination"
        };
        name.textContent = `${index + 1}. ${point.name} — ${labels[point.type]}`;

        const coordinates = document.createElement("small");
        coordinates.textContent =
            `${point.latitude.toFixed(6)}, ${point.longitude.toFixed(6)}`;

        details.append(name, coordinates);

        const actions = document.createElement("div");
        actions.className = "route-point-actions";

        const remove = document.createElement("button");
        remove.type = "button";
        remove.textContent = "Remove";
        remove.addEventListener("click", () => {
            if (point.marker && routeMapInstance.hasLayer(point.marker)) {
                routeMapInstance.removeLayer(point.marker);
            }
            routePoints.splice(routePoints.indexOf(point), 1);
            updateRouteMapDisplay();
        });

        actions.appendChild(remove);
        row.append(details, actions);
        item.appendChild(row);
        list.appendChild(item);
    });

    if (startInput) {
        startInput.value =
            points.find(point => point.type === "start")?.name || "";
    }
    if (endInput) {
        endInput.value =
            points.find(point => point.type === "destination")?.name || "";
    }

    const stops = points.filter(point => point.type === "stop");
    if (stopsInput) {
        stopsInput.value = JSON.stringify(
            stops.map((point, index) => ({
                name: point.name,
                latitude: point.latitude,
                longitude: point.longitude,
                order: index + 1
            }))
        );
    }

    if (coordinatesInput) {
        coordinatesInput.value = JSON.stringify(
            points.map((point, index) => ({
                name: point.name,
                type: point.type,
                latitude: point.latitude,
                longitude: point.longitude,
                order: index + 1
            }))
        );
    }

    if (routePolyline?._campusOutline &&
        routeMapInstance.hasLayer(routePolyline._campusOutline)) {
        routeMapInstance.removeLayer(routePolyline._campusOutline);
    }
    if (routePolyline && routeMapInstance.hasLayer(routePolyline)) {
        routeMapInstance.removeLayer(routePolyline);
    }
    routePolyline = null;

    const renderRequestId = ++routeRenderRequestId;

    const locatedPoints = points.map(point => [
        point.latitude,
        point.longitude
    ]);

    routeMapMarkers = points;

    if (locatedPoints.length >= 2) {
        // Draw a temporary direct line while road routing is loading.
        const routeOutline = window.L.polyline(locatedPoints, {
            color: "#ffffff",
            weight: 12,
            opacity: 0.95,
            lineCap: "round",
            lineJoin: "round"
        }).addTo(routeMapInstance);

        routePolyline = window.L.polyline(locatedPoints, {
            color: "#047857",
            weight: 7,
            opacity: 0.75,
            dashArray: "8 7",
            lineCap: "round",
            lineJoin: "round"
        }).addTo(routeMapInstance);

        routePolyline._campusOutline = routeOutline;

        routeMapInstance.fitBounds(
            window.L.latLngBounds(locatedPoints),
            { padding: [45, 45], maxZoom: 16 }
        );

        const hint = document.getElementById("routeMapHint");
        if (hint) hint.textContent = "Finding the road-following route...";

        getRoadRoute(points).then(roadRoute => {
            if (renderRequestId !== routeRenderRequestId ||
                !routeMapInstance) return;

            if (routePolyline?._campusOutline &&
                routeMapInstance.hasLayer(routePolyline._campusOutline)) {
                routeMapInstance.removeLayer(routePolyline._campusOutline);
            }

            if (routePolyline && routeMapInstance.hasLayer(routePolyline)) {
                routeMapInstance.removeLayer(routePolyline);
            }

            const roadCoordinates = roadRoute.coordinates;

            const roadOutline = window.L.polyline(roadCoordinates, {
                color: "#ffffff",
                weight: 12,
                opacity: 0.95,
                lineCap: "round",
                lineJoin: "round"
            }).addTo(routeMapInstance);

            routePolyline = window.L.polyline(roadCoordinates, {
                color: "#047857",
                weight: 7,
                opacity: 1,
                lineCap: "round",
                lineJoin: "round"
            }).addTo(routeMapInstance);

            routePolyline._campusOutline = roadOutline;
            routePolyline.bringToFront();

            routeMapInstance.fitBounds(
                routePolyline.getBounds(),
                { padding: [45, 45], maxZoom: 16 }
            );

            if (hint) {
                const km = (roadRoute.distance / 1000).toFixed(2);
                const minutes = Math.round(roadRoute.duration / 60);
                hint.textContent =
                    `Road route loaded: ${km} km · approximately ${minutes} minutes.`;
            }
        }).catch(error => {
            if (renderRequestId !== routeRenderRequestId) return;

            console.warn("CampusOS road routing failed:", error);

            if (hint) {
                hint.textContent =
                    "Road routing unavailable. Showing the temporary direct route.";
            }
        });
    }

    points.forEach((point, index) => {
        const colors = {
            start: "#059669",
            stop: "#f59e0b",
            destination: "#dc2626"
        };
        const symbols = {
            start: "S",
            stop: String(index + 1),
            destination: "D"
        };
        const color = colors[point.type] || "#047857";

        const icon = window.L.divIcon({
            className: "campus-route-pin",
            html: `<div style="width:34px;height:34px;border:3px solid #fff;border-radius:50% 50% 50% 8px;transform:rotate(-45deg);background:${color};box-shadow:0 3px 10px rgba(0,0,0,.3);display:flex;align-items:center;justify-content:center;"><span style="transform:rotate(45deg);color:#fff;font-size:12px;font-weight:800;">${symbols[point.type] || index + 1}</span></div>`,
            iconSize: [34, 42],
            iconAnchor: [17, 42]
        });

        point.marker.setIcon(icon);
        point.marker.bindPopup(
            `<strong>${index + 1}. ${point.name}</strong><br>${point.type === "start" ? "Starting point" : point.type === "destination" ? "Destination" : "Intermediate stop"}`
        );
    });
}

// AUTOMATIC ROUTE LOCATION SEARCH
let routeSearchTimer = null;
let routeSearchController = null;

function addRoutePointAtLocation(name, type, latitude, longitude) {
    const hint = document.getElementById("routeMapHint");

    if (!routeMapInstance || !window.L) return;

    if ((type === "start" || type === "destination") &&
        routePoints.some(point => point.type === type)) {
        if (hint) hint.textContent =
            `A ${type === "start" ? "starting point" : "destination"} already exists. Remove it before adding another.`;
        return;
    }

    if (routePoints.length >= 100) {
        if (hint) hint.textContent = "Maximum of 100 route points reached.";
        return;
    }

    const point = {
        name,
        type,
        latitude,
        longitude,
        sequence: ++routePointSequence,
        marker: null
    };

    point.marker = window.L.marker([latitude, longitude], {
        draggable: true
    }).addTo(routeMapInstance);

    point.marker.on("dragend", () => {
        const position = point.marker.getLatLng();
        point.latitude = position.lat;
        point.longitude = position.lng;
        updateRouteMapDisplay();
    });

    routePoints.push(point);
    updateRouteMapDisplay();

    routeMapInstance.setView([latitude, longitude], 16);

    if (hint) hint.textContent =
        `${name} added as ${type === "start" ? "starting point" : type === "destination" ? "destination" : "intermediate stop"}. You can drag its marker to adjust it.`;

    const input = document.getElementById("routePointName");
    if (input) input.value = "";

    const suggestions = document.getElementById("routeLocationSuggestions");
    if (suggestions) {
        suggestions.replaceChildren();
        suggestions.hidden = true;
    }
}

function initializeRouteLocationSearch() {
    const input = document.getElementById("routePointName");
    const suggestions = document.getElementById("routeLocationSuggestions");
    const typeInput = document.getElementById("routePointType");
    const hint = document.getElementById("routeMapHint");

    if (!input || !suggestions || input.dataset.searchReady === "true") return;
    input.dataset.searchReady = "true";

    input.addEventListener("input", () => {
        window.clearTimeout(routeSearchTimer);

        if (routeSearchController) routeSearchController.abort();

        const query = input.value.trim();
        suggestions.replaceChildren();
        suggestions.hidden = true;

        if (query.length < 3) return;

        routeSearchTimer = window.setTimeout(async () => {
            routeSearchController = new AbortController();

            const loading = document.createElement("div");
            loading.className = "route-location-message";
            loading.textContent = "Searching locations...";
            suggestions.replaceChildren(loading);
            suggestions.hidden = false;

            try {
                const url = new URL("https://photon.komoot.io/api/");
                url.searchParams.set("q", query);
                url.searchParams.set("limit", "6");
                url.searchParams.set("lat", "12.9716");
                url.searchParams.set("lon", "77.5946");

                const response = await fetch(url, {
                    signal: routeSearchController.signal
                });

                if (!response.ok) throw new Error("Location search unavailable.");

                const data = await response.json();
                suggestions.replaceChildren();

                const results = Array.isArray(data.features) ? data.features : [];

                if (!results.length) {
                    const empty = document.createElement("div");
                    empty.className = "route-location-message";
                    empty.textContent = "No matching locations found. Try a more specific search.";
                    suggestions.appendChild(empty);
                    return;
                }

                results.forEach(feature => {
                    const coordinates = feature.geometry?.coordinates;
                    if (!Array.isArray(coordinates) || coordinates.length < 2) return;

                    const longitude = Number(coordinates[0]);
                    const latitude = Number(coordinates[1]);

                    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return;

                    const properties = feature.properties || {};
                    const label = [
                        properties.name,
                        properties.street,
                        properties.locality,
                        properties.city,
                        properties.state,
                        properties.country
                    ].filter(Boolean).filter((value, index, array) =>
                        array.indexOf(value) === index
                    ).join(", ");

                    if (!label) return;

                    const button = document.createElement("button");
                    button.type = "button";
                    button.className = "route-location-option";
                    button.textContent = label;

                    button.addEventListener("click", () => {
                        const type = typeInput?.value || "stop";
                        addRoutePointAtLocation(label, type, latitude, longitude);
                    });

                    suggestions.appendChild(button);
                });

                if (!suggestions.children.length) {
                    const empty = document.createElement("div");
                    empty.className = "route-location-message";
                    empty.textContent = "No usable location results. Try another search.";
                    suggestions.appendChild(empty);
                }
            } catch (error) {
                if (error.name === "AbortError") return;

                suggestions.replaceChildren();
                const failure = document.createElement("div");
                failure.className = "route-location-message";
                failure.textContent = "Location search failed. Check your internet connection and try again.";
                suggestions.appendChild(failure);

                if (hint) hint.textContent = error.message;
            }
        }, 450);
    });

    document.addEventListener("click", event => {
        if (!suggestions.contains(event.target) && event.target !== input) {
            suggestions.hidden = true;
        }
    });
}

function initializeRouteMap() {
    const mapElement = document.getElementById("routeMap");
    if (!mapElement || routeMapInstance) return;

    if (!window.L) {
        const hint = document.getElementById("routeMapHint");
        if (hint) hint.textContent =
            "Map library could not load. Check your internet connection and reload this page.";
        return;
    }

    routeMapInstance = window.L.map(mapElement).setView(
        [12.9716, 77.5946],
        11
    );

    window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(routeMapInstance);

    initializeRouteLocationSearch();

    routeMapInstance.on("click", event => {
        const typeInput = document.getElementById("routePointType");
        const nameInput = document.getElementById("routePointName");
        const hint = document.getElementById("routeMapHint");

        const type = typeInput?.value || "stop";
        const name = String(nameInput?.value || "").trim();

        if (!name) {
            if (hint) hint.textContent =
                "Enter the point name first, then tap the map.";
            nameInput?.focus();
            return;
        }

        if (
            (type === "start" || type === "destination") &&
            routePoints.some(point => point.type === type)
        ) {
            if (hint) hint.textContent =
                `A ${type === "start" ? "starting point" : "destination"} already exists. Remove it before adding another.`;
            return;
        }

        if (routePoints.length >= 100) {
            if (hint) hint.textContent = "Maximum of 100 route points reached.";
            return;
        }

        const point = {
            name,
            type,
            latitude: event.latlng.lat,
            longitude: event.latlng.lng,
            sequence: ++routePointSequence,
            marker: null
        };

        const marker = window.L.marker(event.latlng, {
            draggable: true
        }).addTo(routeMapInstance);

        point.marker = marker;

        marker.on("dragend", () => {
            const position = marker.getLatLng();
            point.latitude = position.lat;
            point.longitude = position.lng;
            updateRouteMapDisplay();
        });

        routePoints.push(point);
        updateRouteMapDisplay();

        if (hint) {
            hint.textContent =
                `${name} added. Select another point type to continue building the route.`;
        }

        nameInput.value = "";
        nameInput.focus();
    });

    const typeInput = document.getElementById("routePointType");
    const hint = document.getElementById("routeMapHint");

    typeInput?.addEventListener("change", () => {
        const labels = {
            start: "starting point",
            stop: "intermediate stop",
            destination: "destination"
        };
        if (hint) {
            hint.textContent =
                `Enter the ${labels[typeInput.value]} name, then tap the map.`;
        }
    });
}

if (createRouteForm) {
    createRouteForm.addEventListener("submit", async event => {
        event.preventDefault();

        if (createRouteButton) {
            createRouteButton.disabled = true;
            createRouteButton.textContent = "Creating route...";
        }

        const formData = new FormData(createRouteForm);
        const points = orderedRoutePoints();

        if (
            !points.length ||
            points[0].type !== "start" ||
            points[points.length - 1].type !== "destination"
        ) {
            showFleetMessage(
                routeFormMessage,
                "Select one starting point first and a destination last on the map."
            );
            if (createRouteButton) {
                createRouteButton.disabled = false;
                createRouteButton.textContent = "Create Route";
            }
            return;
        }

        const stops = points
            .filter(point => point.type === "stop")
            .map((point, index) => ({
                name: point.name,
                latitude: point.latitude,
                longitude: point.longitude,
                order: index + 1
            }));

        const routePointsPayload = points.map((point, index) => ({
            name: point.name,
            type: point.type,
            latitude: point.latitude,
            longitude: point.longitude,
            order: index + 1
        }));

        try {
            const data = await fleetApiRequest("/routes", {
                method: "POST",
                body: JSON.stringify({
                    routeName: formData.get("routeName"),
                    startPoint: formData.get("startPoint"),
                    endPoint: formData.get("endPoint"),
                    stops,
                    routePoints: routePointsPayload
                })
            });

            showFleetMessage(routeFormMessage, data.message, true);
            createRouteForm.reset();
            routePoints.splice(0, routePoints.length);
            routePointSequence = 0;
            updateRouteMapDisplay();
            await loadRoutes();
        } catch (error) {
            showFleetMessage(routeFormMessage, error.message);
        } finally {
            if (createRouteButton) {
                createRouteButton.disabled = false;
                createRouteButton.textContent = "Create Route";
            }
        }
    });
}

if (assignDriverForm) {
    assignDriverForm.addEventListener("submit", async event => {
        event.preventDefault();

        if (assignDriverButton) {
            assignDriverButton.disabled = true;
            assignDriverButton.textContent = "Saving assignment...";
        }

        const formData = new FormData(assignDriverForm);
        const driverId = formData.get("driverId");

        try {
            const data = await fleetApiRequest(
                `/drivers/${encodeURIComponent(driverId)}/assignment`,
                {
                    method: "PATCH",
                    body: JSON.stringify({
                        busId: formData.get("busId"),
                        routeId: formData.get("routeId")
                    })
                }
            );

            showFleetMessage(assignmentMessage, data.message, true);
            await loadDrivers();
            await loadAssignmentDrivers();
            await loadBuses();
        } catch (error) {
            showFleetMessage(assignmentMessage, error.message);
        } finally {
            if (assignDriverButton) {
                assignDriverButton.disabled = false;
                assignDriverButton.textContent = "Save Assignment";
            }
        }
    });
}

if (refreshBusesButton) {
    refreshBusesButton.addEventListener("click", loadBuses);
}

if (refreshRoutesButton) {
    refreshRoutesButton.addEventListener("click", loadRoutes);
}

(async () => {
    await loadAssignmentDrivers();
    await Promise.all([
        loadBuses(),
        loadRoutes()
    ]);
    await loadApprovedStudents();
})();
