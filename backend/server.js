
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const { createFaceEmbedding } = require("./faceInferenceClient");
const { encryptEmbedding } = require("./faceTemplateCrypto");
const path = require("path");
require("dotenv").config();

const { db, auth } = require("./firebaseAdmin");

const app = express();

// PARENT DASHBOARD ROUTES
app.use("/api/parent", require("./parentRoutes"));

app.use(cors());
app.use(express.json({ limit: "2mb" }));

// SERVE FRONTEND
app.use(express.static(path.join(__dirname, "../frontend")));

const PORT = process.env.PORT || 5000;
const QR_EXPIRY_MS = 2 * 60 * 1000;

// CAMPUSOS BACKEND HEALTH CHECK
app.get("/api/health", (req, res) => {
    res.status(200).json({
        success: true,
        message: "CampusOS Backend is running!"
    });
});

// TERMINAL COLORS
const colors = {
    reset: "\x1b[0m",
    green: "\x1b[32m",
    red: "\x1b[31m",
    yellow: "\x1b[33m",
    blue: "\x1b[34m",
    cyan: "\x1b[36m",
    magenta: "\x1b[35m",
    bold: "\x1b[1m"
};

function logSuccess(message) {
    console.log(`${colors.green}✔ ${message}${colors.reset}`);
}

function logError(message) {
    console.error(`${colors.red}✖ ${message}${colors.reset}`);
}

function logInfo(message) {
    console.log(`${colors.cyan}➜ ${message}${colors.reset}`);
}

// FIREBASE AUTHENTICATION
async function authenticateToken(req, res, next) {
    const header = req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            message: "Firebase access token required."
        });
    }

    const token = header.slice(7).trim();

    if (!token) {
        return res.status(401).json({
            success: false,
            message: "Access token is empty."
        });
    }

    try {
        const decoded = await auth.verifyIdToken(token);

        let role = decoded.role;

        if (decoded.admin === true) {
            role = "Administrator";
        }

        req.user = {
            ...decoded,
            sub: decoded.uid,
            role,
            authType: "firebase"
        };

        return next();

    } catch (error) {
        logError("Firebase authentication failed");
        console.error(error.code || error.message);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// ROLE CHECK
function requireRole(role) {
    return (req, res, next) => {
        if (req.user.role !== role) {
            return res.status(403).json({
                success: false,
                message: `${role} access only.`
            });
        }

        next();
    };
}


// CAMPUSOS ADMIN INFRASTRUCTURE HEALTH
app.get(
    "/api/admin/infrastructure/health",
    authenticateToken,
    requireRole("Administrator"),
    async (req, res) => {
        const startedAt = Date.now();
        let timeoutId;

        try {
            await Promise.race([
                db.doc("_campusos_health/connection-check").get(),
                new Promise((_, reject) => {
                    timeoutId = setTimeout(
                        () => reject(new Error("Firestore health check timed out")),
                        5000
                    );
                })
            ]);

            return res.status(200).json({
                success: true,
                checkedAt: new Date().toISOString(),
                uptimeSeconds: Math.floor(process.uptime()),
                services: {
                    backend: { status: "Healthy" },
                    firestore: {
                        status: "Connected",
                        responseTimeMs: Date.now() - startedAt
                    }
                }
            });
        } catch (error) {
            logError("Infrastructure Firestore health check failed");

            return res.status(503).json({
                success: false,
                checkedAt: new Date().toISOString(),
                uptimeSeconds: Math.floor(process.uptime()),
                services: {
                    backend: { status: "Healthy" },
                    firestore: {
                        status: "Unavailable",
                        responseTimeMs: Date.now() - startedAt
                    }
                },
                message: "Firestore connectivity check failed or timed out."
            });
        } finally {
            clearTimeout(timeoutId);
        }
    }
);

// SAFE QR TOKEN COMPARISON
function tokensMatch(received, expected) {
    if (
        typeof received !== "string" ||
        typeof expected !== "string"
    ) {
        return false;
    }

    const a = Buffer.from(received);
    const b = Buffer.from(expected);

    return (
        a.length === b.length &&
        crypto.timingSafeEqual(a, b)
    );
}

// STUDENT PROFILE
async function getStudentProfile(user) {
    const snapshot = await db
        .collection("pendingRegistrations")
        .where("studentUid", "==", user.sub)
        .where("status", "==", "approved")
        .limit(1)
        .get();

    if (snapshot.empty) {
        return null;
    }

    const document = snapshot.docs[0];
    const data = document.data();

    return {
        id: user.sub,
        uid: user.sub,
        applicationId: document.id,

        // Personal details
        name: data.studentName || user.name || "",
        dob: data.dob || "",
        dateOfBirth: data.dob || "",
        gender: data.gender || "",

        // Academic and admission details
        registrationNumber: data.registrationNumber || "",
        admissionYear: data.admissionYear || "",
        collegeName: data.collegeName || "",
        courseName: data.courseName || "",
        semester: data.semester || "",
        className: data.className || "",
        section: data.section || "",
        dateOfJoining: data.dateOfJoining || "",

        // Student contact details
        email: data.email || user.email || "",
        phone: data.phone || "",

        // Parent details
        fatherName: data.fatherName || "",
        motherName: data.motherName || "",
        fatherOccupation: data.fatherOccupation || "",
        motherOccupation: data.motherOccupation || "",
        fatherPhone: data.fatherPhone || "",
        motherPhone: data.motherPhone || "",
        parentEmail: data.parentEmail || "",

        // Residential details
        village: data.village || "",
        accommodation: data.accommodation || "",

        role: "Student"
    };
}

// ROOT HEALTH CHECK
app.get("/", (req, res) => {
    res.json({
        success: true,
        message: "CampusOS Backend is running!"
    });
});

// STUDENT DASHBOARD
app.get(
    "/api/student/dashboard",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const student = await getStudentProfile(req.user);

            return res.json({
                success: true,
                message: "Welcome to CampusOS Student Dashboard!",
                student
            });

        } catch (error) {
            logError("Student dashboard error");
            console.error(error);

            return res.status(500).json({
                success: false,
                message: "Unable to load student dashboard."
            });
        }
    }
);

