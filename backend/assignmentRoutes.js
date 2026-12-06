const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue, Timestamp } = require("firebase-admin/firestore");
const {
    pdfUpload,
    uploadPdfBuffer,
    createSignedPdfUrl,
    deletePdf
} = require("./homeworkPdfStorage");

const router = express.Router();

function handlePdfUpload(fieldName) {
    return (req, res, next) => {
        pdfUpload.single(fieldName)(req, res, error => {
            if (error) {
                const tooLarge = error.code === "LIMIT_FILE_SIZE";
                return res.status(tooLarge ? 413 : 400).json({
                    success: false,
                    message: tooLarge
                        ? "PDF exceeds the 10 MB size limit."
                        : error.message || "Invalid PDF upload."
                });
            }
            next();
        });
    };
}

// Verify Firebase ID token and user role.
async function authenticate(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase token required."
            });
        }

        const token = header.slice(7).trim();
        const decoded = await auth.verifyIdToken(token);

        req.account = decoded;
        return next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// Only an administrator can manage assignments.
function requireAdmin(req, res, next) {
    if (req.account.admin !== true) {
        return res.status(403).json({
            success: false,
            message: "Administrator access required."
        });
    }

    next();
}

// Only a teacher can access their own assignments.
function requireTeacher(req, res, next) {
    if (req.account.role !== "Teacher") {
        return res.status(403).json({
            success: false,
            message: "Teacher access required."
        });
    }

    next();
}

// GET ALL ACTIVE TEACHERS (ADMIN)
router.get(
    "/teachers",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("teachers")
                .where("accountStatus", "==", "active")
                .get();

            const teachers = snapshot.docs.map(doc => {
                const data = doc.data();

                return {
                    uid: doc.id,
                    name: data.name || "",
                    email: data.email || ""
                };
            });

            return res.json({
                success: true,
                teachers
            });
        } catch (error) {
            console.error("Load teachers error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load teachers."
            });
        }
    }
);

// GET APPROVED STUDENTS WITH CREATED ACCOUNTS (ADMIN)
router.get(
    "/students",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("pendingRegistrations")
                .where("status", "==", "approved")
                .get();

            const students = snapshot.docs
                .map(doc => {
                    const data = doc.data();

                    return {
                        applicationId: doc.id,
                        uid: data.studentUid || "",
                        name: data.studentName || "",
                        email: data.email || "",
                        registrationNumber:
                            data.registrationNumber || ""
                    };
                })
                .filter(student => student.uid);

            return res.json({
                success: true,
                students
            });
        } catch (error) {
            console.error("Load students error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load students."
            });
        }
    }
);

// ADMIN ASSIGNS A STUDENT TO A TEACHER
router.post(
    "/assignments",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const {
                teacherUid,
                studentUid,
                className,
                section,
                semester,
                subject
            } = req.body || {};

            const values = {
                teacherUid,
                studentUid,
                className,
                section,
                semester,
                subject
            };

            for (const [field, value] of Object.entries(values)) {
                if (
                    typeof value !== "string" ||
                    !value.trim()
                ) {
                    return res.status(400).json({
                        success: false,
                        message: `${field} is required.`
                    });
                }
            }

            const assignment = {
                teacherUid: teacherUid.trim(),
                studentUid: studentUid.trim(),
                className: className.trim(),
                section: section.trim(),
                semester: semester.trim(),
                subject: subject.trim()
            };

            // Confirm that the teacher exists and is active.
            const teacherDoc = await db
                .collection("teachers")
                .doc(assignment.teacherUid)
                .get();

            if (
                !teacherDoc.exists ||
                teacherDoc.data().accountStatus !== "active"
            ) {
                return res.status(404).json({
                    success: false,
                    message: "Active teacher account not found."
                });
            }

            // Confirm that the student has an approved application
            // linked to their Firebase account.
            const studentSnapshot = await db
                .collection("pendingRegistrations")
                .where("studentUid", "==", assignment.studentUid)
                .where("status", "==", "approved")
                .limit(1)
                .get();

            if (studentSnapshot.empty) {
                return res.status(404).json({
                    success: false,
                    message: "Approved student account not found."
                });
            }

            const studentData = studentSnapshot.docs[0].data();

            // Stable ID prevents the same assignment being created twice.
            const assignmentId = crypto
                .createHash("sha256")
                .update([
                    assignment.teacherUid,
                    assignment.studentUid,
                    assignment.className.toLowerCase(),
                    assignment.section.toLowerCase(),
                    assignment.semester.toLowerCase(),
                    assignment.subject.toLowerCase()
                ].join("|"))
                .digest("hex");

            const assignmentRef = db
                .collection("studentAssignments")
                .doc(assignmentId);

            const existing = await assignmentRef.get();

            if (existing.exists) {
                return res.status(409).json({
                    success: false,
                    message: "This assignment already exists."
                });
            }

            await assignmentRef.create({
                ...assignment,
                studentName: studentData.studentName || "",
                studentEmail: studentData.email || "",
                teacherName: teacherDoc.data().name || "",
                status: "active",
                createdAt: FieldValue.serverTimestamp(),
                createdBy: req.account.uid
            });

            return res.status(201).json({
                success: true,
                message: "Student assigned to teacher successfully.",
                assignmentId
            });
        } catch (error) {
            console.error("Create assignment error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to create assignment."
            });
        }
    }
);

