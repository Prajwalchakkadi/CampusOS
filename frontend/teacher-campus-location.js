// CAMPUSOS - TEACHER STUDENT LOCATION MONITOR
(() => {
    "use strict";

    const API_URL = window.location.origin;
    const token = sessionStorage.getItem("token");
    const role = sessionStorage.getItem("userRole");

    const $ = id => document.getElementById(id);

    const refreshButton = $("refreshStudentLocations");
    const studentList = $("studentLocationList");
    const message = $("locationMonitorMessage");

    let refreshTimer = null;
    let loading = false;

    if (!token || role !== "Teacher") {
        message.textContent = "Please log in using your teacher account.";
        refreshButton.disabled = true;
        return;
    }

    const statusDetails = {
        sharing: {
            label: "Sharing location",
            className: "sharing",
            description: "Fresh GPS location available."
        },
        "not-sharing": {
            label: "Not sharing",
            className: "not-sharing",
            description: "Student has not enabled location sharing."
        },
        stale: {
            label: "Location stale",
            className: "stale",
            description: "The latest GPS reading is older than 2 minutes."
        },
        "waiting-for-location": {
            label: "Waiting for GPS",
            className: "waiting",
            description: "Consent enabled. Waiting for the first GPS update."
        }
    };

    function createElement(tag, className, text) {
        const element = document.createElement(tag);

        if (className) element.className = className;
        if (text !== undefined) element.textContent = text;

        return element;
    }

    function formatUpdatedAt(value) {
        if (!value) return "No GPS update recorded";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return "Update time unavailable";
        }

        return `Last update: ${date.toLocaleString("en-IN")}`;
    }

    function renderStudent(student) {
        const card = createElement("article", "student-location-card");

        const header = createElement("div", "student-location-card-header");
        const identity = createElement("div", "student-location-identity");

        identity.appendChild(
            createElement("h4", "", student.studentName || "Student")
        );

        const classDetails = [
            student.className,
            student.section ? `Section ${student.section}` : ""
        ].filter(Boolean).join(" · ");

        identity.appendChild(
            createElement("p", "student-location-class",
                classDetails || "Class details unavailable")
        );

        const status = statusDetails[student.locationStatus] || {
            label: "Unknown status",
            className: "unknown",
            description: "Location status unavailable."
        };

        const badge = createElement(
            "span",
            `student-location-badge ${status.className}`,
            status.label
        );

        header.append(identity, badge);
        card.appendChild(header);

        card.appendChild(
            createElement("p", "student-location-description", status.description)
        );

        if (student.locationStatus === "sharing" && student.location) {
            const location = student.location;
            const latitude = Number(location.latitude);
            const longitude = Number(location.longitude);
            const accuracy = Number(location.accuracy);

            if (
                Number.isFinite(latitude) &&
                Number.isFinite(longitude) &&
                latitude >= -90 && latitude <= 90 &&
                longitude >= -180 && longitude <= 180 &&
                Number.isFinite(accuracy) && accuracy >= 0
            ) {
                const coordinates = createElement(
                    "div",
                    "student-location-coordinates"
                );

                coordinates.appendChild(
                    createElement(
                        "p",
                        "",
                        `Latitude: ${latitude.toFixed(6)}`
                    )
                );

                coordinates.appendChild(
                    createElement(
                        "p",
                        "",
                        `Longitude: ${longitude.toFixed(6)}`
                    )
                );

                coordinates.appendChild(
                    createElement(
                        "p",
                        "",
                        `GPS accuracy: ±${Math.round(accuracy)} metres`
                    )
                );

                const mapLink = createElement(
                    "a",
                    "student-location-map-link",
                    "Open fresh location in map ↗"
                );

                mapLink.href =
                    `https://www.google.com/maps?q=${latitude},${longitude}`;

                mapLink.target = "_blank";
                mapLink.rel = "noopener noreferrer";

                coordinates.appendChild(mapLink);
                card.appendChild(coordinates);
            } else {
                card.appendChild(
                    createElement(
                        "p",
                        "student-location-description",
                        "The location coordinates could not be validated."
                    )
                );
            }
        }

        card.appendChild(
            createElement(
                "p",
                "student-location-updated",
                formatUpdatedAt(student.lastUpdatedAt)
            )
        );

        return card;
    }

    function renderStudents(students) {
        studentList.replaceChildren();

        if (!students.length) {
            studentList.appendChild(
                createElement(
                    "div",
                    "location-empty-state",
                    "No active student assignments were found."
                )
            );
            return;
        }

        const counts = {
            sharing: 0,
            waiting: 0
        };

        students.forEach(student => {
            if (student.locationStatus === "sharing") {
                counts.sharing++;
            }

            if (
                student.locationStatus === "stale" ||
                student.locationStatus === "waiting-for-location"
            ) {
                counts.waiting++;
            }

            studentList.appendChild(renderStudent(student));
        });

        $("locationTotalStudents").textContent = students.length;
        $("locationSharingCount").textContent = counts.sharing;
        $("locationWaitingCount").textContent = counts.waiting;
    }

    async function loadStudentLocations() {
        if (loading || document.visibilityState === "hidden") return;

        loading = true;
        refreshButton.disabled = true;
        message.textContent = "Refreshing assigned student locations...";

        try {
            const response = await fetch(
                `${API_URL}/api/teacher/campus-locations`,
                {
                    method: "GET",
                    headers: {
                        Authorization: `Bearer ${token}`
                    },
                    cache: "no-store"
                }
            );

            const result = await response.json();

            if (!response.ok) {
                throw new Error(
                    result.message || "Unable to load student locations."
                );
            }

            if (!Array.isArray(result.students)) {
                throw new Error("Invalid location-monitor response.");
            }

            renderStudents(result.students);

            message.textContent =
                `Updated successfully at ${new Date().toLocaleTimeString("en-IN")}. Automatic refresh every 30 seconds.`;

        } catch (error) {
            message.textContent = error.message;
            console.error("Teacher campus location monitor:", error);
        } finally {
            loading = false;
            refreshButton.disabled = false;
        }
    }

    refreshButton.addEventListener("click", loadStudentLocations);

    document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "visible") {
            loadStudentLocations();
        }
    });

    loadStudentLocations();

    refreshTimer = window.setInterval(() => {
        if (document.visibilityState === "visible") {
            loadStudentLocations();
        }
    }, 30000);

    window.addEventListener("pagehide", () => {
        if (refreshTimer !== null) {
            window.clearInterval(refreshTimer);
        }
    });
})();
