const express = require("express");
const crypto = require("crypto");
const { auth } = require("./firebaseAdmin");
const { sendRegistrationOtpEmail } = require("./emailService");
const { FieldValue } = require("firebase-admin/firestore");
const { db } = require("./firebaseAdmin");

const router = express.Router();

const COURSES = [
    "Computer Science and Engineering (CSE)",
    "Computer Science and Engineering - Artificial Intelligence and Machine Learning (CSE-AIML)",
    "Artificial Intelligence and Data Science (AI&DS)",
    "Information Science and Engineering (ISE)",
    "Electronics and Communication Engineering (ECE)",
    "Electrical and Electronics Engineering (EEE)",
    "Mechanical Engineering",
    "Civil Engineering",
    "Computer Science and Engineering - IoT and Cyber Security with Blockchain Technology",
    "MBA"
];

function cleanText(value, max = 120) {
    return typeof value === "string" &&
        value.trim().length > 0 &&
        value.trim().length <= max;
}

function validDate(value) {
    if (typeof value !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;

    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value;
}


// ==========================================
// REGISTRATION EMAIL OTP VERIFICATION
// ==========================================

const OTP_COLLECTION = "registrationEmailVerifications";
const OTP_TTL_MS = 5 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const VERIFICATION_TTL_MS = 10 * 60 * 1000;

function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function hashValue(value) {
    return crypto.createHash("sha256").update(value).digest("hex");
}

function safeHashEqual(a, b) {
    if (typeof a !== "string" || typeof b !== "string") return false;
    const left = Buffer.from(a, "hex");
    const right = Buffer.from(b, "hex");
    return left.length === right.length &&
        left.length > 0 &&
        crypto.timingSafeEqual(left, right);
}

function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// Send a six-digit verification code.
router.post("/email/send-code", async (req, res) => {
    try {
        const email = normalizeEmail(req.body?.email);

        if (!validEmail(email)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid email address."
            });
        }

        const challengeRef = db.collection(OTP_COLLECTION).doc(hashValue(email));
        const now = Date.now();
        const otp = String(crypto.randomInt(100000, 1000000));
        const otpHash = hashValue(otp);

        const allowed = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(challengeRef);
            const previous = snapshot.exists ? snapshot.data() : {};

            if (previous.lastSentAtMs &&
                now - previous.lastSentAtMs < RESEND_COOLDOWN_MS) {
                return false;
            }

            transaction.set(challengeRef, {
                email,
                otpHash,
                createdAt: FieldValue.serverTimestamp(),
                expiresAtMs: now + OTP_TTL_MS,
                lastSentAtMs: now,
                attempts: 0,
                verifiedTokenHash: null,
                verifiedTokenExpiresAtMs: null,
                updatedAt: FieldValue.serverTimestamp()
            });

            return true;
        });

        if (!allowed) {
            return res.status(429).json({
                success: false,
                message: "Please wait 60 seconds before requesting another code."
            });
        }

        try {
            await sendRegistrationOtpEmail(email, otp);
        } catch (emailError) {
            await challengeRef.delete();
            console.error("Registration OTP email:", emailError.message);
            return res.status(503).json({
                success: false,
                message: "Unable to send the verification email. Please try again later."
            });
        }

        return res.json({
            success: true,
            message: "Verification code sent. Check your email."
        });

    } catch (error) {
        console.error("Registration OTP request:", error.code || error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to request an email verification code."
        });
    }
});

