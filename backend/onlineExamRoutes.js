const express = require("express");
const crypto = require("crypto");
const { db, auth } = require("./firebaseAdmin");
const {
    FieldValue,
    Timestamp
} = require("firebase-admin/firestore");

const router = express.Router();

// ==========================================
// AUTHENTICATION
// ==========================================

async function authenticate(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase token required."
            });
        }

        req.account = await auth.verifyIdToken(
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
    if (req.account.role !== "Teacher") {
        return res.status(403).json({
            success: false,
            message: "Teacher access required."
        });
    }
    next();
}

function requireStudent(req, res, next) {
    if (req.account.role !== "Student") {
        return res.status(403).json({
            success: false,
            message: "Student access required."
        });
    }
    next();
}

function requireAdmin(req, res, next) {
    if (req.account.admin !== true) {
        return res.status(403).json({
            success: false,
            message: "Administrator access required."
        });
    }
    next();
}

// ==========================================
// HELPERS
// ==========================================

function clean(value) {
    return typeof value === "string" ? value.trim() : "";
}

function same(a, b) {
    return clean(a).toLowerCase() === clean(b).toLowerCase();
}

function attemptId(examId, studentUid) {
    return crypto
        .createHash("sha256")
        .update(`${examId}|${studentUid}`)
        .digest("hex");
}

function validDate(value) {
    const date = new Date(value);
    return Number.isFinite(date.getTime()) ? date : null;
}

function publicQuestions(questions) {
    return (questions || []).map(question => ({
        id: question.id,
        text: question.text,
        options: question.options,
        marks: question.marks
    }));
}

function examSummary(doc, attempted = false, attemptStatus = null) {
    const exam = doc.data();

    return {
        id: doc.id,
        title: exam.title,
        description: exam.description,
        className: exam.className,
        section: exam.section,
        semester: exam.semester,
        subject: exam.subject,
        teacherName: exam.teacherName,
        durationMinutes: exam.durationMinutes,
        startAt: exam.startAt.toDate().toISOString(),
        endAt: exam.endAt.toDate().toISOString(),
        totalQuestions: exam.questions.length,
        maxMarks: exam.maxMarks,
        status: exam.status,
        attempted,
        attemptStatus
    };
}

async function teacherIsActive(uid) {
    const doc = await db.collection("teachers").doc(uid).get();

    return doc.exists &&
        doc.data().accountStatus === "active";
}

