const express = require("express");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

const ANNOUNCEMENTS = "announcements";
const NOTIFICATIONS = "notifications";
const STUDENTS = "pendingRegistrations";

// ==========================================
// ADMIN AUTHENTICATION
// ==========================================

async function verifyAdmin(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Administrator Firebase token required."
            });
        }

        const token = header.slice(7).trim();
        const decoded = await auth.verifyIdToken(token);

        if (decoded.admin !== true) {
            return res.status(403).json({
                success: false,
                message: "Administrator access required."
            });
        }

        req.admin = decoded;
        return next();

    } catch (error) {
        console.error("Announcement authentication error:", error.message);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired administrator token."
        });
    }
}

// ==========================================
// INPUT VALIDATION
// ==========================================

function validateAnnouncement(body) {
    const title = typeof body.title === "string" ? body.title.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    const type = typeof body.type === "string" ? body.type : "general";
    const audience = typeof body.audience === "string" ? body.audience : "all";
    const status = typeof body.status === "string" ? body.status : "draft";

    if (!title || title.length > 150) {
        throw new Error("Title is required and must be under 150 characters.");
    }

    if (!message || message.length > 5000) {
        throw new Error("Message is required and must be under 5000 characters.");
    }

    if (!["general", "important", "urgent", "academic", "holiday"].includes(type)) {
        throw new Error("Invalid announcement type.");
    }

    if (!["all"].includes(audience)) {
        throw new Error("Unsupported audience selection.");
    }

    if (!["draft", "published"].includes(status)) {
        throw new Error("Invalid publication status.");
    }

    return { title, message, type, audience, status };
}

// ==========================================
// GET ANNOUNCEMENT HISTORY
// ==========================================

router.get("/", verifyAdmin, async (req, res) => {
    try {
        const snapshot = await db
            .collection(ANNOUNCEMENTS)
            .orderBy("createdAt", "desc")
            .limit(200)
            .get();

        const announcements = snapshot.docs.map(doc => {
            const data = doc.data();

            return {
                id: doc.id,
                title: data.title || "",
                message: data.message || "",
                type: data.type || "general",
                audience: data.audience || "all",
                status: data.status || "draft",
                recipientCount: data.recipientCount || 0,
                createdAt: data.createdAt
                    ? data.createdAt.toDate().toISOString()
                    : null,
                publishedAt: data.publishedAt
                    ? data.publishedAt.toDate().toISOString()
                    : null
            };
        });

        return res.json({
            success: true,
            announcements
        });

    } catch (error) {
        console.error("Load announcements error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load announcements."
        });
    }
});

// ==========================================
// CREATE ANNOUNCEMENT
// ==========================================

router.post("/", verifyAdmin, async (req, res) => {
    try {
        const announcement = validateAnnouncement(req.body || {});

        // Creation is always a draft.
        // Publishing uses the separate publish endpoint.
        const reference = await db.collection(ANNOUNCEMENTS).add({
            ...announcement,
            status: "draft",
            recipientCount: 0,
            createdBy: req.admin.uid,
            createdAt: FieldValue.serverTimestamp(),
            publishedAt: null
        });

        return res.status(201).json({
            success: true,
            message: "Announcement saved as draft.",
            announcementId: reference.id
        });

    } catch (error) {
        console.error("Create announcement error:", error);

        return res.status(400).json({
            success: false,
            message: error.message || "Unable to create announcement."
        });
    }
});

// ==========================================
// PUBLISH ANNOUNCEMENT
// ==========================================

router.post("/:announcementId/publish", verifyAdmin, async (req, res) => {
    try {
        const announcementId = req.params.announcementId;

        if (!/^[a-zA-Z0-9_-]{1,150}$/.test(announcementId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid announcement ID."
            });
        }

        const announcementRef = db.collection(ANNOUNCEMENTS).doc(announcementId);
        const announcementSnapshot = await announcementRef.get();

        if (!announcementSnapshot.exists) {
            return res.status(404).json({
                success: false,
                message: "Announcement not found."
            });
        }

        const announcement = announcementSnapshot.data();

        if (announcement.status === "published") {
            return res.status(409).json({
                success: false,
                message: "Announcement has already been published."
            });
        }

        if (announcement.status !== "draft") {
            return res.status(400).json({
                success: false,
                message: "Only draft announcements can be published."
            });
        }

        // Only approved student accounts with a Firebase UID.
        const studentsSnapshot = await db
            .collection(STUDENTS)
            .where("status", "==", "approved")
            .get();

        const students = studentsSnapshot.docs
            .map(doc => {
                const data = doc.data();

                return {
                    uid: data.studentUid || ""
                };
            })
            .filter(student => student.uid);

        if (students.length === 0) {
            return res.status(400).json({
                success: false,
                message: "No approved student accounts were found."
            });
        }

        // Firestore batch supports at most 500 writes.
        // Each student receives one notification plus one
        // delivery marker for this announcement.
        const totalWrites = students.length * 2;

        if (totalWrites > 450) {
            return res.status(413).json({
                success: false,
                message: "Too many students for safe single-request delivery. Bulk delivery needs a queued process."
            });
        }

        const deliveryRef = announcementRef.collection("deliveries");
        const deliveryBatch = db.batch();

        students.forEach(student => {
            const notificationRef = db.collection(NOTIFICATIONS).doc();
            const markerRef = deliveryRef.doc(student.uid);

            deliveryBatch.set(notificationRef, {
                recipientUid: student.uid,
                title: announcement.title,
                message: announcement.message,
                type: announcement.type,
                read: false,
                sender: "CampusOS Administration",
                announcementId,
                createdAt: FieldValue.serverTimestamp()
            });

            deliveryBatch.set(markerRef, {
                recipientUid: student.uid,
                notificationId: notificationRef.id,
                deliveredAt: FieldValue.serverTimestamp()
            });
        });

        deliveryBatch.update(announcementRef, {
            status: "published",
            recipientCount: students.length,
            publishedAt: FieldValue.serverTimestamp(),
            publishedBy: req.admin.uid
        });

        await deliveryBatch.commit();

        return res.json({
            success: true,
            message: "Announcement published successfully.",
            recipientCount: students.length
        });

    } catch (error) {
        console.error("Publish announcement error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to publish announcement."
        });
    }
});

module.exports = router;
