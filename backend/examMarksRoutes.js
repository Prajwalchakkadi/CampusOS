const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

// FIREBASE AUTHENTICATION
async function authenticate(req, res, next) {
console.log("[EXAM MARKS] API request received");
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase token required."
            });
        }

        req.account = await auth.verifyIdToken(header.slice(7).trim());
console.log(
    "[EXAM MARKS] Token verified. Admin:",
    req.account.admin === true
);
        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

function requireTeacher(req, res, next) {
    if (req.account.role !== "Teacher") {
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

function requireStudent(req, res, next) {
    if (req.account.role !== "Student") {
        return res.status(403).json({
            success: false,
            message: "Student access required."
        });
    }
    next();
}

function clean(value) {
    return typeof value === "string" ? value.trim() : "";
}

function same(a, b) {
    return clean(a).toLowerCase() === clean(b).toLowerCase();
}

// ==========================================
// TEACHER: SUBMIT EXAM MARKS
// ==========================================
router.post(
    "/exam-marks/submit",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const {
                className,
                section,
                semester,
                subject,
                examName
            } = req.body || {};

            const maxMarks = req.body?.maxMarks;
            const entries = req.body?.entries;

            if (
                !clean(className) ||
                !clean(section) ||
                !clean(semester) ||
                !clean(subject) ||
                !clean(examName)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Class, section, semester, subject and exam name are required."
                });
            }

            if (
                typeof maxMarks !== "number" ||
                !Number.isFinite(maxMarks) ||
                maxMarks <= 0 ||
                maxMarks > 10000
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Enter a valid maximum mark."
                });
            }

            if (
                !Array.isArray(entries) ||
                entries.length === 0 ||
                entries.length > 200
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Submit between 1 and 200 students."
                });
            }

            const teacherUid = req.account.uid;

            const teacherDoc = await db
                .collection("teachers")
                .doc(teacherUid)
                .get();

            if (
                !teacherDoc.exists ||
                teacherDoc.data().accountStatus !== "active"
            ) {
                return res.status(403).json({
                    success: false,
                    message: "Your teacher account is not active."
                });
            }

            // LOAD ONLY THIS TEACHER'S ACTIVE ASSIGNMENTS
            const assignmentSnapshot = await db
                .collection("studentAssignments")
                .where("teacherUid", "==", teacherUid)
                .where("status", "==", "active")
                .get();

            const assigned = new Map();

            assignmentSnapshot.forEach(doc => {
                const item = doc.data();

                if (
                    same(item.className, className) &&
                    same(item.section, section) &&
                    same(item.semester, semester) &&
                    same(item.subject, subject)
                ) {
                    assigned.set(item.studentUid, item);
                }
            });

            if (assigned.size === 0) {
                return res.status(403).json({
                    success: false,
                    message: "No active assignments found for this subject and class."
                });
            }

            // VALIDATE EVERY STUDENT AND MARK
            const seen = new Set();
            const validatedEntries = [];

            for (const entry of entries) {
                const studentUid = clean(entry?.studentUid);
                const marks = entry?.marks;

                if (!studentUid || seen.has(studentUid)) {
                    return res.status(400).json({
                        success: false,
                        message: "Student UIDs must be valid and unique."
                    });
                }

                seen.add(studentUid);

                if (
                    typeof marks !== "number" ||
                    !Number.isFinite(marks) ||
                    marks < 0 ||
                    marks > maxMarks
                ) {
                    return res.status(400).json({
                        success: false,
                        message: `Marks must be between 0 and ${maxMarks}.`
                    });
                }

                const assignment = assigned.get(studentUid);

                if (!assignment) {
                    return res.status(403).json({
                        success: false,
                        message: "A student is not assigned to you for this subject."
                    });
                }

                validatedEntries.push({
                    studentUid,
                    studentName: assignment.studentName || "",
                    marks
                });
            }

            // PREVENT DUPLICATE EXAM SUBMISSIONS
            const normalizedKey = JSON.stringify([
                className, section, semester, subject, examName
            ].map(value => clean(value).toLowerCase()));

            const submissionId = crypto
                .createHash("sha256")
                .update(normalizedKey)
                .digest("hex");

            // Check existing submissions from the previous system.
            const existingSnapshot = await db
                .collection("examMarks")
                .where("className", "==", clean(className))
                .get();

            const duplicateSubmission = existingSnapshot.docs.some(doc => {
                const existing = doc.data();

                return (
                    same(existing.section, section) &&
                    same(existing.semester, semester) &&
                    same(existing.subject, subject) &&
                    same(existing.examName, examName)
                );
            });

            if (duplicateSubmission) {
                return res.status(409).json({
                    success: false,
                    message: "Marks have already been submitted for this subject and examination."
                });
            }

            // A deterministic document ID prevents simultaneous duplicate submissions.
            const submissionRef = db.collection("examMarks").doc(submissionId);

            try {
                await submissionRef.create({
                    teacherUid,
                    teacherName: teacherDoc.data().name || "",
                    teacherEmail: teacherDoc.data().email || "",
                    className: clean(className),
                    section: clean(section),
                    semester: clean(semester),
                    subject: clean(subject),
                    examName: clean(examName),
                    maxMarks,
                    entries: validatedEntries,
                    studentUids: validatedEntries.map(item => item.studentUid),
                    approvalStatus: "pending",
                    submittedAt: FieldValue.serverTimestamp(),
                    reviewedAt: null,
                    reviewedBy: null,
                    rejectionReason: ""
                });
            } catch (error) {
                if (error.code === 6 || error.code === "already-exists") {
                    return res.status(409).json({
                        success: false,
                        message: "Marks have already been submitted for this subject and examination."
                    });
                }
                throw error;
            }

            return res.status(201).json({
                success: true,
                message: "Marks submitted for administrator approval.",
                submissionId: submissionRef.id,
                studentCount: validatedEntries.length
            });

        } catch (error) {
            console.error("Submit exam marks error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to submit exam marks."
            });
        }
    }
);

