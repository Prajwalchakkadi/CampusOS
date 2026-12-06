const express = require("express");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

const COLLECTION = "collegeTimetables";

const VALID_DAYS = [
    "Monday",
    "Tuesday",
    "Wednesday",
    "Thursday",
    "Friday",
    "Saturday"
];

const VALID_TYPES = ["Lecture", "Lab"];

// ==========================================
// FIREBASE AUTHENTICATION
// ==========================================

async function authenticate(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase token required."
            });
        }

        const decoded = await auth.verifyIdToken(
            header.slice(7).trim()
        );

        req.account = decoded;
        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// ==========================================
// ADMINISTRATOR ACCESS
// ==========================================

function requireAdmin(req, res, next) {
    if (req.account.admin !== true) {
        return res.status(403).json({
            success: false,
            message: "Administrator access required."
        });
    }

    next();
}

// ==========================================
// VALIDATE TIMETABLE DATA
// ==========================================

function validateEntry(data) {
    const fields = [
        "subject",
        "subjectCode",
        "teacherUid",
        "classroom",
        "day",
        "startTime",
        "endTime",
        "classType",
        "className",
        "section",
        "semester"
    ];

    for (const field of fields) {
        if (
            typeof data[field] !== "string" ||
            !data[field].trim()
        ) {
            return `${field} is required.`;
        }
    }

    if (!VALID_DAYS.includes(data.day)) {
        return "Invalid timetable day.";
    }

    if (!VALID_TYPES.includes(data.classType)) {
        return "Class type must be Lecture or Lab.";
    }

    const timePattern = /^([01]\d|2[0-3]):[0-5]\d$/;

    if (
        !timePattern.test(data.startTime) ||
        !timePattern.test(data.endTime)
    ) {
        return "Enter time in HH:MM format.";
    }

    if (data.startTime >= data.endTime) {
        return "End time must be later than start time.";
    }

    return null;
}

// ==========================================
// ADMIN: VIEW ALL TIMETABLE ENTRIES
// ==========================================

router.get(
    "/admin/timetable",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection(COLLECTION)
                .get();

            const entries = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            return res.json({
                success: true,
                entries
            });

        } catch (error) {
            console.error("Admin timetable error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load timetable."
            });
        }
    }
);

// ==========================================
// ADMIN: CREATE TIMETABLE ENTRY
// ==========================================

router.post(
    "/admin/timetable",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const data = req.body || {};
            const validationError = validateEntry(data);

            if (validationError) {
                return res.status(400).json({
                    success: false,
                    message: validationError
                });
            }

            const teacherSnapshot = await db
                .collection("teachers")
                .doc(data.teacherUid.trim())
                .get();

            if (
                !teacherSnapshot.exists ||
                teacherSnapshot.data().accountStatus !== "active"
            ) {
                return res.status(404).json({
                    success: false,
                    message: "Active teacher account not found."
                });
            }

            const teacher = teacherSnapshot.data();

            const entry = {
                subject: data.subject.trim(),
                subjectCode: data.subjectCode.trim(),
                teacherUid: data.teacherUid.trim(),
                teacherName: teacher.name || "",
                classroom: data.classroom.trim(),
                day: data.day,
                startTime: data.startTime,
                endTime: data.endTime,
                classType: data.classType,
                className: data.className.trim(),
                section: data.section.trim(),
                semester: data.semester.trim(),
                published: false,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
                createdBy: req.account.uid
            };

            const reference = await db
                .collection(COLLECTION)
                .add(entry);

            return res.status(201).json({
                success: true,
                message: "Timetable entry created. Publish it when ready.",
                id: reference.id
            });

        } catch (error) {
            console.error("Create timetable error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to create timetable entry."
            });
        }
    }
);

// ==========================================
// ADMIN: EDIT TIMETABLE ENTRY
// ==========================================

router.put(
    "/admin/timetable/:id",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const data = req.body || {};
            const validationError = validateEntry(data);

            if (validationError) {
                return res.status(400).json({
                    success: false,
                    message: validationError
                });
            }

            const reference = db
                .collection(COLLECTION)
                .doc(req.params.id);

            const existing = await reference.get();

            if (!existing.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Timetable entry not found."
                });
            }

            const teacherSnapshot = await db
                .collection("teachers")
                .doc(data.teacherUid.trim())
                .get();

            if (
                !teacherSnapshot.exists ||
                teacherSnapshot.data().accountStatus !== "active"
            ) {
                return res.status(404).json({
                    success: false,
                    message: "Active teacher account not found."
                });
            }

            const teacher = teacherSnapshot.data();

            await reference.update({
                subject: data.subject.trim(),
                subjectCode: data.subjectCode.trim(),
                teacherUid: data.teacherUid.trim(),
                teacherName: teacher.name || "",
                classroom: data.classroom.trim(),
                day: data.day,
                startTime: data.startTime,
                endTime: data.endTime,
                classType: data.classType,
                className: data.className.trim(),
                section: data.section.trim(),
                semester: data.semester.trim(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return res.json({
                success: true,
                message: "Timetable updated successfully."
            });

        } catch (error) {
            console.error("Update timetable error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to update timetable."
            });
        }
    }
);

// ==========================================
// ADMIN: PUBLISH OR UNPUBLISH
// ==========================================

