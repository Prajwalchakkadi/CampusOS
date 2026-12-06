
const API_URL = window.location.origin;

const $ = (id) => document.getElementById(id);

const email = sessionStorage.getItem("userEmail");
const role = sessionStorage.getItem("userRole");

let cameraStream = null;

// ==========================================
// AUTHENTICATION
// ==========================================

function checkStudentLogin() {
    const token = sessionStorage.getItem("token");

    if (!token || role !== "Student") {
        alert("Please log in using your student account.");
        window.location.href = "index.html";
        return false;
    }

    return true;
}

// ==========================================
// HELPERS
// ==========================================

function setText(id, value, fallback = "Not provided") {
    const element = $(id);

    if (element) {
        element.textContent =
            value === undefined || value === null || value === ""
                ? fallback
                : String(value);
    }
}

function showToast(message) {
    const toast = $("toast");

    if (!toast) {
        console.log(message);
        return;
    }

    toast.textContent = message;
    toast.classList.add("show");

    setTimeout(() => {
        toast.classList.remove("show");
    }, 2500);
}

// ==========================================
// FIREBASE API REQUEST
// ==========================================

async function apiRequest(path, options = {}) {
    const currentToken = sessionStorage.getItem("token");

    if (!currentToken) {
        throw new Error("Session expired. Please log in again.");
    }

    const response = await fetch(`${API_URL}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${currentToken}`,
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });

    const raw = await response.text();
    let data = {};

    try {
        data = raw ? JSON.parse(raw) : {};
    } catch {
        throw new Error("Server returned an invalid response.");
    }

    if (!response.ok) {
        throw new Error(
            `HTTP ${response.status}: ${
                data.message || raw || "Request failed."
            }`
        );
    }

    return data;
}

// ==========================================
// ATTENDANCE SUMMARY
// ==========================================

function renderSummary(summary = {}) {
    const percentage = Number(
        summary.attendancePercentage || 0
    );

    const safePercentage = Math.max(
        0,
        Math.min(100, percentage)
    );

    setText("attendancePercentage", `${safePercentage}%`);
    setText("ringValue", `${safePercentage}%`);
    setText("totalClasses", summary.totalClasses || 0);
    setText("presentClasses", summary.presentClasses || 0);
    setText("absentClasses", summary.absentClasses || 0);
    setText("legendPresent", summary.presentClasses || 0);
    setText("legendAbsent", summary.absentClasses || 0);

    const ring = $("attendanceRing");

    if (ring) {
        ring.style.background =
            `conic-gradient(#10B981 ${
                safePercentage * 3.6
            }deg, #E5F2E9 0deg)`;
    }
}

// ==========================================
// ATTENDANCE TABLES
// ==========================================

function addCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value ?? "—";
    row.appendChild(cell);
}

function renderAttendanceRecords(records = []) {
    const recordBody = $("attendanceRecords");
    const subjectBody = $("subjectAttendance");

    if (!recordBody || !subjectBody) return;

    recordBody.replaceChildren();
    subjectBody.replaceChildren();

    if (!records.length) {
        recordBody.innerHTML =
            '<tr><td colspan="4">No attendance records available.</td></tr>';

        subjectBody.innerHTML =
            '<tr><td colspan="3">No subject records available.</td></tr>';

        return;
    }

    const subjects = new Map();

    records.forEach(record => {
        const subject = record.subject || "Unknown";

        if (!subjects.has(subject)) {
            subjects.set(subject, {
                present: 0,
                total: 0
            });
        }

        const item = subjects.get(subject);
        item.total++;

        if (
            String(record.status).toLowerCase() === "present"
        ) {
            item.present++;
        }
    });

    subjects.forEach((item, subject) => {
        const row = document.createElement("tr");

        addCell(row, subject);
        addCell(row, `${item.present} / ${item.total}`);
        addCell(
            row,
            `${Math.round(
                item.present / item.total * 100
            )}%`
        );

        subjectBody.appendChild(row);
    });

    records.slice().reverse().forEach(record => {
        const row = document.createElement("tr");

        addCell(row, record.subject);
        addCell(row, record.classType);
        addCell(row, record.date);

        const cell = document.createElement("td");
        const pill = document.createElement("span");

        const present =
            String(record.status).toLowerCase() === "present";

        pill.className = present
            ? "status-pill present"
            : "status-pill absent";

        pill.textContent = record.status || "Unknown";

        cell.appendChild(pill);
        row.appendChild(cell);

        recordBody.appendChild(row);
    });
}

