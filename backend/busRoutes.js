const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

// Verify Bus Admin Firebase token and active Firestore profile.
async function verifyBusAdmin(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ")
            ? header.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Bus Admin authentication required."
            });
        }

        const decoded = await auth.verifyIdToken(token);

        if (
            decoded.busAdmin !== true ||
            (decoded.admin !== true && decoded.role !== "BusAdmin" && decoded.libraryAdmin !== true)
        ) {
            return res.status(403).json({
                success: false,
                message: "Bus Admin access required."
            });
        }

        const profile = await db
            .collection("busAdmins")
            .doc(decoded.uid)
            .get();

        if (
            !profile.exists ||
            profile.data().accountStatus !== "active"
        ) {
            return res.status(403).json({
                success: false,
                message: "Your Bus Admin account is not active."
            });
        }

        const data = profile.data();

        req.busAdmin = {
            uid: decoded.uid,
            name: data.name || "",
            email: data.email || decoded.email || "",
            role: "BusAdmin"
        };

        return next();
    } catch (error) {
        console.error("Bus Admin authentication error:", error);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired Bus Admin session."
        });
    }
}

// Verify Bus Driver Firebase token and active Firestore profile.
async function verifyBusDriver(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ")
            ? header.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Bus Driver authentication required."
            });
        }

        const decoded = await auth.verifyIdToken(token);

        if (decoded.busDriver !== true) {
            return res.status(403).json({
                success: false,
                message: "Bus Driver access required."
            });
        }

        const profile = await db.collection("busDrivers").doc(decoded.uid).get();

        if (!profile.exists || profile.data().accountStatus !== "active") {
            return res.status(403).json({
                success: false,
                message: "Your Bus Driver account is not active."
            });
        }

        const data = profile.data();

        req.busDriver = {
            uid: decoded.uid,
            name: data.name || "",
            email: data.email || decoded.email || "",
            phone: data.phone || "",
            role: "BusDriver"
        };

        return next();
    } catch (error) {
        console.error("Bus Driver authentication error:", error);
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Bus Driver session."
        });
    }
}

// VERIFY BUS DRIVER AND LOAD ASSIGNED BUS AND ROUTE.
router.get("/driver/me", verifyBusDriver, async (req, res) => {
    try {
        const driverSnap = await db.collection("busDrivers")
            .doc(req.busDriver.uid)
            .get();

        const driverData = driverSnap.data() || {};
        const busId = driverData.assignedBusId || "";
        const routeId = driverData.assignedRouteId || "";

        const [busSnap, routeSnap] = await Promise.all([
            busId ? db.collection("buses").doc(busId).get() : Promise.resolve(null),
            routeId ? db.collection("busRoutes").doc(routeId).get() : Promise.resolve(null)
        ]);

        const busData = busSnap?.exists ? busSnap.data() : null;
        const routeData = routeSnap?.exists ? routeSnap.data() : null;

        return res.json({
            success: true,
            busDriver: {
                ...req.busDriver,
                accountStatus: "active",
                assignedBusId: busId,
                assignedRouteId: routeId,
                assignedBus: busData ? {
                    busId: busSnap.id,
                    registrationNumber: busData.registrationNumber || "",
                    busName: busData.busName || "",
                    capacity: busData.capacity || 0,
                    model: busData.model || ""
                } : null,
                assignedRoute: routeData ? {
                    routeId: routeSnap.id,
                    routeName: routeData.routeName || "",
                    startPoint: routeData.startPoint || "",
                    endPoint: routeData.endPoint || "",
                    stops: routeData.stops || [],
                    routePoints: routeData.routePoints || []
                } : null
            }
        });
    } catch (error) {
        console.error("Bus Driver profile error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load Bus Driver profile and assignment."
        });
    }
});

// Verify the logged-in Bus Admin account.
router.get("/admin/me", verifyBusAdmin, (req, res) => {
    return res.json({
        success: true,
        busAdmin: {
            ...req.busAdmin,
            accountStatus: "active"
        }
    });
});


