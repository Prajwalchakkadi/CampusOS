const express = require("express");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

const FRESHNESS_MS = 2 * 60 * 1000;
const MAX_ACCURACY_METERS = 100;

async function authenticate(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase token required."
            });
        }

        const decoded = await auth.verifyIdToken(header.slice(7).trim());
        req.account = decoded;
        return next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

function requireStudent(req, res, next) {
    if (req.account.role !== "Student" || req.account.admin === true) {
        return res.status(403).json({
            success: false,
            message: "Student access required."
        });
    }

    next();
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

async function teacherIsActive(uid) {
    const doc = await db.collection("teachers").doc(uid).get();
    return doc.exists && doc.data().accountStatus === "active";
}

// STUDENT: CHECK LOCATION-SHARING CONSENT
router.get(
    "/student/campus-location-sharing",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("studentLocationSharing")
                .doc(req.account.uid)
                .get();

            const data = snapshot.exists ? snapshot.data() : {};

            return res.json({
                success: true,
                sharingEnabled: data.sharingEnabled === true,
                consentAt: data.consentAt
                    ? data.consentAt.toDate().toISOString()
                    : null,
                revokedAt: data.revokedAt
                    ? data.revokedAt.toDate().toISOString()
                    : null
            });
        } catch (error) {
            console.error("Student location consent status:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load location-sharing status."
            });
        }
    }
);

// STUDENT: ENABLE SHARING ONLY AFTER EXPLICIT CONSENT
router.post(
    "/student/campus-location-sharing/enable",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            if (req.body?.consent !== true) {
                return res.status(400).json({
                    success: false,
                    message: "Explicit location-sharing consent is required."
                });
            }

            await db
                .collection("studentLocationSharing")
                .doc(req.account.uid)
                .set({
                    sharingEnabled: true,
                    consentAt: FieldValue.serverTimestamp(),
                    revokedAt: null,
                    consentVersion: 1,
                    sharingScope: "assigned-teachers",
                    updatedAt: FieldValue.serverTimestamp()
                }, { merge: true });

            return res.json({
                success: true,
                sharingEnabled: true,
                message: "Location sharing enabled with your consent."
            });
        } catch (error) {
            console.error("Enable student location sharing:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to enable location sharing."
            });
        }
    }
);

// STUDENT: SAVE ONLY THEIR OWN LATEST GPS LOCATION
router.post(
    "/student/campus-location",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const consentRef = db
                .collection("studentLocationSharing")
                .doc(req.account.uid);

            const consentDoc = await consentRef.get();

            if (!consentDoc.exists ||
                consentDoc.data().sharingEnabled !== true) {
                return res.status(403).json({
                    success: false,
                    message: "Enable location sharing before sending GPS updates."
                });
            }

            const latitude = Number(req.body?.latitude);
            const longitude = Number(req.body?.longitude);
            const accuracy = Number(req.body?.accuracy);

            if (
                !Number.isFinite(latitude) ||
                !Number.isFinite(longitude) ||
                !Number.isFinite(accuracy) ||
                latitude < -90 ||
                latitude > 90 ||
                longitude < -180 ||
                longitude > 180 ||
                accuracy < 0 ||
                accuracy > MAX_ACCURACY_METERS
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid GPS coordinates or GPS accuracy is insufficient."
                });
            }

            await db
                .collection("studentCampusLocations")
                .doc(req.account.uid)
                .set({
                    latitude,
                    longitude,
                    accuracy,
                    updatedAt: FieldValue.serverTimestamp()
                });

            return res.json({
                success: true,
                message: "Latest campus location updated."
            });
        } catch (error) {
            console.error("Save student campus location:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to update campus location."
            });
        }
    }
);

// STUDENT: REVOKE CONSENT AND DELETE THE SAVED LOCATION
router.post(
    "/student/campus-location-sharing/revoke",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const batch = db.batch();

            const consentRef = db
                .collection("studentLocationSharing")
                .doc(req.account.uid);

            const locationRef = db
                .collection("studentCampusLocations")
                .doc(req.account.uid);

            batch.set(consentRef, {
                sharingEnabled: false,
                revokedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            }, { merge: true });

            batch.delete(locationRef);

            await batch.commit();

            return res.json({
                success: true,
                sharingEnabled: false,
                message: "Sharing revoked and saved location deleted."
            });
        } catch (error) {
            console.error("Revoke student location sharing:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to revoke location sharing."
            });
        }
    }
);

// TEACHER: VIEW ONLY CONSENTING STUDENTS WITH ACTIVE ASSIGNMENTS
router.get(
    "/teacher/campus-locations",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const teacherUid = req.account.uid;

            if (!(await teacherIsActive(teacherUid))) {
                return res.status(403).json({
                    success: false,
                    message: "Active teacher account required."
                });
            }

            const assignmentsSnapshot = await db
                .collection("studentAssignments")
                .where("teacherUid", "==", teacherUid)
                .where("status", "==", "active")
                .get();

            const assignedStudents = new Map();

            assignmentsSnapshot.docs.forEach(doc => {
                const assignment = doc.data();
                const studentUid = assignment.studentUid;

                if (typeof studentUid === "string" && studentUid.trim()) {
                    if (!assignedStudents.has(studentUid)) {
                        assignedStudents.set(studentUid, {
                            studentUid,
                            studentName: assignment.studentName || "Student",
                            className: assignment.className || "",
                            section: assignment.section || ""
                        });
                    }
                }
            });

            const students = await Promise.all(
                Array.from(assignedStudents.values()).map(async student => {
                    const [consentDoc, locationDoc] = await Promise.all([
                        db.collection("studentLocationSharing")
                            .doc(student.studentUid).get(),
                        db.collection("studentCampusLocations")
                            .doc(student.studentUid).get()
                    ]);

                    const consent = consentDoc.exists
                        ? consentDoc.data()
                        : {};

                    const location = locationDoc.exists
                        ? locationDoc.data()
                        : {};

                    if (consent.sharingEnabled !== true) {
                        return {
                            ...student,
                            locationStatus: "not-sharing",
                            location: null
                        };
                    }

                    const updatedAt = location.updatedAt;
                    const updatedMillis = updatedAt &&
                        typeof updatedAt.toMillis === "function"
                        ? updatedAt.toMillis()
                        : 0;

                    const age = Date.now() - updatedMillis;
                    const fresh = updatedMillis > 0 &&
                        age >= 0 &&
                        age <= FRESHNESS_MS;

                    if (!locationDoc.exists || !fresh) {
                        return {
                            ...student,
                            locationStatus: locationDoc.exists
                                ? "stale"
                                : "waiting-for-location",
                            lastUpdatedAt: updatedMillis
                                ? new Date(updatedMillis).toISOString()
                                : null,
                            location: null
                        };
                    }

                    return {
                        ...student,
                        locationStatus: "sharing",
                        lastUpdatedAt: new Date(updatedMillis).toISOString(),
                        location: {
                            latitude: location.latitude,
                            longitude: location.longitude,
                            accuracy: location.accuracy
                        }
                    };
                })
            );

            return res.json({
                success: true,
                freshnessWindowSeconds: FRESHNESS_MS / 1000,
                students
            });
        } catch (error) {
            console.error("Teacher campus locations:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load assigned student locations."
            });
        }
    }
);

module.exports = router;
