const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

const ANNOUNCEMENTS = "teacherAnnouncements";
const ASSIGNMENTS = "studentAssignments";
const NOTIFICATIONS = "notifications";

// ==========================================
// FIREBASE AUTHENTICATION
// ==========================================

async function authenticateTeacher(req, res, next) {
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

        if (
            decoded.role !== "Teacher" ||
            !decoded.uid ||
            decoded.admin === true
        ) {
            return res.status(403).json({
                success: false,
                message: "Teacher access required."
            });
        }

        const teacherDoc = await db
            .collection("teachers")
            .doc(decoded.uid)
            .get();

        if (
            !teacherDoc.exists ||
            teacherDoc.data().accountStatus !== "active"
        ) {
            return res.status(403).json({
                success: false,
                message: "Active teacher account required."
            });
        }

        req.account = decoded;
        req.teacher = teacherDoc.data();

        next();
    } catch (error) {
        console.error("Teacher announcement authentication:", error);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// ==========================================
// GET CURRENT TEACHER'S ACTIVE ASSIGNMENTS
// ==========================================

async function getTeacherAssignments(uid) {
    const snapshot = await db
        .collection(ASSIGNMENTS)
        .where("teacherUid", "==", uid)
        .where("status", "==", "active")
        .get();

    return snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
    }));
}

// ==========================================
// GET TEACHER'S OWN NOTICE HISTORY
// ==========================================

router.get("/", authenticateTeacher, async (req, res) => {
    try {
        const snapshot = await db
            .collection(ANNOUNCEMENTS)
            .where("teacherUid", "==", req.account.uid)
            .get();

        const announcements = snapshot.docs
            .map(doc => ({
                id: doc.id,
                ...doc.data()
            }))
            .sort((a, b) => {
                const aTime = a.createdAt?.toMillis?.() || 0;
                const bTime = b.createdAt?.toMillis?.() || 0;
                return bTime - aTime;
            });

        return res.json({
            success: true,
            announcements
        });
    } catch (error) {
        console.error("Teacher announcement history:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load notice history."
        });
    }
});

// ==========================================
// CREATE TEACHER NOTICE DRAFT
// ==========================================

router.post("/", authenticateTeacher, async (req, res) => {
    try {
        const title = String(req.body.title || "").trim();
        const message = String(req.body.message || "").trim();

        const audience = req.body.audience || {};

        const className = String(audience.className || "").trim();
        const section = String(audience.section || "").trim();
        const semester = String(audience.semester || "").trim();
        const subject = String(audience.subject || "").trim();

        if (
            !title ||
            title.length > 120 ||
            !message ||
            message.length > 2000
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a title (max 120 characters) and message (max 2000 characters)."
            });
        }

        if (!className || !section || !semester) {
            return res.status(400).json({
                success: false,
                message: "Select a class, section and semester."
            });
        }

        const assignments = await getTeacherAssignments(
            req.account.uid
        );

        const matchingAssignments = assignments.filter(item =>
            String(item.className || "").trim() === className &&
            String(item.section || "").trim() === section &&
            String(item.semester || "").trim() === semester &&
            (!subject ||
                String(item.subject || "").trim() === subject)
        );

        const studentUids = [
            ...new Set(
                matchingAssignments
                    .map(item => item.studentUid)
                    .filter(Boolean)
            )
        ];

        if (!studentUids.length) {
            return res.status(403).json({
                success: false,
                message: "No active students are assigned to this target."
            });
        }

        const teacherName = req.teacher.name || "Teacher";

        const docRef = await db.collection(ANNOUNCEMENTS).add({
            teacherUid: req.account.uid,
            teacherName,
            title,
            message,
            audience: {
                className,
                section,
                semester,
                subject
            },
            status: "draft",
            recipientCount: studentUids.length,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        });

        return res.status(201).json({
            success: true,
            message: "Notice draft saved successfully.",
            announcementId: docRef.id,
            recipientCount: studentUids.length
        });
    } catch (error) {
        console.error("Create teacher notice:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to save notice draft."
        });
    }
});