// Verify the code and issue a short-lived registration token.
router.post("/email/verify-code", async (req, res) => {
    try {
        const email = normalizeEmail(req.body?.email);
        const otp = typeof req.body?.otp === "string"
            ? req.body.otp.trim()
            : "";

        if (!validEmail(email) || !/^\d{6}$/.test(otp)) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid email address and six-digit code."
            });
        }

        const challengeRef = db.collection(OTP_COLLECTION).doc(hashValue(email));
        const verificationToken = crypto.randomBytes(32).toString("hex");
        const verificationHash = hashValue(verificationToken);
        const now = Date.now();

        const result = await db.runTransaction(async transaction => {
            const applicationsQuery = db.collection("pendingRegistrations")
                .where("email", "==", email)
                .limit(1);

            const [snapshot, applications] = await Promise.all([
                transaction.get(challengeRef),
                transaction.get(applicationsQuery)
            ]);

            if (!snapshot.exists) return { error: "missing" };

            const challenge = snapshot.data();

            if (challenge.expiresAtMs <= now) {
                transaction.delete(challengeRef);
                return { error: "expired" };
            }

            if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
                return { error: "locked" };
            }

            if (!safeHashEqual(challenge.otpHash, hashValue(otp))) {
                transaction.update(challengeRef, {
                    attempts: (challenge.attempts || 0) + 1,
                    updatedAt: FieldValue.serverTimestamp()
                });
                return { error: "incorrect" };
            }

            let application = null;
            let applicationId = null;
            let applicationStatus = "new";

            if (!applications.empty) {
                const doc = applications.docs[0];
                const data = doc.data();

                applicationId = doc.id;
                applicationStatus = data.status || "pending";

                if (applicationStatus === "pending") {
                    application = { ...data, id: doc.id };
                    delete application.credentialStatus;
                    delete application.studentUid;
                }
            }

            transaction.update(challengeRef, {
                otpHash: null,
                verifiedTokenHash: verificationHash,
                verifiedTokenExpiresAtMs: now + VERIFICATION_TTL_MS,
                verifiedApplicationId: applicationId,
                verifiedApplicationStatus: applicationStatus,
                verifiedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return {
                success: true,
                applicationId,
                applicationStatus,
                application
            };
        });

        if (!result.success) {
            const messages = {
                missing: "Request a new verification code first.",
                expired: "Your code has expired. Request a new one.",
                locked: "Too many attempts. Request a new code.",
                incorrect: "Incorrect verification code."
            };

            return res.status(result.error === "incorrect" ? 400 : 410).json({
                success: false,
                message: messages[result.error] || "Verification failed."
            });
        }

        return res.json({
            success: true,
            verificationToken,
            applicationId: result.applicationId,
            applicationStatus: result.applicationStatus,
            application: result.application,
            message: result.applicationStatus === "pending"
                ? "Email verified. Your pending application is ready to edit."
                : result.applicationId
                    ? "Email verified. This application is no longer editable by a student."
                    : "Email verified. You can complete a new application."
        });

    } catch (error) {
        console.error("Registration OTP verification:", error.code || error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to verify the email code."
        });
    }
});

