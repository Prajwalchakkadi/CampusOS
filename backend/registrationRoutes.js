const express = require("express");
const { isDeepStrictEqual } = require("node:util");
const { auth } = require("./firebaseAdmin");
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
// REGISTRATION EMAIL HELPERS
// ==========================================

function normalizeEmail(value) {
    return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function validEmail(value) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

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

            const [registrationSnapshot, emailSnapshot] = await Promise.all([
                transaction.get(registrationQuery),
                transaction.get(emailQuery)
            ]);

            if (!registrationSnapshot.empty || !emailSnapshot.empty) {
                return "duplicate";
            }

            transaction.create(applicationRef, application);
            return "created";
        });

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

        const auditRef = db.collection("registrationAuditLogs").doc();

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

            const currentData = currentSnapshot.data();
            const previousValues = {};
            const updatedValues = {};

            const changedFields = Object.keys(updates).filter(field => {
                if (["updatedAt", "lastEditedBy"].includes(field)) {
                    return false;
                }

                const before = currentData[field] ?? null;
                const after = updates[field] ?? null;

                if (isDeepStrictEqual(before, after)) return false;

                previousValues[field] = before;
                updatedValues[field] = after;
                return true;
            });

            transaction.update(applicationRef, updates);

            if (changedFields.length > 0) {
                transaction.set(auditRef, {
                    actorUid: decoded.uid || null,
                    actorEmail: decoded.email || null,
                    action: "STUDENT_REGISTRATION_UPDATED",
                    recordType: "studentRegistration",
                    recordId: req.params.applicationId,
                    details: {
                        registrationNumber,
                        changedFields,
                        previousValues,
                        updatedValues
                    },
                    createdAt: FieldValue.serverTimestamp()
                });
            }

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


// ==========================================
// ADMINISTRATOR REGISTRATION AUDIT HISTORY
// ==========================================
router.get("/admin/applications/:applicationId/audit", async (req, res) => {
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

        const snapshot = await db.collection("registrationAuditLogs")
            .where("recordId", "==", req.params.applicationId)
            .orderBy("createdAt", "desc")
            .limit(50)
            .get();

        const audits = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        return res.json({ success: true, audits });
    } catch (error) {
        console.error("Registration audit history:", error.code || error.message);
        return res.status(500).json({
            success: false,
            message: "Unable to load registration audit history."
        });
    }
});

module.exports = router;
