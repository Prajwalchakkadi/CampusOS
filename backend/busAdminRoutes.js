const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");
const { sendBusAdminSetupEmail } = require("./emailService");

const router = express.Router();

// Only the main CampusOS Administrator can manage Bus Admin accounts.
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
        return next();
    } catch (error) {
        console.error("Bus Admin authorization error:", error);
        return res.status(401).json({
            success: false,
            message: "Invalid or expired administrator token."
        });
    }
}

// CREATE BUS ADMIN ACCOUNT OR GRANT BUS ADMIN ACCESS TO AN EXISTING COLLEGE ADMIN.
router.post("/", verifyMainAdmin, async (req, res) => {
    let createdUid = null;
    let profileUid = null;
    let profileCreated = false;
    let existingAdminUser = null;
    let originalClaims = null;
    let claimsUpdated = false;

    try {
        const name = String(req.body?.name || "").trim();
        const email = String(req.body?.email || "").trim().toLowerCase();

        if (name.length < 2 || name.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid Bus Admin name."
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

        const existingProfile = await db.collection("busAdmins")
            .where("email", "==", email)
            .limit(1)
            .get();

        if (!existingProfile.empty) {
            return res.status(409).json({
                success: false,
                message: "A Bus Admin profile already exists for this email."
            });
        }

        let user;
        let isExistingAdmin = false;

        try {
            user = await auth.getUserByEmail(email);

            originalClaims = user.customClaims || {};

            const isMainAdmin = originalClaims.admin === true;
            const isLibraryAdmin = originalClaims.libraryAdmin === true;

            if (!isMainAdmin && !isLibraryAdmin) {
                return res.status(409).json({
                    success: false,
                    message: "This email is not an eligible College Administrator or Library Admin account."
                });
            }

            if (isLibraryAdmin && !isMainAdmin) {
                const libraryProfile = await db
                    .collection("libraryAdmins")
                    .doc(user.uid)
                    .get();

                if (
                    !libraryProfile.exists ||
                    libraryProfile.data().accountStatus !== "active"
                ) {
                    return res.status(409).json({
                        success: false,
                        message: "The existing Library Admin account is not active."
                    });
                }
            }

            isExistingAdmin = true;
            existingAdminUser = user;
        } catch (error) {
            if (error.code !== "auth/user-not-found") {
                throw error;
            }

            user = await auth.createUser({
                email,
                password: crypto.randomBytes(32).toString("hex"),
                displayName: name,
                emailVerified: false,
                disabled: false
            });

            createdUid = user.uid;
        }

        profileUid = user.uid;

        await db.collection("busAdmins").doc(user.uid).set({
            uid: user.uid,
            name,
            email,
            role: "BusAdmin",
            accountStatus: "active",
            credentialStatus: isExistingAdmin ? "existing-account" : "issued",
            createdAt: FieldValue.serverTimestamp(),
            createdBy: req.adminUser.uid
        });

        profileCreated = true;

        if (isExistingAdmin) {
            await auth.setCustomUserClaims(user.uid, {
                ...originalClaims,
                busAdmin: true
            });
        } else {
            await auth.setCustomUserClaims(user.uid, {
                role: "BusAdmin",
                busAdmin: true
            });
        }

        claimsUpdated = true;

        if (!isExistingAdmin) {
            const setupLink = await auth.generatePasswordResetLink(email);
            await sendBusAdminSetupEmail(email, setupLink);
        }

        return res.status(isExistingAdmin ? 200 : 201).json({
            success: true,
            message: isExistingAdmin
                ? "Bus Admin access granted to the existing account. Existing roles and password are preserved."
                : "Bus Admin account created. Password setup email sent.",
            busAdmin: {
                uid: user.uid,
                name,
                email,
                role: "BusAdmin"
            }
        });
    } catch (error) {
        console.error("Bus Admin account creation error:", error);

        try {
            if (profileCreated && profileUid) {
                await db.collection("busAdmins").doc(profileUid).delete();
            }

            if (existingAdminUser && claimsUpdated) {
                await auth.setCustomUserClaims(
                    existingAdminUser.uid,
                    originalClaims
                );
            }

            if (createdUid) {
                await auth.deleteUser(createdUid);
            }
        } catch (cleanupError) {
            console.error("Bus Admin cleanup error:", cleanupError);
        }

        return res.status(500).json({
            success: false,
            message: "Unable to create or grant Bus Admin access."
        });
    }
});

// REVOKE BUS ADMIN ACCESS WITHOUT AFFECTING OTHER ACCOUNT ROLES.
router.delete("/:uid", verifyMainAdmin, async (req, res) => {
    try {
        const uid = String(req.params.uid || "").trim();

        if (!uid) {
            return res.status(400).json({
                success: false,
                message: "A valid account UID is required."
            });
        }

        const profileRef = db.collection("busAdmins").doc(uid);
        const profile = await profileRef.get();

        if (!profile.exists) {
            return res.status(404).json({
                success: false,
                message: "Bus Admin profile not found."
            });
        }

        const user = await auth.getUser(uid);
        const existingClaims = user.customClaims || {};
        const updatedClaims = { ...existingClaims };

        delete updatedClaims.busAdmin;

        if (updatedClaims.role === "BusAdmin") {
            delete updatedClaims.role;
        }

        await auth.setCustomUserClaims(uid, updatedClaims);
        await profileRef.delete();

        return res.json({
            success: true,
            message: "Bus Admin access revoked. Other account roles are preserved."
        });
    } catch (error) {
        console.error("Bus Admin access revocation error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to revoke Bus Admin access."
        });
    }
});

// LIST BUS ADMIN ACCOUNTS
router.get("/", verifyMainAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("busAdmins").get();

        const busAdmins = snapshot.docs.map(doc => {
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
            busAdmins
        });
    } catch (error) {
        console.error("Bus Admin list error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load Bus Admin accounts."
        });
    }
});

module.exports = router;
