// CAMPUSOS - STUDENT CAMPUS LOCATION SHARING
(() => {
    "use strict";

    const API_URL = window.location.origin;
    const token = sessionStorage.getItem("token");
    const role = sessionStorage.getItem("userRole");

    const $ = id => document.getElementById(id);

    let sharingEnabled = false;
    let gpsWatchId = null;
    let updateInProgress = false;
    let sessionVersion = 0;

    const consentCheckbox = $("locationConsent");
    const enableButton = $("enableSharingBtn");
    const revokeButton = $("revokeSharingBtn");

    if (!token || role !== "Student") {
        alert("Please log in using your student account.");
        window.location.href = "index.html";
        return;
    }

    async function apiRequest(path, options = {}) {
        const response = await fetch(`${API_URL}${path}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                ...(options.headers || {})
            }
        });

        const result = await response.json();

        if (!response.ok) {
            throw new Error(result.message || "Request failed.");
        }

        return result;
    }

    function setMessage(message, isError = false) {
        const element = $("actionMessage");
        element.textContent = message;
        element.classList.toggle("error", isError);
    }

    function setGpsStatus(title, details) {
        $("gpsStatus").textContent = title;
        $("gpsDetails").textContent = details;
    }

    function updateSharingUI() {
        $("sharingStatus").textContent = sharingEnabled
            ? "Location sharing enabled"
            : "Location sharing disabled";

        $("sharingBadge").textContent = sharingEnabled
            ? "ENABLED"
            : "DISABLED";

        $("sharingBadge").classList.toggle("enabled", sharingEnabled);

        $("statusDescription").textContent = sharingEnabled
            ? "Your assigned teachers may see your latest location while this page is open and visible."
            : "Your location is not being shared. Enable it only if you want to share it.";

        consentCheckbox.checked = false;
        consentCheckbox.disabled = sharingEnabled;

        enableButton.hidden = sharingEnabled;
        enableButton.disabled = sharingEnabled;

        revokeButton.hidden = !sharingEnabled;

        if (sharingEnabled) {
            setMessage("You can revoke permission at any time.");
        }
    }

    function stopGpsTracking() {
        sessionVersion++;

        if (gpsWatchId !== null && navigator.geolocation) {
            navigator.geolocation.clearWatch(gpsWatchId);
            gpsWatchId = null;
        }

        updateInProgress = false;
    }

    async function sendLocation(position, version) {
        if (
            !sharingEnabled ||
            !document.visibilityState ||
            document.visibilityState !== "visible" ||
            version !== sessionVersion ||
            updateInProgress
        ) {
            return;
        }

        const latitude = position.coords.latitude;
        const longitude = position.coords.longitude;
        const accuracy = position.coords.accuracy;

        if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            !Number.isFinite(accuracy) ||
            accuracy > 100
        ) {
            setGpsStatus(
                "GPS accuracy insufficient",
                `Current accuracy: ±${Math.round(accuracy)} m. Waiting for a better reading.`
            );
            return;
        }

        updateInProgress = true;

        try {
            await apiRequest("/api/student/campus-location", {
                method: "POST",
                body: JSON.stringify({
                    latitude,
                    longitude,
                    accuracy
                })
            });

            if (version !== sessionVersion || !sharingEnabled) return;

            setGpsStatus(
                "Location shared successfully",
                `GPS accuracy: ±${Math.round(accuracy)} metres. Last update: ${new Date().toLocaleTimeString("en-IN")}.`
            );
        } catch (error) {
            if (version === sessionVersion) {
                setGpsStatus("Location update failed", error.message);
            }
        } finally {
            updateInProgress = false;
        }
    }

    function startGpsTracking() {
        if (!sharingEnabled || gpsWatchId !== null) return;

        if (document.visibilityState !== "visible") return;

        if (!navigator.geolocation) {
            setGpsStatus(
                "GPS unavailable",
                "Your browser does not support device location."
            );
            return;
        }

        const version = ++sessionVersion;

        setGpsStatus(
            "Waiting for GPS",
            "Allow location permission and wait for a GPS reading."
        );

        gpsWatchId = navigator.geolocation.watchPosition(
            position => sendLocation(position, version),
            error => {
                if (version !== sessionVersion) return;

                const messages = {
                    1: "Location permission denied. Allow location access in browser settings.",
                    2: "Your device could not determine your location. Check GPS.",
                    3: "GPS request timed out. Waiting for another reading."
                };

                setGpsStatus(
                    "GPS update problem",
                    messages[error.code] || "Unable to read device location."
                );

                if (error.code === 1) {
                    stopGpsTracking();
                }
            },
            {
                enableHighAccuracy: true,
                timeout: 20000,
                maximumAge: 5000
            }
        );
    }

    async function loadSharingStatus() {
        try {
            const result = await apiRequest(
                "/api/student/campus-location-sharing"
            );

            sharingEnabled = result.sharingEnabled === true;
            updateSharingUI();

            if (sharingEnabled) {
                setGpsStatus(
                    "Sharing is enabled",
                    "Waiting for this page to obtain a fresh GPS reading."
                );
                startGpsTracking();
            } else {
                setGpsStatus(
                    "GPS not started",
                    "GPS will be requested only after you enable sharing."
                );
            }
        } catch (error) {
            $("sharingStatus").textContent = "Unable to load status";
            $("sharingBadge").textContent = "ERROR";
            enableButton.disabled = true;
            setMessage(error.message, true);
        }
    }

    consentCheckbox.addEventListener("change", () => {
        enableButton.disabled =
            sharingEnabled || !consentCheckbox.checked;
    });

    enableButton.addEventListener("click", async () => {
        if (!consentCheckbox.checked || sharingEnabled) return;

        enableButton.disabled = true;
        setMessage("Saving your consent...");

        try {
            await apiRequest(
                "/api/student/campus-location-sharing/enable",
                {
                    method: "POST",
                    body: JSON.stringify({ consent: true })
                }
            );

            sharingEnabled = true;
            updateSharingUI();

            setGpsStatus(
                "Starting GPS",
                "Your consent is saved. Waiting for your device GPS."
            );

            if (document.visibilityState === "visible") {
                startGpsTracking();
            }
        } catch (error) {
            setMessage(error.message, true);
            enableButton.disabled = false;
        }
    });

    revokeButton.addEventListener("click", async () => {
        const confirmed = confirm(
            "Revoke location-sharing permission? Your saved location will be deleted."
        );

        if (!confirmed) return;

        revokeButton.disabled = true;
        stopGpsTracking();
        setMessage("Revoking permission...");

        try {
            await apiRequest(
                "/api/student/campus-location-sharing/revoke",
                {
                    method: "POST",
                    body: JSON.stringify({})
                }
            );

            sharingEnabled = false;
            updateSharingUI();

            setGpsStatus(
                "GPS tracking stopped",
                "Your sharing permission has been revoked and your saved location deleted."
            );

            setMessage("Permission revoked successfully.");
        } catch (error) {
            setMessage(
                `${error.message} Please check your connection and try again.`,
                true
            );

            if (sharingEnabled && document.visibilityState === "visible") {
                startGpsTracking();
            }
        } finally {
            revokeButton.disabled = false;
        }
    });

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
            stopGpsTracking();
            setGpsStatus(
                "GPS paused",
                "This page is hidden. No new GPS updates are being requested."
            );
        } else if (sharingEnabled) {
            startGpsTracking();
        }
    });

    window.addEventListener("pagehide", stopGpsTracking);

    loadSharingStatus();
})();
