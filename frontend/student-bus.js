import {
    createCampusBusIcon,
    animateCampusBusMarker
} from "./bus-live-marker.js";
import { getRoadRoute } from "./bus-road-routing.js";

const API = "/api/bus";
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");

let busMap = null;
let routeLine = null;
let studentRouteRenderRequestId = 0;
let routeOutline = null;
let routeMarkers = [];
let busMarker = null;
let assignedData = null;
let refreshBusy = false;

function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value ?? "--";
}

function showMessage(message) {
    setText("busMessage", message);
}

function formatDate(value) {
    if (!value) return "Not available";

    let date;

    if (typeof value.toDate === "function") {
        date = value.toDate();
    } else if (value._seconds != null) {
        date = new Date(value._seconds * 1000);
    } else if (value.seconds != null) {
        date = new Date(value.seconds * 1000);
    } else {
        date = new Date(value);
    }

    return Number.isNaN(date.getTime())
        ? "Not available"
        : date.toLocaleString();
}

async function apiRequest() {
    const response = await fetch(`${API}/student/me`, {
        headers: {
            Authorization: `Bearer ${token}`
        }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success !== true) {
        throw new Error(data.message || "Unable to load bus information.");
    }

    return data;
}

function initializeMap() {
    if (busMap || !window.L) return;

    busMap = L.map("busMap").setView([0, 0], 2);

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
    });
}

function renderRoute(route) {
    initializeMap();
    if (!busMap) return;

    routeMarkers.forEach(marker => marker.remove());
    routeMarkers = [];

    if (routeLine) {
        routeLine.remove();
        routeLine = null;
    }

    if (routeOutline) {
        routeOutline.remove();
        routeOutline = null;
    }

    const points = Array.isArray(route.routePoints)
        ? route.routePoints.filter(point => {
            const lat = Number(point.latitude);
            const lng = Number(point.longitude);

            return Number.isFinite(lat) &&
                Number.isFinite(lng) &&
                lat >= -90 && lat <= 90 &&
                lng >= -180 && lng <= 180;
        })
        : [];

    if (points.length < 2) {
        setText("gpsMessage",
            "Route map coordinates are not available yet.");
        return;
    }

    const coordinates = points.map(point => [
        Number(point.latitude),
        Number(point.longitude)
    ]);

    const renderRequestId = ++studentRouteRenderRequestId;

    // Draw a temporary route while OSRM calculates the road geometry.
    routeOutline = L.polyline(coordinates, {
        color: "#FFFFFF",
        weight: 12,
        opacity: 1,
        lineCap: "round",
        lineJoin: "round"
    }).addTo(busMap);

    routeLine = L.polyline(coordinates, {
        color: "#047857",
        weight: 7,
        opacity: 0.75,
        dashArray: "8 7",
        lineCap: "round",
        lineJoin: "round"
    }).addTo(busMap);

    busMap.fitBounds(L.latLngBounds(coordinates), {
        padding: [45, 45],
        maxZoom: 16
    });

    getRoadRoute(points.map(point => ({
        latitude: Number(point.latitude),
        longitude: Number(point.longitude)
    }))).then(roadRoute => {
        if (renderRequestId !== studentRouteRenderRequestId || !busMap) {
            return;
        }

        routeLine?.remove();
        routeOutline?.remove();

        routeOutline = L.polyline(roadRoute.coordinates, {
            color: "#FFFFFF",
            weight: 12,
            opacity: 1,
            lineCap: "round",
            lineJoin: "round"
        }).addTo(busMap);

        routeLine = L.polyline(roadRoute.coordinates, {
            color: "#047857",
            weight: 7,
            opacity: 0.95,
            lineCap: "round",
            lineJoin: "round"
        }).addTo(busMap);

        busMap.fitBounds(routeLine.getBounds(), {
            padding: [45, 45],
            maxZoom: 16
        });

        setText(
            "gpsMessage",
            "Road route: " +
            (roadRoute.distance / 1000).toFixed(2) +
            " km · approximately " +
            Math.round(roadRoute.duration / 60) +
            " minutes."
        );
    }).catch(error => {
        if (renderRequestId !== studentRouteRenderRequestId) return;
        console.warn("Student bus road routing failed:", error);
        setText(
            "gpsMessage",
            "Road routing unavailable. Showing the temporary route."
        );
    });

    points.forEach((point, index) => {
        const type = String(point.type || "").toLowerCase();

        const isStart = type === "start" || index === 0;
        const isDestination =
            type === "destination" || index === points.length - 1;

        const color = isStart
            ? "#047857"
            : isDestination
                ? "#DC2626"
                : "#D97706";

        const label = isStart
            ? "S"
            : isDestination
                ? "D"
                : String(index);

        const icon = L.divIcon({
            className: "campus-route-pin",
            html: `
                <div style="
                    width:34px;
                    height:34px;
                    display:flex;
                    align-items:center;
                    justify-content:center;
                    background:${color};
                    color:white;
                    border:3px solid white;
                    border-radius:50% 50% 50% 5px;
                    transform:rotate(-45deg);
                    box-shadow:0 3px 9px rgba(0,0,0,.28);
                    font-weight:800;
                    font-size:13px;
                ">
                    <span style="transform:rotate(45deg)">${label}</span>
                </div>
            `,
            iconSize: [34, 34],
            iconAnchor: [17, 30],
            popupAnchor: [0, -30]
        });

        const marker = L.marker(coordinates[index], {
            icon,
            zIndexOffset: 500
        }).addTo(busMap);

        marker.bindPopup(
            `<strong>${index + 1}. ${String(point.name || "Route point")}</strong><br>${isStart ? "Starting Point" : isDestination ? "Destination" : "Bus Stop"}`
        );

        routeMarkers.push(marker);
    });

    setTimeout(() => busMap?.invalidateSize(), 250);
}


