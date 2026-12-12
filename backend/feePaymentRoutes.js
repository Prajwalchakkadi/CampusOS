const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

const allocations = () => db.collection("studentFeeAllocations");
const payments = () => db.collection("feePayments");
const audits = () => db.collection("financeAuditLogs");

function normalize(value) {
    return String(value || "").trim().toLowerCase();
}

function verifyToken(req, res, next) {
    (async () => {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ")
            ? header.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Firebase access token required."
            });
        }

        try {
            const decoded = await auth.verifyIdToken(token);
            req.financeUser = decoded;
            return next();
        } catch (error) {
            return res.status(401).json({
                success: false,
                message: "Invalid or expired Firebase token."
            });
        }
    })();
}

function verifyAdmin(req, res, next) {
    verifyToken(req, res, () => {
        if (req.financeUser.admin !== true) {
            return res.status(403).json({
                success: false,
                message: "Administrator access required."
            });
        }

        req.financeAdmin = req.financeUser;
        return next();
    });
}

function verifyStudent(req, res, next) {
    verifyToken(req, res, () => {
        if (
            req.financeUser.admin === true ||
            req.financeUser.role !== "Student"
        ) {
            return res.status(403).json({
                success: false,
                message: "Student access required."
            });
        }

        return next();
    });
}

function validId(value) {
    return typeof value === "string" &&
        value.trim().length > 0 &&
        value.length <= 200 &&
        !value.includes("/");
}

function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(value || ""))) {
        return false;
    }

    const date = new Date(`${value}T00:00:00.000Z`);
    return !Number.isNaN(date.getTime()) &&
        date.toISOString().slice(0, 10) === value;
}

function validatePayment(body) {
    const amountPaise = body.amountPaise;
    const method = String(body.paymentMethod || "").trim();
    const reference = String(body.transactionReference || "").trim();
    const paymentDate = String(body.paymentDate || "").trim();
    const remarks = String(body.remarks || "").trim();

    if (
        !Number.isSafeInteger(amountPaise) ||
        amountPaise <= 0
    ) {
        return { error: "Enter a valid positive payment amount in paise." };
    }

    if (!["Cash", "UPI", "Bank Transfer"].includes(method)) {
        return { error: "Select Cash, UPI or Bank Transfer." };
    }

    if (
        method !== "Cash" &&
        (!reference || reference.length > 120)
    ) {
        return { error: "A valid transaction reference is required." };
    }

    if (method === "Cash" && reference.length > 120) {
        return { error: "Transaction reference is too long." };
    }

    if (!validDate(paymentDate)) {
        return { error: "Enter a valid payment date (YYYY-MM-DD)." };
    }

    if (remarks.length > 500) {
        return { error: "Remarks cannot exceed 500 characters." };
    }

    return {
        value: {
            amountPaise,
            paymentMethod: method,
            transactionReference: reference,
            transactionReferenceNormalized: normalize(reference),
            paymentDate,
            remarks
        }
    };
}

function calculateStatus(total, paid) {
    if (paid === 0) return "pending";
    if (paid < total) return "partially_paid";
    return "paid";
}

async function getPaymentTotal(transaction, allocationId) {
    const snapshot = await transaction.get(
        payments().where("allocationId", "==", allocationId).limit(500)
    );

    let total = 0;

    snapshot.docs.forEach(doc => {
        const amount = doc.data().amountPaise || 0;
        total += amount;
    });

    if (!Number.isSafeInteger(total)) {
        throw new Error("Payment total exceeds the supported amount.");
    }

    return { total, docs: snapshot.docs };
}

// ADMIN: LIST ALLOCATIONS WITH CURRENT BALANCES
router.get("/admin/allocations", verifyAdmin, async (req, res) => {
    try {
        const snapshot = await allocations()
            .orderBy("createdAt", "desc")
            .limit(500)
            .get();

        return res.json({
            success: true,
            allocations: snapshot.docs.map(doc => {
                const data = doc.data();
                const paid = data.paidAmountPaise || 0;

                return {
                    id: doc.id,
                    ...data,
                    paidAmountPaise: paid,
                    outstandingBalancePaise:
                        data.totalAmountPaise - paid,
                    paymentStatus: data.paymentStatus ||
                        calculateStatus(data.totalAmountPaise, paid)
                };
            })
        });
    } catch (error) {
        console.error("Fee payment allocations:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load fee allocations."
        });
    }
});

