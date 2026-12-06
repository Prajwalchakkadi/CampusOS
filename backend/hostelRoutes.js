const express = require("express");
const crypto = require("crypto");
const { FieldValue } = require("firebase-admin/firestore");
const { sendHostelWardenSetupEmail } = require("./emailService");
const { db, auth } = require("./firebaseAdmin");

const router = express.Router();

function getBearerToken(req) {
    const header = req.headers.authorization || "";
    return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

// MAIN ADMIN: only the existing Main Admin custom claim is accepted.
async function verifyMainAdmin(req, res, next) {
    try {
        const token = getBearerToken(req);

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Administrator authentication required."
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
        console.error("Hostel Main Admin authorization error:", error);
        return res.status(401).json({
            success: false,
            message: "Invalid or expired administrator token."
        });
    }
}

// STUDENT: verify Firebase identity and approved registration ownership.
async function verifyStudent(req, res, next) {
    try {
        const token = getBearerToken(req);

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Student authentication required."
            });
        }

        const decoded = await auth.verifyIdToken(token);

        if (decoded.role !== "Student" || !decoded.applicationId) {
            return res.status(403).json({
                success: false,
                message: "Student access required."
            });
        }

        const applicationSnap = await db
            .collection("pendingRegistrations")
            .doc(decoded.applicationId)
            .get();

        if (
            !applicationSnap.exists ||
            applicationSnap.data().studentUid !== decoded.uid ||
            applicationSnap.data().status !== "approved"
        ) {
            return res.status(403).json({
                success: false,
                message: "Approved student registration not found."
            });
        }

        req.studentUser = {
            uid: decoded.uid,
            applicationId: decoded.applicationId,
            profile: applicationSnap.data()
        };

        return next();
    } catch (error) {
        console.error("Hostel student authorization error:", error);
        return res.status(401).json({
            success: false,
            message: "Invalid or expired student token."
        });
    }
}

// Verify that a student has a genuinely active hostel room allocation.
async function getActiveHostelAllocation(studentUid) {
  const lockSnap = await db.collection("hostelStudentAllocations")
    .doc(studentUid)
    .get();

  if (!lockSnap.exists) return null;

  const lock = lockSnap.data() || {};
  if (lock.status !== "active" || !lock.allocationId) return null;

  const allocationSnap = await db.collection("hostelAllocations")
    .doc(lock.allocationId)
    .get();

  if (!allocationSnap.exists) return null;

  const allocation = allocationSnap.data() || {};

  if (
    allocation.status !== "active" ||
    allocation.studentUid !== studentUid
  ) return null;

  return { id: allocationSnap.id, ...allocation };
}

async function verifyHostelResident(req, res, next) {
  try {
    const allocation = await getActiveHostelAllocation(req.studentUser.uid);

    if (!allocation) {
      return res.status(403).json({
        success: false,
        code: "HOSTEL_ALLOCATION_REQUIRED",
        message: "Hostel complaints are available only to students with an active hostel room allocation."
      });
    }

    req.hostelAllocation = allocation;
    return next();
  } catch (error) {
    console.error("Hostel resident verification error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to verify active hostel allocation."
    });
  }
}

// STUDENT: check whether the logged-in student currently has an active room.
router.get("/student/residency/me", verifyStudent, async (req, res) => {
  try {
    const allocation = await getActiveHostelAllocation(req.studentUser.uid);

    return res.json({
      success: true,
      isHostelResident: Boolean(allocation),
      allocation: allocation ? {
        block: allocation.block || "",
        roomNumber: allocation.roomNumber || ""
      } : null
    });
  } catch (error) {
    console.error("Student hostel residency check error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to check hostel room allocation."
    });
  }
});

// MAIN HOSTEL WARDEN: one global account manages every hostel.
async function verifyHostelWarden(req, res, next) {
    try {
        const token = getBearerToken(req);

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Main Hostel Warden authentication required."
            });
        }

        const decoded = await auth.verifyIdToken(token);

        if (decoded.hostelWarden !== true) {
            return res.status(403).json({
                success: false,
                message: "Main Hostel Warden access required."
            });
        }

        const wardenSnap = await db
            .collection("hostelWardens")
            .doc("main")
            .get();

        if (
            !wardenSnap.exists ||
            wardenSnap.data().uid !== decoded.uid ||
            wardenSnap.data().accountStatus !== "active"
        ) {
            return res.status(403).json({
                success: false,
                message: "Your Main Hostel Warden account is not active or authorized."
            });
        }

        const warden = wardenSnap.data();

        req.hostelWarden = {
            uid: decoded.uid,
            name: warden.name || "Main Hostel Warden",
            email: warden.email || decoded.email || "",
            role: "MainHostelWarden"
        };

        return next();
    } catch (error) {
        console.error("Main Hostel Warden authorization error:", error);
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Main Hostel Warden token."
        });
    }
}

// STUDENT: return only the logged-in student's approved profile.

