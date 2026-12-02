const CAMPUS = {
    name: "Don Bosco Institute of Technology",
    shortName: "DBIT Bengaluru",
    latitude: 12.88184,
    longitude: 77.44449
};

let campusMap = null;
let campusMarker = null;
let studentMarker = null;
let accuracyCircle = null;
let gpsWatchId = null;
let liveTrackingActive = false;

let places = [];
let classroomMarkers = [];

const $ = id => document.getElementById(id);

function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value;
}

function setLocationStatus(title, details, accuracy = "GPS: OFF") {
    setText("locationStatus", title);
    setText("locationDetails", details);
    setText("accuracyBadge", accuracy);
}

function createCampusIcon() {
    return L.divIcon({
        className: "campus-marker-wrapper",
        html: `
            <div style="
                width:42px;height:42px;
                display:grid;place-items:center;
                background:#047857;
                border:3px solid white;
                border-radius:50% 50% 50% 5px;
                transform:rotate(-45deg);
                box-shadow:0 4px 14px rgba(0,0,0,.25);
            ">
                <span style="transform:rotate(45deg);font-size:19px">🏫</span>
            </div>
        `,
        iconSize: [42, 42],
        iconAnchor: [21, 42],
        popupAnchor: [0, -40]
    });
}

function createStudentIcon() {
    return L.divIcon({
        className: "student-marker-wrapper",
        html: `
            <div style="
                width:23px;height:23px;
                background:#2563EB;
                border:4px solid white;
                border-radius:50%;
                box-shadow:0 0 0 7px rgba(37,99,235,.20);
            "></div>
        `,
        iconSize: [23, 23],
        iconAnchor: [11, 11]
    });
}

function initializeMap() {
    if (campusMap) return true;

    if (!window.L) {
        setLocationStatus(
            "Map library unavailable",
            "Please check your internet connection and reload the page."
        );
        return false;
    }

    campusMap = L.map("campusMap", {
        zoomControl: true,
        scrollWheelZoom: true
    }).setView(
        [CAMPUS.latitude, CAMPUS.longitude],
        17
    );

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 20,
        attribution: "&copy; OpenStreetMap contributors"
    }).addTo(campusMap);

    campusMarker = L.marker(
        [CAMPUS.latitude, CAMPUS.longitude],
        { icon: createCampusIcon() }
    ).addTo(campusMap);

    campusMarker.bindPopup(`
        <strong>${CAMPUS.shortName}</strong><br>
        ${CAMPUS.description}<br>
        <small>Approximate campus centre</small>
    `);

    campusMarker.openPopup();

    renderPlaces();

    setTimeout(() => campusMap.invalidateSize(), 200);

    return true;
}

function renderPlaces(filter = "") {
    const list = $("placesList");
    if (!list) return;

    const query = filter.trim().toLowerCase();

    const filtered = places.filter(place =>
        `${place.name} ${place.category} ${place.description}`
            .toLowerCase()
            .includes(query)
    );

    list.replaceChildren();
    setText("placeCount", filtered.length);

    if (!filtered.length) {
        const empty = document.createElement("p");
        empty.className = "loading-message";
        empty.textContent = "No matching campus locations found.";
        list.appendChild(empty);
        return;
    }

    filtered.forEach(place => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "place-item";

        const icon = document.createElement("span");
        icon.className = "place-icon";
        icon.textContent = place.icon;

        const info = document.createElement("span");
        info.className = "place-info";

        const name = document.createElement("strong");
        name.textContent = place.name;

        const category = document.createElement("small");
        category.textContent = place.category;

        info.append(name, category);

        const walkingButton = document.createElement("button");
        walkingButton.type = "button";
        walkingButton.className = "walking-directions-btn";
        walkingButton.textContent = "🚶 Get Walking Directions";

        walkingButton.addEventListener("click", event => {
            event.stopPropagation();

            const destination =
                `${place.latitude},${place.longitude}`;

            let url =
                `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}&travelmode=walking`;

            if (studentMarker) {
                const current = studentMarker.getLatLng();
                const origin = `${current.lat},${current.lng}`;
                url += `&origin=${encodeURIComponent(origin)}`;
            }

            window.open(url, "_blank", "noopener,noreferrer");
        });

        info.appendChild(walkingButton);
        button.append(icon, info);

        button.addEventListener("click", () => {
            campusMap.setView(
                [place.latitude, place.longitude],
                19,
                { animate: true }
            );

            const item = classroomMarkers.find(
                entry => entry.id === place.id
            );

            if (item) item.marker.openPopup();
        });

        list.appendChild(button);
    });
}