// ==========================================
// PUBLISH NOTICE TO ASSIGNED STUDENTS ONLY
// ==========================================

router.post("/:announcementId/publish", authenticateTeacher, async (req, res) => {
    try {
        const announcementId = String(
            req.params.announcementId || ""
        ).trim();

        if (!/^[a-zA-Z0-9_-]{1,150}$/.test(announcementId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notice ID."
            });
        }

        const announcementRef = db
            .collection(ANNOUNCEMENTS)
            .doc(announcementId);

        const announcementDoc = await announcementRef.get();

        if (!announcementDoc.exists) {
            return res.status(404).json({
                success: false,
                message: "Notice not found."
            });
        }

        const announcement = announcementDoc.data();

        if (announcement.teacherUid !== req.account.uid) {
            return res.status(403).json({
                success: false,
                message: "You cannot publish another teacher's notice."
            });
        }

        if (announcement.status === "published") {
            return res.status(409).json({
                success: false,
                message: "This notice has already been published."
            });
        }

        if (announcement.status === "publishing") {
            return res.status(409).json({
                success: false,
                message: "This notice is already being published."
            });
        }

        // Recheck the teacher's current active assignments.
        const assignments = await getTeacherAssignments(
            req.account.uid
        );

        const target = announcement.audience || {};

        const matchingAssignments = assignments.filter(item =>
            String(item.className || "").trim() === target.className &&
            String(item.section || "").trim() === target.section &&
            String(item.semester || "").trim() === target.semester &&
            (!target.subject ||
                String(item.subject || "").trim() === target.subject)
        );

        const studentUids = [
            ...new Set(
                matchingAssignments
                    .map(item => item.studentUid)
                    .filter(Boolean)
            )
        ];

        if (!studentUids.length) {
            return res.status(403).json({
                success: false,
                message: "No currently assigned active students found."
            });
        }

        // Lock the notice to prevent duplicate publishing.
        const locked = await db.runTransaction(async transaction => {
            const current = await transaction.get(announcementRef);

            if (
                !current.exists ||
                current.data().teacherUid !== req.account.uid ||
                !["draft", "failed"].includes(current.data().status)
            ) {
                return false;
            }

            transaction.update(announcementRef, {
                status: "publishing",
                updatedAt: FieldValue.serverTimestamp()
            });

            return true;
        });

        if (!locked) {
            return res.status(409).json({
                success: false,
                message: "Notice cannot be published in its current state."
            });
        }

        try {
            // Deterministic notification IDs make retries safe.
            for (let i = 0; i < studentUids.length; i += 400) {
                const batch = db.batch();

                const chunk = studentUids.slice(i, i + 400);

                chunk.forEach(studentUid => {
                    const notificationId = crypto
                        .createHash("sha256")
                        .update(`${announcementId}|${studentUid}`)
                        .digest("hex");

                    const notificationRef = db
                        .collection(NOTIFICATIONS)
                        .doc(`teacher_${notificationId}`);

                    batch.set(notificationRef, {
                        recipientUid: studentUid,
                        title: announcement.title,
                        message: announcement.message,
                        type: "teacher_announcement",
                        read: false,
                        sender: `Teacher: ${req.teacher.name || "Teacher"}`,
                        teacherUid: req.account.uid,
                        teacherAnnouncementId: announcementId,
                        createdAt: FieldValue.serverTimestamp()
                    });
                });

                await batch.commit();
            }

            await announcementRef.update({
                status: "published",
                recipientCount: studentUids.length,
                publishedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return res.json({
                success: true,
                message: "Notice published successfully.",
                recipientCount: studentUids.length
            });
        } catch (publishError) {
            console.error("Teacher notice delivery:", publishError);

            await announcementRef.update({
                status: "failed",
                updatedAt: FieldValue.serverTimestamp()
            });

            throw publishError;
        }
    } catch (error) {
        console.error("Publish teacher notice:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to publish notice. Please try again."
        });
    }
});

module.exports = router;