// STUDENT ATTENDANCE - FIRESTORE
app.get(
    "/api/student/attendance",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("attendanceRecords")
                .where("studentId", "==", req.user.sub)
                .get();

            const records = snapshot.docs.map(doc => {
                const data = doc.data();

                return {
                    id: doc.id,
                    subject: data.subject || "",
                    classType: data.classType || "",
                    classroom: data.classroom || "",
                    date: data.date || "",
                    markedAt: data.markedAt || "",
                    status: data.status || ""
                };
            });

            records.sort((a, b) =>
                String(b.markedAt).localeCompare(String(a.markedAt))
            );

            const totalClasses = records.length;

            const presentClasses = records.filter(
                record => record.status === "Present"
            ).length;

            const absentClasses = records.filter(
                record => record.status === "Absent"
            ).length;

            const attendancePercentage = totalClasses === 0
                ? 0
                : Math.round(
                    (presentClasses / totalClasses) * 100
                );

            return res.json({
                success: true,
                summary: {
                    totalClasses,
                    presentClasses,
                    absentClasses,
                    attendancePercentage
                },
                attendance: {
                    totalClasses,
                    presentClasses,
                    absentClasses,
                    percentage: attendancePercentage
                },
                records
            });

        } catch (error) {
            logError("Student attendance error");
            console.error(error);

            return res.status(500).json({
                success: false,
                message: "Unable to load attendance records."
            });
        }
    }
);

// FACE ENROLLMENT STATUS
app.get(
    "/api/student/face-enrollment",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const reference = db
                .collection("studentFaceEnrollments")
                .doc(req.user.sub);

            const snapshot = await reference.get();

            if (!snapshot.exists) {
                return res.json({
                    success: true,
                    enrolled: false,
                    consentGiven: false,
                    status: "not_enrolled",
            captureCount: 0,
            remainingCaptures: 3
                });
            }

            const data = snapshot.data();

            return res.json({
                success: true,
                enrolled: data.status === "verified",
                consentGiven: data.consentGiven === true && data.consentVersion === "1.1",
                    consentVersionAccepted: data.consentVersion === "1.1",
                status: data.status,
            captureCount: Number(data.captureCount || 0),
            remainingCaptures: Math.max(0, 3 - Number(data.captureCount || 0))
            });

        } catch (error) {
            logError("Face enrollment status error");
            console.error(error);

            return res.status(500).json({
                success: false,
                message: "Unable to check face enrollment."
            });
        }
    }
);


