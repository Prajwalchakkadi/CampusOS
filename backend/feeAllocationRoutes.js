const express = require("express");
const crypto = require("crypto");
const { FieldValue } = require("firebase-admin/firestore");
const { db, auth } = require("./firebaseAdmin");

const router = express.Router();

async function verifyAdmin(req, res, next) {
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
                message: "Main Administrator access required."
            });
        }

        req.financeAdmin = decoded;
        return next();
    } catch (error) {
        console.error("Fee allocation authentication:", error.code || error.message);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired administrator token."
        });
    }
}

function normalize(value) {
    return String(value || "").trim().toLowerCase();
}

// LIST APPROVED STUDENTS
router.get("/students", verifyAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("pendingRegistrations")
            .where("status", "==", "approved")
            .limit(500)
            .get();

        const students = snapshot.docs
            .map(doc => {
                const data = doc.data();

                return {
                    applicationId: doc.id,
                    studentUid: data.studentUid || "",
                    name: data.studentName || "",
                    registrationNumber: data.registrationNumber || "",
                    courseName: data.courseName || "",
                    semester: data.semester || "",
                    admissionYear: data.admissionYear || "",
                    className: data.className || "",
                    section: data.section || ""
                };
            })
            .filter(student => student.studentUid)
            .sort((a, b) => a.name.localeCompare(b.name));

        return res.json({
            success: true,
            students
        });
    } catch (error) {
        console.error("Load allocation students:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load approved students."
        });
    }
});

// CREATE STUDENT FEE ALLOCATION
router.post("/allocations", verifyAdmin, async (req, res) => {
    try {
        const applicationId = String(req.body.applicationId || "").trim();
        const feeStructureId = String(req.body.feeStructureId || "").trim();

        if (
            !applicationId ||
            !feeStructureId ||
            applicationId.length > 200 ||
            feeStructureId.length > 200 ||
            applicationId.includes("/") ||
            feeStructureId.includes("/")
        ) {
            return res.status(400).json({
                success: false,
                message: "Valid student and fee structure are required."
            });
        }

        const studentRef = db.collection("pendingRegistrations").doc(applicationId);
        const structureRef = db.collection("feeStructures").doc(feeStructureId);

        const allocationId = crypto
            .createHash("sha256")
            .update(`${applicationId}:${feeStructureId}`)
            .digest("hex");

        const allocationRef = db.collection("studentFeeAllocations").doc(allocationId);
        const auditRef = db.collection("financeAuditLogs").doc();

        const result = await db.runTransaction(async transaction => {
            const existing = await transaction.get(allocationRef);

            if (existing.exists) {
                return { duplicate: true };
            }

            const studentSnapshot = await transaction.get(studentRef);
            const structureSnapshot = await transaction.get(structureRef);

            if (!studentSnapshot.exists) {
                return { error: "Student application not found.", status: 404 };
            }

            if (!structureSnapshot.exists) {
                return { error: "Fee structure not found.", status: 404 };
            }

            const student = studentSnapshot.data();
            const structure = structureSnapshot.data();

            if (student.status !== "approved" || !student.studentUid) {
                return {
                    error: "Only approved students with an active account can receive fee allocations.",
                    status: 400
                };
            }

            if (structure.active !== true) {
                return {
                    error: "This fee structure is inactive.",
                    status: 400
                };
            }

            if (
                normalize(student.courseName) !== normalize(structure.courseName) ||
                normalize(student.semester) !== normalize(structure.semester)
            ) {
                return {
                    error: "Student course and semester do not match this fee structure.",
                    status: 400
                };
            }

            if (
                !Number.isSafeInteger(structure.totalAmountPaise) ||
                structure.totalAmountPaise <= 0 ||
                !Array.isArray(structure.feeItems)
            ) {
                return {
                    error: "The selected fee structure contains invalid fee details.",
                    status: 400
                };
            }

            const allocation = {
                applicationId,
                studentUid: student.studentUid,
                studentName: student.studentName || "",
                registrationNumber: student.registrationNumber || "",
                courseName: student.courseName || "",
                semester: student.semester || "",
                admissionYear: student.admissionYear || "",
                feeStructureId,
                feeStructureTitle: structure.title || "",
                academicYear: structure.academicYear || "",
                feeItems: structure.feeItems,
                totalAmountPaise: structure.totalAmountPaise,
                status: "allocated",
                allocatedBy: req.financeAdmin.uid,
                createdAt: FieldValue.serverTimestamp()
            };

            transaction.create(allocationRef, allocation);

            transaction.create(auditRef, {
                actorUid: req.financeAdmin.uid,
                action: "STUDENT_FEE_ALLOCATED",
                recordType: "studentFeeAllocation",
                recordId: allocationId,
                details: {
                    applicationId,
                    feeStructureId,
                    totalAmountPaise: structure.totalAmountPaise
                },
                createdAt: FieldValue.serverTimestamp()
            });

            return { created: true, allocationId };
        });

        if (result.duplicate) {
            return res.status(409).json({
                success: false,
                message: "This fee structure is already allocated to this student."
            });
        }

        if (result.error) {
            return res.status(result.status).json({
                success: false,
                message: result.error
            });
        }

        return res.status(201).json({
            success: true,
            message: "Student fee allocated successfully.",
            allocationId: result.allocationId
        });
    } catch (error) {
        console.error("Create student fee allocation:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to allocate fees."
        });
    }
});

// LIST STUDENT FEE ALLOCATIONS
router.get("/allocations", verifyAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("studentFeeAllocations")
            .orderBy("createdAt", "desc")
            .limit(500)
            .get();

        const allocations = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        return res.json({
            success: true,
            allocations
        });
    } catch (error) {
        console.error("Load student fee allocations:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load fee allocations."
        });
    }
});

module.exports = router;