// TEACHER CAN VIEW ONLY THEIR OWN ASSIGNMENTS
router.get(
    "/teacher/assignments",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("studentAssignments")
                .where("teacherUid", "==", req.account.uid)
                .where("status", "==", "active")
                .get();

            const assignments = snapshot.docs.map(doc => ({
                id: doc.id,
                ...doc.data()
            }));

            return res.json({
                success: true,
                assignments
            });
        } catch (error) {
            console.error("Teacher assignments error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load teacher assignments."
            });
        }
    }
);



// ==========================================
// CAMPUSOS HOMEWORK MANAGEMENT
// ==========================================

function requireStudent(req, res, next) {
    if (req.account.role !== "Student" || req.account.admin === true) {
        return res.status(403).json({
            success: false,
            message: "Student access required."
        });
    }
    next();
}

function clean(value) {
    return typeof value === "string" ? value.trim() : "";
}

function same(a, b) {
    return clean(a).toLowerCase() === clean(b).toLowerCase();
}

async function teacherIsActive(uid) {
    const doc = await db.collection("teachers").doc(uid).get();
    return doc.exists && doc.data().accountStatus === "active";
}

async function teacherHasHomeworkAssignment(uid, details) {
    const snapshot = await db.collection("studentAssignments")
        .where("teacherUid", "==", uid)
        .where("status", "==", "active")
        .get();

    return snapshot.docs.some(doc => {
        const item = doc.data();
        return same(item.className, details.className) &&
            same(item.section, details.section) &&
            same(item.semester, details.semester) &&
            same(item.subject, details.subject);
    });
}

async function studentHasHomeworkAssignment(uid, homework) {
    const snapshot = await db.collection("studentAssignments")
        .where("studentUid", "==", uid)
        .where("status", "==", "active")
        .get();

    return snapshot.docs.some(doc => {
        const item = doc.data();
        return same(item.className, homework.className) &&
            same(item.section, homework.section) &&
            same(item.semester, homework.semester) &&
            same(item.subject, homework.subject);
    });
}

function homeworkSummary(doc, submission = null) {
    const item = doc.data();
    return {
        id: doc.id,
        title: item.title,
        instructions: item.instructions,
        className: item.className,
        section: item.section,
        semester: item.semester,
        subject: item.subject,
        teacherName: item.teacherName || "",
        dueAt: item.dueAt.toDate().toISOString(),
        maxMarks: item.maxMarks,
        status: item.status,
        questionPdfAvailable: Boolean(item.questionPdfPublicId),
        createdAt: item.createdAt
            ? item.createdAt.toDate().toISOString()
            : null,
        submission: submission ? {
            status: submission.status,
            submittedAt: submission.submittedAt
                ? submission.submittedAt.toDate().toISOString()
                : null,
            marks: submission.marks ?? null,
            feedback: submission.feedback || "",
            answerPdfAvailable: Boolean(submission.answerPdfPublicId)
        } : null
    };
}