// STUDENT FACE ENROLLMENT CAPTURE
app.post(
    "/api/student/face-enrollment/capture",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const { imageBase64 } = req.body || {};

            if (typeof imageBase64 !== "string" || !imageBase64) {
                return res.status(400).json({
                    success: false,
                    message: "A face image is required."
                });
            }

            let inference;
            try {
                inference = await createFaceEmbedding(imageBase64);
            } catch (error) {
                logError("Face inference service unavailable or rejected capture");
                return res.status(503).json({
                    success: false,
                    message: "Face capture could not be processed. Please try again."
                });
            }

            if (
                inference.faceCount !== 1 ||
                !Array.isArray(inference.embedding) ||
                inference.embedding.length !== 128
            ) {
                return res.status(422).json({
                    success: false,
                    message: "Exactly one valid face must be captured."
                });
            }

            const encryptedTemplate = encryptEmbedding(inference.embedding);
            const reference = db
                .collection("studentFaceEnrollments")
                .doc(req.user.sub);

            const now = new Date().toISOString();

            const outcome = await db.runTransaction(async (transaction) => {
                const snapshot = await transaction.get(reference);

                if (
                    !snapshot.exists ||
                    snapshot.data().consentGiven !== true ||
                    snapshot.data().consentVersion !== "1.1"
                ) {
                    return { error: "consent_required" };
                }

                const data = snapshot.data();

                if (data.status === "verified") {
                    return { error: "already_verified" };
                }

                const templates = Array.isArray(data.encryptedTemplates)
                    ? data.encryptedTemplates
                    : [];

                if (templates.length >= 3) {
                    return { error: "capture_limit" };
                }

                templates.push({
                    ...encryptedTemplate,
                    capturedAt: now,
                    detectionScore: inference.detectionScore
                });

                const complete = templates.length === 3;

                transaction.set(reference, {
                    encryptedTemplates: templates,
                    captureCount: templates.length,
                    status: complete
                        ? "pending_biometric_review"
                        : "pending_capture",
                    livenessVerified: false,
                    identityVerified: false,
                    rawImagesStored: false,
                    updatedAt: now
                }, { merge: true });

                return {
                    captureCount: templates.length,
                    status: complete
                        ? "pending_biometric_review"
                        : "pending_capture"
                };
            });

            if (outcome.error === "consent_required") {
                return res.status(403).json({
                    success: false,
                    message: "Explicit face-enrollment consent is required."
                });
            }

            if (outcome.error === "already_verified") {
                return res.status(409).json({
                    success: false,
                    message: "Face enrollment is already verified."
                });
            }

            if (outcome.error === "capture_limit") {
                return res.status(409).json({
                    success: false,
                    message: "The three enrollment captures are already submitted."
                });
            }

            return res.status(201).json({
                success: true,
                captureCount: outcome.captureCount,
                remainingCaptures: 3 - outcome.captureCount,
                status: outcome.status,
                livenessVerified: false,
                identityVerified: false,
                attendanceEnabled: false,
                message: outcome.status === "pending_biometric_review"
                    ? "Three captures received. Enrollment is awaiting biometric review."
                    : "Face capture encrypted successfully."
            });
        } catch (error) {
            logError("Student face capture error");
            console.error(error);
            return res.status(500).json({
                success: false,
                message: "Unable to save the face capture."
            });
        }
    }
);

// FACE ENROLLMENT CONSENT
app.post(
    "/api/student/face-enrollment/consent",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const { consent } = req.body || {};

            if (consent !== true) {
                return res.status(400).json({
                    success: false,
                    message: "Explicit consent is required."
                });
            }

            const reference = db
                .collection("studentFaceEnrollments")
                .doc(req.user.sub);

            const existing = await reference.get();

            if (
                existing.exists &&
                existing.data().status === "verified"
            ) {
                return res.json({
                    success: true,
                    enrolled: true,
                    message: "Face enrollment is already verified."
                });
            }

            const now = new Date().toISOString();
            const existingData = existing.exists ? existing.data() : {};
            const existingCaptureCount = Number(existingData.captureCount || 0);
            const enrollmentStatus = existingCaptureCount >= 3
                ? "pending_biometric_review"
                : existingCaptureCount > 0
                    ? "pending_capture"
                    : "pending_provider";

            await reference.set({
                studentUid: req.user.sub,
                studentEmail: req.user.email || "",
                consentGiven: true,
                consentVersion: "1.1",
                consentedAt: now,
                status: enrollmentStatus,
                provider: null,
                updatedAt: now
            }, { merge: true });

            return res.status(201).json({
                success: true,
                enrolled: false,
                status: enrollmentStatus,
                message: "Consent saved. Secure face verification provider setup is still required."
            });

        } catch (error) {
            logError("Face consent error");
            console.error(error);

            return res.status(500).json({
                success: false,
                message: "Unable to save face enrollment consent."
            });
        }
    }
);

