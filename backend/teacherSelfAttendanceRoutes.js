const express = require("express");
const router = express.Router();

const { db, auth } = require("./firebaseAdmin");

const LOCATION_ID = "college-office";
const ATTENDANCE_COLLECTION = "teacherSelfAttendance";
const LOCATION_COLLECTION = "staffAttendanceLocations";

const DEFAULT_RADIUS_METRES = 50;
const MAX_GPS_ACCURACY_METRES = 30;
const MAX_GPS_AGE_MS = 15000;

async function authenticate(req, res, next) {
    const header = req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            message: "Firebase access token required."
        });
    }

    try {
        req.attendanceUser = await auth.verifyIdToken(
            header.slice(7).trim()
        );
        next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

function requireTeacher(req, res, next) {
    const user = req.attendanceUser;

    if (user.role !== "Teacher" || user.admin === true) {
        return res.status(403).json({
            success: false,
            message: "Teacher access only."
        });
    }

    next();
}

function requireAdmin(req, res, next) {
    if (req.attendanceUser.admin !== true) {
        return res.status(403).json({
            success: false,
            message: "Administrator access only."
        });
    }

    next();
}

function getIndiaDate() {
    const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Kolkata",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
    }).formatToParts(new Date());

    const values = {};

    parts.forEach(part => {
        values[part.type] = part.value;
    });

    return `${values.year}-${values.month}-${values.day}`;
}

function validateGps(body) {
    const latitude = Number(body.latitude);
    const longitude = Number(body.longitude);
    const accuracy = Number(body.accuracy);
    const gpsTimestamp = Number(body.gpsTimestamp);

    if (
        !Number.isFinite(latitude) ||
        !Number.isFinite(longitude) ||
        latitude < -90 ||
        latitude > 90 ||
        longitude < -180 ||
        longitude > 180
    ) {
        throw new Error("Invalid GPS coordinates.");
    }

    if (
        !Number.isFinite(accuracy) ||
        accuracy <= 0 ||
        accuracy > MAX_GPS_ACCURACY_METRES
    ) {
        throw new Error(
            "GPS accuracy must be 30 metres or better. Try again outdoors."
        );
    }

    const age = Date.now() - gpsTimestamp;

    if (
        !Number.isFinite(gpsTimestamp) ||
        age < -5000 ||
        age > MAX_GPS_AGE_MS
    ) {
        throw new Error(
            "GPS reading is too old. Capture your location again."
        );
    }

    return {
        latitude,
        longitude,
        accuracy,
        gpsTimestamp
    };
}

function distanceMetres(lat1, lon1, lat2, lon2) {
    const radians = value => value * Math.PI / 180;
    const earthRadius = 6371000;

    const dLat = radians(lat2 - lat1);
    const dLon = radians(lon2 - lon1);

    const a =
        Math.sin(dLat / 2) ** 2 +
        Math.cos(radians(lat1)) *
        Math.cos(radians(lat2)) *
        Math.sin(dLon / 2) ** 2;

    return 2 * earthRadius * Math.atan2(
        Math.sqrt(a),
        Math.sqrt(1 - a)
    );
}

async function verifyOfficeLocation(gps) {
    const snapshot = await db
        .collection(LOCATION_COLLECTION)
        .doc(LOCATION_ID)
        .get();

    if (!snapshot.exists || snapshot.data().active !== true) {
        throw new Error(
            "College Office GPS location has not been registered by the administrator."
        );
    }

    const office = snapshot.data();

    const distance = distanceMetres(
        gps.latitude,
        gps.longitude,
        Number(office.latitude),
        Number(office.longitude)
    );

    if (distance > Number(office.radiusMetres || DEFAULT_RADIUS_METRES)) {
        throw new Error(
            `You are outside the College Office attendance area. Distance: ${Math.round(distance)} metres.`
        );
    }

    return {
        distanceMetres: Math.round(distance),
        locationName: office.name || "College Office"
    };
}

// ADMIN: VIEW REGISTERED COLLEGE OFFICE LOCATION
router.get(
    "/admin/staff-attendance-location",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection(LOCATION_COLLECTION)
                .doc(LOCATION_ID)
                .get();

            return res.json({
                success: true,
                location: snapshot.exists
                    ? { id: snapshot.id, ...snapshot.data() }
                    : null
            });
        } catch (error) {
            console.error("Staff attendance location error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load College Office location."
            });
        }
    }
);

// ADMIN: REGISTER OR UPDATE COLLEGE OFFICE GPS
router.post(
    "/admin/staff-attendance-location",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const gps = validateGps(req.body);

            const location = {
                name: "College Office",
                latitude: gps.latitude,
                longitude: gps.longitude,
                accuracy: gps.accuracy,
                radiusMetres: DEFAULT_RADIUS_METRES,
                active: true,
                registeredBy: req.attendanceUser.uid,
                registeredByEmail: req.attendanceUser.email || "",
                updatedAt: new Date().toISOString()
            };

            await db
                .collection(LOCATION_COLLECTION)
                .doc(LOCATION_ID)
                .set(location, { merge: true });

            return res.json({
                success: true,
                message: "College Office GPS location saved successfully.",
                location
            });
        } catch (error) {
            return res.status(400).json({
                success: false,
                message: error.message || "Unable to save College Office location."
            });
        }
    }
);