function renderClassroomMarkers() {
    classroomMarkers.forEach(item => campusMap.removeLayer(item.marker));
    classroomMarkers = [];

    places.forEach(place => {
        const marker = L.marker([
            place.latitude,
            place.longitude
        ]).addTo(campusMap);

        const popup = document.createElement("div");
        const title = document.createElement("strong");
        title.textContent = place.name;

        const details = document.createElement("div");
        details.textContent =
            `${place.category} · ${place.description}`;

        popup.append(title, details);
        marker.bindPopup(popup);

        classroomMarkers.push({
            id: place.id,
            marker
        });
    });
}

async function loadCampusPlaces() {
    const list = $("placesList");
    const token = sessionStorage.getItem("token");

    if (!token) {
        setLocationStatus(
            "Student login required",
            "Sign in to CampusOS to view registered classrooms."
        );
        renderPlaces();
        return;
    }

    if (list) {
        const loading = document.createElement("p");
        loading.className = "loading-message";
        loading.textContent = "Loading registered campus locations...";
        list.replaceChildren(loading);
    }

    try {
        const response = await fetch("/api/student/classrooms", {
            headers: {
                Authorization: `Bearer ${token}`
            }
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(
                result.message || "Unable to load campus locations."
            );
        }

        places = (Array.isArray(result.venues) ? result.venues : [])
            .filter(place => {
                const lat = Number(place.latitude);
                const lng = Number(place.longitude);

                return Number.isFinite(lat) &&
                    Number.isFinite(lng) &&
                    lat >= -90 && lat <= 90 &&
                    lng >= -180 && lng <= 180;
            })
            .map(place => ({
                id: place.id,
                name: place.classroomName || "Unnamed classroom",
                category: place.venueType || "Classroom",
                icon: place.venueType === "Laboratory" ? "🧪" :
                      place.venueType === "Auditorium" ? "🎤" : "🏫",
                latitude: Number(place.latitude),
                longitude: Number(place.longitude),
                description:
                    `${place.building || "Building not specified"} · ${place.floor || "Floor not specified"}`
            }));

        renderPlaces();
        renderClassroomMarkers();

        setLocationStatus(
            "Campus locations loaded",
            `${places.length} active registered location(s) available.`
        );

    } catch (error) {
        console.error("Campus location loading error:", error);
        places = [];
        renderPlaces();
        renderClassroomMarkers();

        setLocationStatus(
            "Campus locations unavailable",
            error.message || "Check your connection and reload the page."
        );
    }
}

function locateStudent() {
    if (!initializeMap()) return;

    if (!navigator.geolocation) {
        setLocationStatus(
            "GPS not supported",
            "This browser does not support device location."
        );
        return;
    }

    const button = $("locateMeBtn");
    button.disabled = true;
    button.textContent = "Locating...";

    setLocationStatus(
        "Requesting location permission",
        "Please allow location access when your phone asks."
    );

    navigator.geolocation.getCurrentPosition(
        position => {
            button.disabled = false;
            button.innerHTML = "<span>◎</span> Locate Me";

            const latitude = position.coords.latitude;
            const longitude = position.coords.longitude;
            const accuracy = Math.round(position.coords.accuracy);

            if (
                !Number.isFinite(latitude) ||
                !Number.isFinite(longitude) ||
                latitude < -90 || latitude > 90 ||
                longitude < -180 || longitude > 180
            ) {
                setLocationStatus(
                    "Invalid GPS result",
                    "Your device returned invalid coordinates."
                );
                return;
            }

            const location = [latitude, longitude];

            if (studentMarker) {
                studentMarker.setLatLng(location);
            } else {
                studentMarker = L.marker(location, {
                    icon: createStudentIcon()
                }).addTo(campusMap);
            }

            studentMarker.bindPopup(
                "<strong>Your current location</strong><br>" +
                `Accuracy: approximately ${accuracy} metres`
            ).openPopup();

            if (accuracyCircle) {
                accuracyCircle.setLatLng(location);
                accuracyCircle.setRadius(accuracy);
            } else {
                accuracyCircle = L.circle(location, {
                    radius: accuracy,
                    color: "#2563EB",
                    fillColor: "#60A5FA",
                    fillOpacity: 0.12,
                    weight: 2
                }).addTo(campusMap);
            }

            campusMap.setView(location, 18, { animate: true });

            setLocationStatus(
                "Your location found",
                `Latitude: ${latitude.toFixed(6)} | Longitude: ${longitude.toFixed(6)}. This location is displayed on this page only.`,
                `GPS: ±${accuracy} m`
            );
        },
        error => {
            button.disabled = false;
            button.innerHTML = "<span>◎</span> Locate Me";

            const messages = {
                1: "Location permission was denied. Allow location access in browser settings.",
                2: "Your device could not determine its location. Check GPS and try again.",
                3: "Location request timed out. Please try again."
            };

            setLocationStatus(
                "Unable to get location",
                messages[error.code] || "An unknown location error occurred."
            );
        },
        {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 0
        }
    );
}


function updateLiveStudentLocation(position) {
    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    const accuracy = Math.round(position.coords.accuracy);

    if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 || latitude > 90 ||
        longitude < -180 || longitude > 180
    ) {
        setLocationStatus("Invalid GPS result", "Your device returned invalid coordinates.");
        return;
    }

    const location = [latitude, longitude];

    if (studentMarker) {
        studentMarker.setLatLng(location);
    } else {
        studentMarker = L.marker(location, {
            icon: createStudentIcon()
        }).addTo(campusMap);
    }

    studentMarker.bindPopup(
        `<strong>Your live location</strong><br>Accuracy: approximately ${accuracy} metres`
    );

    if (accuracyCircle) {
        accuracyCircle.setLatLng(location);
        accuracyCircle.setRadius(accuracy);
    } else {
        accuracyCircle = L.circle(location, {
            radius: accuracy,
            color: "#2563EB",
            fillColor: "#60A5FA",
            fillOpacity: 0.12,
            weight: 2
        }).addTo(campusMap);
    }

    setLocationStatus(
        "Live GPS tracking active",
        `Latitude: ${latitude.toFixed(6)} | Longitude: ${longitude.toFixed(6)}. Location stays on this page.`,
        `GPS: ±${accuracy} m`
    );
}

