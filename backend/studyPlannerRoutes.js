const express = require("express");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();
const COLLECTION = "studentStudyPlans";

async function authenticateStudent(req, res, next) {
    try {
        const header = req.headers.authorization || "";

        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase access token required."
            });
        }

        const decoded = await auth.verifyIdToken(header.slice(7).trim());

        if (decoded.role !== "Student" || decoded.admin === true) {
            return res.status(403).json({
                success: false,
                message: "Student access only."
            });
        }

        req.student = {
            uid: decoded.uid,
            email: decoded.email || ""
        };

        next();
    } catch (error) {
        console.error("Study Planner authentication error:", error.code || error.message);

        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

function validatePlan(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return { error: "Invalid planner data." };
    }

    const goalHours = Number(body.goalHours);

    if (!Number.isInteger(goalHours) || goalHours < 1 || goalHours > 12) {
        return { error: "Daily goal must be between 1 and 12 hours." };
    }

    const sourceProgress = body.dailyProgress || {};

    if (
        typeof sourceProgress !== "object" ||
        Array.isArray(sourceProgress) ||
        Object.keys(sourceProgress).length > 90
    ) {
        return { error: "Invalid daily progress data." };
    }

    const dailyProgress = {};

    for (const [date, value] of Object.entries(sourceProgress)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
            return { error: "Invalid progress date." };
        }

        const seconds = Number(value);

        if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) {
            return { error: "Invalid study time." };
        }

        dailyProgress[date] = seconds;
    }

    const sourceSubjects = body.subjectProgress || {};

    if (
        typeof sourceSubjects !== "object" ||
        Array.isArray(sourceSubjects) ||
        Object.keys(sourceSubjects).length > 30
    ) {
        return { error: "Invalid subject progress data." };
    }

    const subjectProgress = {};

    for (const [subject, records] of Object.entries(sourceSubjects)) {
        const subjectName = String(subject).trim();

        if (
            !subjectName ||
            subjectName.length > 60 ||
            !records ||
            typeof records !== "object" ||
            Array.isArray(records) ||
            Object.keys(records).length > 90
        ) {
            return { error: "Invalid subject progress record." };
        }

        subjectProgress[subjectName] = {};

        for (const [date, value] of Object.entries(records)) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
                return { error: "Invalid subject progress date." };
            }

            const seconds = Number(value);

            if (!Number.isInteger(seconds) || seconds < 0 || seconds > 86400) {
                return { error: "Invalid subject study time." };
            }

            subjectProgress[subjectName][date] = seconds;
        }
    }

    if (!Array.isArray(body.tasks) || body.tasks.length > 200) {
        return { error: "Maximum 200 study tasks are allowed." };
    }

    const tasks = [];

    for (const task of body.tasks) {
        if (!task || typeof task !== "object") {
            return { error: "Invalid study task." };
        }

        const text = String(task.text || "").trim();
        const subject = String(task.subject || "General").trim();

        if (!text || text.length > 100 || subject.length > 60) {
            return { error: "Invalid task text or subject." };
        }

        tasks.push({
            id: String(task.id || "").slice(0, 80),
            text,
            subject: subject || "General",
            done: task.done === true
        });
    }

    return {
        plan: {
            goalHours,
            dailyProgress,
            subjectProgress,
            tasks
        }
    };
}

router.use(authenticateStudent);

// Load the current student's planner.
router.get("/", async (req, res) => {
    try {
        const ref = db.collection(COLLECTION).doc(req.student.uid);
        const snapshot = await ref.get();

        if (!snapshot.exists) {
            return res.json({
                success: true,
                exists: false,
                plan: null
            });
        }

        return res.json({
            success: true,
            exists: true,
            plan: snapshot.data()
        });
    } catch (error) {
        console.error("Load Study Planner error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load Study Planner."
        });
    }
});

// Initialize only if this student has no cloud planner.
// This prevents first-time migration from overwriting existing cloud data.
router.post("/initialize", async (req, res) => {
    try {
        const result = validatePlan(req.body);

        if (result.error) {
            return res.status(400).json({
                success: false,
                message: result.error
            });
        }

        const ref = db.collection(COLLECTION).doc(req.student.uid);

        const outcome = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(ref);

            if (snapshot.exists) {
                return {
                    created: false,
                    plan: snapshot.data()
                };
            }

            const plan = {
                ...result.plan,
                studentUid: req.student.uid,
                studentEmail: req.student.email,
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            };

            transaction.set(ref, plan);

            return {
                created: true,
                plan
            };
        });

        return res.json({
            success: true,
            ...outcome
        });
    } catch (error) {
        console.error("Initialize Study Planner error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to initialize Study Planner."
        });
    }
});