// TEACHER: GET TODAY'S ATTENDANCE
router.get(
    "/teacher/attendance/today",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const date = getIndiaDate();
            const documentId = `${req.attendanceUser.uid}_${date}`;

            const snapshot = await db
                .collection(ATTENDANCE_COLLECTION)
                .doc(documentId)
                .get();

            return res.json({
                success: true,
                date,
                attendance: snapshot.exists ? snapshot.data() : null
            });
        } catch (error) {
            console.error("Teacher attendance today error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load today's attendance."
            });
        }
    }
);

// TEACHER: CHECK IN
router.post(
    "/teacher/attendance/check-in",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const gps = validateGps(req.body);
            const office = await verifyOfficeLocation(gps);

            const user = req.attendanceUser;
            const date = getIndiaDate();
            const documentId = `${user.uid}_${date}`;

            const attendanceRef = db
                .collection(ATTENDANCE_COLLECTION)
                .doc(documentId);

            const now = new Date().toISOString();

            const result = await db.runTransaction(async transaction => {
                const existing = await transaction.get(attendanceRef);

                if (existing.exists) {
                    throw new Error(
                        "Today's check-in has already been recorded."
                    );
                }

                transaction.create(attendanceRef, {
                    teacherUid: user.uid,
                    teacherName: user.name || user.displayName || "",
                    teacherEmail: user.email || "",
                    date,
                    status: "Present",
                    checkInAt: now,
                    checkInGps: {
                        latitude: gps.latitude,
                        longitude: gps.longitude,
                        accuracy: gps.accuracy,
                        distanceMetres: office.distanceMetres
                    },
                    checkOutAt: null,
                    checkOutGps: null,
                    locationName: office.locationName,
                    createdAt: now,
                    updatedAt: now
                });

                return true;
            });

            return res.json({
                success: result,
                message: "Check-in successful. Attendance marked Present.",
                date,
                checkInAt: now,
                distanceMetres: office.distanceMetres
            });
        } catch (error) {
            const status = error.message.includes("already been recorded")
                ? 409
                : 400;

            return res.status(status).json({
                success: false,
                message: error.message || "Unable to check in."
            });
        }
    }
);

// TEACHER: CHECK OUT
router.post(
    "/teacher/attendance/check-out",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const gps = validateGps(req.body);
            const office = await verifyOfficeLocation(gps);

            const user = req.attendanceUser;
            const date = getIndiaDate();
            const documentId = `${user.uid}_${date}`;

            const attendanceRef = db
                .collection(ATTENDANCE_COLLECTION)
                .doc(documentId);

            const now = new Date().toISOString();

            await db.runTransaction(async transaction => {
                const existing = await transaction.get(attendanceRef);

                if (!existing.exists) {
                    throw new Error(
                        "Check-in is required before checking out."
                    );
                }

                const record = existing.data();

                if (record.checkOutAt) {
                    throw new Error(
                        "Today's check-out has already been recorded."
                    );
                }

                transaction.update(attendanceRef, {
                    checkOutAt: now,
                    checkOutGps: {
                        latitude: gps.latitude,
                        longitude: gps.longitude,
                        accuracy: gps.accuracy,
                        distanceMetres: office.distanceMetres
                    },
                    updatedAt: now
                });
            });

            return res.json({
                success: true,
                message: "Check-out recorded successfully.",
                date,
                checkOutAt: now,
                distanceMetres: office.distanceMetres
            });
        } catch (error) {
            const status = error.message.includes("already been recorded")
                ? 409
                : 400;

            return res.status(status).json({
                success: false,
                message: error.message || "Unable to check out."
            });
        }
    }
);

// TEACHER: VIEW MONTHLY ATTENDANCE HISTORY
router.get(
    "/teacher/attendance/history",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const month = String(req.query.month || getIndiaDate().slice(0, 7));

            if (!/^\d{4}-\d{2}$/.test(month)) {
                return res.status(400).json({
                    success: false,
                    message: "Month must use YYYY-MM format."
                });
            }

            const startDate = `${month}-01`;
            const endDate = `${month}-31`;

            const snapshot = await db
                .collection(ATTENDANCE_COLLECTION)
                .where("teacherUid", "==", req.attendanceUser.uid)
                .where("date", ">=", startDate)
                .where("date", "<=", endDate)
                .get();

            const records = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            records.sort((a, b) => b.date.localeCompare(a.date));

            return res.json({
                success: true,
                month,
                records
            });
        } catch (error) {
            console.error("Teacher attendance history error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load attendance history."
            });
        }
    }
);

module.exports = router;
