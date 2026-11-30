const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");
const { sendLibraryAdminSetupEmail } = require("./emailService");

const router = express.Router();

// Only the main CampusOS Administrator can manage Library Admin accounts.
async function verifyMainAdmin(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ")
            ? header.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Administrator token required."
            });
        }

        const decoded = await auth.verifyIdToken(token);

        if (decoded.admin !== true) {
            return res.status(403).json({
                success: false,
                message: "Main CampusOS Administrator access required."
            });
        }

        req.adminUser = decoded;
        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired administrator token."
        });
    }
}

// CREATE LIBRARY ADMIN ACCOUNT
router.post("/", verifyMainAdmin, async (req, res) => {
    let createdUid = null;

    try {
        const name = String(req.body?.name || "").trim();
        const email = String(req.body?.email || "").trim().toLowerCase();

        if (name.length < 2 || name.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid Library Admin name."
            });
        }

        if (
            email.length > 254 ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid email address."
            });
        }

        const existingProfile = await db
            .collection("libraryAdmins")
            .where("email", "==", email)
            .limit(1)
            .get();

        if (!existingProfile.empty) {
            return res.status(409).json({
                success: false,
                message: "A Library Admin profile already exists for this email."
            });
        }

        try {
            await auth.getUserByEmail(email);

            return res.status(409).json({
                success: false,
                message: "This email already belongs to another CampusOS account. Use a different email."
            });
        } catch (error) {
            if (error.code !== "auth/user-not-found") {
                throw error;
            }
        }

        const user = await auth.createUser({
            email,
            password: crypto.randomBytes(32).toString("hex"),
            displayName: name,
            emailVerified: false,
            disabled: false
        });

        createdUid = user.uid;

        await auth.setCustomUserClaims(user.uid, {
            role: "LibraryAdmin",
            libraryAdmin: true
        });

        await db.collection("libraryAdmins").doc(user.uid).set({
            uid: user.uid,
            name,
            email,
            role: "LibraryAdmin",
            accountStatus: "active",
            credentialStatus: "issued",
            createdAt: FieldValue.serverTimestamp(),
            createdBy: req.adminUser.uid
        });

        const setupLink = await auth.generatePasswordResetLink(email);
        await sendLibraryAdminSetupEmail(email, setupLink);

        return res.status(201).json({
            success: true,
            message: "Library Admin account created. Password setup email sent.",
            libraryAdmin: {
                uid: user.uid,
                name,
                email,
                role: "LibraryAdmin"
            }
        });
    } catch (error) {
        console.error("Library Admin account creation error:", error);

        if (createdUid) {
            try {
                await db.collection("libraryAdmins").doc(createdUid).delete();
                await auth.deleteUser(createdUid);
            } catch (cleanupError) {
                console.error("Library Admin cleanup error:", cleanupError);
            }
        }

        return res.status(500).json({
            success: false,
            message: "Unable to create Library Admin account."
        });
    }
});

// LIST LIBRARY ADMIN ACCOUNTS
router.get("/", verifyMainAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("libraryAdmins").get();

        const libraryAdmins = snapshot.docs.map(doc => {
            const data = doc.data();

            return {
                uid: doc.id,
                name: data.name || "",
                email: data.email || "",
                accountStatus: data.accountStatus || "active",
                credentialStatus: data.credentialStatus || "issued"
            };
        });

        return res.json({
            success: true,
            libraryAdmins
        });
    } catch (error) {
        console.error("Library Admin list error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load Library Admin accounts."
        });
    }
});

module.exports = router;
