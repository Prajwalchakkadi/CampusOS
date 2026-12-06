const express = require("express");
const router = express.Router();

const { auth } = require("./firebaseAdmin");

const ALLOWED_SUBJECTS = [
    "Programming in C",
    "Mathematics",
    "Physics",
    "Electronics"
];

async function authenticatePracticeStudent(req, res, next) {
    const header = req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
        return res.status(401).json({
            success: false,
            message: "Please log in as a student."
        });
    }

    try {
        const token = header.slice(7).trim();
        const decoded = await auth.verifyIdToken(token);

        let role = decoded.role;
        if (decoded.admin === true) role = "Administrator";

        if (role !== "Student") {
            return res.status(403).json({
                success: false,
                message: "Student access only."
            });
        }

        req.studentUid = decoded.uid;
        return next();
    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Your login session is invalid. Please log in again."
        });
    }
}

let aiClient = null;

async function getPracticeAI() {
    if (!process.env.GEMINI_API_KEY) {
        throw new Error("GEMINI_API_KEY is not configured.");
    }

    if (!aiClient) {
        const { GoogleGenAI } = await import("@google/genai");
        aiClient = new GoogleGenAI({
            apiKey: process.env.GEMINI_API_KEY
        });
    }

    return aiClient;
}

function parseQuestions(response) {
    const raw = String(response.text || "").trim();
    if (!raw) throw new Error("Gemini returned an empty response.");

    const cleaned = raw
        .replace(/^```(?:json)?\s*/i, "")
        .replace(/\s*```$/, "");

    const parsed = JSON.parse(cleaned);
    const questions = Array.isArray(parsed)
        ? parsed
        : parsed.questions;

    if (!Array.isArray(questions) || questions.length < 1) {
        throw new Error("AI returned an invalid question list.");
    }

    return questions.map((item, index) => {
        const question = String(item.question || "").trim();
        const options = item.options;
        const answerIndex = Number(item.answerIndex);
        const explanation = String(item.explanation || "").trim();

        if (
            !question ||
            question.length > 600 ||
            !Array.isArray(options) ||
            options.length !== 4 ||
            options.some(option =>
                typeof option !== "string" ||
                !option.trim() ||
                option.length > 300
            ) ||
            !Number.isInteger(answerIndex) ||
            answerIndex < 0 ||
            answerIndex > 3 ||
            !explanation ||
            explanation.length > 1000
        ) {
            throw new Error(`AI question ${index + 1} failed validation.`);
        }

        return [
            question,
            options.map(option => option.trim()),
            answerIndex,
            explanation
        ];
    });
}

router.post(
    "/student/ai/practice",
    authenticatePracticeStudent,
    async (req, res) => {
        try {
            const subject = String(req.body.subject || "").trim();
            const topic = String(req.body.topic || "").trim();
            const difficulty = String(req.body.difficulty || "medium").toLowerCase();
            const count = Number(req.body.count || 5);

            if (!ALLOWED_SUBJECTS.includes(subject)) {
                return res.status(400).json({
                    success: false,
                    message: "Please choose a supported subject."
                });
            }

            if (!topic || topic.length > 120) {
                return res.status(400).json({
                    success: false,
                    message: "Enter a topic between 1 and 120 characters."
                });
            }

            if (!["easy", "medium", "hard"].includes(difficulty)) {
                return res.status(400).json({
                    success: false,
                    message: "Choose easy, medium, or hard difficulty."
                });
            }

            if (!Number.isInteger(count) || count < 3 || count > 10) {
                return res.status(400).json({
                    success: false,
                    message: "Question count must be between 3 and 10."
                });
            }

            const ai = await getPracticeAI();

            const prompt =
                `Create exactly ${count} original multiple-choice practice questions.\n` +
                `Subject: ${subject}\nTopic: ${topic}\nDifficulty: ${difficulty}\n\n` +
                "Return only valid JSON in this exact structure:\n" +
                '{"questions":[{"question":"...","options":["A","B","C","D"],"answerIndex":0,"explanation":"..."}]}\n' +
                "Rules: exactly four distinct options per question; answerIndex must be 0, 1, 2, or 3; " +
                "one unambiguously correct answer; explanations should teach the concept simply; " +
                "avoid duplicate questions; do not include markdown or text outside the JSON.";

            let response;

            try {
                response = await ai.models.generateContent({
                    model: "gemini-3.5-flash-lite",
                    contents: prompt,
                    config: {
                        responseMimeType: "application/json"
                    }
                });
            } catch (primaryError) {
                const message = String(primaryError.message || "").toLowerCase();
                const status = Number(primaryError.status || primaryError.code || 0);
                const temporary =
                    [429, 500, 502, 503, 504, 529].includes(status) ||
                    /overload|unavailable|high demand|timeout|fetch failed/.test(message);

                if (!temporary) throw primaryError;

                response = await ai.models.generateContent({
                    model: "gemini-3.8-flash",
                    contents: prompt,
                    config: {
                        responseMimeType: "application/json"
                    }
                });
            }

            const questions = parseQuestions(response);

            if (questions.length !== count) {
                return res.status(502).json({
                    success: false,
                    message: "AI returned an unexpected number of questions. Please try again."
                });
            }

            return res.json({
                success: true,
                subject,
                topic,
                difficulty,
                questions,
                practiceOnly: true
            });
        } catch (error) {
            console.error("[Nexus AI Practice] Generation failed:", error.message);

            return res.status(503).json({
                success: false,
                message: "AI practice is temporarily unavailable. Your built-in quizzes are still available."
            });
        }
    }
);

module.exports = router;