// CREATE BUS DRIVER ACCOUNT (Bus Admin only).
// Supports an existing active Library Admin account without changing its password or role.
router.post("/drivers", verifyBusAdmin, async (req, res) => {
    let createdUid = null;
    let profileUid = null;
    let profileCreated = false;
    let existingUser = null;
    let originalClaims = null;
    let claimsUpdated = false;

    try {
        const name = String(req.body?.name || "").trim();
        const email = String(req.body?.email || "").trim().toLowerCase();
        const phone = String(req.body?.phone || "").trim();

        if (name.length < 2 || name.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid Driver name."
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

        if (phone && !/^[+0-9\s()-]{7,20}$/.test(phone)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid phone number."
            });
        }

        const existingProfile = await db.collection("busDrivers")
            .where("email", "==", email)
            .limit(1)
            .get();

        if (!existingProfile.empty) {
            return res.status(409).json({
                success: false,
                message: "A Bus Driver profile already exists for this email."
            });
        }

        let user;
        let isExistingAccount = false;

    try {
        user = await auth.getUserByEmail(email);

        if (user.disabled) {
            return res.status(409).json({
                success: false,
                message: "This existing Firebase account is disabled."
            });
        }

        originalClaims = user.customClaims || {};
        existingUser = user;
        isExistingAccount = true;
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

        if (isExistingAccount) {
            await auth.setCustomUserClaims(user.uid, {
                ...originalClaims,
                busDriver: true
            });
        } else {
            await auth.setCustomUserClaims(user.uid, {
                role: "BusDriver",
                busDriver: true
            });
        }

        claimsUpdated = true;

        await db.collection("busDrivers").doc(user.uid).set({
            uid: user.uid,
            name,
            email,
            phone,
            role: "BusDriver",
            accountStatus: "active",
            credentialStatus: isExistingAccount ? "existing-account" : "issued",
            createdAt: FieldValue.serverTimestamp(),
            createdBy: req.busAdmin.uid
        });

        profileCreated = true;

        if (!isExistingAccount) {
            const { sendBusDriverSetupEmail } = require("./emailService");
            const setupLink = await auth.generatePasswordResetLink(email);
            await sendBusDriverSetupEmail(email, setupLink);
        }

        return res.status(isExistingAccount ? 200 : 201).json({
            success: true,
            message: isExistingAccount
                ? "Bus Driver access added to the existing account. Existing password and roles are preserved."
                : "Bus Driver account created. Password setup email sent.",
            driver: {
                uid: user.uid,
                name,
                email,
                phone,
                role: "BusDriver"
            }
        });
    } catch (error) {
        console.error("Bus Driver account creation error:", error);

        try {
            if (profileCreated && profileUid) {
                await db.collection("busDrivers").doc(profileUid).delete();
            }

            if (existingUser && claimsUpdated) {
                await auth.setCustomUserClaims(
                    existingUser.uid,
                    originalClaims
                );
            }

            if (createdUid) {
                await auth.deleteUser(createdUid);
            }
        } catch (cleanupError) {
            console.error("Bus Driver cleanup error:", cleanupError);
        }

        return res.status(500).json({
            success: false,
            message: "Unable to create Bus Driver account."
        });
    }
});

// LIST BUS DRIVER ACCOUNTS (Bus Admin only).
router.get("/drivers", verifyBusAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("busDrivers")
            .where("createdBy", "==", req.busAdmin.uid)
            .get();

        const drivers = snapshot.docs.map(doc => {
            const data = doc.data();

            return {
                uid: doc.id,
                name: data.name || "",
                email: data.email || "",
                phone: data.phone || "",
                accountStatus: data.accountStatus || "active",
                credentialStatus: data.credentialStatus || "issued",
                assignedBusId: data.assignedBusId || "",
                assignedRouteId: data.assignedRouteId || ""
            };
        });

        return res.json({ success: true, drivers });
    } catch (error) {
        console.error("Bus Driver list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load Bus Driver accounts."
        });
    }
});


// REGISTER A COLLEGE BUS (Bus Admin only).
router.post("/buses", verifyBusAdmin, async (req, res) => {
    try {
        const registrationNumber = String(req.body?.registrationNumber || "")
            .trim()
            .toUpperCase();
        const busName = String(req.body?.busName || "").trim();
        const capacity = Number(req.body?.capacity);
        const model = String(req.body?.model || "").trim();
        const color = String(req.body?.color || "").trim();

        if (!/^[A-Z0-9 -]{4,20}$/.test(registrationNumber)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid bus registration number."
            });
        }

        if (busName.length < 2 || busName.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid bus name."
            });
        }

        if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) {
            return res.status(400).json({
                success: false,
                message: "Bus capacity must be between 1 and 100."
            });
        }

        const duplicate = await db.collection("buses")
            .where("registrationNumber", "==", registrationNumber)
            .limit(1)
            .get();

        if (!duplicate.empty) {
            return res.status(409).json({
                success: false,
                message: "A bus with this registration number already exists."
            });
        }

        const busRef = db.collection("buses").doc();

        const bus = {
            busId: busRef.id,
            registrationNumber,
            busName,
            capacity,
            model,
            color,
            accountStatus: "active",
            assignedDriverId: "",
            assignedRouteId: "",
            createdBy: req.busAdmin.uid,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        };

        await busRef.set(bus);

        return res.status(201).json({
            success: true,
            message: "College bus registered successfully.",
            bus: {
                ...bus,
                createdAt: null,
                updatedAt: null
            }
        });
    } catch (error) {
        console.error("Bus registration error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to register the bus."
        });
    }
});