// MAIN ADMIN: create the single global Main Hostel Warden account.
router.post("/admin/warden", verifyMainAdmin, async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "").trim().toLowerCase();

    if (name.length < 2 || name.length > 100) {
        return res.status(400).json({
            success: false,
            message: "Enter a valid Main Hostel Warden name."
        });
    }

    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({
            success: false,
            message: "Enter a valid email address."
        });
    }

    const profileRef = db.collection("hostelWardens").doc("main");
    const reservationId = crypto.randomBytes(16).toString("hex");

    let reservationCreated = false;
    let createdUid = null;
    let existingAdminUser = null;
    let originalClaims = null;
    let claimsUpdated = false;

    try {
        await db.runTransaction(async transaction => {
            const existing = await transaction.get(profileRef);

            if (existing.exists && existing.data().accountStatus !== "inactive") {
                const error = new Error("A Main Hostel Warden account already exists or is being created.");
                error.code = "hostel/warden-exists";
                throw error;
            }

            transaction.set(profileRef, {
                name,
                email,
                uid: null,
                role: "MainHostelWarden",
                accountStatus: "provisioning",
                reservationId,
                createdBy: req.adminUser.uid,
                createdAt: FieldValue.serverTimestamp()
            });
        });

        reservationCreated = true;

        let user;
        let isExistingLibraryAdmin = false;

        try {
            user = await auth.getUserByEmail(email);
            originalClaims = user.customClaims || {};

            if (
                user.disabled ||
                originalClaims.role !== "LibraryAdmin" ||
                originalClaims.libraryAdmin !== true
            ) {
                const error = new Error("This email belongs to an account that is not an active eligible Library Admin.");
            error.code = "hostel/warden-exists";
            throw error;
            }

            const libraryProfile = await db
                .collection("libraryAdmins")
                .doc(user.uid)
                .get();

            if (!libraryProfile.exists || libraryProfile.data().accountStatus !== "active") {
                const error = new Error("The existing Library Admin account is not active.");
            error.code = "hostel/warden-exists";
            throw error;
            }

            isExistingLibraryAdmin = true;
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

        if (isExistingLibraryAdmin) {
            await auth.setCustomUserClaims(user.uid, {
                ...originalClaims,
                hostelWarden: true
            });
        } else {
            await auth.setCustomUserClaims(user.uid, {
                role: "HostelWarden",
                hostelWarden: true
            });
        }

        claimsUpdated = true;

        let setupLink = null;

        if (!isExistingLibraryAdmin) {
            setupLink = await auth.generatePasswordResetLink(email);
            await sendHostelWardenSetupEmail(email, setupLink);
        }

        await profileRef.update({
            uid: user.uid,
            name,
            email,
            role: "MainHostelWarden",
            accountStatus: "active",
            credentialStatus: isExistingLibraryAdmin ? "existing-account" : "issued",
            ...(isExistingLibraryAdmin ? {} : {
                setupEmailSentAt: FieldValue.serverTimestamp()
            }),
            reservationId: FieldValue.delete()
        });

        return res.status(isExistingLibraryAdmin ? 200 : 201).json({
            success: true,
            message: isExistingLibraryAdmin
                ? "Main Hostel Warden access granted to the existing Library Admin account. Its existing role and password are preserved."
                : "Main Hostel Warden account created. Password setup email sent.",
            warden: {
                uid: user.uid,
                name,
                email,
                role: "MainHostelWarden",
                accountStatus: "active",
                linkedExistingLibraryAdmin: isExistingLibraryAdmin
            }
        });
    } catch (error) {
        console.error("Main Hostel Warden creation error:", error);

        if (existingAdminUser && claimsUpdated) {
            try {
                await auth.setCustomUserClaims(
                    existingAdminUser.uid,
                    originalClaims
                );
            } catch (cleanupError) {
                console.error("Warden claims rollback error:", cleanupError);
            }
        }

        if (createdUid) {
            try {
                await auth.deleteUser(createdUid);
            } catch (cleanupError) {
                console.error("Warden account cleanup error:", cleanupError);
            }
        }

        if (reservationCreated) {
            try {
                await db.runTransaction(async transaction => {
                    const current = await transaction.get(profileRef);

                    if (current.exists && current.data().reservationId === reservationId) {
                        transaction.delete(profileRef);
                    }
                });
            } catch (cleanupError) {
                console.error("Warden profile cleanup error:", cleanupError);
            }
        }

        if (error.code === "hostel/warden-exists") {
            return res.status(409).json({
                success: false,
                message: error.message
            });
        }

        return res.status(500).json({
            success: false,
            message: "Unable to create the Main Hostel Warden account. Check server logs and email configuration."
        });
    }
});

// MAIN ADMIN: view the single Main Hostel Warden account.
router.get("/admin/warden", verifyMainAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelWardens").doc("main").get();
        return res.json({
            success: true,
            warden: snapshot.exists ? snapshot.data() : null
        });
    } catch (error) {
        console.error("Main Hostel Warden lookup error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve the Main Hostel Warden account."
        });
    }
});

// MAIN ADMIN: revoke the single Main Hostel Warden account.
router.delete("/admin/warden", verifyMainAdmin, async (req, res) => {
    try {
        const profileRef = db.collection("hostelWardens").doc("main");
        const snapshot = await profileRef.get();

        if (!snapshot.exists) {
            return res.status(404).json({
                success: false,
                message: "Main Hostel Warden account not found."
            });
        }

        const profile = snapshot.data();

        if (profile.accountStatus !== "active" || !profile.uid) {
            return res.status(409).json({
                success: false,
                message: "There is no active Main Hostel Warden account to revoke."
            });
        }

        const user = await auth.getUser(profile.uid);
        const updatedClaims = { ...(user.customClaims || {}) };

        delete updatedClaims.hostelWarden;
        if (updatedClaims.role === "HostelWarden") {
            delete updatedClaims.role;
        }

        await auth.setCustomUserClaims(profile.uid, updatedClaims);

        await profileRef.update({
            accountStatus: "inactive",
            revokedAt: FieldValue.serverTimestamp(),
            revokedBy: req.adminUser.uid
        });

        return res.json({
            success: true,
            message: "Main Hostel Warden access revoked. Other Firebase account claims are preserved."
        });
    } catch (error) {
        console.error("Main Hostel Warden revocation error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to revoke Main Hostel Warden access."
        });
    }
});

router.get("/student/me", verifyStudent, (req, res) => {
    const profile = req.studentUser.profile;

    return res.json({
        success: true,
        student: {
            uid: req.studentUser.uid,
            applicationId: req.studentUser.applicationId,
            name: profile.studentName || "Student",
            registrationNumber: profile.registrationNumber || "",
            email: profile.email || ""
        }
    });
});

// WARDEN: return the authenticated global Main Hostel Warden profile.
router.get("/warden/me", verifyHostelWarden, (req, res) => {
    return res.json({
        success: true,
        warden: req.hostelWarden
    });
});

// MAIN ADMIN: verify administrative access.
router.get("/admin/access", verifyMainAdmin, (req, res) => {
    return res.json({
        success: true,
        role: "MainAdmin",
        message: "Hostel Management administrator access verified."
    });
});

// ============================================================
// HOSTEL ROOMS MANAGEMENT - MAIN HOSTEL WARDEN
// ============================================================

// WARDEN: list all hostel rooms.
router.get("/warden/rooms", verifyHostelWarden, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelRooms").get();

        const rooms = snapshot.docs.map(doc => {
            const room = doc.data();
            const capacity = Number(room.capacity || 0);
            const occupiedBeds = Number(room.occupiedBeds || 0);

            return {
                id: doc.id,
                ...room,
                availableBeds: Math.max(0, capacity - occupiedBeds)
            };
        });

        rooms.sort((a, b) =>
            String(a.block).localeCompare(String(b.block)) ||
            String(a.roomNumber).localeCompare(String(b.roomNumber))
        );

        return res.json({
            success: true,
            total: rooms.length,
            rooms
        });
    } catch (error) {
        console.error("Hostel rooms retrieval error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to retrieve hostel rooms."
        });
    }
});

// WARDEN: create a hostel room.
router.post("/warden/rooms", verifyHostelWarden, async (req, res) => {
    try {
        const block = String(req.body?.block || "").trim();
        const roomNumber = String(req.body?.roomNumber || "").trim();
        const floor = Number(req.body?.floor ?? 0);
        const capacity = Number(req.body?.capacity);

        if (
            !block ||
            !roomNumber ||
            block.length > 60 ||
            roomNumber.length > 30 ||
            !Number.isInteger(floor) ||
            floor < 0 ||
            floor > 100 ||
            !Number.isInteger(capacity) ||
            capacity < 1 ||
            capacity > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid block, room number, floor and bed capacity."
            });
        }

        const roomId = crypto
            .createHash("sha256")
            .update(`${block.toLowerCase()}::${roomNumber.toLowerCase()}`)
            .digest("hex");

        const roomRef = db.collection("hostelRooms").doc(roomId);

        const created = await db.runTransaction(async transaction => {
            const existing = await transaction.get(roomRef);

            if (existing.exists) return false;

            transaction.set(roomRef, {
                block,
                roomNumber,
                floor,
                capacity,
                occupiedBeds: 0,
                availableBeds: capacity,
                status: "active",
                createdBy: req.hostelWarden.uid,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return true;
        });

        if (!created) {
            return res.status(409).json({
                success: false,
                message: "This room number already exists in this block."
            });
        }

        return res.status(201).json({
            success: true,
            message: "Hostel room created successfully.",
            roomId
        });
    } catch (error) {
        console.error("Hostel room creation error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to create hostel room."
        });
    }
});

