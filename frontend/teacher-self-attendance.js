(() => {
    "use strict";

    const API_URL = window.location.origin;
    const $ = id => document.getElementById(id);

    const elements = {
        status: $("teacherAttendanceStatus"),
        date: $("teacherAttendanceDate"),
        capture: $("captureTeacherAttendanceGps"),
        gpsStatus: $("teacherAttendanceGpsStatus"),
        coordinates: $("teacherAttendanceCoordinates"),
        accuracy: $("teacherAttendanceAccuracy"),
        checkIn: $("teacherCheckInBtn"),
        checkOut: $("teacherCheckOutBtn"),
        message: $("teacherAttendanceMessage"),
        month: $("teacherAttendanceMonth"),
        refresh: $("refreshTeacherAttendanceHistory"),
        summary: $("teacherAttendanceSummary"),
        history: $("teacherAttendanceHistory")
    };

    if (!elements.status || !elements.capture) return;

    let attendance = null;
    let capturedGps = null;
    let busy = false;

    function getToken() {
        return sessionStorage.getItem("token");
    }

    function indiaDate() {
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: "Asia/Kolkata",
            year: "numeric",
            month: "2-digit",
            day: "2-digit"
        }).formatToParts(new Date());

        const values = {};
        parts.forEach(part => values[part.type] = part.value);
        return `${values.year}-${values.month}-${values.day}`;
    }

    function formatTime(value) {
        if (!value) return "Not recorded";

        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "Not available";

        return new Intl.DateTimeFormat("en-IN", {
            timeZone: "Asia/Kolkata",
            dateStyle: "medium",
            timeStyle: "short"
        }).format(date);
    }

    function setMessage(message, isError = false) {
        elements.message.textContent = message;
        elements.message.style.color = isError ? "#ff9999" : "#91e9bd";
    }

    async function apiRequest(endpoint, options = {}) {
        const token = getToken();

        if (!token) {
            throw new Error("Your login session is missing. Please log in again.");
        }

        const response = await fetch(`${API_URL}/api${endpoint}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                ...(options.headers || {})
            }
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok || data.success === false) {
            throw new Error(data.message || `Request failed (${response.status}).`);
        }

        return data;
    }

    function getGpsPosition() {
        return new Promise((resolve, reject) => {
            if (!navigator.geolocation) {
                reject(new Error("GPS is not supported by this browser."));
                return;
            }

            navigator.geolocation.getCurrentPosition(
                position => {
                    const gps = {
                        latitude: position.coords.latitude,
                        longitude: position.coords.longitude,
                        accuracy: position.coords.accuracy,
                        gpsTimestamp: position.timestamp
                    };

                    if (!Number.isFinite(gps.accuracy) || gps.accuracy > 30) {
                        reject(new Error(
                            `GPS accuracy is ${Math.round(gps.accuracy)}m. Move to an open area and try again. Accuracy must be 30m or better.`
                        ));
                        return;
                    }

                    resolve(gps);
                },
                error => {
                    const messages = {
                        1: "Location permission denied. Allow location access and try again.",
                        2: "Your GPS location is unavailable. Turn on device location and retry.",
                        3: "GPS request timed out. Please try again."
                    };

                    reject(new Error(messages[error.code] || "Unable to get GPS location."));
                },
                {
                    enableHighAccuracy: true,
                    timeout: 20000,
                    maximumAge: 0
                }
            );
        });
    }

    function updateButtons() {
        if (busy) {
            elements.capture.disabled = true;
            elements.checkIn.disabled = true;
            elements.checkOut.disabled = true;
            elements.refresh.disabled = true;
            return;
        }

        elements.capture.disabled = false;
        elements.refresh.disabled = false;

        const checkedIn = Boolean(attendance && attendance.checkInAt);
        const checkedOut = Boolean(attendance && attendance.checkOutAt);

        elements.checkIn.disabled = checkedIn;
        elements.checkOut.disabled = !checkedIn || checkedOut;
    }

    function renderToday(data) {
        attendance = data.attendance || null;

        elements.date.textContent = `Date: ${data.date || indiaDate()}`;

        if (!attendance) {
            elements.status.textContent = "Not Marked";
            elements.status.style.color = "#f5d58b";
        } else if (attendance.checkOutAt) {
            elements.status.textContent = "Present · Checked Out";
            elements.status.style.color = "#91e9bd";
        } else {
            elements.status.textContent = "Present · Checked In";
            elements.status.style.color = "#91e9bd";
        }

        updateButtons();

        const details = [];

        if (attendance && attendance.checkInAt) {
            details.push(`Check-in: ${formatTime(attendance.checkInAt)}`);
        }

        if (attendance && attendance.checkOutAt) {
            details.push(`Check-out: ${formatTime(attendance.checkOutAt)}`);
        }

        if (details.length) {
            elements.summary.textContent = details.join(" | ");
        }
    }

    async function loadToday() {
        try {
            const data = await apiRequest("/teacher/attendance/today");
            renderToday(data);
        } catch (error) {
            elements.status.textContent = "Unable to load";
            setMessage(error.message, true);
        }
    }

    async function captureGps() {
        busy = true;
        updateButtons();
        elements.gpsStatus.textContent = "Requesting fresh GPS location...";
        capturedGps = null;

        try {
            const gps = await getGpsPosition();
            capturedGps = gps;

            elements.coordinates.textContent =
                `Coordinates: ${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}`;
            elements.accuracy.textContent =
                `GPS accuracy: ${Math.round(gps.accuracy)} metres`;
            elements.gpsStatus.textContent =
                "GPS captured. Check-in/check-out will verify your live location again.";

            setMessage("GPS reading captured successfully.");
        } catch (error) {
            elements.gpsStatus.textContent = "GPS capture failed.";
            setMessage(error.message, true);
        } finally {
            busy = false;
            updateButtons();
        }
    }

    async function submitAttendance(action) {
        if (busy) return;

        busy = true;
        updateButtons();

        const button = action === "check-in" ? elements.checkIn : elements.checkOut;
        const originalText = button.textContent;
        button.textContent = "Verifying GPS...";

        try {
            elements.gpsStatus.textContent = "Getting a fresh GPS reading...";
            const gps = await getGpsPosition();

            elements.coordinates.textContent =
                `Coordinates: ${gps.latitude.toFixed(6)}, ${gps.longitude.toFixed(6)}`;
            elements.accuracy.textContent =
                `GPS accuracy: ${Math.round(gps.accuracy)} metres`;

            elements.gpsStatus.textContent = "Checking College Office geofence...";

            const data = await apiRequest(
                `/teacher/attendance/${action}`,
                {
                    method: "POST",
                    body: JSON.stringify(gps)
                }
            );

            setMessage(data.message || "Attendance updated successfully.");
            elements.gpsStatus.textContent =
                `College Office verification successful. Distance: ${Math.round(data.distanceMetres)} metres.`;

            await loadToday();
            await loadHistory();
        } catch (error) {
            setMessage(error.message, true);
            elements.gpsStatus.textContent = "Location verification was not completed.";
        } finally {
            busy = false;
            button.textContent = originalText;
            updateButtons();
        }
    }

    function addHistoryRow(record) {
        const row = document.createElement("article");
        row.className = "attendance-history-row";

        const heading = document.createElement("strong");
        heading.textContent = record.date || "Unknown date";

        const status = document.createElement("p");
        status.textContent = record.status || "Not available";

        const checkIn = document.createElement("p");
        checkIn.textContent = `Check-in: ${formatTime(record.checkInAt)}`;

        const checkOut = document.createElement("p");
        checkOut.textContent = `Check-out: ${formatTime(record.checkOutAt)}`;

        row.append(heading, status, checkIn, checkOut);
        elements.history.appendChild(row);
    }

    async function loadHistory() {
        const month = elements.month.value || indiaDate().slice(0, 7);

        elements.history.textContent = "Loading attendance history...";
        elements.summary.textContent = "Loading monthly summary...";

        try {
            const data = await apiRequest(
                `/teacher/attendance/history?month=${encodeURIComponent(month)}`
            );

            const records = Array.isArray(data.records) ? data.records : [];
            elements.history.replaceChildren();

            const presentDays = records.filter(
                record => record.status === "Present"
            ).length;

            elements.summary.textContent =
                `Month: ${month} | Present days: ${presentDays}`;

            if (!records.length) {
                elements.history.textContent = "No attendance records found for this month.";
                return;
            }

            records.forEach(addHistoryRow);
        } catch (error) {
            elements.history.textContent = error.message;
            setMessage(error.message, true);
        }
    }

    elements.capture.addEventListener("click", captureGps);
    elements.checkIn.addEventListener("click", () => submitAttendance("check-in"));
    elements.checkOut.addEventListener("click", () => submitAttendance("check-out"));
    elements.refresh.addEventListener("click", loadHistory);
    elements.month.addEventListener("change", loadHistory);

    elements.month.value = indiaDate().slice(0, 7);

    loadToday();
    loadHistory();
})();