async function teacherHasAssignment(uid, details) {
    const snapshot = await db
        .collection("studentAssignments")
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

async function studentHasAssignment(uid, exam) {
    const snapshot = await db
        .collection("studentAssignments")
        .where("studentUid", "==", uid)
        .where("status", "==", "active")
        .get();

    return snapshot.docs.some(doc => {
        const item = doc.data();

        return same(item.className, exam.className) &&
            same(item.section, exam.section) &&
            same(item.semester, exam.semester) &&
            same(item.subject, exam.subject);
    });
}

async function studentHasAssignmentInTransaction(transaction, uid, exam) {
    const query = db.collection("studentAssignments")
        .where("studentUid", "==", uid)
        .where("status", "==", "active");

    const snapshot = await transaction.get(query);

    return snapshot.docs.some(doc => {
        const item = doc.data();

        return same(item.className, exam.className) &&
            same(item.section, exam.section) &&
            same(item.semester, exam.semester) &&
            same(item.subject, exam.subject);
    });
}

function examIsOpen(exam, now) {
    const start = exam.startAt.toMillis();
    const end = exam.endAt.toMillis();

    return exam.status === "published" &&
        now >= start &&
        now < end;
}

// ==========================================
// TEACHER: CREATE ONLINE EXAM
// ==========================================

router.post(
    "/online-exams",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const {
                title,
                description,
                className,
                section,
                semester,
                subject,
                durationMinutes,
                startAt,
                endAt,
                questions
            } = req.body || {};

            const details = {
                className: clean(className),
                section: clean(section),
                semester: clean(semester),
                subject: clean(subject)
            };

            if (
                !clean(title) ||
                !details.className ||
                !details.section ||
                !details.semester ||
                !details.subject
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Title, class, section, semester and subject are required."
                });
            }

            if (
                !Number.isInteger(durationMinutes) ||
                durationMinutes < 1 ||
                durationMinutes > 240
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Exam duration must be between 1 and 240 minutes."
                });
            }

            const start = validDate(startAt);
            const end = validDate(endAt);

            if (!start || !end || end <= start) {
                return res.status(400).json({
                    success: false,
                    message: "Enter valid exam start and end dates."
                });
            }

            if (
                !Array.isArray(questions) ||
                questions.length < 1 ||
                questions.length > 100
            ) {
                return res.status(400).json({
                    success: false,
                    message: "An exam must contain between 1 and 100 questions."
                });
            }

            let maxMarks = 0;

            const safeQuestions = [];

            for (let i = 0; i < questions.length; i++) {
                const q = questions[i];

                if (
                    !clean(q.text) ||
                    !Array.isArray(q.options) ||
                    q.options.length < 2 ||
                    q.options.length > 6 ||
                    q.options.some(option =>
                        typeof option !== "string" ||
                        !option.trim()
                    ) ||
                    !Number.isInteger(q.correctOptionIndex) ||
                    q.correctOptionIndex < 0 ||
                    q.correctOptionIndex >= q.options.length ||
                    typeof q.marks !== "number" ||
                    !Number.isFinite(q.marks) ||
                    q.marks <= 0 ||
                    q.marks > 100
                ) {
                    return res.status(400).json({
                        success: false,
                        message: `Invalid question or options at question ${i + 1}.`
                    });
                }

                maxMarks += q.marks;

                safeQuestions.push({
                    id: `q${i + 1}`,
                    text: q.text.trim(),
                    options: q.options.map(option => option.trim()),
                    correctOptionIndex: q.correctOptionIndex,
                    marks: q.marks
                });
            }

            if (maxMarks > 10000) {
                return res.status(400).json({
                    success: false,
                    message: "Total exam marks cannot exceed 10000."
                });
            }

            const teacherUid = req.account.uid;

            if (!(await teacherIsActive(teacherUid))) {
                return res.status(403).json({
                    success: false,
                    message: "Your teacher account is not active."
                });
            }

            const assigned = await teacherHasAssignment(
                teacherUid,
                details
            );

            if (!assigned) {
                return res.status(403).json({
                    success: false,
                    message: "You are not assigned to this class and subject."
                });
            }

            const teacherDoc = await db
                .collection("teachers")
                .doc(teacherUid)
                .get();

            const examRef = db.collection("onlineExams").doc();

            await examRef.create({
                ...details,
                title: clean(title),
                description: clean(description),
                teacherUid,
                teacherName: teacherDoc.data().name || "",
                durationMinutes,
                startAt: Timestamp.fromDate(start),
                endAt: Timestamp.fromDate(end),
                questions: safeQuestions,
                maxMarks,
                status: "published",
                createdAt: FieldValue.serverTimestamp()
            });

            return res.status(201).json({
                success: true,
                message: "Online examination created successfully.",
                examId: examRef.id
            });

        } catch (error) {
            console.error("Create online exam error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to create online examination."
            });
        }
    }
);

// ==========================================
// TEACHER: VIEW OWN EXAMS
// ==========================================

router.get(
    "/online-exams/teacher",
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

            const snapshot = await db
                .collection("onlineExams")
                .where("teacherUid", "==", req.account.uid)
                .get();

            const exams = snapshot.docs.map(doc =>
                examSummary(doc)
            );

            return res.json({
                success: true,
                exams
            });

        } catch (error) {
            console.error("Teacher exam list error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load examinations."
            });
        }
    }
);

// ==========================================
// STUDENT: VIEW ASSIGNED EXAMS
// ==========================================

router.get(
    "/online-exams/student",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const assignments = await db
                .collection("studentAssignments")
                .where("studentUid", "==", req.account.uid)
                .where("status", "==", "active")
                .get();

            const examsSnapshot = await db
                .collection("onlineExams")
                .where("status", "==", "published")
                .get();

            const exams = [];

            for (const doc of examsSnapshot.docs) {
                const exam = doc.data();

                const assigned = assignments.docs.some(itemDoc => {
                    const item = itemDoc.data();

                    return same(item.className, exam.className) &&
                        same(item.section, exam.section) &&
                        same(item.semester, exam.semester) &&
                        same(item.subject, exam.subject);
                });

                if (!assigned) continue;

                const ref = db
                    .collection("onlineExamAttempts")
                    .doc(attemptId(doc.id, req.account.uid));

                const attempt = await ref.get();

                exams.push(examSummary(
                    doc,
                    attempt.exists,
                    attempt.exists ? attempt.data().status : null
                ));
            }

            return res.json({
                success: true,
                exams
            });

        } catch (error) {
            console.error("Student exam list error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load available examinations."
            });
        }
    }
);

// ==========================================
// STUDENT: START EXAM
// ==========================================

