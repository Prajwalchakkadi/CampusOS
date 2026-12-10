const express = require("express");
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
                return false;
            }

            transaction.create(applicationRef, application);
            return true;
        });

        if (!outcome) {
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

module.exports = router;