// Save the authenticated student's planner.
router.put("/", async (req, res) => {
    try {
        const result = validatePlan(req.body);

        if (result.error) {
            return res.status(400).json({
                success: false,
                message: result.error
            });
        }

        const ref = db.collection(COLLECTION).doc(req.student.uid);
        const existing = await ref.get();

        await ref.set({
            ...result.plan,
            timetable: existing.exists && Array.isArray(existing.data().timetable)
                ? existing.data().timetable
                : [],
            studentUid: req.student.uid,
            studentEmail: req.student.email,
            createdAt: existing.exists
                ? existing.data().createdAt || FieldValue.serverTimestamp()
                : FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp()
        });

        return res.json({
            success: true,
            message: "Study Planner saved to Firebase."
        });
    } catch (error) {
        console.error("Save Study Planner error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to save Study Planner."
        });
    }
});


// Separate timetable storage: never overwrite existing planner fields.
const TIMETABLE_DAYS = [
    "Monday", "Tuesday", "Wednesday", "Thursday",
    "Friday", "Saturday", "Sunday"
];

function validateTimetable(body) {
    if (!body || !Array.isArray(body.sessions) || body.sessions.length > 100) {
        return { error: "Timetable must contain no more than 100 sessions." };
    }

    const sessions = [];

    for (const item of body.sessions) {
        if (!item || typeof item !== "object") {
            return { error: "Invalid timetable session." };
        }

        const id = String(item.id || "").trim();
        const subject = String(item.subject || "").trim();
        const day = String(item.day || "");
        const start = String(item.start || "");
        const end = String(item.end || "");
        const room = String(item.room || "").trim();

        if (
            !id || id.length > 80 ||
            !subject || subject.length > 60 ||
            !TIMETABLE_DAYS.includes(day) ||
            !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(start) ||
            !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(end) ||
            start >= end ||
            room.length > 60
        ) {
            return { error: "Check the subject, day, time and room for each session." };
        }

        sessions.push({ id, subject, day, start, end, room });
    }

    return { sessions };
}

// Load only the current student's timetable.
router.get("/timetable", async (req, res) => {
    try {
        const ref = db.collection(COLLECTION).doc(req.student.uid);
        const snapshot = await ref.get();

        return res.json({
            success: true,
            sessions: snapshot.exists && Array.isArray(snapshot.data().timetable)
                ? snapshot.data().timetable
                : []
        });
    } catch (error) {
        console.error("Load timetable error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load timetable."
        });
    }
});