// LIST COLLEGE BUSES (Bus Admin only).
router.get("/buses", verifyBusAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("buses")
            .where("createdBy", "==", req.busAdmin.uid)
            .get();

        const buses = snapshot.docs.map(doc => {
            const data = doc.data();

            return {
                busId: doc.id,
                registrationNumber: data.registrationNumber || "",
                busName: data.busName || "",
                capacity: data.capacity || 0,
                model: data.model || "",
                color: data.color || "",
                accountStatus: data.accountStatus || "active",
                assignedDriverId: data.assignedDriverId || "",
                assignedRouteId: data.assignedRouteId || ""
            };
        });

        return res.json({ success: true, buses });
    } catch (error) {
        console.error("Bus list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load college buses."
        });
    }
});


// CREATE A BUS ROUTE (Bus Admin only).
router.post("/routes", verifyBusAdmin, async (req, res) => {
    try {
        const routeName = String(req.body?.routeName || "").trim();
        const rawPoints = req.body?.routePoints;
        const rawStops = req.body?.stops;

        if (routeName.length < 2 || routeName.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid route name."
            });
        }

        if (!Array.isArray(rawPoints) || rawPoints.length < 2 || rawPoints.length > 100) {
            return res.status(400).json({
                success: false,
                message: "Select at least a starting point and destination on the map."
            });
        }

        const validTypes = new Set(["start", "stop", "destination"]);
        const routePoints = rawPoints.map((point, index) => {
            const latitude = Number(point?.latitude);
            const longitude = Number(point?.longitude);
            const name = String(point?.name || "").trim();
            const type = String(point?.type || "");

            if (
                !name ||
                name.length > 150 ||
                !validTypes.has(type) ||
                !Number.isFinite(latitude) ||
                !Number.isFinite(longitude) ||
                latitude < -90 ||
                latitude > 90 ||
                longitude < -180 ||
                longitude > 180
            ) {
                return null;
            }

            return {
                name,
                type,
                latitude,
                longitude,
                order: index + 1
            };
        });

        if (routePoints.some(point => point === null)) {
            return res.status(400).json({
                success: false,
                message: "Every map point must have a valid name and GPS coordinates."
            });
        }

        if (
            routePoints[0].type !== "start" ||
            routePoints[routePoints.length - 1].type !== "destination" ||
            routePoints.filter(point => point.type === "start").length !== 1 ||
            routePoints.filter(point => point.type === "destination").length !== 1 ||
            routePoints.slice(1, -1).some(point => point.type !== "stop")
        ) {
            return res.status(400).json({
                success: false,
                message: "Route order must be: one starting point, intermediate stops, then one destination."
            });
        }

        const startPoint = routePoints[0].name;
        const endPoint = routePoints[routePoints.length - 1].name;
        const stops = routePoints
            .filter(point => point.type === "stop")
            .map((point, index) => ({
                name: point.name,
                latitude: point.latitude,
                longitude: point.longitude,
                order: index + 1
            }));

        const routeRef = db.collection("busRoutes").doc();

        await routeRef.set({
            routeId: routeRef.id,
            routeName,
            startPoint,
            endPoint,
            stops,
            routePoints,
            accountStatus: "active",
            createdBy: req.busAdmin.uid,
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        });

        return res.status(201).json({
            success: true,
            message: "Bus route with map locations created successfully.",
            route: {
                routeId: routeRef.id,
                routeName,
                startPoint,
                endPoint,
                stops,
                routePoints,
                accountStatus: "active"
            }
        });
    } catch (error) {
        console.error("Bus route creation error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to create the bus route."
        });
    }
});

