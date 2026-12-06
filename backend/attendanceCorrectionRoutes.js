const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

async function authenticate(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase token required."
            });
        }

        req.account = await auth.verifyIdToken(header.slice(7).trim());
        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token."
        });
    }
}

function requireTeacher(req, res, next) {
    if (req.account.role !== "Teacher" || req.account.admin === true) {
        return res.status(403).json({
            success: false,
            message: "Teacher access required."
        });
    }
    next();
}

function requireAdmin(req, res, next) {
    if (req.account.admin !== true) {
        return res.status(403).json({
            success: false,
            message: "Administrator access required."
        });
    }
    next();
}

function sameClass(assignment, session) {
    return assignment.status === "active" &&
        String(assignment.className || "").trim() === String(session.className || "").trim() &&
        String(assignment.section || "").trim() === String(session.section || "").trim() &&
        String(assignment.semester || "").trim() === String(session.semester || "").trim() &&
        String(assignment.subject || "").trim() === String(session.subject || "").trim();
}

async function getTeacherSession(sessionId, teacherUid) {
    const ref = db.collection("teacherAttendanceSessions").doc(String(sessionId));
    const snapshot = await ref.get();

    if (!snapshot.exists) return null;

    const session = snapshot.data();

    if (String(session.teacherId) !== String(teacherUid)) return null;

    return { ref, data: session };
}

// TEACHER: LOAD OWN LECTURE SESSIONS
router.get(
    "/teacher/attendance-correction/sessions",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const snapshot = await db.collection("teacherAttendanceSessions")
                .where("teacherId", "==", String(req.account.uid))
                .get();

            const sessions = snapshot.docs.map(doc => {
                const item = doc.data();

                return {
                    id: doc.id,
                    className: item.className || "",
                    section: item.section || "",
                    semester: item.semester || "",
                    subject: item.subject || "",
                    classType: item.classType || "",
                    classroom: item.classroom || "",
                    createdAt: item.createdAt || ""
                };
            });

            sessions.sort((a, b) =>
                String(b.createdAt).localeCompare(String(a.createdAt))
            );

            return res.json({ success: true, sessions });
        } catch (error) {
            console.error("Attendance correction sessions error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load lecture sessions."
            });
        }
    }
);

// TEACHER: LOAD STUDENTS ASSIGNED TO THE SELECTED SESSION
router.get(
    "/teacher/attendance-correction/sessions/:sessionId/students",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const result = await getTeacherSession(
                req.params.sessionId,
                req.account.uid
            );

            if (!result) {
                return res.status(404).json({
                    success: false,
                    message: "Your lecture session was not found."
                });
            }

            const session = result.data;

            const snapshot = await db.collection("studentAssignments")
                .where("teacherUid", "==", String(req.account.uid))
                .where("status", "==", "active")
                .get();

            const students = [];
            const seen = new Set();

            snapshot.docs.forEach(doc => {
                const item = doc.data();

                if (
                    sameClass(item, session) &&
                    item.studentUid &&
                    !seen.has(String(item.studentUid))
                ) {
                    seen.add(String(item.studentUid));

                    students.push({
                        studentUid: String(item.studentUid),
                        studentName: item.studentName || "Student",
                        studentEmail: item.studentEmail || ""
                    });
                }
            });

            return res.json({ success: true, students });
        } catch (error) {
            console.error("Attendance correction students error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load assigned students."
            });
        }
    }
);