// WARDEN: update room floor, capacity or active status.
router.patch("/warden/rooms/:roomId", verifyHostelWarden, async (req, res) => {
    try {
        const roomId = String(req.params.roomId || "");

        if (!/^[a-f0-9]{64}$/.test(roomId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid room identifier."
            });
        }

        const updates = {};

        if (req.body?.floor !== undefined) {
            const floor = Number(req.body.floor);

            if (!Number.isInteger(floor) || floor < 0 || floor > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Enter a valid floor number."
                });
            }

            updates.floor = floor;
        }

        if (req.body?.capacity !== undefined) {
            const capacity = Number(req.body.capacity);

            if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) {
                return res.status(400).json({
                    success: false,
                    message: "Capacity must be between 1 and 100."
                });
            }

            updates.capacity = capacity;
        }

        if (req.body?.status !== undefined) {
            if (!["active", "inactive"].includes(req.body.status)) {
                return res.status(400).json({
                    success: false,
                    message: "Room status must be active or inactive."
                });
            }

            updates.status = req.body.status;
        }

        if (Object.keys(updates).length === 0) {
            return res.status(400).json({
                success: false,
                message: "No valid room updates supplied."
            });
        }

        const roomRef = db.collection("hostelRooms").doc(roomId);

        const result = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(roomRef);

            if (!snapshot.exists) return "not-found";

            const room = snapshot.data();
            const occupiedBeds = Number(room.occupiedBeds || 0);
            const capacity = updates.capacity ?? Number(room.capacity || 0);

            if (capacity < occupiedBeds) return "capacity-too-low";

            transaction.update(roomRef, {
                ...updates,
                availableBeds: capacity - occupiedBeds,
                updatedAt: FieldValue.serverTimestamp(),
                updatedBy: req.hostelWarden.uid
            });

            return "updated";
        });

        if (result === "not-found") {
            return res.status(404).json({
                success: false,
                message: "Hostel room not found."
            });
        }

        if (result === "capacity-too-low") {
            return res.status(409).json({
                success: false,
                message: "Capacity cannot be below the current occupied beds."
            });
        }

        return res.json({
            success: true,
            message: "Hostel room updated successfully."
        });
    } catch (error) {
        console.error("Hostel room update error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update hostel room."
        });
    }
});

router.delete("/warden/rooms/:roomId", verifyHostelWarden, async (req, res) => {
    try {
        const roomId = String(req.params.roomId || "");

        if (!/^[a-f0-9]{64}$/.test(roomId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid room identifier."
            });
        }

        const roomRef = db.collection("hostelRooms").doc(roomId);

        const result = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(roomRef);

            if (!snapshot.exists) return "not-found";

            const occupiedBeds = Number(snapshot.data().occupiedBeds || 0);

            if (occupiedBeds > 0) return "occupied";

            transaction.delete(roomRef);
            return "deleted";
        });

        if (result === "not-found") {
            return res.status(404).json({
                success: false,
                message: "Hostel room not found."
            });
        }

        if (result === "occupied") {
            return res.status(409).json({
                success: false,
                message: "Cannot delete a room while beds are occupied."
            });
        }

        return res.json({
            success: true,
            message: "Hostel room deleted successfully."
        });
    } catch (error) {
        console.error("Hostel room deletion error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to delete hostel room."
        });
    }
});



// ==========================================
// STUDENT HOSTEL APPLICATIONS
// ==========================================

// STUDENT: submit or view the authenticated student's application.
router.post("/student/applications", verifyStudent, async (req, res) => {
    try {
        const reason = String(req.body?.reason || "").trim();
        const preferredBlock = String(req.body?.preferredBlock || "").trim();

        if (reason.length < 10 || reason.length > 1000) {
            return res.status(400).json({
                success: false,
                message: "Application reason must contain 10 to 1000 characters."
            });
        }

        if (preferredBlock.length > 60) {
            return res.status(400).json({
                success: false,
                message: "Preferred block cannot exceed 60 characters."
            });
        }

        const applicationsRef = db.collection("hostelApplications");
        const existing = await applicationsRef
            .where("studentUid", "==", req.studentUser.uid)
            .get();

        const activeApplication = existing.docs.find(doc =>
            ["pending", "approved"].includes(doc.data().status)
        );

        if (activeApplication) {
            return res.status(409).json({
                success: false,
                message: activeApplication.data().status === "pending"
                    ? "You already have a pending hostel application."
                    : "Your hostel application is already approved.",
                application: {
                    id: activeApplication.id,
                    status: activeApplication.data().status
                }
            });
        }

        const profile = req.studentUser.profile;
        const application = {
            studentUid: req.studentUser.uid,
            registrationApplicationId: req.studentUser.applicationId,
            studentName: profile.studentName || "",
            registrationNumber: profile.registrationNumber || "",
            email: profile.email || "",
            phone: profile.phone || "",
            gender: profile.gender || "",
            fatherName: profile.fatherName || "",
            fatherPhone: profile.fatherPhone || "",
            motherName: profile.motherName || "",
            motherPhone: profile.motherPhone || "",
            reason,
            preferredBlock,
            status: "pending",
            wardenRemark: "",
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        };

        const docRef = await applicationsRef.add(application);

        return res.status(201).json({
            success: true,
            message: "Hostel application submitted successfully.",
            application: {
                id: docRef.id,
                status: "pending"
            }
        });
    } catch (error) {
        console.error("Student hostel application submission error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to submit hostel application."
        });
    }
});

router.get("/student/applications/me", verifyStudent, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelApplications")
            .where("studentUid", "==", req.studentUser.uid)
            .get();

        const applications = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        applications.sort((a, b) => {
            const first = a.createdAt?.toMillis?.() || 0;
            const second = b.createdAt?.toMillis?.() || 0;
            return second - first;
        });

        return res.json({ success: true, applications });
    } catch (error) {
        console.error("Student hostel application retrieval error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load your hostel applications."
        });
    }
});

// WARDEN: list applications for review.
router.get("/warden/applications", verifyHostelWarden, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelApplications").get();

        const applications = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        applications.sort((a, b) => {
            const first = a.createdAt?.toMillis?.() || 0;
            const second = b.createdAt?.toMillis?.() || 0;
            return second - first;
        });

        return res.json({
            success: true,
            total: applications.length,
            applications
        });
    } catch (error) {
        console.error("Warden hostel application list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load hostel applications."
        });
    }
});

