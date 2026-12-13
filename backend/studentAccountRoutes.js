
const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

// ==========================================
// VERIFY FIREBASE ADMINISTRATOR
// ==========================================

async function verifyAdmin(req, res, next) {
  try {
    const header = req.headers.authorization || "";

    const token = header.startsWith("Bearer ")
      ? header.slice(7).trim()
      : null;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Admin token required."
      });
    }

    const decoded = await auth.verifyIdToken(token);

    if (decoded.admin !== true) {
      return res.status(403).json({
        success: false,
        message: "Administrator access required."
      });
    }

    req.adminUser = decoded;
    return next();

  } catch (error) {
    console.error("Admin verification error:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired Firebase token."
    });
  }
}

// ==========================================
// CREATE APPROVED STUDENT ACCOUNT
// ==========================================

router.post(
  "/applications/:applicationId/create-account",
  verifyAdmin,
  async (req, res) => {
    try {
      const applicationId = req.params.applicationId;

      // GET STUDENT APPLICATION
      const applicationRef = db
        .collection("pendingRegistrations")
        .doc(applicationId);

      const snapshot = await applicationRef.get();

      if (!snapshot.exists) {
        return res.status(404).json({
          success: false,
          message: "Student application not found."
        });
      }

      const student = snapshot.data();

      // CHECK APPROVAL STATUS
      if (student.status !== "approved") {
        return res.status(400).json({
          success: false,
          message: "Approve the application first."
        });
      }

      // GET STUDENT EMAIL
      const email = String(student.email || "")
        .trim()
        .toLowerCase();

      if (!email) {
        return res.status(400).json({
          success: false,
          message: "Student email is missing."
        });
      }

      let user;

      // ======================================
      // CHECK EXISTING FIREBASE ACCOUNT
      // ======================================

      try {
        user = await auth.getUserByEmail(email);

        const belongsToApplication =
          user.customClaims?.applicationId === applicationId &&
          user.customClaims?.role === "Student";

        const linkedToApplication =
          student.studentUid === user.uid;

        if (!belongsToApplication && !linkedToApplication) {
          return res.status(409).json({
            success: false,
            message: "This email already belongs to another account."
          });
        }

      } catch (error) {

        if (error.code !== "auth/user-not-found") {
          throw error;
        }

        // CREATE NEW FIREBASE ACCOUNT
        user = await auth.createUser({
          email,
          password: crypto.randomBytes(32).toString("hex"),
          displayName: student.studentName || "CampusOS Student",
          emailVerified: false,
          disabled: false
        });
      }

      // ======================================
      // ENSURE STUDENT FIREBASE ROLE
      // ======================================

      await auth.setCustomUserClaims(user.uid, {
        ...(user.customClaims || {}),
        role: "Student",
        applicationId: applicationId
      });

      // SAVE ACCOUNT DETAILS BEFORE EMAIL DELIVERY
      await applicationRef.update({
        credentialStatus: "pending_email",
        studentUid: user.uid,
        emailStatus: "pending",
        accountCreatedAt: FieldValue.serverTimestamp()
      });

      return res.status(200).json({
        success: true,
        message: "Student account is ready. Password setup email is pending.",
        email: email,
        applicationId: applicationId
      });

    } catch (error) {

      console.error(
        "Student account creation error:",
        error
      );

      return res.status(500).json({
        success: false,
        message: "Unable to create student account."
      });
    }
  }
);

// CONFIRM STUDENT PASSWORD-RESET EMAIL REQUEST
router.post(
  "/applications/:applicationId/confirm-email",
  verifyAdmin,
  async (req, res) => {
    try {
      const applicationRef = db
        .collection("pendingRegistrations")
        .doc(req.params.applicationId);

      const snapshot = await applicationRef.get();

      if (!snapshot.exists) {
        return res.status(404).json({
          success: false,
          message: "Student application not found."
        });
      }

      const student = snapshot.data();

      if (
        student.status !== "approved" ||
        !student.studentUid ||
        !student.email
      ) {
        return res.status(400).json({
          success: false,
          message: "Student account is not ready for email confirmation."
        });
      }

      await applicationRef.update({
        credentialStatus: "issued",
        emailStatus: "sent",
        credentialIssuedAt: FieldValue.serverTimestamp()
      });

      return res.status(200).json({
        success: true,
        message: "Student password-reset email request confirmed."
      });
    } catch (error) {
      console.error("Student email confirmation error:", error.message);

      return res.status(500).json({
        success: false,
        message: "Unable to confirm student email status."
      });
    }
  }
);

// ==========================================
// EXPORT ROUTER
// ==========================================