// Save only the timetable field; merge preserves all other planner data.
router.put("/timetable", async (req, res) => {
    try {
        const result = validateTimetable(req.body);

        if (result.error) {
            return res.status(400).json({
                success: false,
                message: result.error
            });
        }

        const ref = db.collection(COLLECTION).doc(req.student.uid);

        await ref.set({
            timetable: result.sessions,
            studentUid: req.student.uid,
            studentEmail: req.student.email,
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        return res.json({
            success: true,
            message: "Timetable saved successfully.",
            sessions: result.sessions
        });
    } catch (error) {
        console.error("Save timetable error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to save timetable."
        });
    }
});


// Secure revision workspace storage.
const REVISION_SUBJECTS = [
    "Programming in C",
    "Mathematics",
    "Physics",
    "Electronics"
];

function validateRevision(body) {
    if (!body || typeof body !== "object" || Array.isArray(body)) {
        return { error: "Invalid revision data." };
    }

    const sourceCards = body.customCards || {};
    const sourceReviewed = body.reviewed || {};

    if (
        typeof sourceCards !== "object" ||
        Array.isArray(sourceCards) ||
        Object.keys(sourceCards).length > 4
    ) {
        return { error: "Invalid custom flashcard data." };
    }

    const customCards = {};

    for (const [subject, records] of Object.entries(sourceCards)) {
        if (
            !REVISION_SUBJECTS.includes(subject) ||
            !Array.isArray(records) ||
            records.length > 100
        ) {
            return { error: "Invalid flashcard subject or card count." };
        }

        const ids = new Set();
        customCards[subject] = [];

        for (const card of records) {
            if (!card || typeof card !== "object" || Array.isArray(card)) {
                return { error: "Invalid flashcard." };
            }

            const id = String(card.id || "").trim();
            const question = String(card.question || "").trim();
            const answer = String(card.answer || "").trim();

            if (
                !id || id.length > 100 || ids.has(id) ||
                !question || question.length > 500 ||
                !answer || answer.length > 2000
            ) {
                return { error: "Check flashcard ID, question and answer." };
            }

            ids.add(id);
            customCards[subject].push({ id, question, answer });
        }
    }

    if (
        typeof sourceReviewed !== "object" ||
        Array.isArray(sourceReviewed) ||
        Object.keys(sourceReviewed).length > 4
    ) {
        return { error: "Invalid revision progress." };
    }

    const reviewed = {};

    for (const [subject, records] of Object.entries(sourceReviewed)) {
        if (
            !REVISION_SUBJECTS.includes(subject) ||
            !Array.isArray(records) ||
            records.length > 200
        ) {
            return { error: "Invalid reviewed-card records." };
        }

        reviewed[subject] = [];

        for (const id of records) {
            if (typeof id !== "string" || !id.trim() || id.length > 150) {
                return { error: "Invalid reviewed-card ID." };
            }

            if (!reviewed[subject].includes(id)) {
                reviewed[subject].push(id);
            }
        }
    }

    const sourceActivity = body.activity || [];

    if (!Array.isArray(sourceActivity) || sourceActivity.length > 500) {
        return { error: "Invalid revision activity history." };
    }

    const activity = [];
    const activityIds = new Set();

    for (const event of sourceActivity) {
        if (!event || typeof event !== "object" || Array.isArray(event)) {
            return { error: "Invalid revision activity event." };
        }

        const id = String(event.id || "").trim();
        const type = event.type;
        const subject = event.subject;
        const timestamp = event.timestamp;
        const time = Date.parse(timestamp);

        if (
            !id || id.length > 100 || activityIds.has(id) ||
            !["review", "quiz"].includes(type) ||
            !REVISION_SUBJECTS.includes(subject) ||
            typeof timestamp !== "string" || !Number.isFinite(time)
        ) {
            return { error: "Invalid revision activity details." };
        }

        const record = { id, type, subject, timestamp };

        if (type === "quiz") {
            const score = Number(event.score);
            if (!Number.isInteger(score) || score < 0 || score > 100) {
                return { error: "Invalid revision quiz activity score." };
            }
            record.score = score;
        }

        activityIds.add(id);
        activity.push(record);
    }

    const lastScore = String(body.lastScore ?? "—");

    if (lastScore !== "—" && !/^(100|[1-9]?\d)%$/.test(lastScore)) {
        return { error: "Invalid quiz score." };
    }

    return {
        revision: {
            customCards,
            reviewed,
            lastScore,
            activity
        }
    };
}

// Load only the authenticated student's revision data.
router.get("/revision", async (req, res) => {
    try {
        const ref = db.collection(COLLECTION).doc(req.student.uid);
        const snapshot = await ref.get();
        const data = snapshot.exists ? snapshot.data() : {};

        return res.json({
            success: true,
            revision: {
                customCards: data.revision?.customCards || {},
                reviewed: data.revision?.reviewed || {},
                lastScore: data.revision?.lastScore || "—",
                activity: data.revision?.activity || []
            }
        });
    } catch (error) {
        console.error("Load revision error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to load revision data."
        });
    }
});

// Save revision data without overwriting the planner or timetable.
router.put("/revision", async (req, res) => {
    try {
        const result = validateRevision(req.body);

        if (result.error) {
            return res.status(400).json({
                success: false,
                message: result.error
            });
        }

        const ref = db.collection(COLLECTION).doc(req.student.uid);

        await ref.set({
            revision: result.revision,
            studentUid: req.student.uid,
            studentEmail: req.student.email,
            updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });

        return res.json({
            success: true,
            message: "Revision data saved successfully."
        });
    } catch (error) {
        console.error("Save revision error:", error);

        return res.status(500).json({
            success: false,
            message: "Unable to save revision data."
        });
    }
});

module.exports = router;