// TEACHER: CREATE HOMEWORK WITH REQUIRED QUESTION PDF
router.post(
    "/homework",
    authenticate,
    requireTeacher,
    handlePdfUpload("questionPdf"),
    async (req, res) => {
        let uploadedPublicId = null;

        try {
            const {
                title, instructions, className,
                section, semester, subject, dueAt, maxMarks
            } = req.body || {};

            const details = {
                className: clean(className),
                section: clean(section),
                semester: clean(semester),
                subject: clean(subject)
            };

            const parsedMaxMarks = Number(maxMarks);

            if (
                !req.file ||
                !clean(title) ||
                clean(title).length > 150 ||
                !clean(instructions) ||
                clean(instructions).length > 10000 ||
                Object.values(details).some(value => !value || value.length > 100) ||
                !Number.isInteger(parsedMaxMarks) ||
                parsedMaxMarks < 1 ||
                parsedMaxMarks > 1000
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Attach a PDF and provide valid homework details and maximum marks."
                });
            }

            const dueDate = new Date(dueAt);
            if (!Number.isFinite(dueDate.getTime())) {
                return res.status(400).json({
                    success: false,
                    message: "A valid homework deadline is required."
                });
            }

            const teacherUid = req.account.uid;

            if (!(await teacherIsActive(teacherUid))) {
                return res.status(403).json({
                    success: false,
                    message: "Your teacher account is not active."
                });
            }

            if (!(await teacherHasHomeworkAssignment(teacherUid, details))) {
                return res.status(403).json({
                    success: false,
                    message: "You are not assigned to this class and subject."
                });
            }

            const teacherDoc = await db.collection("teachers")
                .doc(teacherUid).get();

            if (!teacherDoc.exists) {
                return res.status(403).json({
                    success: false,
                    message: "Active teacher account not found."
                });
            }

            const ref = db.collection("homework").doc();
            const publicId =
                `campusos/homework/questions/${ref.id}-${crypto.randomBytes(8).toString("hex")}`;

            const uploaded = await uploadPdfBuffer(req.file, publicId);
            uploadedPublicId = uploaded.publicId;

            await ref.create({
                ...details,
                title: clean(title),
                instructions: clean(instructions),
                teacherUid,
                teacherName: teacherDoc.data().name || "",
                dueAt: Timestamp.fromDate(dueDate),
                maxMarks: parsedMaxMarks,
                questionPdfPublicId: uploaded.publicId,
                questionPdfFormat: uploaded.format,
                status: "published",
                createdAt: FieldValue.serverTimestamp()
            });

            return res.status(201).json({
                success: true,
                message: "Homework and question PDF published successfully.",
                homeworkId: ref.id
            });
        } catch (error) {
            if (uploadedPublicId) {
                try {
                    await deletePdf(uploadedPublicId);
                } catch (cleanupError) {
                    console.error("Question PDF cleanup failed:", cleanupError.message);
                }
            }

            console.error("Create homework error:", error.message);
            return res.status(500).json({
                success: false,
                message: "Unable to publish homework and question PDF."
            });
        }
    }
);

// TEACHER: VIEW OWN HOMEWORK
router.get(
    "/homework/teacher",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            if (!(await teacherIsActive(req.account.uid))) {
                return res.status(403).json({
                    success: false,
                    message: "Your teacher account is not active."
                });
            }

            const snapshot = await db.collection("homework")
                .where("teacherUid", "==", req.account.uid)
                .get();

            const homework = snapshot.docs.map(doc =>
                homeworkSummary(doc)
            );

            return res.json({ success: true, homework });
        } catch (error) {
            console.error("Teacher homework error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load homework."
            });
        }
    }
);