function stopLiveTracking() {
    if (gpsWatchId !== null) {
        navigator.geolocation.clearWatch(gpsWatchId);
        gpsWatchId = null;
    }

    liveTrackingActive = false;

    const button = $("liveTrackingBtn");
    if (button) {
        button.textContent = "▶ Start Live Tracking";
        button.setAttribute("aria-pressed", "false");
    }

    setLocationStatus(
        "Live GPS tracking stopped",
        "Your last location remains on the map. No further GPS updates will be requested."
    );
}

function startLiveTracking() {
    if (!navigator.geolocation) {
        setLocationStatus("GPS not supported", "This browser does not support device location.");
        return;
    }

    if (!initializeMap()) return;

    if (gpsWatchId !== null) {
        navigator.geolocation.clearWatch(gpsWatchId);
        gpsWatchId = null;
    }

    liveTrackingActive = true;

    const button = $("liveTrackingBtn");
    if (button) {
        button.textContent = "■ Stop Live Tracking";
        button.setAttribute("aria-pressed", "true");
    }

    setLocationStatus(
        "Starting live GPS tracking",
        "Waiting for your phone's next GPS reading..."
    );

    gpsWatchId = navigator.geolocation.watchPosition(
        updateLiveStudentLocation,
        error => {
            const messages = {
                1: "Location permission was denied. Allow location access in browser settings.",
                2: "Your device could not determine its location. Check GPS and try again.",
                3: "GPS update timed out. Waiting for another update."
            };

            setLocationStatus(
                "Live GPS update problem",
                messages[error.code] || "An unknown GPS error occurred."
            );

            if (error.code === 1) stopLiveTracking();
        },
        {
            enableHighAccuracy: true,
            timeout: 20000,
            maximumAge: 3000
        }
    );
}

function resetMap() {
    if (!initializeMap()) return;

    campusMap.setView(
        [CAMPUS.latitude, CAMPUS.longitude],
        17,
        { animate: true }
    );

    campusMarker.openPopup();
}

$("locateMeBtn")?.addEventListener("click", locateStudent);
$("resetMapBtn")?.addEventListener("click", resetMap);

$("placeSearch")?.addEventListener("input", event => {
    renderPlaces(event.target.value);
});

if (initializeMap()) {
    setLocationStatus(
        "Campus map ready",
        "Tap Locate Me to display your current position. GPS permission is requested only when you tap the button."
    );

    loadCampusPlaces();
}