// ==========================================
// ADMIN: VIEW PENDING SUBMISSIONS
// ==========================================
router.get(
    "/admin/exam-marks/pending",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("examMarks")
                .where("approvalStatus", "==", "pending")
                .limit(100)
                .get();

            const submissions = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            return res.json({
                success: true,
                submissions
            });

        } catch (error) {
            console.error("Pending marks error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load pending marks."
            });
        }
    }
);

// ==========================================
// ADMIN: APPROVE SUBMISSION
// ==========================================
router.patch(
    "/admin/exam-marks/:id/approve",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const ref = db.collection("examMarks").doc(req.params.id);

            await db.runTransaction(async transaction => {
                const doc = await transaction.get(ref);

                if (!doc.exists) {
                    throw new Error("NOT_FOUND");
                }

                if (doc.data().approvalStatus !== "pending") {
                    throw new Error("ALREADY_REVIEWED");
                }

                if (doc.data().teacherUid === req.account.uid) {
                    throw new Error("SELF_REVIEW");
                }

                transaction.update(ref, {
                    approvalStatus: "approved",
                    reviewedBy: req.account.uid,
                    reviewedAt: FieldValue.serverTimestamp(),
                    rejectionReason: ""
                });
            });

            return res.json({
                success: true,
                message: "Marks approved. Students can now view their results."
            });

        } catch (error) {
            if (error.message === "SELF_REVIEW") {
                return res.status(403).json({
                    success: false,
                    message: "You cannot review your own exam marks submission."
                });
            }

            if (error.message === "NOT_FOUND") {
                return res.status(404).json({
                    success: false,
                    message: "Submission not found."
                });
            }

            if (error.message === "ALREADY_REVIEWED") {
                return res.status(409).json({
                    success: false,
                    message: "This submission has already been reviewed."
                });
            }

            console.error("Approve marks error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to approve marks."
            });
        }
    }
);

// ==========================================
// ADMIN: REJECT SUBMISSION
// ==========================================
router.patch(
    "/admin/exam-marks/:id/reject",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const reason = clean(req.body?.reason);

            if (reason.length < 5 || reason.length > 500) {
                return res.status(400).json({
                    success: false,
                    message: "Rejection reason must contain 5 to 500 characters."
                });
            }

            const ref = db.collection("examMarks").doc(req.params.id);

            await db.runTransaction(async transaction => {
                const doc = await transaction.get(ref);

                if (!doc.exists) {
                    throw new Error("NOT_FOUND");
                }

                if (doc.data().approvalStatus !== "pending") {
                    throw new Error("ALREADY_REVIEWED");
                }

                if (doc.data().teacherUid === req.account.uid) {
                    throw new Error("SELF_REVIEW");
                }

                transaction.update(ref, {
                    approvalStatus: "rejected",
                    reviewedBy: req.account.uid,
                    reviewedAt: FieldValue.serverTimestamp(),
                    rejectionReason: reason
                });
            });

            return res.json({
                success: true,
                message: "Marks submission rejected."
            });

        } catch (error) {
            if (error.message === "SELF_REVIEW") {
                return res.status(403).json({
                    success: false,
                    message: "You cannot review your own exam marks submission."
                });
            }

            if (error.message === "NOT_FOUND") {
                return res.status(404).json({
                    success: false,
                    message: "Submission not found."
                });
            }

            if (error.message === "ALREADY_REVIEWED") {
                return res.status(409).json({
                    success: false,
                    message: "This submission has already been reviewed."
                });
            }

            console.error("Reject marks error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to reject marks."
            });
        }
    }
);

// ==========================================
// STUDENT: VIEW ONLY THEIR APPROVED RESULTS
// ==========================================
router.get(
    "/student/exam-marks",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const studentUid = req.account.uid;

            const snapshot = await db
                .collection("examMarks")
                .where("studentUids", "array-contains", studentUid)
                .limit(200)
                .get();

            const results = [];

            snapshot.forEach(doc => {
                const submission = doc.data();

                if (submission.approvalStatus !== "approved") {
                    return;
                }

                const ownEntry = (submission.entries || []).find(
                    item => item.studentUid === studentUid
                );

                if (ownEntry) {
                    results.push({
                        submissionId: doc.id,
                        className: submission.className,
                        section: submission.section,
                        semester: submission.semester,
                        subject: submission.subject,
                        examName: submission.examName,
                        maxMarks: submission.maxMarks,
                        marks: ownEntry.marks,
                        approvedAt: submission.reviewedAt || null
                    });
                }
            });

            return res.json({
                success: true,
                results
            });

        } catch (error) {
            console.error("Student results error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load your exam results."
            });
        }
    }
);

module.exports = router;
