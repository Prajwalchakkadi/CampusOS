const express = require("express");
const { db, auth } = require("./firebaseAdmin");

const router = express.Router();

// ==========================================
// PARENT FIREBASE AUTHENTICATION
// ==========================================
async function authenticateParent(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase access token required."
            });
        }

        const token = header.slice(7).trim();

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Access token is empty."
            });
        }

        const decoded = await auth.verifyIdToken(token);

        if (decoded.role !== "Parent" || decoded.admin === true) {
            return res.status(403).json({
                success: false,
                message: "Parent access only."
            });
        }

        const parentSnapshot = await db
            .collection("parents")
            .doc(decoded.uid)
            .get();

        if (
            !parentSnapshot.exists ||
            parentSnapshot.data().accountStatus !== "active"
        ) {
            return res.status(403).json({
                success: false,
                message: "Parent account is inactive or unavailable."
            });
        }

        req.parent = {
            uid: decoded.uid,
            email: decoded.email || "",
            profile: parentSnapshot.data()
        };

        next();

    } catch (error) {
        console.error("Parent authentication error:", error.code || error.message);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// ==========================================
// DATE CONVERSION
// ==========================================
function toIso(value) {
    if (!value) return null;

    if (typeof value.toDate === "function") {
        return value.toDate().toISOString();
    }

    if (value instanceof Date) {
        return value.toISOString();
    }

    return String(value);
}

// ==========================================
// VERIFY PARENT-CHILD RELATIONSHIP
// ==========================================
async function getLinkedChild(parentUid, studentUid) {
    if (
        typeof studentUid !== "string" ||
        !studentUid.trim() ||
        studentUid.length > 150
    ) {
        return null;
    }

    const linkSnapshot = await db
        .collection("parentStudentLinks")
        .where("parentUid", "==", parentUid)
        .get();

    const matchingLink = linkSnapshot.docs.find(document => {
        const data = document.data();

        return data.studentUid === studentUid &&
            data.status === "active";
    });

    if (!matchingLink) {
        return null;
    }

    const link = matchingLink.data();

    if (!link.applicationId) {
        return null;
    }

    const applicationSnapshot = await db
        .collection("pendingRegistrations")
        .doc(link.applicationId)
        .get();

    if (!applicationSnapshot.exists) {
        return null;
    }

    const student = applicationSnapshot.data();

    if (
        student.status !== "approved" ||
        student.studentUid !== studentUid
    ) {
        return null;
    }

    return {
        uid: studentUid,
        applicationId: link.applicationId,
        name: student.studentName || link.studentName || "Student",
        registrationNumber:
            student.registrationNumber || link.registrationNumber || "",
        email: student.email || "",
        phone: student.phone || "",
        semester: student.semester || "",
        section: student.section || "",
        branch: student.branch || "",
        admissionYear: student.admissionYear || "",
        accommodation: student.accommodation || ""
    };
}

// ==========================================
// PARENT DASHBOARD
// ==========================================
router.get("/dashboard", authenticateParent, async (req, res) => {
    try {
        const linksSnapshot = await db
            .collection("parentStudentLinks")
            .where("parentUid", "==", req.parent.uid)
            .get();

        const children = [];

        for (const document of linksSnapshot.docs) {
            const link = document.data();

            if (link.status !== "active") {
                continue;
            }

            const child = await getLinkedChild(
                req.parent.uid,
                link.studentUid
            );

            if (child) {
                children.push(child);
            }
        }

        return res.json({
            success: true,
            parent: {
                uid: req.parent.uid,
                email: req.parent.email,
                name: req.parent.profile.name || "Parent",
                role: "Parent"
            },
            children
        });

    } catch (error) {
        console.error("Parent dashboard error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load Parent dashboard."
        });
    }
});

// ==========================================
// PUBLISHED ANNOUNCEMENTS
// ==========================================
router.get("/announcements", authenticateParent, async (req, res) => {
    try {
        const snapshot = await db
            .collection("announcements")
            .where("status", "==", "published")
            .limit(100)
            .get();

        const announcements = snapshot.docs
            .map(document => {
                const data = document.data();

                return {
                    id: document.id,
                    title: data.title || "",
                    message: data.message || "",
                    type: data.type || "general",
                    publishedAt: toIso(data.publishedAt)
                };
            })
            .filter(item => item.title)
            .sort((a, b) =>
                String(b.publishedAt || "").localeCompare(
                    String(a.publishedAt || "")
                )
            );

        return res.json({
            success: true,
            announcements
        });

    } catch (error) {
        console.error("Parent announcements error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load announcements."
        });
    }
});


// ==========================================
// PARENT: VIEW LINKED CHILD ATTENDANCE
// ==========================================
router.get(
    "/children/:studentUid/attendance",
    authenticateParent,
    async (req, res) => {
        try {
            const studentUid = req.params.studentUid;

            const child = await getLinkedChild(
                req.parent.uid,
                studentUid
            );

            if (!child) {
                return res.status(403).json({
                    success: false,
                    message: "You are not authorized to access this student."
                });
            }

            const snapshot = await db
                .collection("attendanceRecords")
                .where("studentId", "==", child.uid)
                .get();

            const records = snapshot.docs.map(document => {
                const data = document.data();

                return {
                    id: document.id,
                    subject: data.subject || "",
                    classType: data.classType || "",
                    classroom: data.classroom || "",
                    date: toIso(data.date) || data.date || "",
                    markedAt: toIso(data.markedAt) || "",
                    status: data.status || ""
                };
            });

            records.sort((a, b) =>
                String(b.markedAt).localeCompare(String(a.markedAt))
            );

            const totalClasses = records.length;
            const presentClasses = records.filter(
                record => record.status === "Present"
            ).length;
            const absentClasses = records.filter(
                record => record.status === "Absent"
            ).length;

            const attendancePercentage = totalClasses === 0
                ? 0
                : Math.round((presentClasses / totalClasses) * 100);

            return res.json({
                success: true,
                child,
                summary: {
                    totalClasses,
                    presentClasses,
                    absentClasses,
                    attendancePercentage
                },
                records
            });

        } catch (error) {
            console.error("Parent attendance error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load child attendance."
            });
        }
    }
);


// ==========================================
// PARENT: VIEW LINKED CHILD APPROVED EXAM MARKS
// ==========================================
router.get(
    "/children/:studentUid/exam-marks",
    authenticateParent,
    async (req, res) => {
        try {
            const child = await getLinkedChild(
                req.parent.uid,
                req.params.studentUid
            );

            if (!child) {
                return res.status(403).json({
                    success: false,
                    message: "You are not authorized to access this student."
                });
            }

            const snapshot = await db
                .collection("examMarks")
                .where("studentUids", "array-contains", child.uid)
                .limit(200)
                .get();

            const results = [];

            snapshot.forEach(document => {
                const submission = document.data();

                if (submission.approvalStatus !== "approved") {
                    return;
                }

                const ownEntry = (submission.entries || []).find(
                    item => item.studentUid === child.uid
                );

                if (!ownEntry) {
                    return;
                }

                results.push({
                    submissionId: document.id,
                    className: submission.className || "",
                    section: submission.section || "",
                    semester: submission.semester || "",
                    subject: submission.subject || "",
                    examName: submission.examName || "",
                    maxMarks: submission.maxMarks ?? null,
                    marks: ownEntry.marks ?? null,
                    approvedAt: toIso(submission.reviewedAt)
                });
            });

            return res.json({
                success: true,
                child,
                results
            });

        } catch (error) {
            console.error("Parent exam results error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load child exam results."
            });
        }
    }
);

module.exports = router;