// WARDEN: approve or reject a pending application.
router.patch("/warden/applications/:applicationId", verifyHostelWarden, async (req, res) => {
    try {
        const applicationId = String(req.params.applicationId || "");
        const status = String(req.body?.status || "");
        const remark = String(req.body?.remark || "").trim();

        if (!["approved", "rejected"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Decision must be approved or rejected."
            });
        }

        if (remark.length > 500) {
            return res.status(400).json({
                success: false,
                message: "Warden remark cannot exceed 500 characters."
            });
        }

        if (!applicationId || applicationId.length > 150) {
            return res.status(400).json({
                success: false,
                message: "Invalid application identifier."
            });
        }

        const applicationRef = db.collection("hostelApplications").doc(applicationId);

        const result = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(applicationRef);

            if (!snapshot.exists) return "not-found";
            if (snapshot.data().status !== "pending") return "already-decided";

            transaction.update(applicationRef, {
                status,
                wardenRemark: remark,
                reviewedBy: req.hostelWarden.uid,
                reviewedByName: req.hostelWarden.name,
                reviewedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return "updated";
        });

        if (result === "not-found") {
            return res.status(404).json({
                success: false,
                message: "Hostel application not found."
            });
        }

        if (result === "already-decided") {
            return res.status(409).json({
                success: false,
                message: "This application has already been reviewed."
            });
        }

        return res.json({
            success: true,
            message: `Hostel application ${status} successfully.`
        });
    } catch (error) {
        console.error("Warden hostel application decision error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update hostel application."
        });
    }
});


// ============================================================
// HOSTEL ROOM ALLOCATIONS
// ============================================================

// WARDEN: list allocation history.
router.get("/warden/allocations", verifyHostelWarden, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelAllocations").get();
        const allocations = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        allocations.sort((a, b) =>
            (b.allocatedAt?.toMillis?.() || 0) -
            (a.allocatedAt?.toMillis?.() || 0)
        );

        return res.json({
            success: true,
            total: allocations.length,
            allocations
        });
    } catch (error) {
        console.error("Hostel allocation list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load room allocations."
        });
    }
});

// MAIN ADMIN: view all hostel allocations.
router.get("/admin/allocations", verifyMainAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelAllocations").get();
        const allocations = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        allocations.sort((a, b) =>
            (b.allocatedAt?.toMillis?.() || 0) -
            (a.allocatedAt?.toMillis?.() || 0)
        );

        return res.json({
            success: true,
            total: allocations.length,
            allocations
        });
    } catch (error) {
        console.error("Main Admin hostel allocation list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load hostel allocation records."
        });
    }
});