// STUDENT: VIEW HOMEWORK FOR THEIR ASSIGNED SUBJECTS
router.get(
    "/homework/student",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const assignments = await db.collection("studentAssignments")
                .where("studentUid", "==", req.account.uid)
                .where("status", "==", "active")
                .get();

            const snapshot = await db.collection("homework")
                .where("status", "==", "published")
                .get();

            const homework = [];

            for (const doc of snapshot.docs) {
                const item = doc.data();

                const assigned = assignments.docs.some(assignmentDoc => {
                    const assignment = assignmentDoc.data();
                    return same(assignment.className, item.className) &&
                        same(assignment.section, item.section) &&
                        same(assignment.semester, item.semester) &&
                        same(assignment.subject, item.subject);
                });

                if (!assigned) continue;

                const submissionDoc = await db.collection("homeworkSubmissions")
                    .doc(`${doc.id}_${req.account.uid}`).get();

                homework.push(homeworkSummary(
                    doc,
                    submissionDoc.exists ? submissionDoc.data() : null
                ));
            }

            return res.json({ success: true, homework });
        } catch (error) {
            console.error("Student homework error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load assigned homework."
            });
        }
    }
);


// PROTECTED QUESTION PDF ACCESS
router.get(
    "/homework/:id/question-pdf",
    authenticate,
    async (req, res) => {
        try {
            const homeworkDoc = await db.collection("homework")
                .doc(clean(req.params.id)).get();

            if (!homeworkDoc.exists) {
                return res.status(404).json({
                    success: false, message: "Homework not found."
                });
            }

            const item = homeworkDoc.data();
            let authorized = false;

            if (req.account.role === "Teacher") {
                authorized = item.teacherUid === req.account.uid &&
                    await teacherIsActive(req.account.uid);
            } else if (
                req.account.role === "Student" &&
                req.account.admin !== true
            ) {
                authorized = item.status === "published" &&
                    await studentHasHomeworkAssignment(req.account.uid, item);
            }

            if (!authorized) {
                return res.status(403).json({
                    success: false,
                    message: "You are not authorized to access this PDF."
                });
            }

            if (!item.questionPdfPublicId) {
                return res.status(404).json({
                    success: false, message: "Question PDF is not available."
                });
            }

            return res.json({
                success: true,
                url: createSignedPdfUrl(
                    item.questionPdfPublicId,
                    item.questionPdfFormat || "pdf"
                )
            });
        } catch (error) {
            console.error("Question PDF access error:", error.message);
            return res.status(500).json({
                success: false, message: "Unable to open question PDF."
            });
        }
    }
);

// STUDENT: SUBMIT REQUIRED ANSWER PDF
router.post(
    "/homework/:id/submit-pdf",
    authenticate,
    requireStudent,
    handlePdfUpload("answerPdf"),
    async (req, res) => {
        let uploadedPublicId = null;

        try {
            const homeworkId = clean(req.params.id);
            const text = clean(req.body?.text);
            const attachmentUrl = clean(req.body?.attachmentUrl);

            if (!homeworkId || homeworkId.length > 150 ||
                !req.file || text.length > 20000) {
                return res.status(400).json({
                    success: false,
                    message: "Attach an answer PDF. Optional text must be 20,000 characters or fewer."
                });
            }

            if (attachmentUrl) {
                try {
                    const url = new URL(attachmentUrl);
                    if (url.protocol !== "https:") throw new Error("HTTPS required");
                } catch {
                    return res.status(400).json({
                        success: false,
                        message: "Attachment link must be a valid HTTPS URL."
                    });
                }
            }

            const homeworkRef = db.collection("homework").doc(homeworkId);
            const homeworkDoc = await homeworkRef.get();

            if (!homeworkDoc.exists ||
                homeworkDoc.data().status !== "published") {
                return res.status(404).json({
                    success: false, message: "Homework not found."
                });
            }

            const item = homeworkDoc.data();

            if (!(await studentHasHomeworkAssignment(req.account.uid, item))) {
                return res.status(403).json({
                    success: false,
                    message: "This homework is not assigned to you."
                });
            }

            const submissionRef = db.collection("homeworkSubmissions")
                .doc(`${homeworkId}_${req.account.uid}`);
            const existing = await submissionRef.get();

            if (existing.exists && existing.data().marks !== undefined) {
                return res.status(409).json({
                    success: false,
                    message: "This submission has already been evaluated."
                });
            }

            const publicId =
                `campusos/homework/answers/${homeworkId}-${req.account.uid}-${crypto.randomBytes(8).toString("hex")}`;

            const uploaded = await uploadPdfBuffer(req.file, publicId);
            uploadedPublicId = uploaded.publicId;

            const late = new Date() > item.dueAt.toDate();

            await submissionRef.set({
                homeworkId,
                studentUid: req.account.uid,
                studentName: clean(req.account.name),
                text,
                attachmentUrl,
                answerPdfPublicId: uploaded.publicId,
                answerPdfFormat: uploaded.format,
                status: late ? "late" : "submitted",
                submittedAt: FieldValue.serverTimestamp(),
                marks: FieldValue.delete(),
                feedback: ""
            }, { merge: true });

            return res.json({
                success: true,
                message: late
                    ? "Late PDF submission recorded successfully."
                    : "PDF homework submitted successfully.",
                status: late ? "late" : "submitted"
            });
        } catch (error) {
            if (uploadedPublicId) {
                try {
                    await deletePdf(uploadedPublicId);
                } catch (cleanupError) {
                    console.error("Answer PDF cleanup failed:", cleanupError.message);
                }
            }

            console.error("PDF submission error:", error.message);
            return res.status(500).json({
                success: false, message: "Unable to submit answer PDF."
            });
        }
    }
);