router.post("/applications", async (req, res) => {
    try {
        const body = req.body || {};

        const fields = [
            "studentName", "fatherName", "motherName",
            "collegeName", "courseName", "semester",
            "className", "section", "registrationNumber",
            "email", "phone", "fatherPhone", "motherPhone",
            "parentEmail", "village", "accommodation"
        ];

        for (const field of fields) {
            if (!cleanText(body[field], field === "collegeName" ? 150 : 120)) {
                return res.status(400).json({
                    success: false,
                    message: `Please enter valid ${field} information.`
                });
            }
        }

        const optionalFields = [
            ["caste", 80],
            ["fatherOccupation", 100],
            ["motherOccupation", 100]
        ];

        for (const [field, max] of optionalFields) {
            if (body[field] !== undefined &&
                (typeof body[field] !== "string" ||
                 body[field].trim().length > max)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid ${field} information.`
                });
            }
        }

        const email = body.email.trim().toLowerCase();
        const parentEmail = body.parentEmail.trim().toLowerCase();
        const verificationToken = typeof body.verificationToken === "string"
            ? body.verificationToken.trim()
            : "";

        if (!/^[a-f0-9]{64}$/.test(verificationToken)) {
            return res.status(401).json({
                success: false,
                message: "Verify your email before submitting the application."
            });
        }

        const verificationRef = db.collection(OTP_COLLECTION).doc(hashValue(email));
        const phonePattern = /^[0-9]{10}$/;

        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
            !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(parentEmail)) {
            return res.status(400).json({
                success: false,
                message: "Enter valid student and parent email addresses."
            });
        }

        if (![body.phone, body.fatherPhone, body.motherPhone]
            .every(value => phonePattern.test(value))) {
            return res.status(400).json({
                success: false,
                message: "Enter valid 10-digit phone numbers."
            });
        }

        if (!["Male", "Female", "Other", "Prefer not to say"]
            .includes(body.gender)) {
            return res.status(400).json({
                success: false,
                message: "Select a valid gender."
            });
        }

        if (!["A", "B", "C", "D", "E", "F", "G"].includes(body.section)) {
            return res.status(400).json({
                success: false,
                message: "Select a valid section."
            });
        }

        if (!["PG", "Hostel", "Localite"].includes(body.accommodation)) {
            return res.status(400).json({
                success: false,
                message: "Select a valid accommodation type."
            });
        }

        if (body.collegeName !==
            "Donbosco Institution of Technology Kumbalagodu Bengaluru") {
            return res.status(400).json({
                success: false,
                message: "Invalid college information."
            });
        }

        if (!COURSES.includes(body.courseName)) {
            return res.status(400).json({
                success: false,
                message: "Select a valid course."
            });
        }

        const semesterNumber = Number(body.semester);
        const maxSemesters = body.courseName === "MBA" ? 4 : 8;
        const yearNumber = Math.ceil(semesterNumber / 2);
        const yearNames = ["", "1st Year", "2nd Year", "3rd Year", "4th Year"];

        if (!Number.isInteger(semesterNumber) ||
            semesterNumber < 1 ||
            semesterNumber > maxSemesters ||
            body.className !== yearNames[yearNumber]) {
            return res.status(400).json({
                success: false,
                message: "The semester and class year do not match."
            });
        }

        const today = new Date().toISOString().slice(0, 10);

        const minimumBirthDate = new Date(`${today}T00:00:00.000Z`);
        minimumBirthDate.setUTCFullYear(
            minimumBirthDate.getUTCFullYear() - 17
        );

        const minimumAgeDate = minimumBirthDate.toISOString().slice(0, 10);

        if (!validDate(body.dob) ||
            !validDate(body.dateOfJoining) ||
            body.dob > minimumAgeDate ||
            body.dateOfJoining > today ||
            body.dateOfJoining < body.dob) {
            return res.status(400).json({
                success: false,
                message: "Enter valid dates of birth and college joining."
            });
        }

        const registrationNumber = body.registrationNumber.trim();

        const application = {
            studentName: body.studentName.trim(),
            fatherName: body.fatherName.trim(),
            motherName: body.motherName.trim(),
            dob: body.dob,
            gender: body.gender,
            caste: (body.caste || "").trim(),
            collegeName: body.collegeName,
            courseName: body.courseName,
            semester: String(semesterNumber),
            className: body.className,
            section: body.section,
            dateOfJoining: body.dateOfJoining,
            registrationNumber,
            email,
            phone: body.phone,
            fatherPhone: body.fatherPhone,
            motherPhone: body.motherPhone,
            fatherOccupation: (body.fatherOccupation || "").trim(),
            motherOccupation: (body.motherOccupation || "").trim(),
            parentEmail,
            village: body.village.trim(),
            accommodation: body.accommodation,
            status: "pending",
            credentialStatus: "not_issued",
            createdAt: FieldValue.serverTimestamp()
        };

        const applicationRef = db.collection("pendingRegistrations").doc();

        const outcome = await db.runTransaction(async transaction => {
            const registrationQuery = db.collection("pendingRegistrations")
                .where("registrationNumber", "==", registrationNumber)
                .limit(1);

            const emailQuery = db.collection("pendingRegistrations")
                .where("email", "==", email)
                .limit(1);

            const [registrationSnapshot, emailSnapshot, verificationSnapshot] = await Promise.all([
                transaction.get(registrationQuery),
                transaction.get(emailQuery),
                transaction.get(verificationRef)
            ]);

            if (!verificationSnapshot.exists) return "verification";

            const verification = verificationSnapshot.data();

            if (!verification.verifiedTokenHash ||
                !safeHashEqual(verification.verifiedTokenHash, hashValue(verificationToken)) ||
                !verification.verifiedTokenExpiresAtMs ||
                verification.verifiedTokenExpiresAtMs <= Date.now() ||
                verification.email !== email ||
                verification.verifiedApplicationId !== null ||
                verification.usedAt) {
                return "verification";
            }

            if (!registrationSnapshot.empty || !emailSnapshot.empty) {
                return "duplicate";
            }

            transaction.create(applicationRef, application);
            transaction.update(verificationRef, {
                verifiedTokenHash: null,
                verifiedTokenExpiresAtMs: null,
                usedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return "created";
        });

        if (outcome === "verification") {
            return res.status(401).json({
                success: false,
                message: "Your email verification has expired or was already used. Verify your email again."
            });
        }

        if (outcome === "duplicate") {
            return res.status(409).json({
                success: false,
                message: "An application with these details may already exist. Please contact the college office."
            });
        }

        return res.status(201).json({
            success: true,
            applicationId: applicationRef.id,
            message: "Application submitted successfully. Wait for college administrator approval."
        });

    } catch (error) {
        console.error("Student registration submission:", error.code || error.message);

        return res.status(500).json({
            success: false,
            message: "Unable to submit your application. Please try again later."
        });
    }
});


// Student may edit only their own pending application after email verification.
router.put("/applications/:applicationId", async (req, res) => {
    try {
        const body = req.body || {};
        const applicationRef = db.collection("pendingRegistrations")
            .doc(req.params.applicationId);

        const existingSnapshot = await applicationRef.get();

        if (!existingSnapshot.exists) {
            return res.status(404).json({
                success: false,
                message: "Application not found."
            });
        }

        const existing = existingSnapshot.data();
        const email = normalizeEmail(existing.email);
        const token = typeof body.verificationToken === "string"
            ? body.verificationToken.trim()
            : "";

        if (existing.status !== "pending") {
            return res.status(403).json({
                success: false,
                message: "Only pending applications can be edited by students."
            });
        }

        if (normalizeEmail(body.email) !== email ||
            !/^[a-f0-9]{64}$/.test(token)) {
            return res.status(401).json({
                success: false,
                message: "Verify the original application email before editing."
            });
        }

        const required = [
            "studentName", "fatherName", "motherName", "collegeName",
            "courseName", "semester", "className", "section",
            "registrationNumber", "phone", "fatherPhone", "motherPhone",
            "parentEmail", "village", "accommodation"
        ];

        for (const field of required) {
            if (!cleanText(body[field], field === "collegeName" ? 150 : 120)) {
                return res.status(400).json({
                    success: false,
                    message: `Please enter valid ${field} information.`
                });
            }
        }

        for (const [field, max] of [
            ["caste", 80], ["fatherOccupation", 100], ["motherOccupation", 100]
        ]) {
            if (body[field] !== undefined &&
                (typeof body[field] !== "string" || body[field].trim().length > max)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid ${field} information.`
                });
            }
        }

        const parentEmail = normalizeEmail(body.parentEmail);
        const phonePattern = /^[0-9]{10}$/;

        if (!validEmail(email) || !validEmail(parentEmail) ||
            ![body.phone, body.fatherPhone, body.motherPhone]
                .every(value => typeof value === "string" && phonePattern.test(value))) {
            return res.status(400).json({
                success: false,
                message: "Enter valid email addresses and 10-digit phone numbers."
            });
        }

        if (!["Male", "Female", "Other", "Prefer not to say"].includes(body.gender) ||
            !["A", "B", "C", "D", "E", "F", "G"].includes(body.section) ||
            !["PG", "Hostel", "Localite"].includes(body.accommodation) ||
            body.collegeName !== "Donbosco Institution of Technology Kumbalagodu Bengaluru" ||
            !COURSES.includes(body.courseName)) {
            return res.status(400).json({
                success: false,
                message: "One or more registration selections are invalid."
            });
        }

        const semesterNumber = Number(body.semester);
        const maxSemesters = body.courseName === "MBA" ? 4 : 8;
        const yearNames = ["", "1st Year", "2nd Year", "3rd Year", "4th Year"];

        if (!Number.isInteger(semesterNumber) || semesterNumber < 1 ||
            semesterNumber > maxSemesters ||
            body.className !== yearNames[Math.ceil(semesterNumber / 2)]) {
            return res.status(400).json({
                success: false,
                message: "The semester and class year do not match."
            });
        }

        const today = new Date().toISOString().slice(0, 10);
        const minimumBirthDate = new Date(`${today}T00:00:00.000Z`);
        minimumBirthDate.setUTCFullYear(minimumBirthDate.getUTCFullYear() - 17);
        const minimumAgeDate = minimumBirthDate.toISOString().slice(0, 10);

        if (!validDate(body.dob) || !validDate(body.dateOfJoining) ||
            body.dob > minimumAgeDate || body.dateOfJoining > today ||
            body.dateOfJoining < body.dob) {
            return res.status(400).json({
                success: false,
                message: "Enter valid dates of birth and college joining."
            });
        }

        const registrationNumber = body.registrationNumber.trim();
        const verificationRef = db.collection(OTP_COLLECTION).doc(hashValue(email));

        const updates = {
            studentName: body.studentName.trim(),
            fatherName: body.fatherName.trim(),
            motherName: body.motherName.trim(),
            dob: body.dob,
            gender: body.gender,
            caste: (body.caste || "").trim(),
            collegeName: body.collegeName,
            courseName: body.courseName,
            semester: String(semesterNumber),
            className: body.className,
            section: body.section,
            dateOfJoining: body.dateOfJoining,
            registrationNumber,
            phone: body.phone,
            fatherPhone: body.fatherPhone,
            motherPhone: body.motherPhone,
            fatherOccupation: (body.fatherOccupation || "").trim(),
            motherOccupation: (body.motherOccupation || "").trim(),
            parentEmail,
            village: body.village.trim(),
            accommodation: body.accommodation,
            updatedAt: FieldValue.serverTimestamp()
        };

        const outcome = await db.runTransaction(async transaction => {
            const [applicationSnapshot, verificationSnapshot, registrationSnapshot] =
                await Promise.all([
                    transaction.get(applicationRef),
                    transaction.get(verificationRef),
                    transaction.get(
                        db.collection("pendingRegistrations")
                            .where("registrationNumber", "==", registrationNumber)
                            .limit(5)
                    )
                ]);

            if (!applicationSnapshot.exists ||
                applicationSnapshot.data().status !== "pending") return "locked";

            const current = applicationSnapshot.data();
            const verification = verificationSnapshot.exists
                ? verificationSnapshot.data()
                : {};

            if (normalizeEmail(current.email) !== email ||
                !verification.verifiedTokenHash ||
                !safeHashEqual(
                    verification.verifiedTokenHash,
                    hashValue(token)
                ) ||
                verification.verifiedTokenExpiresAtMs <= Date.now() ||
                verification.verifiedApplicationId !== req.params.applicationId ||
                verification.email !== email ||
                verification.usedAt) return "verification";

            if (registrationSnapshot.docs.some(doc =>
                doc.id !== req.params.applicationId)) return "duplicate";

            transaction.update(applicationRef, updates);
            transaction.update(verificationRef, {
                verifiedTokenHash: null,
                verifiedTokenExpiresAtMs: null,
                usedAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return "updated";
        });

        if (outcome !== "updated") {
            const status = outcome === "locked" ? 403 :
                outcome === "duplicate" ? 409 : 401;
            const message = outcome === "locked"
                ? "This application is no longer editable by students."
                : outcome === "duplicate"
                    ? "That registration number is already in use."
                    : "Verification expired or was already used. Verify your email again.";

            return res.status(status).json({ success: false, message });
        }

        return res.json({
            success: true,
            message: "Your pending application has been updated."
        });

    } catch (error) {
        console.error("Student application edit:", error.code || error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to update the application. Please try again later."
        });
    }
});