function renderAssignment(data) {
    assignedData = data;

    setText("studentName",
        `Welcome, ${data.student?.name || "Student"}!`);

    setText("studentRegistration",
        data.student?.registrationNumber || "Registration not available");

    setText("busName", data.bus?.busName || "Campus Bus");
    setText("busNumber", data.bus?.registrationNumber || "--");

    setText("driverName",
        data.driver?.name || "Driver not assigned");

    const phone = document.getElementById("driverPhone");

    if (phone) {
        const number = String(data.driver?.phone || "").trim();
        phone.textContent = number || "Not available";

        if (number) {
            phone.href = `tel:${number.replace(/[^\d+]/g, "")}`;
        } else {
            phone.removeAttribute("href");
        }
    }

    const route = data.route || {};

    setText("routeName", route.routeName || "Assigned Route");
    setText("routeStart", route.startPoint || "--");
    setText("routeEnd", route.endPoint || "--");

    const stopsElement = document.getElementById("routeStops");

    if (stopsElement) {
        stopsElement.replaceChildren();

        const stops = Array.isArray(route.routePoints)
            ? route.routePoints.filter(point =>
                String(point.type || "").toLowerCase() === "stop"
            )
            : Array.isArray(route.stops)
                ? route.stops
                : [];

        if (!stops.length) {
            const message = document.createElement("p");
            message.textContent = "No intermediate stops listed.";
            stopsElement.appendChild(message);
        } else {
            stops.forEach((stop, index) => {
                const item = document.createElement("div");
                item.className = "stop-item";

                const name = document.createElement("strong");
                name.textContent =
                    typeof stop === "string"
                        ? stop
                        : stop.name || `Stop ${index + 1}`;

                item.appendChild(name);
                stopsElement.appendChild(item);
            });
        }
    }

    const section = document.getElementById("assignmentSection");
    if (section) section.hidden = false;

    const messageCard = document.getElementById("messageCard");
    if (messageCard) messageCard.hidden = true;

    renderRoute(route);
    renderTrip(data.trip);
}

function renderTrip(trip) {
    const status = trip?.status || "not started";

    setText("tripStatus",
        status === "active" ? "Trip Active" : "Trip Not Started");

    const gpsStatus = document.getElementById("gpsStatus");

    if (!trip?.latestLocation) {
        setText("gpsAccuracy", "--");
        setText("gpsUpdated", "--");
        setText("gpsMessage",
            "Waiting for the driver to start a trip and share GPS.");

        if (gpsStatus) gpsStatus.textContent = "Waiting for GPS";
        return;
    }

    const location = trip.latestLocation;
    const latitude = Number(location.latitude);
    const longitude = Number(location.longitude);

    if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 ||
        longitude < -180 || longitude > 180
    ) {
        setText("gpsMessage", "The latest GPS coordinates are invalid.");
        return;
    }

    setText("gpsAccuracy",
        Number.isFinite(Number(location.accuracy))
            ? `${Math.round(Number(location.accuracy))} metres`
            : "Unavailable");

    setText("gpsUpdated", formatDate(location.recordedAt));

    if (gpsStatus) gpsStatus.textContent = "Live GPS available";

    setText("gpsMessage",
        "Showing the driver's latest reported bus location.");

    const position = [latitude, longitude];

    if (!busMap) initializeMap();
    if (!busMap) return;

    if (!busMarker) {
        busMarker = L.marker(position, {
            icon: createCampusBusIcon(L),
            zIndexOffset: 1000
        }).addTo(busMap);

        busMarker.bindPopup("CampusOS — Live College Bus");
        busMap.setView(position, 15);
    } else {
        animateCampusBusMarker(
            busMarker,
            position,
            "student-live-bus",
            1800
        );
    }
}

async function refreshBusData() {
    if (refreshBusy) return;
    refreshBusy = true;

    try {
        const data = await apiRequest();

        if (!data.assigned) {
            const section = document.getElementById("assignmentSection");
            if (section) section.hidden = true;

            const messageCard = document.getElementById("messageCard");
            if (messageCard) messageCard.hidden = false;

            showMessage(
                data.message || "No bus has been assigned to your account yet."
            );
            return;
        }

        if (!assignedData) {
            renderAssignment(data);
        } else {
            renderTrip(data.trip);
        }
    } catch (error) {
        console.error("Student Bus error:", error);

        const assignmentSection = document.getElementById("assignmentSection");
        if (assignmentSection) assignmentSection.hidden = true;

        const messageCard = document.getElementById("messageCard");
        if (messageCard) messageCard.hidden = false;

        showMessage(
            error.message || "Unable to load your bus information. Please try again."
        );
    } finally {
        refreshBusy = false;
    }
}

if (!token || role !== "Student") {
    showMessage("Please log in using your Student account.");
} else {
    refreshBusData();
    window.setInterval(refreshBusData, 10000);
}