// ==========================================
// CREATE TEACHER FIREBASE ACCOUNT
// ==========================================
router.post(
    "/teachers/create-account",
    verifyAdmin,
    async (req, res) => {
        try {
            const name = String(req.body.name || "").trim();
            const email = String(req.body.email || "").trim().toLowerCase();

            if (!name || !email) {
                return res.status(400).json({
                    success: false,
                    message: "Teacher name and email are required."
                });
            }

            const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailPattern.test(email)) {
                return res.status(400).json({
                    success: false,
                    message: "Enter a valid teacher email address."
                });
            }

            // Prevent duplicate teacher profiles or accounts.
            const existingProfile = await db
                .collection("teachers")
                .where("email", "==", email)
                .limit(1)
                .get();

            if (!existingProfile.empty) {
                return res.status(409).json({
                    success: false,
                    message: "A teacher profile already exists for this email."
                });
            }

            let user;

            try {
                user = await auth.getUserByEmail(email);

                if (user.customClaims?.role !== "Teacher") {
                    return res.status(409).json({
                        success: false,
                        message: "This email already belongs to another account."
                    });
                }

                return res.status(409).json({
                    success: false,
                    message: "A Firebase Teacher account already exists for this email. Check the teachers collection."
                });
            } catch (error) {
                if (error.code !== "auth/user-not-found") {
                    throw error;
                }
            }

            // Create Firebase Authentication account.
            user = await auth.createUser({
                email,
                password: crypto.randomBytes(32).toString("hex"),
                displayName: name,
                emailVerified: false,
                disabled: false
            });

            // Assign the Teacher role securely.
            await auth.setCustomUserClaims(user.uid, {
                ...(user.customClaims || {}),
                role: "Teacher"
            });

            // Generate password setup link and send email.
            const setupLink = await auth.generatePasswordResetLink(email);
            await sendPasswordSetupEmail(email, setupLink);

            // Save teacher profile in Firestore.
            await db.collection("teachers").doc(user.uid).set({
                uid: user.uid,
                name,
                email,
                role: "Teacher",
                accountStatus: "active",
                credentialStatus: "issued",
                createdAt: FieldValue.serverTimestamp(),
                createdBy: req.adminUser.uid
            });

            return res.status(201).json({
                success: true,
                message: "Teacher account created and password setup email sent.",
                email
            });

        } catch (error) {
            console.error("Teacher account creation error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to create teacher account."
            });
        }
    }
);


// ==========================================
// CREATE OR LINK PARENT ACCOUNT
// ==========================================
router.post(
    "/applications/:applicationId/create-parent-account",
    verifyAdmin,
    async (req, res) => {
        try {
            const applicationId = req.params.applicationId;

            const applicationRef = db
                .collection("pendingRegistrations")
                .doc(applicationId);

            const snapshot = await applicationRef.get();

            if (!snapshot.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Student application not found."
                });
            }

            const student = snapshot.data();

            if (String(student.status || "").toLowerCase() !== "approved") {
                return res.status(400).json({
                    success: false,
                    message: "Approve the student application first."
                });
            }

            const email = String(student.parentEmail || "")
                .trim()
                .toLowerCase();

            if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
                return res.status(400).json({
                    success: false,
                    message: "A valid parent email is required."
                });
            }

            const studentName = String(student.studentName || "Student").trim();
            const studentUid = String(student.studentUid || "").trim();

            if (!studentUid) {
                return res.status(400).json({
                    success: false,
                    message: "Create the student account before creating the parent account."
                });
            }

            let parentUser;
            let isNewAccount = false;
        let needsSetupEmail = false;

            try {
                parentUser = await auth.getUserByEmail(email);

                if (parentUser.customClaims?.role !== "Parent") {
                    return res.status(409).json({
                        success: false,
                        message: "This email already belongs to an account with a different role."
                    });
                }

                const existingParent = await db
                    .collection("parents")
                    .doc(parentUser.uid)
                    .get();

                if (!existingParent.exists) {
                    return res.status(409).json({
                        success: false,
                        message: "Parent account profile is missing. Contact the system administrator."
                    });
                }

            needsSetupEmail =
                !parentUser.emailVerified &&
                existingParent.data().credentialStatus === "issued";

            } catch (error) {
                if (error.code !== "auth/user-not-found") {
                    throw error;
                }

                parentUser = await auth.createUser({
                    email,
                    password: crypto.randomBytes(32).toString("hex"),
                    displayName: "CampusOS Parent",
                    emailVerified: false,
                    disabled: false
                });

                await auth.setCustomUserClaims(parentUser.uid, {
                    ...(parentUser.customClaims || {}),
                    role: "Parent"
                });

                isNewAccount = true;
            needsSetupEmail = true;
            }

            const parentRef = db.collection("parents").doc(parentUser.uid);
            const linkRef = db.collection("parentStudentLinks")
                .doc(`${parentUser.uid}_${applicationId}`);

            const batch = db.batch();

            batch.set(parentRef, {
                uid: parentUser.uid,
                email,
                name: parentUser.displayName || "CampusOS Parent",
                role: "Parent",
                accountStatus: "active",
                updatedAt: FieldValue.serverTimestamp(),
                ...(isNewAccount ? {
                    credentialStatus: "issued",
                    createdAt: FieldValue.serverTimestamp(),
                    createdBy: req.adminUser.uid
                } : {})
            }, { merge: true });

            batch.set(linkRef, {
                parentUid: parentUser.uid,
                parentEmail: email,
                studentUid,
                applicationId,
                studentName,
                registrationNumber: student.registrationNumber || "",
                status: "active",
                linkedAt: FieldValue.serverTimestamp(),
                linkedBy: req.adminUser.uid
            }, { merge: true });

            await batch.commit();

            await applicationRef.update({
                parentUid: parentUser.uid,
                parentCredentialStatus: "issued",
                parentAccountLinkedAt: FieldValue.serverTimestamp()
            });



            return res.status(isNewAccount ? 201 : 200).json({
                success: true,
                message: isNewAccount
                    ? "Parent account created and linked successfully."
                    : "Student linked to the existing Parent account.",
                email,
                linkedStudent: studentName,
                accountCreated: isNewAccount,
                sendSetupEmail: needsSetupEmail
            });
        } catch (error) {
            console.error("Parent account creation error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to create or link Parent account."
            });
        }
    }
);