// STUDENT: SUBMIT HOMEWORK
router.post(
    "/homework/:id/submit",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const homeworkId = clean(req.params.id);
            const text = clean(req.body?.text);
            const attachmentUrl = clean(req.body?.attachmentUrl);

            if (!homeworkId || homeworkId.length > 150 ||
                (!text && !attachmentUrl) || text.length > 20000) {
                return res.status(400).json({
                    success: false,
                    message: "Provide submission text or an attachment link."
                });
            }

            if (attachmentUrl) {
                try {
                    const url = new URL(attachmentUrl);
                    if (url.protocol !== "https:") throw new Error("HTTPS required");
                } catch {
                    return res.status(400).json({
                        success: false,
                        message: "Attachment link must be a valid HTTPS URL."
                    });
                }
            }

            const homeworkRef = db.collection("homework").doc(homeworkId);
            const homeworkDoc = await homeworkRef.get();

            if (!homeworkDoc.exists || homeworkDoc.data().status !== "published") {
                return res.status(404).json({
                    success: false,
                    message: "Homework not found."
                });
            }

            const item = homeworkDoc.data();

            if (!(await studentHasHomeworkAssignment(req.account.uid, item))) {
                return res.status(403).json({
                    success: false,
                    message: "This homework is not assigned to you."
                });
            }

            const submissionRef = db.collection("homeworkSubmissions")
                .doc(`${homeworkId}_${req.account.uid}`);

            const existing = await submissionRef.get();

            if (existing.exists && existing.data().marks !== undefined) {
                return res.status(409).json({
                    success: false,
                    message: "This submission has already been evaluated."
                });
            }

            const late = new Date() > item.dueAt.toDate();

            await submissionRef.set({
                homeworkId,
                studentUid: req.account.uid,
                studentName: clean(req.account.name),
                text,
                attachmentUrl,
                status: late ? "late" : "submitted",
                submittedAt: FieldValue.serverTimestamp(),
                marks: FieldValue.delete(),
                feedback: ""
            }, { merge: true });

            return res.status(200).json({
                success: true,
                message: late
                    ? "Late submission recorded successfully."
                    : "Homework submitted successfully.",
                status: late ? "late" : "submitted"
            });
        } catch (error) {
            console.error("Homework submission error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to submit homework."
            });
        }
    }
);