// LIST BUS ROUTES (Bus Admin only).
router.get("/routes", verifyBusAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("busRoutes")
            .where("createdBy", "==", req.busAdmin.uid)
            .get();

        const routes = snapshot.docs.map(doc => {
            const data = doc.data();

            return {
                routeId: doc.id,
                routeName: data.routeName || "",
                startPoint: data.startPoint || "",
                endPoint: data.endPoint || "",
                stops: data.stops || [],
                routePoints: data.routePoints || [],
                accountStatus: data.accountStatus || "active"
            };
        });

        return res.json({ success: true, routes });
    } catch (error) {
        console.error("Bus route list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load bus routes."
        });
    }
});


// ASSIGN A BUS AND ROUTE TO A BUS DRIVER (Bus Admin only).
router.patch("/drivers/:uid/assignment", verifyBusAdmin, async (req, res) => {
    try {
        const driverId = String(req.params.uid || "").trim();
        const busId = String(req.body?.busId || "").trim();
        const routeId = String(req.body?.routeId || "").trim();

        if (!driverId || !busId || !routeId) {
            return res.status(400).json({
                success: false,
                message: "Driver, bus and route are required."
            });
        }

        const driverRef = db.collection("busDrivers").doc(driverId);
        const busRef = db.collection("buses").doc(busId);
        const routeRef = db.collection("busRoutes").doc(routeId);

        await db.runTransaction(async transaction => {
            const driverSnap = await transaction.get(driverRef);
            const busSnap = await transaction.get(busRef);
            const routeSnap = await transaction.get(routeRef);

            if (!driverSnap.exists ||
                driverSnap.data().createdBy !== req.busAdmin.uid ||
                driverSnap.data().accountStatus !== "active") {
                throw new Error("DRIVER_NOT_AVAILABLE");
            }

            if (!busSnap.exists ||
                busSnap.data().createdBy !== req.busAdmin.uid ||
                busSnap.data().accountStatus !== "active") {
                throw new Error("BUS_NOT_AVAILABLE");
            }

            if (!routeSnap.exists ||
                routeSnap.data().createdBy !== req.busAdmin.uid ||
                routeSnap.data().accountStatus !== "active") {
                throw new Error("ROUTE_NOT_AVAILABLE");
            }

            const driverData = driverSnap.data();
            const busData = busSnap.data();
            const previousBusId = driverData.assignedBusId || "";

            // Reject submitting an assignment that is already active.
            if (previousBusId === busId &&
                driverData.assignedRouteId === routeId &&
                busData.assignedDriverId === driverId &&
                busData.assignedRouteId === routeId) {
                throw new Error("ASSIGNMENT_ALREADY_EXISTS");
            }

            if (busData.assignedDriverId &&
                busData.assignedDriverId !== driverId) {
                throw new Error("BUS_ALREADY_ASSIGNED");
            }

            let previousBusRef = null;

            if (previousBusId && previousBusId !== busId) {
                previousBusRef = db.collection("buses").doc(previousBusId);
                const previousBusSnap = await transaction.get(previousBusRef);

                if (previousBusSnap.exists &&
                    previousBusSnap.data().createdBy === req.busAdmin.uid &&
                    previousBusSnap.data().assignedDriverId === driverId) {
                    transaction.update(previousBusRef, {
                        assignedDriverId: "",
                        assignedRouteId: "",
                        updatedAt: FieldValue.serverTimestamp()
                    });
                }
            }

            transaction.update(busRef, {
                assignedDriverId: driverId,
                assignedRouteId: routeId,
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(driverRef, {
                assignedBusId: busId,
                assignedRouteId: routeId,
                updatedAt: FieldValue.serverTimestamp()
            });
        });

        return res.json({
            success: true,
            message: "Bus and route assigned to the driver successfully."
        });
    } catch (error) {
        const messages = {
            DRIVER_NOT_AVAILABLE: [404, "Driver not found or not active under your Bus Admin account."],
            BUS_NOT_AVAILABLE: [404, "Bus not found or not active under your Bus Admin account."],
            ROUTE_NOT_AVAILABLE: [404, "Route not found or not active under your Bus Admin account."],
            BUS_ALREADY_ASSIGNED: [409, "This bus is already assigned to another driver."],
            ASSIGNMENT_ALREADY_EXISTS: [409, "This bus and route are already assigned to this driver."]
        };

        if (messages[error.message]) {
            const [status, message] = messages[error.message];
            return res.status(status).json({ success: false, message });
        }

        console.error("Driver assignment error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to assign the bus and route."
        });
    }
});


// START A TRIP (Assigned Bus Driver only).
router.post("/trips/start", verifyBusDriver, async (req, res) => {
    try {
        const driverRef = db.collection("busDrivers").doc(req.busDriver.uid);
        const driverSnap = await driverRef.get();
        const driverData = driverSnap.data() || {};

        const busId = driverData.assignedBusId || "";
        const routeId = driverData.assignedRouteId || "";

        if (!busId || !routeId) {
            return res.status(400).json({
                success: false,
                message: "You need an assigned bus and route before starting a trip."
            });
        }

        const busRef = db.collection("buses").doc(busId);
        const routeRef = db.collection("busRoutes").doc(routeId);
        const tripRef = db.collection("busTrips").doc();

        await db.runTransaction(async transaction => {
            const [currentDriver, busSnap, routeSnap] = await Promise.all([
                transaction.get(driverRef),
                transaction.get(busRef),
                transaction.get(routeRef)
            ]);

            if (!currentDriver.exists ||
                currentDriver.data().accountStatus !== "active") {
                throw new Error("DRIVER_NOT_ACTIVE");
            }

            const currentDriverData = currentDriver.data();

            if (currentDriverData.activeTripId) {
                throw new Error("TRIP_ALREADY_ACTIVE");
            }

            if (!busSnap.exists ||
                busSnap.data().accountStatus !== "active" ||
                busSnap.data().assignedDriverId !== req.busDriver.uid ||
                busSnap.data().assignedRouteId !== routeId) {
                throw new Error("BUS_ASSIGNMENT_INVALID");
            }

            if (!routeSnap.exists ||
                routeSnap.data().accountStatus !== "active" ||
                routeSnap.data().createdBy !== busSnap.data().createdBy) {
                throw new Error("ROUTE_ASSIGNMENT_INVALID");
            }

            const routeData = routeSnap.data();
            const routePoints = routeData.routePoints || [];

            if (routePoints.length < 2) {
                throw new Error("ROUTE_GPS_MISSING");
            }

            transaction.set(tripRef, {
                tripId: tripRef.id,
                driverUid: req.busDriver.uid,
                driverName: req.busDriver.name || "",
                busId,
                routeId,
                routeName: routeData.routeName || "",
                busRegistrationNumber: busSnap.data().registrationNumber || "",
                routePoints,
                status: "active",
                latestLocation: null,
                startedAt: FieldValue.serverTimestamp(),
                endedAt: null,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(driverRef, {
                activeTripId: tripRef.id,
                activeTripStartedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });
        });

        return res.status(201).json({
            success: true,
            message: "Trip started. You can now share your live location.",
            tripId: tripRef.id
        });
    } catch (error) {
        const messages = {
            DRIVER_NOT_ACTIVE: [403, "Your driver account is not active."],
            TRIP_ALREADY_ACTIVE: [409, "You already have an active trip."],
            BUS_ASSIGNMENT_INVALID: [403, "Your bus assignment is no longer valid."],
            ROUTE_ASSIGNMENT_INVALID: [403, "Your route assignment is no longer valid."],
            ROUTE_GPS_MISSING: [400, "This route does not have valid map points."]
        };

        if (messages[error.message]) {
            const [status, message] = messages[error.message];
            return res.status(status).json({ success: false, message });
        }

        console.error("Start bus trip error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to start the trip."
        });
    }
});

// GET THE DRIVER'S CURRENT ACTIVE TRIP.
router.get("/driver/trip", verifyBusDriver, async (req, res) => {
    try {
        const driverSnap = await db.collection("busDrivers")
            .doc(req.busDriver.uid)
            .get();

        const activeTripId = driverSnap.data()?.activeTripId || "";

        if (!activeTripId) {
            return res.json({ success: true, trip: null });
        }

        const tripSnap = await db.collection("busTrips")
            .doc(activeTripId)
            .get();

        if (!tripSnap.exists ||
            tripSnap.data().driverUid !== req.busDriver.uid ||
            tripSnap.data().status !== "active") {
            return res.json({ success: true, trip: null });
        }

        return res.json({
            success: true,
            trip: { ...tripSnap.data(), tripId: tripSnap.id }
        });
    } catch (error) {
        console.error("Current bus trip error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load your current trip."
        });
    }
});

// UPDATE LIVE GPS LOCATION (Active trip owner only).
router.post("/trips/:tripId/location", verifyBusDriver, async (req, res) => {
    try {
        const latitude = Number(req.body?.latitude);
        const longitude = Number(req.body?.longitude);
        const accuracy = Number(req.body?.accuracy);

        if (
            !Number.isFinite(latitude) ||
            !Number.isFinite(longitude) ||
            latitude < -90 || latitude > 90 ||
            longitude < -180 || longitude > 180 ||
            !Number.isFinite(accuracy) ||
            accuracy < 0 || accuracy > 100
        ) {
            return res.status(400).json({
                success: false,
                message: "GPS coordinates or accuracy are invalid."
            });
        }

        const driverRef = db.collection("busDrivers").doc(req.busDriver.uid);
        const tripRef = db.collection("busTrips").doc(req.params.tripId);
        const historyRef = tripRef.collection("locationHistory").doc();

        const historySaved = await db.runTransaction(async transaction => {
            const [driverSnap, tripSnap] = await Promise.all([
                transaction.get(driverRef),
                transaction.get(tripRef)
            ]);

            if (
                !tripSnap.exists ||
                tripSnap.data().driverUid !== req.busDriver.uid ||
                tripSnap.data().status !== "active" ||
                driverSnap.data()?.activeTripId !== tripSnap.id
            ) {
                const error = new Error("Trip is not active or does not belong to this driver.");
                error.code = "TRIP_NOT_ACTIVE";
                throw error;
            }

            const previousSample = tripSnap.data().lastHistorySampleAt;
            const previousSampleMs =
                typeof previousSample?.toMillis === "function"
                    ? previousSample.toMillis()
                    : 0;

            const shouldSaveHistory =
                !previousSampleMs || Date.now() - previousSampleMs >= 30000;

            transaction.update(tripRef, {
                latestLocation: {
                    latitude,
                    longitude,
                    accuracy,
                    recordedAt: FieldValue.serverTimestamp()
                },
                updatedAt: FieldValue.serverTimestamp(),
                ...(shouldSaveHistory
                    ? { lastHistorySampleAt: FieldValue.serverTimestamp() }
                    : {})
            });

            if (shouldSaveHistory) {
                transaction.set(historyRef, {
                    latitude,
                    longitude,
                    accuracy,
                    recordedAt: FieldValue.serverTimestamp()
                });
            }

            return shouldSaveHistory;
        });

        return res.json({
            success: true,
            message: "Live location updated.",
            historySaved
        });
    } catch (error) {
        if (error.code === "TRIP_NOT_ACTIVE") {
            return res.status(403).json({
                success: false,
                message: "This trip is not active or does not belong to you."
            });
        }

        console.error("Bus trip GPS update error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update trip location."
        });
    }
});