// ==========================================
// UPDATE EXISTING PARENT EMAIL
// ==========================================
router.post(
    "/applications/:applicationId/update-parent-email",
    verifyAdmin,
    async (req, res) => {
        try {
            const applicationId = req.params.applicationId;
            const applicationRef = db.collection("pendingRegistrations").doc(applicationId);
            const snapshot = await applicationRef.get();

            if (!snapshot.exists) {
                return res.status(404).json({ success: false, message: "Student application not found." });
            }

            const student = snapshot.data();
            const parentUid = String(student.parentUid || "").trim();
            const newEmail = String(student.parentEmail || "").trim().toLowerCase();

            if (String(student.status || "").toLowerCase() !== "approved" ||
                !student.parentCredentialStatus || student.parentCredentialStatus !== "issued") {
                return res.status(400).json({ success: false, message: "An approved application with an existing Parent account is required." });
            }

            if (!parentUid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
                return res.status(400).json({ success: false, message: "Parent UID or new email is invalid." });
            }

            const parentRef = db.collection("parents").doc(parentUid);
            const parentSnapshot = await parentRef.get();

            if (!parentSnapshot.exists || parentSnapshot.data().role !== "Parent") {
                return res.status(404).json({ success: false, message: "Existing Parent profile not found." });
            }

            const parentUser = await auth.getUser(parentUid);

            if (parentUser.customClaims?.role !== "Parent") {
                return res.status(403).json({ success: false, message: "The existing account is not a Parent account." });
            }

            const oldEmail = parentUser.email;
            if (!oldEmail) {
                return res.status(400).json({ success: false, message: "Existing Parent account has no email address." });
            }

            if (oldEmail.toLowerCase() === newEmail) {
                return res.json({ success: true, message: "Parent account already uses this email.", email: newEmail });
            }

            try {
                const otherUser = await auth.getUserByEmail(newEmail);
                if (otherUser.uid !== parentUid) {
                    return res.status(409).json({ success: false, message: "This email already belongs to another Firebase account." });
                }
            } catch (error) {
                if (error.code !== "auth/user-not-found") throw error;
            }

            const linksSnapshot = await db.collection("parentStudentLinks")
                .where("parentUid", "==", parentUid)
                .get();

            const applicationsSnapshot = await db.collection("pendingRegistrations")
                .where("parentUid", "==", parentUid)
                .get();

            if (linksSnapshot.size + applicationsSnapshot.size > 450) {
                return res.status(409).json({ success: false, message: "Too many linked records for a safe single update. Contact the system administrator." });
            }

            await auth.updateUser(parentUid, {
                email: newEmail,
                emailVerified: false
            });

            try {
                const batch = db.batch();

                batch.set(parentRef, {
                    email: newEmail,
                    updatedAt: FieldValue.serverTimestamp(),
                    emailUpdatedBy: req.adminUser.uid
                }, { merge: true });

                applicationsSnapshot.docs.forEach(doc => {
                    batch.update(doc.ref, {
                        parentEmail: newEmail,
                        parentEmailUpdatedAt: FieldValue.serverTimestamp(),
                        parentEmailUpdatedBy: req.adminUser.uid
                    });
                });

                linksSnapshot.docs.forEach(doc => {
                    batch.update(doc.ref, {
                        parentEmail: newEmail,
                        updatedAt: FieldValue.serverTimestamp()
                    });
                });

                await batch.commit();
            } catch (firestoreError) {
                try {
                    await auth.updateUser(parentUid, {
                        email: oldEmail,
                        emailVerified: parentUser.emailVerified
                    });
                } catch (rollbackError) {
                    console.error("Parent email rollback failed:", rollbackError);
                }
                throw firestoreError;
            }

            return res.json({
                success: true,
                message: "Existing Parent email updated. UID, password and student links were preserved.",
                email: newEmail
            });
        } catch (error) {
            console.error("Parent email update error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to update the existing Parent email."
            });
        }
    }
);

module.exports = router;

