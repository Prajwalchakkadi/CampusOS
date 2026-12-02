
const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const QRCode = require("qrcode");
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

        // Student contact details
        email: data.email || user.email || "",
        phone: data.phone || "",

        // Parent details
        fatherName: data.fatherName || "",
        motherName: data.motherName || "",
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
                    status: "not_enrolled"
                });
            }

            const data = snapshot.data();

            return res.json({
                success: true,
                enrolled: data.status === "verified",
                consentGiven: data.consentGiven === true,
                status: data.status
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

            await reference.set({
                studentUid: req.user.sub,
                studentEmail: req.user.email || "",
                consentGiven: true,
                consentVersion: "1.0",
                consentedAt: now,
                status: "pending_provider",
                provider: null,
                updatedAt: now
            }, { merge: true });

            return res.status(201).json({
                success: true,
                enrolled: false,
                status: "pending_provider",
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
            const qrToken = crypto.randomBytes(32).toString("hex");

            const createdAt = new Date();
            const expiresAt = new Date(
                createdAt.getTime() + QR_EXPIRY_MS
            );

            const qrPayload = JSON.stringify({
                sessionId,
                qrToken
            });

            const qrCodeDataUrl = await QRCode.toDataURL(qrPayload);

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
                qrToken,
                qrCodeDataUrl,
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
                "Firestore attendance QR created: " + subject
            );

            return res.status(201).json({
                success: true,
                message: "Attendance QR created!",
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
                    qrCodeDataUrl: session.qrCodeDataUrl,
                    createdAt: session.createdAt,
                    expiresAt: session.expiresAt,
                    status: session.status
                }
            });

        } catch (error) {
            logError("QR creation error");
            console.error(error);

            return res.status(500).json({
                success: false,
                message: "Could not create attendance QR."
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
                        qrCodeDataUrl: session.qrCodeDataUrl,
                        createdAt: session.createdAt,
                        expiresAt: session.expiresAt,
                        status: expired ? "Expired" : "Active",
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

// STUDENT SCANS TEACHER QR
app.post(
    "/api/student/attendance/scan",
    authenticateToken,
    requireRole("Student"),
    async (req, res) => {
        try {
            const { sessionId, qrToken } = req.body || {};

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

            const faceSnapshot = await db
                .collection("studentFaceEnrollments")
                .doc(req.user.sub)
                .get();

            if (
                !faceSnapshot.exists ||
                faceSnapshot.data().consentGiven !== true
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

// CAMPUSOS AI ASSISTANT ROUTES
app.use("/api", require("./aiRoutes"));
// CAMPUSOS TIMETABLE ROUTES
app.use("/api", require("./timetableRoutes"));

// EXAM MARKS SUBMISSION AND ADMIN APPROVAL ROUTES
app.use("/api", require("./examMarksRoutes"));
app.use("/api", require("./onlineExamRoutes"));

// CLASSROOM GPS REGISTRATION ROUTES
app.use("/api", require("./classroomGpsRoutes"));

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