// ==========================================
// LOAD ATTENDANCE
// ==========================================

async function loadAttendance() {
    try {
        setText("attendanceMessage", "Loading attendance...");

        const data = await apiRequest(
            "/api/student/attendance"
        );

        renderSummary(data.summary || {});
        renderAttendanceRecords(data.records || []);

        setText(
            "attendanceMessage",
            `${(data.records || []).length} attendance records loaded.`
        );

    } catch (error) {
        console.error(error);

        setText("attendanceMessage", error.message);
        renderAttendanceRecords([]);
    }
}

// ==========================================
// FACE ENROLLMENT STATUS
// ==========================================

async function loadFaceStatus() {
    try {
        const data = await apiRequest(
            "/api/student/face-enrollment"
        );

        const captureCount = Number(data.captureCount || 0);
        const remainingCaptures = Number(data.remainingCaptures ?? (3 - captureCount));

        setText(
            "faceCaptureProgress",
            `Face samples captured: ${captureCount}/3. Remaining: ${remainingCaptures}`
        );

        const captureButton = $("captureFaceBtn");
        if (captureButton) {
            captureButton.disabled =
                data.enrolled === true ||
                data.consentGiven !== true ||
                remainingCaptures <= 0 ||
                data.status === "demo_account";
        }

        if (data.enrolled) {
            setText("faceMessage", "Face enrollment is verified.");
        } else if (data.status === "pending_biometric_review") {
            setText("faceMessage", "Three face samples received. Biometric review is pending. Attendance remains disabled.");
        } else if (data.status === "pending_capture") {
            setText("faceMessage", "Consent received. Continue capturing your remaining face samples.");
        } else if (data.status === "pending_provider") {
            setText("faceMessage", "Consent received. You can start the camera and capture three face samples.");
        } else if (data.status === "demo_account") {
            setText("faceMessage", "Face enrollment is unavailable for demo accounts.");
        } else {
            setText("faceMessage", data.message || "Face enrollment not completed.");
        }

    } catch (error) {
        setText("faceMessage", error.message);
    }
}

// ==========================================
// LOAD PAGE
// ==========================================

async function loadAttendancePage() {
    setText("connectionLabel", "Connecting");

    try {
        await Promise.all([
            loadAttendance(),
            loadFaceStatus(),
            loadActiveAttendanceSessions()
        ]);

        setText("connectionLabel", "Connected");

    } catch (error) {
        setText("connectionLabel", error.message);
    }
}

// ==========================================
// FACE CAMERA
// ==========================================

function stopCamera() {
    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
        cameraStream = null;
    }

    const video = $("faceVideo");

    if (video) {
        video.pause();
        video.srcObject = null;
        video.style.display = "none";
    }
}

async function startFaceCamera() {
    if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Camera requires HTTPS or localhost.");
    }

    stopCamera();

    cameraStream = await navigator.mediaDevices.getUserMedia({
        video: {
            facingMode: "user"
        },
        audio: false
    });

    const video = $("faceVideo");

    if (!video) {
        stopCamera();
        throw new Error("Face camera video element not found.");
    }

    video.style.display = "block";
    video.srcObject = cameraStream;

    await video.play();
}

if ($("startCameraBtn")) {
    $("startCameraBtn").addEventListener("click", async () => {
        try {
            await startFaceCamera();

            setText(
                "faceMessage",
                "Camera preview active. This is not identity verification."
            );

        } catch (error) {
            setText("faceMessage", error.message);
        }
    });
}

if ($("stopCameraBtn")) {
    $("stopCameraBtn").addEventListener("click", () => {
        stopCamera();
        setText("faceMessage", "Camera stopped.");
    });
}

// ==========================================
// FACE CONSENT
// ==========================================

if ($("enrollFaceBtn")) {
    $("enrollFaceBtn").addEventListener("click", async () => {
        const consentCheckbox = $("faceConsent");

        if (!consentCheckbox || !consentCheckbox.checked) {
            setText(
                "faceMessage",
                "Please accept the consent first."
            );
            return;
        }

        const button = $("enrollFaceBtn");
        button.disabled = true;

        try {
            const data = await apiRequest(
                "/api/student/face-enrollment/consent",
                {
                    method: "POST",
                    body: JSON.stringify({
                        consent: true
                    })
                }
            );

            setText(
                "faceMessage",
                data.message || "Consent submitted."
            );

            await loadFaceStatus();

        } catch (error) {
            setText("faceMessage", error.message);

        } finally {
            button.disabled = false;
        }
    });
}