// TEACHER CREATES LECTURE QR - ASSIGNMENT AND VENUE VALIDATION
app.post(
    "/api/teacher/sessions",
    authenticateToken,
    requireRole("Teacher"),
    async (req, res) => {
        try {
            const {
                className,
                section,
                semester,
                subject,
                classType,
                venueType,
                venueId,
                teacherReportedPresentCount
            } = req.body || {};

            const teacherUid = String(req.user.sub);

            if (
                !className || !section || !semester ||
                !subject || !classType || !venueType || !venueId
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Select your assigned class, section, semester, subject and registered venue."
                });
            }

            if (!["Lecture", "Lab"].includes(classType)) {
                return res.status(400).json({
                    success: false,
                    message: "Class type must be Lecture or Lab."
                });
            }

            if (!["Classroom", "Laboratory", "Auditorium"].includes(venueType)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid venue type."
                });
            }

            if (
                (classType === "Lab" && venueType !== "Laboratory") ||
                (classType === "Lecture" && venueType === "Laboratory")
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Lecture sessions require a classroom or auditorium. Lab sessions require a laboratory."
                });
            }

            const reportedCount = Number(teacherReportedPresentCount);

            if (
                !Number.isInteger(reportedCount) ||
                reportedCount < 0
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Enter a valid physical present-student count."
                });
            }

            // Verify the teacher's active assignments.
            const assignmentSnapshot = await db
                .collection("studentAssignments")
                .where("teacherUid", "==", teacherUid)
                .get();

            const matchingAssignments = assignmentSnapshot.docs
                .map(doc => doc.data())
                .filter(item =>
                    item.status === "active" &&
                    String(item.className).trim() === String(className).trim() &&
                    String(item.section).trim() === String(section).trim() &&
                    String(item.semester).trim() === String(semester).trim() &&
                    String(item.subject).trim() === String(subject).trim()
                );

            if (matchingAssignments.length === 0) {
                return res.status(403).json({
                    success: false,
                    message: "You are not assigned to teach this class, section and subject."
                });
            }

            // Count unique students assigned to this class and subject.
            const assignedStudentIds = new Set(
                matchingAssignments
                    .map(item => item.studentUid)
                    .filter(Boolean)
                    .map(String)
            );

            const assignedStrength = assignedStudentIds.size;

            if (assignedStrength === 0) {
                return res.status(400).json({
                    success: false,
                    message: "No assigned students were found for this class."
                });
            }

            if (reportedCount > assignedStrength) {
                return res.status(400).json({
                    success: false,
                    message: "Reported present count cannot exceed assigned class strength (" + assignedStrength + ")."
                });
            }

            // Verify the Admin-registered venue.
            const venueSnapshot = await db
                .collection("classroomLocations")
                .doc(String(venueId))
                .get();

            if (!venueSnapshot.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Registered venue not found. Contact the Admin."
                });
            }

            const venue = venueSnapshot.data();

            if (venue.active !== true) {
                return res.status(403).json({
                    success: false,
                    message: "This venue is inactive. Contact the Admin."
                });
            }

            if (venue.venueType !== venueType) {
                return res.status(400).json({
                    success: false,
                    message: "Selected venue type does not match the Admin registration."
                });
            }

            const classroom = String(venue.classroomName || "").trim();

            if (!classroom) {
                return res.status(400).json({
                    success: false,
                    message: "Registered venue has no classroom name."
                });
            }

            const sessionId = crypto.randomUUID();

            const createdAt = new Date();
            const expiresAt = new Date(
                createdAt.getTime() + QR_EXPIRY_MS
            );

            const session = {
                id: sessionId,
                teacherId: teacherUid,
                className: String(className).trim(),
                section: String(section).trim(),
                semester: String(semester).trim(),
                subject: String(subject).trim(),
                classType,
                venueId: String(venueId),
                venueType,
                classroom,
                building: venue.building || "",
                floor: venue.floor || "",
                assignedStrength,
                teacherReportedPresentCount: reportedCount,
                createdAt: createdAt.toISOString(),
                expiresAt: expiresAt.toISOString(),
                status: "Active",
                attendanceCount: 0
            };

            await db
                .collection("teacherAttendanceSessions")
                .doc(sessionId)
                .set(session);

            logSuccess(
                "Firestore GPS attendance session created: " + subject
            );

            return res.status(201).json({
                success: true,
                message: "Classroom attendance session created!",
                session: {
                    id: session.id,
                    className: session.className,
                    section: session.section,
                    semester: session.semester,
                    subject: session.subject,
                    classType: session.classType,
                    venueType: session.venueType,
                    classroom: session.classroom,
                    assignedStrength: session.assignedStrength,
                    teacherReportedPresentCount: session.teacherReportedPresentCount,
                    createdAt: session.createdAt,
                    expiresAt: session.expiresAt,
                    status: session.status
                }
            });

        } catch (error) {
            logError("GPS attendance session creation error");
            console.error(error);

            return res.status(500).json({
                success: false,
                message: "Could not create classroom attendance session."
            });
        }
    }
);