// ADMIN: PAYMENT HISTORY FOR ONE ALLOCATION
router.get(
    "/admin/allocations/:allocationId/payments",
    verifyAdmin,
    async (req, res) => {
        try {
            if (!validId(req.params.allocationId)) {
                return res.status(400).json({
                    success: false,
                    message: "Invalid allocation ID."
                });
            }

            const snapshot = await payments()
                .where("allocationId", "==", req.params.allocationId)
                .limit(500)
                .get();

            const records = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            records.sort((a, b) =>
                String(b.paymentDate).localeCompare(String(a.paymentDate))
            );

            return res.json({
                success: true,
                payments: records
            });
        } catch (error) {
            console.error("Fee payment history:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load payment history."
            });
        }
    }
);

// ADMIN: RECORD A PAYMENT
router.post("/admin/payments", verifyAdmin, async (req, res) => {
    try {
        const allocationId = String(req.body.allocationId || "").trim();
        const validation = validatePayment(req.body);

        if (!validId(allocationId)) {
            return res.status(400).json({
                success: false,
                message: "Valid allocation ID required."
            });
        }

        if (validation.error) {
            return res.status(400).json({
                success: false,
                message: validation.error
            });
        }

        const paymentData = validation.value;
        const allocationRef = allocations().doc(allocationId);
        const paymentRef = payments().doc();
        const auditRef = audits().doc();

        const result = await db.runTransaction(async transaction => {
            const allocationSnapshot = await transaction.get(allocationRef);

            if (!allocationSnapshot.exists) {
                return { error: "Fee allocation not found.", status: 404 };
            }

            const allocation = allocationSnapshot.data();

            const existing = await getPaymentTotal(
                transaction,
                allocationId
            );

            if (paymentData.transactionReferenceNormalized) {
                const duplicateQuery = await transaction.get(
                    payments()
                        .where(
                            "transactionReferenceNormalized",
                            "==",
                            paymentData.transactionReferenceNormalized
                        )
                        .limit(10)
                );

                if (!duplicateQuery.empty) {
                    return {
                        error: "This transaction reference has already been recorded.",
                        status: 409
                    };
                }
            }

            const totalAmount = allocation.totalAmountPaise;
            const newPaid = existing.total + paymentData.amountPaise;

            if (
                !Number.isSafeInteger(totalAmount) ||
                totalAmount <= 0 ||
                newPaid > totalAmount
            ) {
                return {
                    error: "Payment exceeds the outstanding fee balance.",
                    status: 400
                };
            }

            const status = calculateStatus(totalAmount, newPaid);

            transaction.create(paymentRef, {
                ...paymentData,
                allocationId,
                studentUid: allocation.studentUid,
                studentName: allocation.studentName || "",
                registrationNumber: allocation.registrationNumber || "",
                createdBy: req.financeAdmin.uid,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(allocationRef, {
                paidAmountPaise: newPaid,
                outstandingBalancePaise: totalAmount - newPaid,
                paymentStatus: status,
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.create(auditRef, {
                actorUid: req.financeAdmin.uid,
                action: "FEE_PAYMENT_RECORDED",
                recordType: "feePayment",
                recordId: paymentRef.id,
                details: {
                    allocationId,
                    amountPaise: paymentData.amountPaise,
                    paymentMethod: paymentData.paymentMethod,
                    previousPaidAmountPaise: existing.total,
                    newPaidAmountPaise: newPaid
                },
                createdAt: FieldValue.serverTimestamp()
            });

            return {
                created: true,
                paymentId: paymentRef.id,
                paidAmountPaise: newPaid,
                outstandingBalancePaise: totalAmount - newPaid,
                paymentStatus: status
            };
        });

        if (result.error) {
            return res.status(result.status).json({
                success: false,
                message: result.error
            });
        }

        return res.status(201).json({
            success: true,
            message: "Payment recorded successfully.",
            ...result
        });
    } catch (error) {
        console.error("Record fee payment:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to record payment."
        });
    }
});

// ADMIN: CORRECT AN EXISTING PAYMENT
router.patch("/admin/payments/:paymentId", verifyAdmin, async (req, res) => {
    try {
        if (!validId(req.params.paymentId)) {
            return res.status(400).json({
                success: false,
                message: "Invalid payment ID."
            });
        }

        const validation = validatePayment(req.body);

        if (validation.error) {
            return res.status(400).json({
                success: false,
                message: validation.error
            });
        }

        const paymentRef = payments().doc(req.params.paymentId);
        const auditRef = audits().doc();
        const updatedData = validation.value;

        const result = await db.runTransaction(async transaction => {
            const paymentSnapshot = await transaction.get(paymentRef);

            if (!paymentSnapshot.exists) {
                return { error: "Payment record not found.", status: 404 };
            }

            const oldPayment = paymentSnapshot.data();
            const allocationRef = allocations().doc(oldPayment.allocationId);
            const allocationSnapshot = await transaction.get(allocationRef);

            if (!allocationSnapshot.exists) {
                return { error: "Fee allocation not found.", status: 404 };
            }

            const allocation = allocationSnapshot.data();
            const existing = await getPaymentTotal(
                transaction,
                oldPayment.allocationId
            );

            if (updatedData.transactionReferenceNormalized) {
                const duplicateQuery = await transaction.get(
                    payments()
                        .where(
                            "transactionReferenceNormalized",
                            "==",
                            updatedData.transactionReferenceNormalized
                        )
                        .limit(10)
                );

                const duplicate = duplicateQuery.docs.some(
                    doc => doc.id !== paymentRef.id
                );

                if (duplicate) {
                    return {
                        error: "This transaction reference is already used by another payment.",
                        status: 409
                    };
                }
            }

            const newPaid =
                existing.total -
                (oldPayment.amountPaise || 0) +
                updatedData.amountPaise;

            const totalAmount = allocation.totalAmountPaise;

            if (
                !Number.isSafeInteger(newPaid) ||
                newPaid < 0 ||
                newPaid > totalAmount
            ) {
                return {
                    error: "Corrected payment exceeds the fee balance.",
                    status: 400
                };
            }

            const status = calculateStatus(totalAmount, newPaid);

            transaction.update(paymentRef, {
                ...updatedData,
                updatedBy: req.financeAdmin.uid,
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.update(allocationRef, {
                paidAmountPaise: newPaid,
                outstandingBalancePaise: totalAmount - newPaid,
                paymentStatus: status,
                updatedAt: FieldValue.serverTimestamp()
            });

            transaction.create(auditRef, {
                actorUid: req.financeAdmin.uid,
                action: "FEE_PAYMENT_CORRECTED",
                recordType: "feePayment",
                recordId: paymentRef.id,
                details: {
                    allocationId: oldPayment.allocationId,
                    before: {
                        amountPaise: oldPayment.amountPaise,
                        paymentMethod: oldPayment.paymentMethod,
                        transactionReference: oldPayment.transactionReference,
                        paymentDate: oldPayment.paymentDate
                    },
                    after: {
                        amountPaise: updatedData.amountPaise,
                        paymentMethod: updatedData.paymentMethod,
                        transactionReference: updatedData.transactionReference,
                        paymentDate: updatedData.paymentDate
                    }
                },
                createdAt: FieldValue.serverTimestamp()
            });

            return {
                updated: true,
                paidAmountPaise: newPaid,
                outstandingBalancePaise: totalAmount - newPaid,
                paymentStatus: status
            };
        });

        if (result.error) {
            return res.status(result.status).json({
                success: false,
                message: result.error
            });
        }

        return res.json({
            success: true,
            message: "Payment corrected successfully.",
            ...result
        });
    } catch (error) {
        console.error("Correct fee payment:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to correct payment."
        });
    }
});

// STUDENT: VIEW ONLY THEIR OWN FEES AND PAYMENT HISTORY
router.get("/my-fees", verifyStudent, async (req, res) => {
    try {
        const studentUid = req.financeUser.uid;

        const snapshot = await allocations()
            .where("studentUid", "==", studentUid)
            .limit(100)
            .get();

        const studentFees = [];

        for (const doc of snapshot.docs) {
            const allocation = doc.data();

            const paymentSnapshot = await payments()
                .where("allocationId", "==", doc.id)
                .limit(500)
                .get();

            const history = paymentSnapshot.docs.map(paymentDoc => {
                const payment = paymentDoc.data();

                return {
                    id: paymentDoc.id,
                    amountPaise: payment.amountPaise,
                    paymentMethod: payment.paymentMethod,
                    paymentDate: payment.paymentDate,
                    transactionReference: payment.transactionReference || "",
                    remarks: payment.remarks || ""
                };
            });

            history.sort((a, b) =>
                String(b.paymentDate).localeCompare(String(a.paymentDate))
            );

            const paid = allocation.paidAmountPaise || 0;

            studentFees.push({
                allocationId: doc.id,
                feeStructureTitle: allocation.feeStructureTitle || "",
                academicYear: allocation.academicYear || "",
                courseName: allocation.courseName || "",
                semester: allocation.semester || "",
                feeItems: allocation.feeItems || [],
                totalAmountPaise: allocation.totalAmountPaise,
                paidAmountPaise: paid,
                outstandingBalancePaise:
                    allocation.totalAmountPaise - paid,
                paymentStatus: allocation.paymentStatus ||
                    calculateStatus(allocation.totalAmountPaise, paid),
                paymentHistory: history
            });
        }

        return res.json({
            success: true,
            fees: studentFees
        });
    } catch (error) {
        console.error("Student fee details:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load your fee details."
        });
    }
});

module.exports = router;