// ==========================================

// FACE ENROLLMENT CAPTURE
async function captureFaceSample() {
    const video = $("faceVideo");

    if (!$("faceConsent")?.checked) {
        throw new Error("Please accept face enrollment consent first.");
    }

    if (!cameraStream || !video || video.readyState < 2 ||
        !video.videoWidth || !video.videoHeight) {
        throw new Error("Start the camera and wait for the preview.");
    }

    const canvas = document.createElement("canvas");
    const scale = Math.min(
        1,
        1280 / Math.max(video.videoWidth, video.videoHeight)
    );

    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);

    const context = canvas.getContext("2d");
    if (!context) throw new Error("Unable to prepare camera image.");

    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const imageBase64 = canvas.toDataURL("image/jpeg", 0.70).split(",")[1];

    if (!imageBase64 || imageBase64.length > 1800000) {
        throw new Error("Image is too large. Please try again.");
    }

    const button = $("captureFaceBtn");
    button.disabled = true;

    try {
        const result = await apiRequest(
            "/api/student/face-enrollment/capture",
            {
                method: "POST",
                body: JSON.stringify({ imageBase64 })
            }
        );

        setText(
            "faceCaptureProgress",
            `Face samples captured: ${result.captureCount}/3. Remaining: ${result.remainingCaptures}`
        );

        setText("faceMessage", result.message || "Face sample submitted.");

        await loadFaceStatus();

        if (result.captureCount >= 3) {
            stopCamera();
            setText(
                "faceMessage",
                "Three samples submitted. Biometric review is pending. Attendance remains disabled."
            );
        }
    } finally {
        await loadFaceStatus();
    }
}

if ($("captureFaceBtn")) {
    $("captureFaceBtn").addEventListener("click", async () => {
        try {
            await captureFaceSample();
        } catch (error) {
            setText("faceMessage", error.message);
        }
    });
}

// ==========================================
// MANDATORY ONE-TIME ATTENDANCE GPS
// ==========================================
function getAttendanceGpsPosition() {
    return new Promise((resolve, reject) => {
        setText("attendanceGpsStatus", "Requesting your current GPS location...");
        setText("attendanceGpsDetails", "Allow location access. Accuracy must be 30 metres or better.");

        if (!navigator.geolocation) {
            reject(new Error("GPS is not supported by this browser."));
            return;
        }

        navigator.geolocation.getCurrentPosition(
            position => {
                const latitude = position.coords.latitude;
                const longitude = position.coords.longitude;
                const accuracy = position.coords.accuracy;
                const capturedAt = Math.round(position.timestamp || Date.now());

                if (
                    !Number.isFinite(latitude) ||
                    !Number.isFinite(longitude) ||
                    !Number.isFinite(accuracy) ||
                    accuracy <= 0 ||
                    accuracy > 30
                ) {
                    setText("attendanceGpsStatus", "GPS accuracy is insufficient.");
                    setText("attendanceGpsDetails", "Required accuracy: 30 metres or better. Current accuracy: " + Math.round(accuracy) + " metres.");
                    reject(new Error("GPS accuracy must be 30 metres or better. Move to an open area and try again."));
                    return;
                }

                setText("attendanceGpsStatus", "GPS location captured successfully.");
                setText("attendanceGpsDetails", "Accuracy: " + Math.round(accuracy) + " metres. Checking registered classroom location...");

                resolve({ latitude, longitude, accuracy, capturedAt });
            },
            error => {
                let message = "Unable to obtain your GPS location.";
                if (error.code === error.PERMISSION_DENIED) {
                    message = "Location permission denied. Enable location access in your device and browser settings to mark attendance.";
                } else if (error.code === error.POSITION_UNAVAILABLE) {
                    message = "GPS location is unavailable. Enable device location services and try again.";
                } else if (error.code === error.TIMEOUT) {
                    message = "GPS request timed out. Try again in an open area.";
                }

                setText("attendanceGpsStatus", "GPS verification failed.");
                setText("attendanceGpsDetails", message);
                reject(new Error(message));
            },
            {
                enableHighAccuracy: true,
                timeout: 15000,
                maximumAge: 0
            }
        );
    });
}