// Securely retrieve an application for the administrator editor.
router.get("/admin/applications/:applicationId", async (req, res) => {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ")
            ? header.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Administrator authentication required."
            });
        }

        let decoded;
        try {
            decoded = await auth.verifyIdToken(token);
        } catch {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired administrator session."
            });
        }

        if (decoded.admin !== true) {
            return res.status(403).json({
                success: false,
                message: "Administrator access required."
            });
        }

        const snapshot = await db.collection("pendingRegistrations")
            .doc(req.params.applicationId).get();

        if (!snapshot.exists) {
            return res.status(404).json({
                success: false,
                message: "Application not found."
            });
        }

        const data = snapshot.data();
        const allowedFields = [
            "studentName", "fatherName", "motherName", "dob",
            "gender", "caste", "collegeName", "courseName",
            "semester", "className", "section", "registrationNumber",
            "dateOfJoining", "email", "phone", "fatherPhone",
            "motherPhone", "fatherOccupation", "motherOccupation",
            "parentEmail", "village", "accommodation", "status"
        ];

        const application = {};
        for (const field of allowedFields) {
            if (data[field] !== undefined) application[field] = data[field];
        }

        return res.json({ success: true, application });
    } catch (error) {
        console.error("Administrator application retrieval:", error.code || error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to load this application."
        });
    }
});