// END AN ACTIVE TRIP (Assigned Driver only).
router.post("/trips/:tripId/end", verifyBusDriver, async (req, res) => {
    try {
        const driverRef = db.collection("busDrivers").doc(req.busDriver.uid);
        const tripRef = db.collection("busTrips").doc(req.params.tripId);

        await db.runTransaction(async transaction => {
            const [driverSnap, tripSnap] = await Promise.all([
                transaction.get(driverRef),
                transaction.get(tripRef)
            ]);

            if (
                !tripSnap.exists ||
                tripSnap.data().driverUid !== req.busDriver.uid ||
                tripSnap.data().status !== "active" ||
                driverSnap.data()?.activeTripId !== tripSnap.id
            ) {
                throw new Error("TRIP_NOT_ACTIVE");
            }

            transaction.update(tripRef, {
                status: "completed",
                endedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(driverRef, {
                activeTripId: "",
                activeTripStartedAt: null,
                updatedAt: FieldValue.serverTimestamp()
            });
        });

        return res.json({
            success: true,
            message: "Trip ended successfully."
        });
    } catch (error) {
        if (error.message === "TRIP_NOT_ACTIVE") {
            return res.status(404).json({
                success: false,
                message: "No active trip was found for this driver."
            });
        }

        console.error("End bus trip error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to end the trip."
        });
    }
});


// GET ACTIVE LIVE TRIPS BELONGING TO THIS BUS ADMIN.
router.get("/admin/trips/active", verifyBusAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("busTrips")
            .where("status", "==", "active")
            .limit(100)
            .get();

        const trips = [];

        for (const doc of snapshot.docs) {
            const trip = doc.data();

            if (!trip.busId) continue;

            const busSnap = await db.collection("buses")
                .doc(trip.busId)
                .get();

            if (!busSnap.exists ||
                busSnap.data().createdBy !== req.busAdmin.uid) {
                continue;
            }

            trips.push({
                tripId: doc.id,
                busId: trip.busId,
                routeId: trip.routeId || "",
                routeName: trip.routeName || "",
                driverName: trip.driverName || "",
                busRegistrationNumber: trip.busRegistrationNumber || "",
                routePoints: Array.isArray(trip.routePoints)
                    ? trip.routePoints
                    : [],
                latestLocation: trip.latestLocation || null,
                status: trip.status,
                startedAt: trip.startedAt || null,
                updatedAt: trip.updatedAt || null
            });
        }

        return res.json({
            success: true,
            trips,
            count: trips.length
        });
    } catch (error) {
        console.error("Bus Admin active trips error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load active bus trips."
        });
    }
});