router.post(
    "/online-exams/:id/start",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const examRef = db.collection("onlineExams").doc(req.params.id);
            const examDoc = await examRef.get();

            if (!examDoc.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Examination not found."
                });
            }

            const exam = examDoc.data();

            if (!(await studentHasAssignment(req.account.uid, exam))) {
                return res.status(403).json({
                    success: false,
                    message: "You are not assigned to this examination."
                });
            }

            const now = Date.now();

            if (!examIsOpen(exam, now)) {
                return res.status(400).json({
                    success: false,
                    message: "This examination is not currently open."
                });
            }

            const ref = db
                .collection("onlineExamAttempts")
                .doc(attemptId(req.params.id, req.account.uid));

            const startedAt = Timestamp.fromMillis(now);

            const deadline = Math.min(
                now + exam.durationMinutes * 60 * 1000,
                exam.endAt.toMillis()
            );

            const deadlineAt = Timestamp.fromMillis(deadline);

            const attemptState = await db.runTransaction(async transaction => {
                const existing = await transaction.get(ref);

                if (existing.exists) {
                    const previous = existing.data();

                    if (previous.status !== "in_progress") {
                        throw new Error("ATTEMPT_EXISTS");
                    }

                    if (Date.now() >= previous.deadlineAt.toMillis()) {
                        transaction.update(ref, {
                            status: "expired",
                            submittedAt: FieldValue.serverTimestamp()
                        });

                        return {
                            expired: true
                        };
                    }

                    return {
                        deadlineAt: previous.deadlineAt,
                        resumed: true
                    };
                }

                transaction.create(ref, {
                    examId: req.params.id,
                    studentUid: req.account.uid,
                    studentEmail: req.account.email || "",
                    startedAt,
                    deadlineAt,
                    status: "in_progress",
                    answers: {},
                    score: null,
                    createdAt: FieldValue.serverTimestamp()
                });

                return {
                    deadlineAt,
                    resumed: false
                };
            });

            if (attemptState.expired) {
                return res.status(410).json({
                    success: false,
                    message: "Your examination time has expired."
                });
            }

            return res.json({
                success: true,
                message: attemptState.resumed ? "Examination resumed." : "Examination started.",
                deadlineAt: attemptState.deadlineAt.toDate().toISOString(),
                durationMinutes: exam.durationMinutes,
                questions: publicQuestions(exam.questions)
            });

        } catch (error) {
            if (error.message === "ATTEMPT_EXISTS") {
                return res.status(409).json({
                    success: false,
                    message: "You have already started or submitted this examination."
                });
            }

            console.error("Start online exam error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to start examination."
            });
        }
    }
);

// ==========================================
// STUDENT: SUBMIT AND AUTO-EVALUATE
// ==========================================

router.post(
    "/online-exams/:id/submit",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const answers = req.body?.answers;

            if (
                !answers ||
                typeof answers !== "object" ||
                Array.isArray(answers)
            ) {
                return res.status(400).json({
                    success: false,
                    message: "Submit answers as an object."
                });
            }

            const examRef = db.collection("onlineExams").doc(req.params.id);

            const ref = db
                .collection("onlineExamAttempts")
                .doc(attemptId(req.params.id, req.account.uid));

            const result = await db.runTransaction(async transaction => {
                const examDoc = await transaction.get(examRef);
                const attemptDoc = await transaction.get(ref);

                if (!examDoc.exists || !attemptDoc.exists) {
                    throw new Error("ATTEMPT_NOT_FOUND");
                }

                const exam = examDoc.data();
                const attempt = attemptDoc.data();

            const stillAssigned = await studentHasAssignmentInTransaction(transaction, req.account.uid, exam);

            if (!stillAssigned) {
                throw new Error("ASSIGNMENT_INACTIVE");
            }

                if (attempt.status !== "in_progress") {
                    throw new Error("ALREADY_SUBMITTED");
                }

                if (Date.now() > attempt.deadlineAt.toMillis()) {
                    transaction.update(ref, {
                        status: "expired",
                        submittedAt: FieldValue.serverTimestamp()
                    });

                    return { expired: true };
                }

                let score = 0;
                let correctCount = 0;

                for (const question of exam.questions) {
                    const selected = answers[question.id];

                    if (
                        Number.isInteger(selected) &&
                        selected === question.correctOptionIndex
                    ) {
                        score += question.marks;
                        correctCount++;
                    }
                }

                const safeAnswers = {};

                for (const question of exam.questions) {
                    const selected = answers[question.id];

                    if (
                        Number.isInteger(selected) &&
                        selected >= 0 &&
                        selected < question.options.length
                    ) {
                        safeAnswers[question.id] = selected;
                    }
                }

                transaction.update(ref, {
                    answers: safeAnswers,
                    score,
                    maxMarks: exam.maxMarks,
                    correctCount,
                    totalQuestions: exam.questions.length,
                    status: "submitted",
                    submittedAt: FieldValue.serverTimestamp()
                });

                return {
                    score,
                    maxMarks: exam.maxMarks,
                    correctCount,
                    totalQuestions: exam.questions.length
                };
            });

            if (result.expired) {
                return res.status(410).json({
                    success: false,
                    message: "The examination time has expired."
                });
            }

            return res.json({
                success: true,
                message: "Examination submitted successfully.",
                result
            });

        } catch (error) {
            if (error.message === "ASSIGNMENT_INACTIVE") {
                return res.status(403).json({
                    success: false,
                    message: "Your assignment is no longer active. You cannot submit this examination."
                });
            }

            if (error.message === "ATTEMPT_NOT_FOUND") {
                return res.status(404).json({
                    success: false,
                    message: "Exam attempt not found."
                });
            }

            if (error.message === "ALREADY_SUBMITTED") {
                return res.status(409).json({
                    success: false,
                    message: "This examination has already been submitted."
                });
            }

            if (error.message === "TIME_EXPIRED") {
                return res.status(410).json({
                    success: false,
                    message: "The examination time has expired."
                });
            }

            console.error("Submit online exam error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to submit examination."
            });
        }
    }
);