// TEACHER: VIEW SUBMISSIONS FOR OWN HOMEWORK
router.get(
    "/homework/:id/submissions",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const homeworkDoc = await db.collection("homework")
                .doc(clean(req.params.id)).get();

            if (!homeworkDoc.exists ||
                homeworkDoc.data().teacherUid !== req.account.uid) {
                return res.status(404).json({
                    success: false,
                    message: "Homework not found."
                });
            }

            const [snapshot, assignedSnapshot] = await Promise.all([
                db.collection("homeworkSubmissions")
                    .where("homeworkId", "==", homeworkDoc.id)
                    .get(),
                db.collection("studentAssignments")
                    .where("teacherUid", "==", req.account.uid)
                    .where("status", "==", "active")
                    .get()
            ]);

            const assignedStudentNames = new Map();
            assignedSnapshot.docs.forEach(doc => {
                const assigned = doc.data();
                if (assigned.studentUid && assigned.studentName) {
                    assignedStudentNames.set(
                        assigned.studentUid,
                        assigned.studentName
                    );
                }
            });

            const submissions = snapshot.docs.map(doc => {
                const data = doc.data();
                const studentUid = data.studentUid || "";
                const studentName = data.studentName ||
                    assignedStudentNames.get(studentUid) || "";

                return {
                    id: doc.id,
                    homeworkId: data.homeworkId || homeworkDoc.id,
                    studentUid,
                    studentName,
                    text: data.text || "",
                    attachmentUrl: data.attachmentUrl || "",
                    status: data.status || "submitted",
                    submittedAt: data.submittedAt
                        ? data.submittedAt.toDate().toISOString()
                        : null,
                    marks: data.marks ?? null,
                    feedback: data.feedback || "",
                    answerPdfAvailable: Boolean(data.answerPdfPublicId)
                };
            });

            return res.json({ success: true, submissions });
        } catch (error) {
            console.error("Load homework submissions error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to load submissions."
            });
        }
    }
);


// TEACHER: OPEN ANSWER PDF FOR OWN HOMEWORK
router.get(
    "/homework/:id/submissions/:studentUid/pdf",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const homeworkId = clean(req.params.id);
            const studentUid = clean(req.params.studentUid);

            if (!(await teacherIsActive(req.account.uid))) {
                return res.status(403).json({
                    success: false, message: "Your teacher account is not active."
                });
            }

            const homeworkDoc = await db.collection("homework")
                .doc(homeworkId).get();

            if (!homeworkDoc.exists ||
                homeworkDoc.data().teacherUid !== req.account.uid) {
                return res.status(404).json({
                    success: false, message: "Homework not found."
                });
            }

            const submissionDoc = await db.collection("homeworkSubmissions")
                .doc(`${homeworkId}_${studentUid}`).get();

            if (!submissionDoc.exists ||
                !submissionDoc.data().answerPdfPublicId) {
                return res.status(404).json({
                    success: false,
                    message: "Student answer PDF is not available."
                });
            }

            const submission = submissionDoc.data();

            return res.json({
                success: true,
                url: createSignedPdfUrl(
                    submission.answerPdfPublicId,
                    submission.answerPdfFormat || "pdf"
                )
            });
        } catch (error) {
            console.error("Answer PDF access error:", error.message);
            return res.status(500).json({
                success: false, message: "Unable to open answer PDF."
            });
        }
    }
);

// TEACHER: EVALUATE A STUDENT SUBMISSION
router.patch(
    "/homework/:id/submissions/:studentUid",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const homeworkId = clean(req.params.id);
            const studentUid = clean(req.params.studentUid);
            const marks = req.body?.marks;
            const feedback = clean(req.body?.feedback);

            const homeworkRef = db.collection("homework").doc(homeworkId);
            const homeworkDoc = await homeworkRef.get();

            if (!homeworkDoc.exists ||
                homeworkDoc.data().teacherUid !== req.account.uid) {
                return res.status(404).json({
                    success: false,
                    message: "Homework not found."
                });
            }

            if (
                !studentUid ||
                typeof marks !== "number" ||
                !Number.isFinite(marks) ||
                marks < 0 ||
                marks > homeworkDoc.data().maxMarks ||
                feedback.length > 5000
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Please provide valid marks and feedback."
                });
            }

            const submissionRef = db.collection("homeworkSubmissions")
                .doc(`${homeworkId}_${studentUid}`);
            const submissionDoc = await submissionRef.get();

            if (!submissionDoc.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Student submission not found."
                });
            }

            await submissionRef.update({
                marks,
                feedback,
                status: "evaluated",
                evaluatedAt: FieldValue.serverTimestamp(),
                evaluatedBy: req.account.uid
            });

            return res.json({
                success: true,
                message: "Submission evaluated successfully."
            });
        } catch (error) {
            console.error("Evaluate homework error:", error);
            return res.status(500).json({
                success: false,
                message: "Unable to evaluate submission."
            });
        }
    }
);


module.exports = router;