// GET GPS JOURNEY HISTORY (Owning Bus Admin only).
router.get("/admin/trips/:tripId/history", verifyBusAdmin, async (req, res) => {
    try {
        const tripRef = db.collection("busTrips").doc(req.params.tripId);
        const tripSnap = await tripRef.get();

        if (!tripSnap.exists) {
            return res.status(404).json({
                success: false,
                message: "Bus trip not found."
            });
        }

        const trip = tripSnap.data();

        if (!trip.busId) {
            return res.status(404).json({
                success: false,
                message: "Bus information not found for this trip."
            });
        }

        const busSnap = await db.collection("buses")
            .doc(trip.busId)
            .get();

        if (!busSnap.exists ||
            busSnap.data().createdBy !== req.busAdmin.uid) {
            return res.status(403).json({
                success: false,
                message: "You are not authorized to view this trip history."
            });
        }

        const historySnap = await tripRef
            .collection("locationHistory")
            .orderBy("recordedAt", "asc")
            .limit(2000)
            .get();

        const locations = historySnap.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        return res.json({
            success: true,
            tripId: tripSnap.id,
            status: trip.status || "unknown",
            locations,
            count: locations.length
        });
    } catch (error) {
        console.error("Bus trip history error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load bus journey history."
        });
    }
});



