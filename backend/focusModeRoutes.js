const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { Timestamp, FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

const PAIRING_COLLECTION = "focusPairingCodes";
const DEVICE_COLLECTION = "focusDevices";
const SESSION_COLLECTION = "focusSessions";

function hashValue(value) {
    return crypto.createHash("sha256").update(value).digest("hex");
}

// ==========================================
// STUDENT FIREBASE AUTHENTICATION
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

        const decoded = await auth.verifyIdToken(header.slice(7).trim());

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
        console.error("Focus student authentication error:", error.code || error.message);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// ==========================================
// ANDROID DEVICE AUTHENTICATION
// ==========================================

async function authenticateDevice(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Focus device credential required."
            });
        }

        const token = header.slice(7).trim();

        if (!/^[a-f0-9]{64}$/i.test(token)) {
            return res.status(401).json({
                success: false,
                message: "Invalid device credential."
            });
        }

        const deviceRef = db.collection(DEVICE_COLLECTION).doc(hashValue(token));
        const deviceSnapshot = await deviceRef.get();

        if (!deviceSnapshot.exists) {
            return res.status(401).json({
                success: false,
                message: "Device is not paired."
            });
        }

        const device = deviceSnapshot.data();

        if (
            device.revoked === true ||
            !device.expiresAt ||
            device.expiresAt.toDate() <= new Date()
        ) {
            return res.status(401).json({
                success: false,
                message: "Device credential expired or revoked. Pair again."
            });
        }

        req.focusDevice = {
            uid: device.studentUid,
            deviceId: deviceRef.id
        };

        next();
    } catch (error) {
        console.error("Focus device authentication error:", error);

        return res.status(401).json({
            success: false,
            message: "Unable to authenticate Focus Mode device."
        });
    }
}

// ==========================================
// CREATE ONE-TIME PAIRING CODE
// Dashboard: Firebase student token required
// ==========================================

router.post("/pairing", authenticateStudent, async (req, res) => {
    try {
        const code = crypto.randomBytes(8).toString("hex").toUpperCase();
        const codeHash = hashValue(code);

        const expiresAt = Timestamp.fromDate(
            new Date(Date.now() + 5 * 60 * 1000)
        );

        await db.collection(PAIRING_COLLECTION).doc(codeHash).set({
            studentUid: req.student.uid,
            studentEmail: req.student.email,
            createdAt: FieldValue.serverTimestamp(),
            expiresAt,
            consumed: false
        });

        return res.status(201).json({
            success: true,
            code,
            expiresInSeconds: 300,
            message: "Pair this code with your CampusOS Focus Mode Android app."
        });
    } catch (error) {
        console.error("Create focus pairing code error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to create pairing code."
        });
    }
});

// ==========================================
// EXCHANGE ONE-TIME CODE FOR DEVICE TOKEN
// Android: no Firebase login required
// ==========================================

router.post("/pairing/exchange", async (req, res) => {
    try {
        const code = String(req.body.code || "").trim().toUpperCase();

        if (!/^[A-F0-9]{16}$/.test(code)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid pairing code."
            });
        }

        const codeHash = hashValue(code);
        const pairingRef = db.collection(PAIRING_COLLECTION).doc(codeHash);

        const deviceToken = crypto.randomBytes(32).toString("hex");
        const deviceHash = hashValue(deviceToken);
        const deviceRef = db.collection(DEVICE_COLLECTION).doc(deviceHash);

        const expiresAt = Timestamp.fromDate(
            new Date(Date.now() + 90 * 24 * 60 * 60 * 1000)
        );

        let studentUid = "";

        await db.runTransaction(async (transaction) => {
            const pairingSnapshot = await transaction.get(pairingRef);

            if (!pairingSnapshot.exists) {
                throw new Error("INVALID_PAIRING_CODE");
            }

            const pairing = pairingSnapshot.data();

            if (
                pairing.consumed === true ||
                !pairing.expiresAt ||
                pairing.expiresAt.toDate() <= new Date()
            ) {
                throw new Error("EXPIRED_OR_USED_CODE");
            }

            studentUid = pairing.studentUid;

            transaction.update(pairingRef, {
                consumed: true,
                consumedAt: FieldValue.serverTimestamp()
            });

            transaction.set(deviceRef, {
                studentUid,
                createdAt: FieldValue.serverTimestamp(),
                expiresAt,
                revoked: false,
                platform: "android"
            });
        });

        return res.json({
            success: true,
            deviceToken,
            expiresAt: expiresAt.toDate().toISOString(),
            message: "CampusOS Focus Mode device paired successfully."
        });
    } catch (error) {
        if (
            error.message === "INVALID_PAIRING_CODE" ||
            error.message === "EXPIRED_OR_USED_CODE"
        ) {
            return res.status(400).json({
                success: false,
                message: "Pairing code is invalid, expired, or already used."
            });
        }

        console.error("Focus pairing exchange error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to pair this device."
        });
    }
});