// ==========================================
// QR-FREE ACTIVE CLASSROOM SESSIONS
// ==========================================
let attendanceVerificationInProgress = false;

async function loadActiveAttendanceSessions() {
    const selector = $("attendanceSessionSelect");
    if (!selector) return;

    selector.replaceChildren();
    const loading = document.createElement("option");
    loading.value = "";
    loading.textContent = "Loading active class sessions...";
    selector.appendChild(loading);
    selector.disabled = true;

    try {
        const data = await apiRequest("/api/student/attendance/sessions");
        const sessions = Array.isArray(data.sessions) ? data.sessions : [];
        selector.replaceChildren();

        const first = document.createElement("option");
        first.value = "";
        first.textContent = sessions.length
            ? "Select your active class session"
            : "No active class sessions available";
        selector.appendChild(first);

        for (const session of sessions) {
            const option = document.createElement("option");
            option.value = String(session.id);
            const classLabel = [session.className, session.section]
                .filter(Boolean).join(" ");
            option.textContent = [
                session.subject, classLabel, session.classroom
            ].filter(Boolean).join(" — ") || "Active classroom session";
            selector.appendChild(option);
        }

        selector.disabled = sessions.length === 0;
        setText("attendanceFlowMessage", sessions.length
            ? "Select the active class session announced by your teacher, then verify your classroom GPS location."
            : "There are no active classroom sessions right now. Ask your teacher to start one.");
    } catch (error) {
        selector.replaceChildren();
        const option = document.createElement("option");
        option.value = "";
        option.textContent = "Unable to load active sessions";
        selector.appendChild(option);
        selector.disabled = true;
        setText("attendanceFlowMessage", error.message);
    }
}

async function verifyAttendanceLocation() {
    if (attendanceVerificationInProgress) return;

    const sessionId = $("attendanceSessionSelect")?.value;
    if (!sessionId) {
        setText("attendanceFlowMessage", "Please select an active class session first.");
        showToast("Select an active class session first.");
        return;
    }

    const button = $("verifyAttendanceLocationBtn");
    attendanceVerificationInProgress = true;
    if (button) button.disabled = true;
    setText("attendanceFlowMessage", "Capturing fresh GPS and checking the registered classroom location...");

    try {
        const location = await getAttendanceGpsPosition();
        const result = await apiRequest(
            "/api/student/attendance/verify-location",
            {
                method: "POST",
                body: JSON.stringify({ sessionId, location })
            }
        );

        if (!result.success || result.gps?.verified !== true) {
            throw new Error(result.message || "Classroom GPS verification failed.");
        }

        setText("attendanceGpsStatus", "Classroom GPS location verified by the server.");
        setText(
            "attendanceGpsDetails",
            `Distance: ${result.gps.classroomDistanceMetres} metres. Allowed radius: ${result.gps.allowedRadiusMetres} metres. GPS accuracy: ${result.gps.accuracyMetres} metres.`
        );
        setText(
            "attendanceFlowMessage",
            "Classroom GPS verified. Face identity matching and liveness checks are not yet available. Attendance has NOT been marked."
        );
        showToast("Classroom GPS verified. Attendance has NOT been marked.");
    } catch (error) {
        setText("attendanceFlowMessage", error.message);
        showToast(error.message);
    } finally {
        attendanceVerificationInProgress = false;
        if (button) button.disabled = false;
    }
}

if ($("verifyAttendanceLocationBtn")) {
    $("verifyAttendanceLocationBtn").addEventListener(
        "click", verifyAttendanceLocation
    );
}

// SIDEBAR
// ==========================================

if ($("menuBtn")) {
    $("menuBtn").addEventListener("click", () => {
        $("sidebar")?.classList.toggle("open");
    });
}

// ==========================================
// LOGOUT
// ==========================================

if ($("logoutBtn")) {
    $("logoutBtn").addEventListener("click", () => {
        stopCamera();

        sessionStorage.clear();
        window.location.href = "index.html";
    });
}

// ==========================================
// START
// ==========================================

if (checkStudentLogin()) {
    loadAttendancePage();
}