// TEACHER SESSION HISTORY - FIRESTORE
app.get(
    "/api/teacher/sessions",
    authenticateToken,
    requireRole("Teacher"),
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("teacherAttendanceSessions")
                .where(
                    "teacherId",
                    "==",
                    String(req.user.sub)
                )
                .get();

            const now = Date.now();

            const mySessions = snapshot.docs
                .map(doc => {
                    const session = doc.data();

                    const expired =
                        now >= new Date(session.expiresAt).getTime();

                    return {
                        id: doc.id,
                        subject: session.subject,
                        classType: session.classType,
                        classroom: session.classroom,
                            createdAt: session.createdAt,
                        expiresAt: session.expiresAt,
                        status: session.status === "Closed" ? "Closed" : (expired ? "Expired" : "Active"),
                        attendanceCount:
                            session.attendanceCount || 0
                    };
                })
                .sort((a, b) =>
                    new Date(b.createdAt) - new Date(a.createdAt)
                );

            return res.json({
                success: true,
                sessions: mySessions
            });

        } catch (error) {
            logError("Teacher session history error");
            console.error(error);

            return res.status(500).json({
                success: false,
                message: "Unable to load teacher sessions."
            });
        }
    }
);

// DISTANCE BETWEEN STUDENT GPS AND REGISTERED CLASSROOM
function attendanceDistanceMetres(lat1, lon1, lat2, lon2) {
    const radians = value => value * Math.PI / 180;
    const earthRadius = 6371000;
    const dLat = radians(lat2 - lat1);
    const dLon = radians(lon2 - lon1);
    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(radians(lat1)) *
        Math.cos(radians(lat2)) *
        Math.sin(dLon / 2) ** 2;

    return 2 * earthRadius * Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a)
    );
}

// STUDENT SCANS TEACHER QR

// ==========================================
// QR-FREE STUDENT ATTENDANCE SESSION LIST
// ==========================================
app.post(
    "/api/teacher/sessions/:sessionId/close",
    authenticateToken,
    requireRole("Teacher"),
    async (req, res) => {
        try {
            const ref = db.collection("teacherAttendanceSessions").doc(String(req.params.sessionId));
            const snapshot = await ref.get();

            if (!snapshot.exists) {
                return res.status(404).json({ success: false, message: "Session not found." });
            }

            const session = snapshot.data();

            if (String(session.teacherId) !== String(req.user.sub)) {
                return res.status(403).json({ success: false, message: "You cannot close another teacher's session." });
            }

            if (session.status === "Closed") {
                return res.json({ success: true, message: "Session is already closed." });
            }

            await ref.update({
                status: "Closed",
                closedAt: new Date().toISOString()
            });

            return res.json({ success: true, message: "Classroom session closed." });
        } catch (error) {
            console.error("Teacher session close error:", error);
            return res.status(500).json({ success: false, message: "Unable to close session." });
        }
    }
);