// Administrator can edit registration details at any application stage.
router.put("/admin/applications/:applicationId", async (req, res) => {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ")
            ? header.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Administrator authentication required."
            });
        }

        let decoded;
        try {
            decoded = await auth.verifyIdToken(token);
        } catch {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired administrator session."
            });
        }

        if (decoded.admin !== true) {
            return res.status(403).json({
                success: false,
                message: "Administrator access required."
            });
        }

        const body = req.body || {};
        const applicationRef = db.collection("pendingRegistrations")
            .doc(req.params.applicationId);
        const existingSnapshot = await applicationRef.get();

        if (!existingSnapshot.exists) {
            return res.status(404).json({
                success: false,
                message: "Application not found."
            });
        }

        const required = [
            "studentName", "fatherName", "motherName", "collegeName",
            "courseName", "semester", "className", "section",
            "registrationNumber", "email", "phone", "fatherPhone",
            "motherPhone", "parentEmail", "village", "accommodation"
        ];

        for (const field of required) {
            if (!cleanText(body[field], field === "collegeName" ? 150 : 120)) {
                return res.status(400).json({
                    success: false,
                    message: `Please enter valid ${field} information.`
                });
            }
        }

        for (const [field, max] of [
            ["caste", 80], ["fatherOccupation", 100], ["motherOccupation", 100]
        ]) {
            if (body[field] !== undefined &&
                (typeof body[field] !== "string" || body[field].trim().length > max)) {
                return res.status(400).json({
                    success: false,
                    message: `Invalid ${field} information.`
                });
            }
        }

        const email = normalizeEmail(body.email);
        const parentEmail = normalizeEmail(body.parentEmail);
        const phonePattern = /^[0-9]{10}$/;

        if (!validEmail(email) || !validEmail(parentEmail) ||
            ![body.phone, body.fatherPhone, body.motherPhone]
                .every(value => typeof value === "string" && phonePattern.test(value))) {
            return res.status(400).json({
                success: false,
                message: "Enter valid email addresses and 10-digit phone numbers."
            });
        }

        if (!["Male", "Female", "Other", "Prefer not to say"].includes(body.gender) ||
            !["A", "B", "C", "D", "E", "F", "G"].includes(body.section) ||
            !["PG", "Hostel", "Localite"].includes(body.accommodation) ||
            body.collegeName !== "Donbosco Institution of Technology Kumbalagodu Bengaluru" ||
            !COURSES.includes(body.courseName)) {
            return res.status(400).json({
                success: false,
                message: "One or more registration selections are invalid."
            });
        }

        const semesterNumber = Number(body.semester);
        const maxSemesters = body.courseName === "MBA" ? 4 : 8;
        const yearNames = ["", "1st Year", "2nd Year", "3rd Year", "4th Year"];

        if (!Number.isInteger(semesterNumber) || semesterNumber < 1 ||
            semesterNumber > maxSemesters ||
            body.className !== yearNames[Math.ceil(semesterNumber / 2)]) {
            return res.status(400).json({
                success: false,
                message: "The semester and class year do not match."
            });
        }

        const today = new Date().toISOString().slice(0, 10);
        const minimumBirthDate = new Date(`${today}T00:00:00.000Z`);
        minimumBirthDate.setUTCFullYear(minimumBirthDate.getUTCFullYear() - 17);
        const minimumAgeDate = minimumBirthDate.toISOString().slice(0, 10);

        if (!validDate(body.dob) || !validDate(body.dateOfJoining) ||
            body.dob > minimumAgeDate || body.dateOfJoining > today ||
            body.dateOfJoining < body.dob) {
            return res.status(400).json({
                success: false,
                message: "Enter valid dates of birth and college joining."
            });
        }

        const registrationNumber = body.registrationNumber.trim();
        const updates = {
            studentName: body.studentName.trim(),
            fatherName: body.fatherName.trim(),
            motherName: body.motherName.trim(),
            dob: body.dob,
            gender: body.gender,
            caste: (body.caste || "").trim(),
            collegeName: body.collegeName,
            courseName: body.courseName,
            semester: String(semesterNumber),
            className: body.className,
            section: body.section,
            dateOfJoining: body.dateOfJoining,
            registrationNumber,
            email,
            phone: body.phone,
            fatherPhone: body.fatherPhone,
            motherPhone: body.motherPhone,
            fatherOccupation: (body.fatherOccupation || "").trim(),
            motherOccupation: (body.motherOccupation || "").trim(),
            parentEmail,
            village: body.village.trim(),
            accommodation: body.accommodation,
            updatedAt: FieldValue.serverTimestamp(),
            lastEditedBy: decoded.uid || decoded.email || "administrator"
        };

        const outcome = await db.runTransaction(async transaction => {
            const [currentSnapshot, registrationSnapshot, emailSnapshot] =
                await Promise.all([
                    transaction.get(applicationRef),
                    transaction.get(
                        db.collection("pendingRegistrations")
                            .where("registrationNumber", "==", registrationNumber)
                            .limit(5)
                    ),
                    transaction.get(
                        db.collection("pendingRegistrations")
                            .where("email", "==", email)
                            .limit(5)
                    )
                ]);

            if (!currentSnapshot.exists) return "missing";

            if (registrationSnapshot.docs.some(doc =>
                doc.id !== req.params.applicationId) ||
                emailSnapshot.docs.some(doc =>
                    doc.id !== req.params.applicationId)) {
                return "duplicate";
            }

            transaction.update(applicationRef, updates);
            return "updated";
        });

        if (outcome === "missing") {
            return res.status(404).json({
                success: false,
                message: "Application no longer exists."
            });
        }

        if (outcome === "duplicate") {
            return res.status(409).json({
                success: false,
                message: "The registration number or email already belongs to another application."
            });
        }

        return res.json({
            success: true,
            message: "Student registration updated successfully."
        });

    } catch (error) {
        console.error("Administrator registration edit:", error.code || error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to update registration. Please try again later."
        });
    }
});

module.exports = router;