// BUS ADMIN: LIST APPROVED STUDENTS WITH CREATED ACCOUNTS.
router.get("/students/approved", verifyBusAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("pendingRegistrations")
            .where("status", "==", "approved")
            .limit(500)
            .get();

        const students = snapshot.docs
            .map(document => {
                const data = document.data();

                if (!data.studentUid) return null;

                const assignment = data.busAssignment || {};

                return {
                    applicationId: document.id,
                    name: data.studentName || "",
                    registrationNumber: data.registrationNumber || "",
                    assignedBusId: assignment.busId || "",
                    assignedRouteId: assignment.routeId || ""
                };
            })
            .filter(Boolean)
            .sort((a, b) =>
                a.name.localeCompare(b.name)
            );

        return res.json({
            success: true,
            students
        });
    } catch (error) {
        console.error("Bus Admin student list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load approved students."
        });
    }
});


// BUS ADMIN: ASSIGN AN APPROVED STUDENT TO A BUS AND ROUTE.
router.patch(
    "/students/:applicationId/assignment",
    verifyBusAdmin,
    async (req, res) => {
        try {
            const applicationId =
                String(req.params.applicationId || "").trim();

            const busId = String(req.body?.busId || "").trim();
            const routeId = String(req.body?.routeId || "").trim();

            if (!applicationId || !busId || !routeId) {
                return res.status(400).json({
                    success: false,
                    message: "Student, bus and route are required."
                });
            }

            const studentRef = db.collection("pendingRegistrations")
                .doc(applicationId);
            const busRef = db.collection("buses").doc(busId);
            const routeRef = db.collection("busRoutes").doc(routeId);

            await db.runTransaction(async transaction => {
                const studentSnap = await transaction.get(studentRef);
                const busSnap = await transaction.get(busRef);
                const routeSnap = await transaction.get(routeRef);

                if (
                    !studentSnap.exists ||
                    studentSnap.data().status !== "approved" ||
                    !studentSnap.data().studentUid
                ) {
                    throw new Error("STUDENT_NOT_AVAILABLE");
                }

                if (
                    !busSnap.exists ||
                    busSnap.data().createdBy !== req.busAdmin.uid ||
                    busSnap.data().accountStatus !== "active"
                ) {
                    throw new Error("BUS_NOT_AVAILABLE");
                }

                if (
                    !routeSnap.exists ||
                    routeSnap.data().createdBy !== req.busAdmin.uid ||
                    routeSnap.data().accountStatus !== "active"
                ) {
                    throw new Error("ROUTE_NOT_AVAILABLE");
                }

                if (busSnap.data().assignedRouteId !== routeId) {
                    throw new Error("BUS_ROUTE_MISMATCH");
                }

                transaction.update(studentRef, {
                    busAssignment: {
                        busId,
                        routeId,
                        assignedAt: FieldValue.serverTimestamp(),
                        assignedBy: req.busAdmin.uid
                    },
                    updatedAt: FieldValue.serverTimestamp()
                });
            });

            return res.json({
                success: true,
                message: "Student assigned to the bus and route successfully."
            });
        } catch (error) {
            const messages = {
                STUDENT_NOT_AVAILABLE: [
                    404,
                    "Approved student account not found."
                ],
                BUS_NOT_AVAILABLE: [
                    404,
                    "Bus not found or not active under your Bus Admin account."
                ],
                ROUTE_NOT_AVAILABLE: [
                    404,
                    "Route not found or not active under your Bus Admin account."
                ],
                BUS_ROUTE_MISMATCH: [
                    409,
                    "The selected bus is not assigned to the selected route. Assign the driver and route first."
                ]
            };

            if (messages[error.message]) {
                const [status, message] = messages[error.message];

                return res.status(status).json({
                    success: false,
                    message
                });
            }

            console.error("Student bus assignment error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to assign the student to the bus."
            });
        }
    }
);