app.get(
    "/api/student/attendance/sessions",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("teacherAttendanceSessions")
                .where("status", "==", "Active")
                .get();

            const now = Date.now();

            const sessions = snapshot.docs
                .map(doc => ({ id: doc.id, ...doc.data() }))
                .filter(session => {
                    const expiry = new Date(session.expiresAt).getTime();
                    return Boolean(session.venueId) &&
                        Number.isFinite(expiry) &&
                        expiry > now;
                })
                .map(session => ({
                    id: session.id,
                    className: session.className || "",
                    section: session.section || "",
                    semester: session.semester || "",
                    subject: session.subject || "",
                    classType: session.classType || "",
                    classroom: session.classroom || "",
                    building: session.building || "",
                    floor: session.floor || "",
                    createdAt: session.createdAt || "",
                    expiresAt: session.expiresAt
                }));

            return res.json({ success: true, sessions });
        } catch (error) {
            console.error("Student active sessions error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load active classroom sessions."
            });
        }
    }
);

// ==========================================
// QR-FREE STUDENT CLASSROOM GPS VERIFICATION
// ==========================================
app.post(
    "/api/student/attendance/verify-location",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const { sessionId, location } = req.body || {};

            if (!sessionId || !location || typeof location !== "object") {
                return res.status(400).json({
                    success: false,
                    message: "Select an active session and provide GPS location."
                });
            }

            const sessionSnapshot = await db
                .collection("teacherAttendanceSessions")
                .doc(String(sessionId))
                .get();

            if (!sessionSnapshot.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Attendance session not found."
                });
            }

            const session = sessionSnapshot.data();
            const expiry = new Date(session.expiresAt).getTime();

            if (
                session.status !== "Active" ||
                !Number.isFinite(expiry) ||
                Date.now() >= expiry
            ) {
                return res.status(410).json({
                    success: false,
                    message: "This classroom attendance session has expired or is inactive."
                });
            }

            const latitude = Number(location.latitude);
            const longitude = Number(location.longitude);
            const accuracy = Number(location.accuracy);
            const capturedAt = Number(location.capturedAt);

            if (
                !Number.isFinite(latitude) ||
                !Number.isFinite(longitude) ||
                latitude < -90 || latitude > 90 ||
                longitude < -180 || longitude > 180
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid GPS coordinates."
                });
            }

            if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 30) {
                return res.status(400).json({
                    success: false,
                    message: "GPS accuracy must be 30 metres or better."
                });
            }

            const age = Date.now() - capturedAt;
            if (
                !Number.isFinite(capturedAt) ||
                age < -5000 ||
                age > 15000
            ) {
                return res.status(400).json({
                    success: false,
                    message: "GPS reading expired. Capture your location again."
                });
            }

            if (!session.venueId) {
                return res.status(400).json({
                    success: false,
                    message: "No registered classroom venue is assigned to this session."
                });
            }

            const venueSnapshot = await db
                .collection("classroomLocations")
                .doc(String(session.venueId))
                .get();

            if (!venueSnapshot.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Administrator-registered classroom location was not found."
                });
            }

            const venue = venueSnapshot.data();
            const venueLatitude = Number(venue.latitude);
            const venueLongitude = Number(venue.longitude);
            const radius = Number(
                venue.radiusMetres ?? venue.radius ?? 15
            );

            if (
                venue.active !== true ||
                !Number.isFinite(venueLatitude) ||
                !Number.isFinite(venueLongitude) ||
                !Number.isFinite(radius) ||
                radius <= 0
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Classroom location is inactive or invalid. Contact the administrator."
                });
            }

            const distance = attendanceDistanceMetres(
                latitude,
                longitude,
                venueLatitude,
                venueLongitude
            );

            if (distance > radius) {
                return res.status(403).json({
                    success: false,
                    message:
                        "Outside the registered classroom area. Distance: " +
                        Math.round(distance) + " metres; allowed: " +
                        radius + " metres."
                });
            }

            const faceSnapshot = await db
                .collection("studentFaceEnrollments")
                .doc(req.user.sub)
                .get();

            if (
                !faceSnapshot.exists ||
                faceSnapshot.data().consentGiven !== true ||
                faceSnapshot.data().consentVersion !== "1.1"
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Submit the updated face enrollment consent before continuing."
                });
            }

            if (Number(faceSnapshot.data().captureCount || 0) < 3) {
                return res.status(403).json({
                    success: false,
                    message: "Complete all three face enrollment samples before continuing."
                });
            }

            return res.json({
                success: true,
                stage: "face_verification_required",
                verificationAvailable: false,
                attendanceMarked: false,
                session: {
                    id: String(sessionId),
                    subject: session.subject || "",
                    classType: session.classType || "",
                    classroom: session.classroom || ""
                },
                gps: {
                    verified: true,
                    accuracyMetres: Math.round(accuracy),
                    classroomDistanceMetres: Math.round(distance),
                    allowedRadiusMetres: radius
                },
                message:
                    "Classroom GPS verified. Face identity matching and liveness " +
                    "are not yet available. Attendance has NOT been marked."
            });
        } catch (error) {
            console.error("Student classroom GPS verification error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to verify classroom GPS location."
            });
        }
    }
);

