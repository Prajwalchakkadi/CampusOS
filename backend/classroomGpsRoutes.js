const express = require("express");
const router = express.Router();

const { db, auth } = require("./firebaseAdmin");

const DEFAULT_RADIUS_METRES = 15;
const MAX_GPS_ACCURACY_METRES = 30;
const MAX_GPS_AGE_MS = 15000;

// FIREBASE ADMIN AUTHENTICATION
async function verifyAdmin(req, res, next) {
    const header = req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            message: "Firebase access token required."
        });
    }

    try {
        const decoded = await auth.verifyIdToken(header.slice(7).trim());

        if (decoded.admin !== true) {
            return res.status(403).json({
                success: false,
                message: "Administrator access only."
            });
        }

        req.adminUid = decoded.uid;
        req.adminEmail = decoded.email || "";

        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// SAFE CLASSROOM DOCUMENT ID
function makeClassroomId(building, floor, classroomName) {
    return [building, floor, classroomName]
        .join("-")
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 120);
}

// GET REGISTERED CLASSROOMS
router.get(
    "/admin/classrooms",
    verifyAdmin,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("classroomLocations")
                .get();

            const classrooms = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            classrooms.sort((a, b) =>
                String(a.classroomName || "").localeCompare(
                    String(b.classroomName || "")
                )
            );

            return res.json({
                success: true,
                classrooms
            });

        } catch (error) {
            console.error("Classroom list error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load registered classrooms."
            });
        }
    }
);

// REGISTER OR UPDATE CLASSROOM GPS
router.post(
    "/admin/classrooms",
    verifyAdmin,
    async (req, res) => {
        try {
            const {
                venueType,
                classroomName,
                building,
                floor,
                latitude,
                longitude,
                accuracy,
                gpsTimestamp
            } = req.body;

            if (!["Classroom", "Laboratory", "Auditorium"].includes(venueType)) {
                return res.status(400).json({
                    success: false,
                    message: "Venue type must be Classroom, Laboratory or Auditorium."
                });
            }

            if (
                typeof classroomName !== "string" ||
                typeof building !== "string" ||
                typeof floor !== "string" ||
                !classroomName.trim() ||
                !building.trim() ||
                !floor.trim()
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Classroom name, building and floor are required."
                });
            }

            const lat = Number(latitude);
            const lng = Number(longitude);
            const gpsAccuracy = Number(accuracy);
            const capturedAt = Number(gpsTimestamp);

            if (
                !Number.isFinite(lat) ||
                !Number.isFinite(lng) ||
                lat < -90 || lat > 90 ||
                lng < -180 || lng > 180
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid GPS coordinates."
                });
            }

            if (
                !Number.isFinite(gpsAccuracy) ||
                gpsAccuracy <= 0 ||
                gpsAccuracy > MAX_GPS_ACCURACY_METRES
            ) {
                return res.status(400).json({
                    success: false,
                    message: "GPS accuracy is too low. Move to a location with accuracy of 30 metres or better and retry."
                });
            }

            const age = Date.now() - capturedAt;

            if (
                !Number.isFinite(capturedAt) ||
                age < -5000 ||
                age > MAX_GPS_AGE_MS
            ) {
                return res.status(400).json({
                    success: false,
                    message: "GPS reading is too old. Capture your location again."
                });
            }

            const cleanBuilding = building.trim();
            const cleanFloor = floor.trim();
            const cleanClassroom = classroomName.trim();

            const classroomId = makeClassroomId(
                cleanBuilding,
                cleanFloor,
                cleanClassroom
            );

            if (!classroomId) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid classroom details."
                });
            }

            const classroomRef = db
                .collection("classroomLocations")
                .doc(classroomId);

            const existing = await classroomRef.get();

            const classroomData = {
                venueType,
                classroomName: cleanClassroom,
                building: cleanBuilding,
                floor: cleanFloor,
                latitude: lat,
                longitude: lng,
                gpsAccuracyMetres: gpsAccuracy,
                radiusMetres: DEFAULT_RADIUS_METRES,
                active: true,
                registeredBy: req.adminUid,
                registeredByEmail: req.adminEmail,
                updatedAt: new Date().toISOString()
            };

            if (!existing.exists) {
                classroomData.createdAt = new Date().toISOString();
            }

            await classroomRef.set(classroomData, { merge: true });

            return res.status(existing.exists ? 200 : 201).json({
                success: true,
                message: existing.exists
                    ? "Classroom GPS location updated successfully."
                    : "Classroom GPS location registered successfully.",
                classroom: {
                    id: classroomId,
                    ...classroomData
                }
            });

        } catch (error) {
            console.error("Classroom GPS registration error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to register classroom GPS location."
            });
        }
    }
);



// GET ACTIVE REGISTERED VENUES FOR TEACHERS
router.get(
    "/teacher/classrooms",
    async (req, res) => {
        try {
            const header = req.headers.authorization || "";

            if (!header.startsWith("Bearer ")) {
                return res.status(401).json({
                    success: false,
                    message: "Firebase access token required."
                });
            }

            const decoded = await auth.verifyIdToken(
                header.slice(7).trim()
            );

            if (decoded.role !== "Teacher" || decoded.admin === true) {
                return res.status(403).json({
                    success: false,
                    message: "Teacher access only."
                });
            }

            const snapshot = await db
                .collection("classroomLocations")
                .where("active", "==", true)
                .get();

            const venues = snapshot.docs.map(doc => {
                const data = doc.data();

                return {
                    id: doc.id,
                    venueType: data.venueType || "Classroom",
                    classroomName: data.classroomName || "",
                    building: data.building || "",
                    floor: data.floor || ""
                };
            });

            venues.sort((a, b) =>
                a.classroomName.localeCompare(b.classroomName)
            );

            return res.json({
                success: true,
                venues
            });

        } catch (error) {
            console.error("Teacher venue list error:", error);

            return res.status(401).json({
                success: false,
                message: "Unable to authenticate or load registered venues."
            });
        }
    }
);

module.exports = router;
