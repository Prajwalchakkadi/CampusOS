const express = require("express");
const { FieldValue } = require("firebase-admin/firestore");
const { db, auth } = require("./firebaseAdmin");

const router = express.Router();

function getToken(req) {
    const header = req.headers.authorization || "";
    return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

async function verifyAdmin(req, res, next) {
    try {
        const token = getToken(req);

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
        next();
    } catch (error) {
        console.error("Fee structure authentication:", error.code || error.message);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired administrator token."
        });
    }
}

// CREATE FEE STRUCTURE
router.post("/structures", verifyAdmin, async (req, res) => {
    try {
        const {
            title,
            academicYear,
            semester,
            courseName,
            feeItems
        } = req.body;

        const validText = (value, max = 120) =>
            typeof value === "string" &&
            value.trim().length > 0 &&
            value.trim().length <= max;

        if (
            !validText(title) ||
            !validText(academicYear, 30) ||
            !validText(semester, 30) ||
            !validText(courseName, 100)
        ) {
            return res.status(400).json({
                success: false,
                message: "Enter valid fee structure details."
            });
        }

        if (!Array.isArray(feeItems) || feeItems.length < 1 || feeItems.length > 30) {
            return res.status(400).json({
                success: false,
                message: "Add between 1 and 30 fee items."
            });
        }

        let totalAmountPaise = 0;
        const cleanItems = [];

        for (const item of feeItems) {
            if (
                !item ||
                typeof item !== "object" ||
                Array.isArray(item) ||
                !validText(item.name, 80) ||
                !Number.isSafeInteger(item.amountPaise) ||
                item.amountPaise <= 0 ||
                item.amountPaise > 100000000000
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Each fee item needs a valid name and amount in paise."
                });
            }

            totalAmountPaise += item.amountPaise;

            if (!Number.isSafeInteger(totalAmountPaise)) {
                return res.status(400).json({
                    success: false,
                    message: "Total fee amount is too large."
                });
            }

            cleanItems.push({
                name: item.name.trim(),
                amountPaise: item.amountPaise
            });
        }

        const feeRef = db.collection("feeStructures").doc();
        const auditRef = db.collection("financeAuditLogs").doc();
        const batch = db.batch();

        batch.set(feeRef, {
            title: title.trim(),
            academicYear: academicYear.trim(),
            semester: semester.trim(),
            courseName: courseName.trim(),
            feeItems: cleanItems,
            totalAmountPaise,
            active: true,
            createdBy: req.financeAdmin.uid,
            createdAt: FieldValue.serverTimestamp()
        });

        batch.set(auditRef, {
            actorUid: req.financeAdmin.uid,
            action: "FEE_STRUCTURE_CREATED",
            recordType: "feeStructure",
            recordId: feeRef.id,
            details: { totalAmountPaise },
            createdAt: FieldValue.serverTimestamp()
        });

        await batch.commit();

        return res.status(201).json({
            success: true,
            message: "Fee structure created successfully.",
            feeStructureId: feeRef.id,
            totalAmountPaise
        });
    } catch (error) {
        console.error("Create fee structure:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to create fee structure."
        });
    }
});

// LIST FEE STRUCTURES
router.get("/structures", verifyAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("feeStructures")
            .orderBy("createdAt", "desc")
            .limit(200)
            .get();

        const structures = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        return res.json({
            success: true,
            structures
        });
    } catch (error) {
        console.error("Load fee structures:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load fee structures."
        });
    }
});

module.exports = router;