// ==========================================
// STUDENT: VIEW OWN RESULT
// ==========================================

router.get(
    "/online-exams/:id/result",
    authenticate,
    requireStudent,
    async (req, res) => {
        try {
            const ref = db
                .collection("onlineExamAttempts")
                .doc(attemptId(req.params.id, req.account.uid));

            const doc = await ref.get();

            if (!doc.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Result not found."
                });
            }

            const attempt = doc.data();

            if (attempt.status !== "submitted") {
                return res.status(403).json({
                    success: false,
                    message: "Result is not available."
                });
            }

            return res.json({
                success: true,
                result: {
                    score: attempt.score,
                    maxMarks: attempt.maxMarks,
                    correctCount: attempt.correctCount,
                    totalQuestions: attempt.totalQuestions,
                    status: attempt.status
                }
            });

        } catch (error) {
            console.error("Student result error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load result."
            });
        }
    }
);

// ==========================================
// TEACHER: VIEW RESULTS FOR OWN EXAM
// ==========================================

router.get(
    "/online-exams/:id/results",
    authenticate,
    requireTeacher,
    async (req, res) => {
        try {
            const examRef = db.collection("onlineExams").doc(req.params.id);
            const examDoc = await examRef.get();

            if (
                !examDoc.exists ||
                examDoc.data().teacherUid !== req.account.uid
            ) {
                return res.status(403).json({
                    success: false,
                    message: "You cannot access this examination."
                });
            }

            const snapshot = await db
                .collection("onlineExamAttempts")
                .where("examId", "==", req.params.id)
                .get();

            const results = snapshot.docs.map(doc => {
                const item = doc.data();

                return {
                    studentUid: item.studentUid,
                    studentEmail: item.studentEmail,
                    score: item.score,
                    maxMarks: item.maxMarks,
                    correctCount: item.correctCount,
                    totalQuestions: item.totalQuestions,
                    status: item.status,
                    submittedAt: item.submittedAt
                        ? item.submittedAt.toDate().toISOString()
                        : null
                };
            });

            return res.json({
                success: true,
                results
            });

        } catch (error) {
            console.error("Teacher exam results error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load examination results."
            });
        }
    }
);

// ==========================================
// ADMIN: VIEW ALL EXAMS
// ==========================================

router.get(
    "/admin/online-exams",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const snapshot = await db
                .collection("onlineExams")
                .get();

            const exams = snapshot.docs.map(doc => examSummary(doc));

            return res.json({
                success: true,
                exams
            });

        } catch (error) {
            console.error("Admin online exams error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load examinations."
            });
        }
    }
);

// ==========================================
// ADMIN: VIEW EXAM ATTEMPTS
// ==========================================

router.get(
    "/admin/online-exams/:id/attempts",
    authenticate,
    requireAdmin,
    async (req, res) => {
        try {
            const examDoc = await db
                .collection("onlineExams")
                .doc(req.params.id)
                .get();

            if (!examDoc.exists) {
                return res.status(404).json({
                    success: false,
                    message: "Examination not found."
                });
            }

            const snapshot = await db
                .collection("onlineExamAttempts")
                .where("examId", "==", req.params.id)
                .get();

            const attempts = snapshot.docs.map(doc => {
                const item = doc.data();

                return {
                    studentUid: item.studentUid,
                    studentEmail: item.studentEmail,
                    score: item.score,
                    maxMarks: item.maxMarks,
                    status: item.status,
                    startedAt: item.startedAt.toDate().toISOString(),
                    submittedAt: item.submittedAt
                        ? item.submittedAt.toDate().toISOString()
                        : null
                };
            });

            return res.json({
                success: true,
                attempts
            });

        } catch (error) {
            console.error("Admin exam attempts error:", error);

            return res.status(500).json({
                success: false,
                message: "Unable to load examination attempts."
            });
        }
    }
);

module.exports = router;
