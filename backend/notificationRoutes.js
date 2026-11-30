const express = require("express");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

const COLLECTION = "notifications";

// ==========================================
// FIREBASE AUTHENTICATION
// ==========================================

async function authenticateStudent(req, res, next) {
    try {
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

        const decoded = await auth.verifyIdToken(token);

        if (decoded.role !== "Student" || decoded.admin === true) {
            return res.status(403).json({
                success: false,
                message: "Student access only."
            });
        }

        req.student = {
            uid: decoded.uid,
            email: decoded.email || ""
        };

        next();

    } catch (error) {
        console.error("Notification authentication error:", error.code || error.message);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// ==========================================
// GET STUDENT NOTIFICATIONS
// ==========================================

router.get("/", authenticateStudent, async (req, res) => {
    try {
        const snapshot = await db
            .collection(COLLECTION)
            .where("recipientUid", "==", req.student.uid)
            .limit(200)
            .get();

        const notifications = snapshot.docs.map((document) => {
            const data = document.data();

            return {
                id: document.id,
                title: data.title || "CampusOS Notification",
                message: data.message || "",
                type: data.type || "general",
                read: data.read === true,
                createdAt: data.createdAt
                    ? data.createdAt.toDate().toISOString()
                    : null,
                sender: data.sender || "CampusOS"
            };
        });

        notifications.sort((a, b) => {
            return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
        });

        const unreadCount = notifications.filter(
            (notification) => !notification.read
        ).length;

        return res.json({
            success: true,
            notifications,
            unreadCount,
            total: notifications.length
        });

    } catch (error) {
        console.error("Get notifications error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load notifications."
        });
    }
});

// ==========================================
// MARK ONE NOTIFICATION AS READ
// ==========================================

router.patch("/:notificationId/read", authenticateStudent, async (req, res) => {
    try {
        const notificationId = req.params.notificationId;

        if (
            typeof notificationId !== "string" ||
            !/^[a-zA-Z0-9_-]{1,150}$/.test(notificationId)
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid notification ID."
            });
        }

        const notificationRef = db
            .collection(COLLECTION)
            .doc(notificationId);

        const result = await db.runTransaction(async (transaction) => {
            const document = await transaction.get(notificationRef);

            if (!document.exists) {
                return "NOT_FOUND";
            }

            const data = document.data();

            if (data.recipientUid !== req.student.uid) {
                return "FORBIDDEN";
            }

            if (data.read !== true) {
                transaction.update(notificationRef, {
                    read: true,
                    readAt: FieldValue.serverTimestamp()
                });
            }

            return "SUCCESS";
        });

        if (result === "NOT_FOUND") {
            return res.status(404).json({
                success: false,
                message: "Notification not found."
            });
        }

        if (result === "FORBIDDEN") {
            return res.status(403).json({
                success: false,
                message: "You cannot access this notification."
            });
        }

        return res.json({
            success: true,
            message: "Notification marked as read."
        });

    } catch (error) {
        console.error("Mark notification read error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to update notification."
        });
    }
});

// ==========================================
// MARK ALL NOTIFICATIONS AS READ
// ==========================================

router.patch("/read-all", authenticateStudent, async (req, res) => {
    try {
        const snapshot = await db
            .collection(COLLECTION)
            .where("recipientUid", "==", req.student.uid)
            .get();

        const unreadDocuments = snapshot.docs.filter(
            (document) => document.data().read !== true
        );

        for (let i = 0; i < unreadDocuments.length; i += 450) {
            const batch = db.batch();

            unreadDocuments.slice(i, i + 450).forEach((document) => {
                batch.update(document.ref, {
                    read: true,
                    readAt: FieldValue.serverTimestamp()
                });
            });

            await batch.commit();
        }

        return res.json({
            success: true,
            message: "All notifications marked as read.",
            updated: unreadDocuments.length
        });

    } catch (error) {
        console.error("Mark all notifications read error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to update notifications."
        });
    }
});

module.exports = router;