app.post(
    "/api/student/attendance/scan",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const { sessionId, qrToken, location } = req.body || {};

            if (!sessionId || !qrToken) {
                return res.status(400).json({
                    success: false,
                    message: "Session ID and QR token are required."
                });
            }

            const sessionRef = db
                .collection("teacherAttendanceSessions")
                .doc(String(sessionId));

            const sessionSnapshot = await sessionRef.get();

            if (!sessionSnapshot.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Attendance session not found."
                });
            }

            const session = sessionSnapshot.data();

            if (
                !session.expiresAt ||
                Date.now() >= new Date(session.expiresAt).getTime()
            ) {
                return res.status(410).json({
                    success: false,
                    message: "QR code expired. Ask your teacher for a new one."
                });
            }

            if (!tokensMatch(qrToken, session.qrToken)) {
                return res.status(403).json({
                    success: false,
                    message: "Invalid QR code."
                });
            }

            // MANDATORY ONE-TIME STUDENT ATTENDANCE GPS
            if (!location || typeof location !== "object") {
                return res.status(400).json({
                    success: false,
                    message: "Attendance GPS location is mandatory. Enable location access and scan again."
                });
            }

            const studentLat = Number(location.latitude);
            const studentLng = Number(location.longitude);
            const gpsAccuracy = Number(location.accuracy);
            const capturedAt = Number(location.capturedAt);

            if (
                !Number.isFinite(studentLat) ||
                !Number.isFinite(studentLng) ||
                studentLat < -90 || studentLat > 90 ||
                studentLng < -180 || studentLng > 180
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid attendance GPS coordinates."
                });
            }

            if (
                !Number.isFinite(gpsAccuracy) ||
                gpsAccuracy <= 0 ||
                gpsAccuracy > 30
            ) {
                return res.status(400).json({
                    success: false,
                    message: "GPS accuracy must be 30 metres or better. Please retry."
                });
            }

            const gpsAge = Date.now() - capturedAt;
            if (
                !Number.isFinite(capturedAt) ||
                gpsAge < -5000 ||
                gpsAge > 15000
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Attendance GPS reading is expired. Capture your location again."
                });
            }

            if (!session.venueId) {
                return res.status(400).json({
                    success: false,
                    message: "This attendance session has no registered classroom venue."
                });
            }

            const venueSnapshot = await db
                .collection("classroomLocations")
                .doc(String(session.venueId))
                .get();

            if (!venueSnapshot.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Registered classroom GPS location was not found."
                });
            }

            const venue = venueSnapshot.data();
            const venueLat = Number(venue.latitude);
            const venueLng = Number(venue.longitude);
            const radiusMetres = Number(venue.radiusMetres || 15);

            if (
                venue.active !== true ||
                !Number.isFinite(venueLat) ||
                !Number.isFinite(venueLng) ||
                !Number.isFinite(radiusMetres) ||
                radiusMetres <= 0
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Registered classroom GPS location is inactive or invalid. Contact the Admin."
                });
            }

            const classroomDistance = attendanceDistanceMetres(
                studentLat,
                studentLng,
                venueLat,
                venueLng
            );

            if (classroomDistance > radiusMetres) {
                return res.status(403).json({
                    success: false,
                    message: "You are outside the registered classroom attendance area. Distance: " +
                        Math.round(classroomDistance) + " metres; allowed: " +
                        radiusMetres + " metres."
                });
            }

            const faceSnapshot = await db
                .collection("studentFaceEnrollments")
                .doc(req.user.sub)
                .get();

            if (
                !faceSnapshot.exists ||
                faceSnapshot.data().consentGiven !== true ||
                    faceSnapshot.data().consentVersion !== "1.1" ||
                    Number(faceSnapshot.data().captureCount || 0) < 3
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Please provide face-enrollment consent before continuing."
                });
            }

            // QR VALIDATED.
            // CAMERA PREVIEW MAY START ON THE FRONTEND.
            // REAL FACE MATCHING AND LIVENESS ARE NOT CONNECTED.
            // ATTENDANCE MUST NOT BE MARKED AT THIS STAGE.

            return res.status(200).json({
                success: true,
                stage: "face_verification_required",
                verificationAvailable: false,
                sessionId: String(sessionId),
                session: {
                    subject: session.subject || "",
                    classType: session.classType || "",
                    classroom: session.classroom || ""
                },
                message: "QR validated. Face camera can now be activated. Secure face verification is not connected yet, so attendance has not been marked."
            });

        } catch (error) {
            logError("Attendance scan error");
            console.error(error);

            return res.status(500).json({
                success: false,
                message: "Unable to process attendance."
            });
        }
    }
);