// TEACHER: RECORD OR CORRECT ATTENDANCE WITH AUDIT HISTORY
router.post(
    "/teacher/attendance-correction",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const {
                sessionId,
                studentUid,
                status,
                lateEntry,
                reason
            } = req.body || {};

            const teacherUid = String(req.account.uid);
            const cleanStudentUid = String(studentUid || "").trim();
            const cleanReason = String(reason || "").trim();
            const isLateEntry = lateEntry === true;

            if (
                !sessionId ||
                !cleanStudentUid ||
                !["Present", "Absent"].includes(status) ||
                !cleanReason ||
                cleanReason.length > 500
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Session, student, valid status and a reason of 1–500 characters are required."
                });
            }

            if (isLateEntry && status !== "Present") {
                return res.status(400).json({
                    success: false,
                    message: "Late Entry can only be recorded with Present status."
                });
            }

            const result = await getTeacherSession(sessionId, teacherUid);

            if (!result) {
                return res.status(404).json({
                    success: false,
                    message: "Your lecture session was not found."
                });
            }

            const session = result.data;

            const assignmentSnapshot = await db.collection("studentAssignments")
                .where("teacherUid", "==", teacherUid)
                .where("status", "==", "active")
                .get();

            const authorized = assignmentSnapshot.docs.some(doc => {
                const item = doc.data();

                return String(item.studentUid) === cleanStudentUid &&
                    sameClass(item, session);
            });

            if (!authorized) {
                return res.status(403).json({
                    success: false,
                    message: "You are not authorized to update this student's attendance."
                });
            }

            const recordId = crypto.createHash("sha256")
                .update(`${sessionId}|${cleanStudentUid}`)
                .digest("hex");

            const recordRef = db.collection("attendanceRecords").doc(recordId);
            const auditRef = db.collection("attendanceCorrectionLogs").doc();

            const now = new Date();
            const markedAt = now.toISOString();
            const sessionDate = new Date(session.createdAt || now);

            const recordData = {
                studentId: cleanStudentUid,
                teacherId: teacherUid,
                sessionId: String(sessionId),
                subject: session.subject || "",
                classType: session.classType || "",
                classroom: session.classroom || "",
                className: session.className || "",
                section: session.section || "",
                semester: session.semester || "",
                date: Number.isNaN(sessionDate.getTime())
                    ? now.toISOString().slice(0, 10)
                    : sessionDate.toISOString().slice(0, 10),
                markedAt,
                status,
                lateEntry: isLateEntry,
                lateEntryReason: isLateEntry ? cleanReason : "",
                source: "teacher_manual_entry",
                verificationType: "manual_teacher_entry",
                manualReason: cleanReason,
                updatedAt: markedAt
            };

            let action = "manual_entry";
            let previous = null;

            await db.runTransaction(async transaction => {
                const existingSnapshot = await transaction.get(recordRef);
                const oldData = existingSnapshot.exists
                    ? existingSnapshot.data()
                    : null;

                if (oldData && String(oldData.sessionId) !== String(sessionId)) {
                    throw new Error("ATTENDANCE_RECORD_SESSION_MISMATCH");
                }

                if (oldData) {
                    action = "correction";
                    previous = {
                        status: oldData.status || "",
                        lateEntry: oldData.lateEntry === true,
                        manualReason: oldData.manualReason || ""
                    };
                }

                if (!oldData) {
                    recordData.createdAt = markedAt;
                } else {
                    recordData.createdAt = oldData.createdAt || markedAt;
                }

                transaction.set(recordRef, recordData);

                transaction.set(auditRef, {
                    recordId,
                    sessionId: String(sessionId),
                    studentId: cleanStudentUid,
                    teacherId: teacherUid,
                    action,
                    previous,
                    newStatus: status,
                    newLateEntry: isLateEntry,
                    reason: cleanReason,
                    subject: session.subject || "",
                    className: session.className || "",
                    section: session.section || "",
                    semester: session.semester || "",
                    createdAt: FieldValue.serverTimestamp()
                });
            });

            return res.json({
                success: true,
                message: action === "correction"
                    ? "Attendance corrected and audit history saved."
                    : "Manual attendance recorded and audit history saved.",
                action,
                recordId
            });
        } catch (error) {
            if (error.message === "ATTENDANCE_RECORD_SESSION_MISMATCH") {
                return res.status(409).json({
                    success: false,
                    message: "An existing attendance record belongs to another session."
                });
            }

            console.error("Attendance correction error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to save attendance correction."
            });
        }
    }
);

// ADMIN: REVIEW ATTENDANCE CORRECTION AUDIT HISTORY
router.get(
    "/admin/attendance-correction/logs",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const snapshot = await db.collection("attendanceCorrectionLogs")
                .limit(200)
                .get();

            const logs = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            logs.sort((a, b) => {
                const first = a.createdAt?.toMillis?.() || 0;
                const second = b.createdAt?.toMillis?.() || 0;
                return second - first;
            });

            return res.json({ success: true, logs });
        } catch (error) {
            console.error("Attendance correction audit error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load correction history."
            });
        }
    }
);

module.exports = router;