// ==========================================
// CREATE FOCUS SESSION
// Android device credential required
// ==========================================

router.post("/sessions", authenticateDevice, async (req, res) => {
    try {
        const durationMinutes = Number(req.body.durationMinutes);
        const blockedApps = req.body.blockedApps;

        if (
            !Number.isInteger(durationMinutes) ||
            durationMinutes < 1 ||
            durationMinutes > 240
        ) {
            return res.status(400).json({
                success: false,
                message: "Focus duration must be between 1 and 240 minutes."
            });
        }

        if (
            !Array.isArray(blockedApps) ||
            blockedApps.length > 100 ||
            !blockedApps.every(
                app => typeof app === "string" &&
                    /^[a-zA-Z0-9_.]{3,200}$/.test(app)
            )
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid blocked-app list."
            });
        }

        const safeBlockedApps = [
            ...new Set(blockedApps.filter(
                app => app !== "com.whatsapp" &&
                    app !== "com.google.android.youtube" &&
                    app !== "com.campusos.focusmode"
            ))
        ];

        const sessionRef = db.collection(SESSION_COLLECTION).doc();

        await sessionRef.set({
            studentUid: req.focusDevice.uid,
            deviceId: req.focusDevice.deviceId,
            durationMinutes,
            blockedApps: safeBlockedApps,
            status: "active",
            startedAt: FieldValue.serverTimestamp(),
            endedAt: null,
            elapsedSeconds: 0,
            createdAt: FieldValue.serverTimestamp()
        });

        return res.status(201).json({
            success: true,
            sessionId: sessionRef.id,
            message: "Focus session synchronized."
        });
    } catch (error) {
        console.error("Create focus session error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to save focus session."
        });
    }
});

// ==========================================
// FINISH, PAUSE OR CANCEL A SESSION
// ==========================================

router.patch("/sessions/:sessionId", authenticateDevice, async (req, res) => {
    try {
        const sessionId = req.params.sessionId;
        const status = req.body.status;
        const elapsedSeconds = Number(req.body.elapsedSeconds);

        if (!/^[a-zA-Z0-9]{10,40}$/.test(sessionId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid session ID."
            });
        }

        if (!["paused", "completed", "cancelled"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid session status."
            });
        }

        if (
            !Number.isInteger(elapsedSeconds) ||
            elapsedSeconds < 0 ||
            elapsedSeconds > 86400
        ) {
            return res.status(400).json({
                success: false,
                message: "Invalid elapsed time."
            });
        }

        const sessionRef = db.collection(SESSION_COLLECTION).doc(sessionId);
        const snapshot = await sessionRef.get();

        if (
            !snapshot.exists ||
            snapshot.data().studentUid !== req.focusDevice.uid ||
            snapshot.data().deviceId !== req.focusDevice.deviceId
        ) {
            return res.status(404).json({
                success: false,
                message: "Focus session not found."
            });
        }

        if (snapshot.data().status !== "active") {
            return res.status(409).json({
                success: false,
                message: "This session is no longer active."
            });
        }

        await sessionRef.update({
            status,
            elapsedSeconds,
            endedAt: FieldValue.serverTimestamp()
        });

        return res.json({
            success: true,
            message: "Focus session updated."
        });
    } catch (error) {
        console.error("Update focus session error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to update focus session."
        });
    }
});

// ==========================================
// STUDENT FOCUS HISTORY
// Firebase student token required
// ==========================================

router.get("/sessions", authenticateStudent, async (req, res) => {
    try {
        const snapshot = await db.collection(SESSION_COLLECTION)
            .where("studentUid", "==", req.student.uid)
            .limit(100)
            .get();

        const sessions = snapshot.docs.map(document => {
            const data = document.data();

            return {
                id: document.id,
                durationMinutes: data.durationMinutes || 0,
                blockedApps: data.blockedApps || [],
                status: data.status || "unknown",
                elapsedSeconds: data.elapsedSeconds || 0,
                startedAt: data.startedAt
                    ? data.startedAt.toDate().toISOString()
                    : null,
                endedAt: data.endedAt
                    ? data.endedAt.toDate().toISOString()
                    : null
            };
        });

        sessions.sort((a, b) =>
            new Date(b.startedAt || 0) - new Date(a.startedAt || 0)
        );

        return res.json({
            success: true,
            sessions,
            total: sessions.length
        });
    } catch (error) {
        console.error("Get focus history error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load focus history."
        });
    }
});

module.exports = router;