// WARDEN: allocate one available bed to an approved student.
router.post("/warden/allocations", verifyHostelWarden, async (req, res) => {
    try {
        const applicationId = String(req.body?.applicationId || "").trim();
        const roomId = String(req.body?.roomId || "").trim();

        if (!applicationId || applicationId.length > 150) {
            return res.status(400).json({
                success: false,
                message: "A valid approved application is required."
            });
        }

        if (!/^[a-f0-9]{64}$/.test(roomId)) {
            return res.status(400).json({
                success: false,
                message: "A valid hostel room is required."
            });
        }

        const applicationRef = db.collection("hostelApplications").doc(applicationId);
        const roomRef = db.collection("hostelRooms").doc(roomId);
        const allocationRef = db.collection("hostelAllocations").doc();

        const result = await db.runTransaction(async transaction => {
            const applicationSnap = await transaction.get(applicationRef);

            if (!applicationSnap.exists) return "application-not-found";

            const application = applicationSnap.data();

            if (application.status !== "approved") return "not-approved";

            const studentUid = String(application.studentUid || "");
            if (!studentUid) return "invalid-student";

            const lockRef = db.collection("hostelStudentAllocations").doc(studentUid);

            const lockSnap = await transaction.get(lockRef);
            const roomSnap = await transaction.get(roomRef);

            if (lockSnap.exists && lockSnap.data().status === "active") {
                return "already-allocated";
            }

            if (application.allocationStatus === "allocated") {
                return "already-allocated";
            }

            if (!roomSnap.exists) return "room-not-found";

            const room = roomSnap.data();
            if (room.status !== "active") return "room-inactive";

            const capacity = Number(room.capacity || 0);
            const occupiedBeds = Number(room.occupiedBeds || 0);

            if (
                !Number.isInteger(capacity) ||
                capacity < 1 ||
                occupiedBeds < 0 ||
                occupiedBeds >= capacity
            ) {
                return "room-full";
            }

            const allocation = {
                studentUid,
                applicationId,
                studentName: application.studentName || "Student",
                registrationNumber: application.registrationNumber || "",
                studentEmail: application.email || "",
                block: room.block || "",
                roomNumber: room.roomNumber || "",
                roomId,
                status: "active",
                allocatedBy: req.hostelWarden.uid,
                allocatedByName: req.hostelWarden.name,
                allocatedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp(),
                transferHistory: []
            };

            transaction.set(allocationRef, allocation);

            transaction.set(lockRef, {
                allocationId: allocationRef.id,
                applicationId,
                roomId,
                status: "active",
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(roomRef, {
                occupiedBeds: occupiedBeds + 1,
                availableBeds: capacity - occupiedBeds - 1,
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(applicationRef, {
                allocationStatus: "allocated",
                allocationId: allocationRef.id,
                allocatedRoomId: roomId,
                allocatedBlock: room.block || "",
                allocatedRoomNumber: room.roomNumber || "",
                updatedAt: FieldValue.serverTimestamp()
            });

            return "allocated";
        });

        const errors = {
            "application-not-found": [404, "Hostel application not found."],
            "not-approved": [409, "Only approved applications can be allocated."],
            "invalid-student": [400, "Application has no valid student account."],
            "already-allocated": [409, "This student already has an active room allocation."],
            "room-not-found": [404, "Hostel room not found."],
            "room-inactive": [409, "This hostel room is inactive."],
            "room-full": [409, "No available beds remain in this room."]
        };

        if (errors[result]) {
            return res.status(errors[result][0]).json({
                success: false,
                message: errors[result][1]
            });
        }

        return res.status(201).json({
            success: true,
            message: "Student room allocated successfully.",
            allocationId: allocationRef.id
        });
    } catch (error) {
        console.error("Hostel room allocation error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to allocate hostel room."
        });
    }
});

// WARDEN: transfer an active allocation to another room.
router.patch("/warden/allocations/:allocationId/transfer", verifyHostelWarden, async (req, res) => {
    try {
        const allocationId = String(req.params.allocationId || "").trim();
        const newRoomId = String(req.body?.roomId || "").trim();

        if (!allocationId || allocationId.length > 150) {
            return res.status(400).json({
                success: false,
                message: "Invalid allocation identifier."
            });
        }

        if (!/^[a-f0-9]{64}$/.test(newRoomId)) {
            return res.status(400).json({
                success: false,
                message: "A valid destination room is required."
            });
        }

        const allocationRef = db.collection("hostelAllocations").doc(allocationId);

        const result = await db.runTransaction(async transaction => {
            const allocationSnap = await transaction.get(allocationRef);

            if (!allocationSnap.exists) return "allocation-not-found";

            const allocation = allocationSnap.data();
            if (allocation.status !== "active") return "not-active";

            const oldRoomId = String(allocation.roomId || "");
            if (!/^[a-f0-9]{64}$/.test(oldRoomId)) return "invalid-old-room";
            if (oldRoomId === newRoomId) return "same-room";

            const oldRoomRef = db.collection("hostelRooms").doc(oldRoomId);
            const newRoomRef = db.collection("hostelRooms").doc(newRoomId);
            const lockRef = db.collection("hostelStudentAllocations").doc(allocation.studentUid);
            const applicationRef = db.collection("hostelApplications").doc(allocation.applicationId);

            const oldRoomSnap = await transaction.get(oldRoomRef);
            const newRoomSnap = await transaction.get(newRoomRef);
            const lockSnap = await transaction.get(lockRef);
            const applicationSnap = await transaction.get(applicationRef);

            if (!oldRoomSnap.exists) return "old-room-not-found";
            if (!newRoomSnap.exists) return "new-room-not-found";
            if (!lockSnap.exists || lockSnap.data().allocationId !== allocationId) {
                return "allocation-lock-mismatch";
            }
            if (!applicationSnap.exists) return "application-not-found";

            const oldRoom = oldRoomSnap.data();
            const newRoom = newRoomSnap.data();

            const oldOccupied = Number(oldRoom.occupiedBeds || 0);
            const newOccupied = Number(newRoom.occupiedBeds || 0);
            const newCapacity = Number(newRoom.capacity || 0);

            if (oldOccupied < 1) return "old-room-count-invalid";
            if (newRoom.status !== "active") return "new-room-inactive";

            if (
                !Number.isInteger(newCapacity) ||
                newCapacity < 1 ||
                newOccupied < 0 ||
                newOccupied >= newCapacity
            ) {
                return "new-room-full";
            }

            const transfer = {
                fromBlock: allocation.block || "",
                fromRoomNumber: allocation.roomNumber || "",
                fromRoomId: oldRoomId,
                toBlock: newRoom.block || "",
                toRoomNumber: newRoom.roomNumber || "",
                toRoomId: newRoomId,
                transferredBy: req.hostelWarden.uid,
                transferredAt: new Date().toISOString()
            };

            transaction.update(oldRoomRef, {
                occupiedBeds: oldOccupied - 1,
                availableBeds: Math.max(0, Number(oldRoom.capacity || 0) - oldOccupied + 1),
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(newRoomRef, {
                occupiedBeds: newOccupied + 1,
                availableBeds: newCapacity - newOccupied - 1,
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(allocationRef, {
                block: newRoom.block || "",
                roomNumber: newRoom.roomNumber || "",
                roomId: newRoomId,
                transferHistory: FieldValue.arrayUnion(transfer),
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(lockRef, {
                roomId: newRoomId,
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(applicationRef, {
                allocatedRoomId: newRoomId,
                allocatedBlock: newRoom.block || "",
                allocatedRoomNumber: newRoom.roomNumber || "",
                updatedAt: FieldValue.serverTimestamp()
            });

            return "transferred";
        });

        const errors = {
            "allocation-not-found": [404, "Allocation not found."],
            "not-active": [409, "Only active allocations can be transferred."],
            "invalid-old-room": [409, "The current allocation has an invalid room."],
            "same-room": [400, "Choose a different destination room."],
            "old-room-not-found": [409, "The current room record is missing."],
            "new-room-not-found": [404, "Destination room not found."],
            "allocation-lock-mismatch": [409, "Allocation ownership verification failed."],
            "application-not-found": [409, "The linked application record is missing."],
            "old-room-count-invalid": [409, "Current room occupancy is inconsistent."],
            "new-room-inactive": [409, "Destination room is inactive."],
            "new-room-full": [409, "Destination room has no available beds."]
        };

        if (errors[result]) {
            return res.status(errors[result][0]).json({
                success: false,
                message: errors[result][1]
            });
        }

        return res.json({
            success: true,
            message: "Student room transferred successfully."
        });
    } catch (error) {
        console.error("Hostel room transfer error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to transfer hostel room."
        });
    }
});

// WARDEN: release an active room allocation.
router.patch("/warden/allocations/:allocationId/release", verifyHostelWarden, async (req, res) => {
    try {
        const allocationId = String(req.params.allocationId || "").trim();

        if (!allocationId || allocationId.length > 150) {
            return res.status(400).json({
                success: false,
                message: "Invalid allocation identifier."
            });
        }

        const allocationRef = db.collection("hostelAllocations").doc(allocationId);

        const result = await db.runTransaction(async transaction => {
            const allocationSnap = await transaction.get(allocationRef);

            if (!allocationSnap.exists) return "allocation-not-found";

            const allocation = allocationSnap.data();
            if (allocation.status !== "active") return "not-active";

            const roomId = String(allocation.roomId || "");
            const studentUid = String(allocation.studentUid || "");
            const applicationId = String(allocation.applicationId || "");

            if (!/^[a-f0-9]{64}$/.test(roomId) || !studentUid || !applicationId) {
                return "invalid-allocation";
            }

            const roomRef = db.collection("hostelRooms").doc(roomId);
            const lockRef = db.collection("hostelStudentAllocations").doc(studentUid);
            const applicationRef = db.collection("hostelApplications").doc(applicationId);

            const roomSnap = await transaction.get(roomRef);
            const lockSnap = await transaction.get(lockRef);
            const applicationSnap = await transaction.get(applicationRef);

            if (!roomSnap.exists) return "room-not-found";
            if (!lockSnap.exists || lockSnap.data().allocationId !== allocationId) {
                return "allocation-lock-mismatch";
            }
            if (!applicationSnap.exists) return "application-not-found";

            const room = roomSnap.data();
            const occupiedBeds = Number(room.occupiedBeds || 0);
            const capacity = Number(room.capacity || 0);

            if (occupiedBeds < 1) return "room-count-invalid";

            transaction.update(roomRef, {
                occupiedBeds: occupiedBeds - 1,
                availableBeds: Math.max(0, capacity - occupiedBeds + 1),
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(allocationRef, {
                status: "released",
                releasedBy: req.hostelWarden.uid,
                releasedByName: req.hostelWarden.name,
                releasedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.delete(lockRef);

            transaction.update(applicationRef, {
                allocationStatus: "unallocated",
                allocationId: FieldValue.delete(),
                allocatedRoomId: FieldValue.delete(),
                allocatedBlock: FieldValue.delete(),
                allocatedRoomNumber: FieldValue.delete(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return "released";
        });

        const errors = {
            "allocation-not-found": [404, "Allocation not found."],
            "not-active": [409, "This allocation is already released or inactive."],
            "invalid-allocation": [409, "Allocation data is incomplete."],
            "room-not-found": [409, "The allocated room record is missing."],
            "allocation-lock-mismatch": [409, "Allocation ownership verification failed."],
            "application-not-found": [409, "The linked application record is missing."],
            "room-count-invalid": [409, "Room occupancy is inconsistent."]
        };

        if (errors[result]) {
            return res.status(errors[result][0]).json({
                success: false,
                message: errors[result][1]
            });
        }

        return res.json({
            success: true,
            message: "Room allocation released successfully."
        });
    } catch (error) {
        console.error("Hostel room release error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to release hostel allocation."
        });
    }
});


// HOSTEL STUDENT COMPLAINTS

// STUDENT: submit a hostel complaint.
router.post("/student/complaints", verifyStudent, verifyHostelResident, async (req, res) => {
    try {
        const category = String(req.body?.category || "").trim();
        const subject = String(req.body?.subject || "").trim();
        const description = String(req.body?.description || "").trim();

        if (category.length < 3 || category.length > 60) {
            return res.status(400).json({
                success: false,
                message: "Category must contain 3 to 60 characters."
            });
        }

        if (subject.length < 5 || subject.length > 120) {
            return res.status(400).json({
                success: false,
                message: "Subject must contain 5 to 120 characters."
            });
        }

        if (description.length < 10 || description.length > 2000) {
            return res.status(400).json({
                success: false,
                message: "Description must contain 10 to 2000 characters."
            });
        }

        const profile = req.studentUser.profile || {};
        const complaint = {
            studentUid: req.studentUser.uid,
            studentName: profile.studentName || "",
            registrationNumber: profile.registrationNumber || "",
            email: profile.email || "",
            category,
            subject,
            description,
            status: "pending",
            wardenRemark: "",
            statusHistory: [{
                status: "pending",
                remark: "Complaint submitted",
                changedBy: req.studentUser.uid,
                changedByName: profile.studentName || "Student",
                changedAt: new Date().toISOString()
            }],
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        };

        const docRef = await db.collection("hostelComplaints").add(complaint);

        return res.status(201).json({
            success: true,
            message: "Hostel complaint submitted successfully.",
            complaint: {
                id: docRef.id,
                status: "pending"
            }
        });
    } catch (error) {
        console.error("Student hostel complaint submission error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to submit hostel complaint."
        });
    }
});

// STUDENT: view only their own complaints.
router.get("/student/complaints/me", verifyStudent, verifyHostelResident, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelComplaints")
            .where("studentUid", "==", req.studentUser.uid)
            .get();

        const complaints = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        complaints.sort((a, b) => {
            const first = a.createdAt?.toMillis?.() || 0;
            const second = b.createdAt?.toMillis?.() || 0;
            return second - first;
        });

        return res.json({ success: true, complaints });
    } catch (error) {
        console.error("Student hostel complaint retrieval error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load your hostel complaints."
        });
    }
});

// WARDEN: view all hostel complaints.
router.get("/warden/complaints", verifyHostelWarden, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelComplaints").get();

        const complaints = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        complaints.sort((a, b) => {
            const first = a.createdAt?.toMillis?.() || 0;
            const second = b.createdAt?.toMillis?.() || 0;
            return second - first;
        });

        return res.json({
            success: true,
            total: complaints.length,
            complaints
        });
    } catch (error) {
        console.error("Warden hostel complaint list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load hostel complaints."
        });
    }
});

// WARDEN: update complaint status and add a remark.
router.patch("/warden/complaints/:complaintId", verifyHostelWarden, async (req, res) => {
    try {
        const complaintId = String(req.params.complaintId || "");
        const status = String(req.body?.status || "");
        const remark = String(req.body?.remark || "").trim();

        if (!["pending", "in_progress", "resolved"].includes(status)) {
            return res.status(400).json({
                success: false,
                message: "Invalid complaint status."
            });
        }

        if (remark.length > 500) {
            return res.status(400).json({
                success: false,
                message: "Warden remark cannot exceed 500 characters."
            });
        }

        if (!complaintId || complaintId.length > 150) {
            return res.status(400).json({
                success: false,
                message: "Invalid complaint identifier."
            });
        }

        const complaintRef = db.collection("hostelComplaints").doc(complaintId);

        const result = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(complaintRef);

            if (!snapshot.exists) return "not-found";

            const previousStatus = snapshot.data().status;

            if (previousStatus === "resolved" && status !== "resolved") {
                return "already-resolved";
            }

            transaction.update(complaintRef, {
                status,
                wardenRemark: remark,
                updatedBy: req.hostelWarden.uid,
                updatedByName: req.hostelWarden.name,
                updatedAt: FieldValue.serverTimestamp(),
                statusHistory: FieldValue.arrayUnion({
                    status,
                    remark,
                    previousStatus,
                    changedBy: req.hostelWarden.uid,
                    changedByName: req.hostelWarden.name,
                    changedAt: new Date().toISOString()
                })
            });

            return "updated";
        });

        if (result === "not-found") {
            return res.status(404).json({
                success: false,
                message: "Hostel complaint not found."
            });
        }

        if (result === "already-resolved") {
            return res.status(409).json({
                success: false,
                message: "This complaint is already resolved."
            });
        }

        return res.json({
            success: true,
            message: "Hostel complaint updated successfully."
        });
    } catch (error) {
        console.error("Warden hostel complaint update error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update hostel complaint."
        });
    }
});



// MAIN ADMIN: read the registered hostel GPS location.
router.get("/admin/location", verifyMainAdmin, async (req, res) => {
  try {
    const snapshot = await db.collection("hostelSettings").doc("main").get();
    return res.json({
      success: true,
      location: snapshot.exists ? snapshot.data() : null
    });
  } catch (error) {
    console.error("Hostel GPS location retrieval error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to retrieve hostel GPS location."
    });
  }
});

// MAIN ADMIN: register or update the actual hostel GPS location.
router.put("/admin/location", verifyMainAdmin, async (req, res) => {
  try {
    const latitude = Number(req.body?.latitude);
    const longitude = Number(req.body?.longitude);
    const accuracy = Number(req.body?.accuracy);
    const gpsTimestamp = Number(req.body?.gpsTimestamp);
    const radiusMetres = Number(req.body?.radiusMetres ?? 50);

    if (
      !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
      !Number.isFinite(longitude) || longitude < -180 || longitude > 180
    ) {
      return res.status(400).json({
        success: false,
        message: "Valid hostel GPS coordinates are required."
      });
    }

    if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 30) {
      return res.status(400).json({
        success: false,
        message: "GPS accuracy must be 30 metres or better. Capture the location again."
      });
    }

    if (
      !Number.isFinite(gpsTimestamp) ||
      Math.abs(Date.now() - gpsTimestamp) > 15000
    ) {
      return res.status(400).json({
        success: false,
        message: "GPS capture is too old. Capture the hostel location again."
      });
    }

    if (
      !Number.isFinite(radiusMetres) ||
      radiusMetres < 10 || radiusMetres > 200
    ) {
      return res.status(400).json({
        success: false,
        message: "Hostel GPS radius must be between 10 and 200 metres."
      });
    }

    const location = {
      latitude,
      longitude,
      accuracy,
      radiusMetres,
      active: true,
      registeredBy: req.adminUser.uid,
      registeredAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    };

    await db.collection("hostelSettings").doc("main").set(location);

    return res.json({
      success: true,
      message: "Hostel GPS location registered successfully.",
      location: {
        latitude,
        longitude,
        accuracy,
        radiusMetres,
        active: true
      }
    });
  } catch (error) {
    console.error("Hostel GPS location registration error:", error);
    return res.status(500).json({
      success: false,
      message: "Unable to register hostel GPS location."
    });
  }
});


// HOSTEL ONE-DAY OUTING PASS AND GPS RETURN CHECK-IN

function isValidOutingDate(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function getIndiaDateAndTime() {
    const parts = new Intl.DateTimeFormat("en-GB", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23"
    }).formatToParts(new Date());

    const values = Object.fromEntries(parts.map(part => [part.type, part.value]));

    return {
        date: `${values.year}-${values.month}-${values.day}`,
        time: `${values.hour}:${values.minute}`
    };
}

function calculateHostelDistanceMetres(lat1, lon1, lat2, lon2) {
    const toRadians = value => value * Math.PI / 180;
    const earthRadius = 6371000;

    const latitudeDifference = toRadians(lat2 - lat1);
    const longitudeDifference = toRadians(lon2 - lon1);

    const a =
        Math.sin(latitudeDifference / 2) ** 2 +
        Math.cos(toRadians(lat1)) *
        Math.cos(toRadians(lat2)) *
        Math.sin(longitudeDifference / 2) ** 2;

    return earthRadius * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// STUDENT: submit a one-day outing pass and immediately mark Outside.
router.post("/student/outings", verifyStudent, verifyHostelResident, async (req, res) => {
    try {
        const outingType = String(req.body?.outingType || "").trim();
        const outingDate = String(req.body?.outingDate || "").trim();
        const departureTime = String(req.body?.departureTime || "").trim();
        const destination = String(req.body?.destination || "").trim();
        const reason = String(req.body?.reason || "").trim();

        if (!["Home Visit", "Medical", "Emergency", "Other"].includes(outingType)) {
            return res.status(400).json({ success: false, message: "Select a valid outing type." });
        }

        if (!isValidOutingDate(outingDate) || outingDate !== getIndiaDateAndTime().date) {
            return res.status(400).json({ success: false, message: "A one-day outing pass can only be submitted for today's date." });
        }

        if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(departureTime)) {
            return res.status(400).json({ success: false, message: "Enter a valid departure time." });
        }

        if (destination.length < 2 || destination.length > 200) {
            return res.status(400).json({ success: false, message: "Destination must contain 2 to 200 characters." });
        }

        if (reason.length < 10 || reason.length > 1000) {
            return res.status(400).json({ success: false, message: "Outing reason must contain 10 to 1000 characters." });
        }

        const profile = req.studentUser.profile || {};
        const allocation = req.hostelAllocation;
        const outingRef = db.collection("hostelOutings").doc();
        const activeRef = db.collection("hostelActiveOutings").doc(req.studentUser.uid);
        const passCode = crypto.randomBytes(4).toString("hex").toUpperCase();

        const outing = {
            studentUid: req.studentUser.uid,
            studentName: profile.studentName || "",
            registrationNumber: profile.registrationNumber || "",
            email: profile.email || "",
            allocationId: allocation.id,
            block: allocation.block || "",
            roomNumber: allocation.roomNumber || "",
            outingType,
            outingDate,
            departureTime,
            destination,
            reason,
            passCode,
            status: "outside",
            returnAt: null,
            returnDate: null,
            returnTime: null,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            statusHistory: [{
                status: "outside",
                remark: "One-day outing pass issued. Student marked Outside.",
                changedBy: req.studentUser.uid,
                changedByName: profile.studentName || "Student",
                changedAt: new Date().toISOString()
            }]
        };

        const result = await db.runTransaction(async transaction => {
            const activeSnapshot = await transaction.get(activeRef);

            if (activeSnapshot.exists) return "already-outside";

            transaction.set(outingRef, outing);
            transaction.set(activeRef, {
                outingId: outingRef.id,
                studentUid: req.studentUser.uid,
                createdAt: FieldValue.serverTimestamp()
            });

            return "created";
        });

        if (result === "already-outside") {
            return res.status(409).json({
                success: false,
                message: "You already have an active outing. Complete your GPS return check-in first."
            });
        }

        return res.status(201).json({
            success: true,
            message: "Outing pass issued successfully. Your status is now Outside.",
            outing: {
                id: outingRef.id,
                passCode,
                outingDate,
                departureTime,
                destination,
                status: "outside"
            }
        });
    } catch (error) {
        console.error("Student hostel outing submission error:", error);
        return res.status(500).json({ success: false, message: "Unable to issue outing pass." });
    }
});

// STUDENT: view their own outing passes and return status.
router.get("/student/outings/me", verifyStudent, verifyHostelResident, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelOutings")
            .where("studentUid", "==", req.studentUser.uid)
            .get();

        const outings = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        outings.sort((a, b) =>
            (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
        );

        return res.json({ success: true, outings });
    } catch (error) {
        console.error("Student hostel outing retrieval error:", error);
        return res.status(500).json({ success: false, message: "Unable to load your outing passes." });
    }
});

// STUDENT: verify physical return using fresh GPS coordinates.
router.post("/student/outings/:outingId/check-in", verifyStudent, verifyHostelResident, async (req, res) => {
    try {
        const latitude = Number(req.body?.latitude);
        const longitude = Number(req.body?.longitude);
        const accuracy = Number(req.body?.accuracy);
        const gpsTimestamp = Number(req.body?.gpsTimestamp);
        const outingId = String(req.params.outingId || "");

        if (!outingId || outingId.length > 150) {
            return res.status(400).json({ success: false, message: "Invalid outing identifier." });
        }

        if (
            !Number.isFinite(latitude) || latitude < -90 || latitude > 90 ||
            !Number.isFinite(longitude) || longitude < -180 || longitude > 180
        ) {
            return res.status(400).json({ success: false, message: "Valid GPS coordinates are required." });
        }

        if (!Number.isFinite(accuracy) || accuracy <= 0 || accuracy > 30) {
            return res.status(400).json({ success: false, message: "GPS accuracy must be 30 metres or better." });
        }

        if (!Number.isFinite(gpsTimestamp) || Math.abs(Date.now() - gpsTimestamp) > 15000) {
            return res.status(400).json({ success: false, message: "GPS reading is too old. Capture your location again." });
        }

        const locationSnapshot = await db.collection("hostelSettings").doc("main").get();

        if (!locationSnapshot.exists || locationSnapshot.data().active !== true) {
            return res.status(503).json({ success: false, message: "Hostel GPS location has not been registered by the Main Admin." });
        }

        const hostelLocation = locationSnapshot.data();

        const distance = calculateHostelDistanceMetres(
            latitude,
            longitude,
            Number(hostelLocation.latitude),
            Number(hostelLocation.longitude)
        );

        if (distance > Number(hostelLocation.radiusMetres)) {
            return res.status(403).json({
                success: false,
                code: "OUTSIDE_HOSTEL_GEOFENCE",
                message: `You are approximately ${Math.round(distance)} metres from the registered hostel location. Move inside the hostel check-in area and try again.`
            });
        }

        const outingRef = db.collection("hostelOutings").doc(outingId);
        const activeRef = db.collection("hostelActiveOutings").doc(req.studentUser.uid);
        const returnIndiaTime = getIndiaDateAndTime();

        const result = await db.runTransaction(async transaction => {
            const outingSnapshot = await transaction.get(outingRef);
            const activeSnapshot = await transaction.get(activeRef);

            if (!outingSnapshot.exists) return "not-found";

            const outing = outingSnapshot.data();

            if (outing.studentUid !== req.studentUser.uid) return "not-owner";
            if (outing.status !== "outside") return "already-returned";
            if (!activeSnapshot.exists || activeSnapshot.data().outingId !== outingId) {
                return "not-active";
            }

            transaction.update(outingRef, {
                status: "returned",
                returnAt: FieldValue.serverTimestamp(),
                returnDate: returnIndiaTime.date,
                returnTime: returnIndiaTime.time,
                returnGpsAccuracy: accuracy,
                returnDistanceMetres: Math.round(distance),
                updatedAt: FieldValue.serverTimestamp(),
                statusHistory: FieldValue.arrayUnion({
                    status: "returned",
                    remark: "GPS return check-in verified at the registered hostel location.",
                    changedBy: req.studentUser.uid,
                    changedByName: req.studentUser.profile?.studentName || "Student",
                    changedAt: new Date().toISOString()
                })
            });

            transaction.delete(activeRef);
            return "returned";
        });

        if (result === "not-found") {
            return res.status(404).json({ success: false, message: "Outing pass not found." });
        }
        if (result === "not-owner") {
            return res.status(403).json({ success: false, message: "This outing pass does not belong to you." });
        }
        if (result === "already-returned") {
            return res.status(409).json({ success: false, message: "This outing has already been marked Returned." });
        }
        if (result === "not-active") {
            return res.status(409).json({ success: false, message: "This is not your active outing pass." });
        }

        return res.json({
            success: true,
            message: "GPS return check-in successful. Your status is now Returned.",
            returnDate: returnIndiaTime.date,
            returnTime: returnIndiaTime.time,
            distanceMetres: Math.round(distance)
        });
    } catch (error) {
        console.error("Student hostel GPS return check-in error:", error);
        return res.status(500).json({ success: false, message: "Unable to complete GPS return check-in." });
    }
});

// WARDEN: monitor all outing passes. No approval or rejection actions.
router.get("/warden/outings", verifyHostelWarden, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelOutings").get();
        const outings = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        outings.sort((a, b) =>
            (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
        );

        return res.json({ success: true, total: outings.length, outings });
    } catch (error) {
        console.error("Warden hostel outing list error:", error);
        return res.status(500).json({ success: false, message: "Unable to load hostel outing register." });
    }
});


// HOSTEL NOTICE MANAGEMENT

router.get("/warden/notices", verifyHostelWarden, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelNotices").get();
        const notices = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));

        notices.sort((a, b) =>
            (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0)
        );

        return res.json({ success: true, total: notices.length, notices });
    } catch (error) {
        console.error("Warden hostel notices list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load hostel notices."
        });
    }
});