router.patch(
    "/admin/timetable/:id/publish",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const { published } = req.body || {};

            if (typeof published !== "boolean") {
                return res.status(400).json({
                    success: false,
                    message: "Published must be true or false."
                });
            }

            const reference = db
                .collection(COLLECTION)
                .doc(req.params.id);

            const existing = await reference.get();

            if (!existing.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Timetable entry not found."
                });
            }

            await reference.update({
                published,
                updatedAt: FieldValue.serverTimestamp()
            });

            return res.json({
                success: true,
                message: published
                    ? "Timetable published successfully."
                    : "Timetable unpublished successfully."
            });

        } catch (error) {
            console.error("Publish timetable error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to change publication status."
            });
        }
    }
);

// ==========================================
// ADMIN: DELETE TIMETABLE ENTRY
// ==========================================

router.delete(
    "/admin/timetable/:id",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const reference = db
                .collection(COLLECTION)
                .doc(req.params.id);

            const existing = await reference.get();

            if (!existing.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Timetable entry not found."
                });
            }

            await reference.delete();

            return res.json({
                success: true,
                message: "Timetable entry deleted."
            });

        } catch (error) {
            console.error("Delete timetable error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to delete timetable entry."
            });
        }
    }
);

// ==========================================

// ==========================================
// TEACHER: VIEW OWN PUBLISHED TIMETABLE
// ==========================================

router.get(
    "/teacher/timetable",
    authenticate,
    async (req, res) => {
        try {
            if (req.account.role !== "Teacher") {
                return res.status(403).json({
                    success: false,
                    message: "Teacher access only."
                });
            }

            const snapshot = await db
                .collection(COLLECTION)
                .where("published", "==", true)
                .get();

            const entries = snapshot.docs
                .map(doc => ({
                    id: doc.id,
                    ...doc.data()
                }))
                .filter(entry =>
                    entry.teacherUid === req.account.uid
                );

            entries.sort((a, b) => {
                const dayDifference =
                    VALID_DAYS.indexOf(a.day) -
                    VALID_DAYS.indexOf(b.day);

                return dayDifference ||
                    a.startTime.localeCompare(b.startTime);
            });

            return res.json({
                success: true,
                entries
            });

        } catch (error) {
            console.error("Teacher timetable error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load teacher timetable."
            });
        }
    }
);

// ==========================================
// TEACHER: VIEW ASSIGNED CLASS TIMETABLES
// ==========================================

router.get(
    "/teacher/class-timetable",
    authenticate,
    async (req, res) => {
        try {
            if (req.account.role !== "Teacher") {
                return res.status(403).json({
                    success: false,
                    message: "Teacher access only."
                });
            }

            const assignmentSnapshot = await db
                .collection("studentAssignments")
                .where("teacherUid", "==", req.account.uid)
                .where("status", "==", "active")
                .get();

            if (assignmentSnapshot.empty) {
                return res.json({
                    success: true,
                    entries: [],
                    message: "No active class assignments found."
                });
            }

            const assignments = assignmentSnapshot.docs.map(doc => {
                const data = doc.data();

                return {
                    className: String(data.className || "").toLowerCase(),
                    section: String(data.section || "").toLowerCase(),
                    semester: String(data.semester || "").toLowerCase()
                };
            });

            const timetableSnapshot = await db
                .collection(COLLECTION)
                .where("published", "==", true)
                .get();

            const entries = timetableSnapshot.docs
                .map(doc => ({
                    id: doc.id,
                    ...doc.data()
                }))
                .filter(entry =>
                    assignments.some(assignment =>
                        assignment.className ===
                            String(entry.className || "").toLowerCase() &&
                        assignment.section ===
                            String(entry.section || "").toLowerCase() &&
                        assignment.semester ===
                            String(entry.semester || "").toLowerCase()
                    )
                );

            entries.sort((a, b) => {
                const dayDifference =
                    VALID_DAYS.indexOf(a.day) -
                    VALID_DAYS.indexOf(b.day);

                return dayDifference ||
                    a.startTime.localeCompare(b.startTime);
            });

            return res.json({
                success: true,
                entries
            });

        } catch (error) {
            console.error("Teacher class timetable error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load assigned class timetables."
            });
        }
    }
);

// STUDENT: VIEW OWN PUBLISHED TIMETABLE
// ==========================================

router.get(
    "/student/timetable",
    authenticate,
    async (req, res) => {
        try {
            if (req.account.role !== "Student") {
                return res.status(403).json({
                    success: false,
                    message: "Student access only."
                });
            }

            const assignmentSnapshot = await db
                .collection("studentAssignments")
                .where("studentUid", "==", req.account.uid)
                .where("status", "==", "active")
                .get();

            if (assignmentSnapshot.empty) {
                return res.json({
                    success: true,
                    entries: [],
                    message: "No active class assignments found."
                });
            }

            const assignments = assignmentSnapshot.docs.map(
                doc => doc.data()
            );

            const timetableSnapshot = await db
                .collection(COLLECTION)
                .where("published", "==", true)
                .get();

            const entries = timetableSnapshot.docs
                .map(doc => ({
                    id: doc.id,
                    ...doc.data()
                }))
                .filter(entry =>
                    assignments.some(assignment =>
                        assignment.className.toLowerCase() ===
                            String(entry.className).toLowerCase() &&
                        assignment.section.toLowerCase() ===
                            String(entry.section).toLowerCase() &&
                        assignment.semester.toLowerCase() ===
                            String(entry.semester).toLowerCase()
                    )
                );

            entries.sort((a, b) => {
                const dayDifference =
                    VALID_DAYS.indexOf(a.day) -
                    VALID_DAYS.indexOf(b.day);

                return dayDifference ||
                    a.startTime.localeCompare(b.startTime);
            });

            return res.json({
                success: true,
                entries
            });

        } catch (error) {
            console.error("Student timetable error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load student timetable."
            });
        }
    }
);

module.exports = router;