// CAMPUSOS NEXUS AI DOCUMENT MANAGEMENT
app.use(
    "/api/admin/nexus-documents",
    require("./nexusDocumentRoutes")
);

// ADMIN STUDENT ACCOUNT ROUTES
app.use(
    "/api/admin",
    require("./studentAccountRoutes")
);

// LIBRARY ADMIN ACCOUNT MANAGEMENT ROUTES
app.use("/api/admin/library-admins", require("./libraryAdminRoutes"));
app.use("/api/admin/bus-admins", require("./busAdminRoutes"));

// ADMIN AND TEACHER ASSIGNMENT ROUTES
app.use(
    "/api",
    require("./assignmentRoutes")
);

// ATTENDANCE CORRECTION AND AUDIT ROUTES
app.use("/api", require("./attendanceCorrectionRoutes"));

// CAMPUSOS AI ASSISTANT ROUTES
app.use("/api", require("./aiRoutes"));
app.use("/api", require("./nexusPracticeRoutes"));
// CAMPUSOS TIMETABLE ROUTES
app.use("/api", require("./timetableRoutes"));

// EXAM MARKS SUBMISSION AND ADMIN APPROVAL ROUTES
app.use("/api", require("./examMarksRoutes"));
app.use("/api", require("./onlineExamRoutes"));

// CLASSROOM GPS REGISTRATION ROUTES
app.use("/api", require("./classroomGpsRoutes"));
app.use("/api", require("./teacherSelfAttendanceRoutes"));
app.use("/api", require("./studentCampusLocationRoutes"));

// STUDENT NOTIFICATIONS ROUTES
app.use("/api/notifications", require("./notificationRoutes"));

// PARENT DASHBOARD AND CHILD ACADEMIC ACCESS


// ADMIN ANNOUNCEMENTS AND STUDENT NOTIFICATION DELIVERY
app.use("/api/announcements", require("./announcementRoutes"));

// STUDENT EVENTS AND NOTICES ROUTES
app.use("/api/events", require("./eventRoutes"));

// TEACHER ANNOUNCEMENTS ROUTES
app.use("/api/teacher/announcements", require("./teacherAnnouncementRoutes"));

app.use("/api/library", require("./libraryRoutes"));
app.use("/api/bus", require("./busRoutes"));
app.use("/api/study-planner", require("./studyPlannerRoutes"));
app.use("/api/focus", require("./focusModeRoutes"));
app.use("/api/hostel", require("./hostelRoutes"));
app.use("/api/fee-structures", require("./feeStructureRoutes"));
app.use("/api/fee-allocation", require("./feeAllocationRoutes"));
app.use("/api/fee-payment", require("./feePaymentRoutes"));
app.use("/api/registration", require("./registrationRoutes"));
// START SERVER
app.listen(PORT, () => {
    console.log("\n");

    console.log(
        `${colors.magenta}${colors.bold}╔══════════════════════════════════════╗${colors.reset}`
    );

    console.log(
        `${colors.magenta}${colors.bold}║          CAMPUSOS SERVER             ║${colors.reset}`
    );

    console.log(
        `${colors.magenta}${colors.bold}╚══════════════════════════════════════╝${colors.reset}`
    );

    logSuccess(`Server running at http://localhost:${PORT}`);
    logSuccess("Firebase Admin module loaded");
    logInfo("Firestore teacher sessions enabled.");
    logInfo("Firestore student attendance retrieval enabled.");
    logInfo("CampusOS is ready to receive requests.");

    console.log("\n");
});