router.post("/warden/notices", verifyHostelWarden, async (req, res) => {
    try {
        const title = String(req.body.title || "").trim();
        const message = String(req.body.message || "").trim();
        const category = String(req.body.category || "General").trim();
        const allowedCategories = [
            "General", "Important", "Emergency", "Maintenance", "Rules"
        ];

        if (title.length < 3 || title.length > 150) {
            return res.status(400).json({
                success: false,
                message: "Notice title must contain 3 to 150 characters."
            });
        }

        if (message.length < 10 || message.length > 5000) {
            return res.status(400).json({
                success: false,
                message: "Notice message must contain 10 to 5000 characters."
            });
        }

        if (!allowedCategories.includes(category)) {
            return res.status(400).json({
                success: false,
                message: "Please select a valid notice category."
            });
        }

        const notice = {
            title,
            message,
            category,
            status: "draft",
            createdBy: req.hostelWarden.uid,
            createdByName: req.hostelWarden.name || "Main Hostel Warden",
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            publishedAt: null,
            archivedAt: null
        };

        const ref = await db.collection("hostelNotices").add(notice);

        return res.status(201).json({
            success: true,
            message: "Hostel notice saved as draft.",
            noticeId: ref.id
        });
    } catch (error) {
        console.error("Create hostel notice error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to save hostel notice."
        });
    }
});