// STUDENT: VIEW ONLY THE BUS ASSIGNED TO THE LOGGED-IN STUDENT.
router.get("/student/me", async (req, res) => {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ")
            ? header.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Student authentication required."
            });
        }

        const decoded = await auth.verifyIdToken(token);

        if (decoded.role !== "Student" || decoded.admin === true || !decoded.applicationId) {
            return res.status(403).json({
                success: false,
                message: "Student access required."
            });
        }

        const applicationRef = db.collection("pendingRegistrations")
            .doc(decoded.applicationId);

        const applicationSnap = await applicationRef.get();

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

        const student = applicationSnap.data();
        const studentAssignment = student.busAssignment || {};

        const busId = studentAssignment.busId || "";
        const routeId = studentAssignment.routeId || "";

        if (!busId || !routeId) {
            return res.json({
                success: true,
                assigned: false,
                message: "No bus has been assigned to your student account yet."
            });
        }

        const [busSnap, routeSnap] = await Promise.all([
            db.collection("buses").doc(busId).get(),
            db.collection("busRoutes").doc(routeId).get()
        ]);

        if (!busSnap.exists || !routeSnap.exists) {
            return res.status(404).json({
                success: false,
                message: "Your assigned bus or route could not be found."
            });
        }

        const bus = busSnap.data();
        const route = routeSnap.data();

        if (
            bus.accountStatus !== "active" ||
            route.accountStatus !== "active" ||
            bus.assignedRouteId !== routeId
        ) {
            return res.status(409).json({
                success: false,
                message: "Your bus assignment is currently unavailable."
            });
        }

        const driverUid = bus.assignedDriverId || "";
        let driver = null;
        let trip = null;

        if (driverUid) {
            const driverSnap = await db.collection("busDrivers")
                .doc(driverUid).get();

            if (driverSnap.exists) {
                const driverData = driverSnap.data();

                driver = {
                    name: driverData.name || "",
                    phone: driverData.phone || "",
                    accountStatus: driverData.accountStatus || ""
                };

                if (driverData.activeTripId) {
                    const tripSnap = await db.collection("busTrips")
                        .doc(driverData.activeTripId).get();

                    if (
                        tripSnap.exists &&
                        tripSnap.data().driverUid === driverUid &&
                        tripSnap.data().busId === busId &&
                        tripSnap.data().routeId === routeId &&
                        tripSnap.data().status === "active"
                    ) {
                        const tripData = tripSnap.data();

                        trip = {
                            tripId: tripSnap.id,
                            status: tripData.status,
                            latestLocation: tripData.latestLocation || null,
                            startedAt: tripData.startedAt || null,
                            updatedAt: tripData.updatedAt || null
                        };
                    }
                }
            }
        }

        return res.json({
            success: true,
            assigned: true,
            student: {
                name: student.studentName || "",
                registrationNumber: student.registrationNumber || ""
            },
            bus: {
                busId,
                busName: bus.busName || "",
                registrationNumber: bus.registrationNumber || ""
            },
            route: {
                routeId,
                routeName: route.routeName || "",
                startPoint: route.startPoint || "",
                endPoint: route.endPoint || "",
                stops: route.stops || [],
                routePoints: route.routePoints || []
            },
            driver,
            trip
        });

    } catch (error) {
        console.error("Student Bus API error:", error);
        return res.status(401).json({
            success: false,
            message: "Unable to verify student or load bus information."
        });
    }
});

module.exports = router;