router.patch("/warden/notices/:noticeId/publish", verifyHostelWarden, async (req, res) => {
    try {
        const noticeId = String(req.params.noticeId || "").trim();
        if (!/^[A-Za-z0-9_-]{10,150}$/.test(noticeId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notice reference."
            });
        }

        const ref = db.collection("hostelNotices").doc(noticeId);
        const snapshot = await ref.get();

        if (!snapshot.exists) {
            return res.status(404).json({
                success: false,
                message: "Hostel notice not found."
            });
        }

        if (snapshot.data().status !== "draft") {
            return res.status(409).json({
                success: false,
                message: "Only draft notices can be published."
            });
        }

        await ref.update({
            status: "published",
            publishedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        });

        return res.json({
            success: true,
            message: "Hostel notice published successfully."
        });
    } catch (error) {
        console.error("Publish hostel notice error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to publish hostel notice."
        });
    }
});

router.patch("/warden/notices/:noticeId/archive", verifyHostelWarden, async (req, res) => {
    try {
        const noticeId = String(req.params.noticeId || "").trim();
        if (!/^[A-Za-z0-9_-]{10,150}$/.test(noticeId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid notice reference."
            });
        }

        const ref = db.collection("hostelNotices").doc(noticeId);
        const snapshot = await ref.get();

        if (!snapshot.exists) {
            return res.status(404).json({
                success: false,
                message: "Hostel notice not found."
            });
        }

        if (snapshot.data().status === "archived") {
            return res.status(409).json({
                success: false,
                message: "This notice is already archived."
            });
        }

        await ref.update({
            status: "archived",
            archivedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        });

        return res.json({
            success: true,
            message: "Hostel notice archived successfully."
        });
    } catch (error) {
        console.error("Archive hostel notice error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to archive hostel notice."
        });
    }
});

router.get("/student/notices", verifyStudent, async (req, res) => {
    try {
        const snapshot = await db.collection("hostelNotices").get();

        const notices = snapshot.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .filter(notice => notice.status === "published");

        notices.sort((a, b) =>
            (b.publishedAt?.toMillis?.() || 0) - (a.publishedAt?.toMillis?.() || 0)
        );

        return res.json({ success: true, total: notices.length, notices });
    } catch (error) {
        console.error("Student hostel notices list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load published hostel notices."
        });
    }
});

module.exports = router;
