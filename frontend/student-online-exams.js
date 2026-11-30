"use strict";

const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");

const $ = id => document.getElementById(id);

let exams = [];
let currentExam = null;
let questions = [];
let answers = {};
let currentQuestion = 0;
let deadline = 0;
let timerInterval = null;
let submitting = false;

function showMessage(message, error = false) {
    const box = $("examMessage");
    box.textContent = message;
    box.className = error ? "message-box error" : "message-box";
}

async function apiRequest(path, options = {}) {
    if (!token) {
        throw new Error("Your login session has expired. Please log in again.");
    }

    const headers = {
        Authorization: `Bearer ${token}`,
        ...(options.body ? { "Content-Type": "application/json" } : {}),
        ...options.headers
    };

    const response = await fetch(`${API_URL}/api${path}`, {
        ...options,
        headers
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        const error = new Error(data.message || "Request failed.");
        error.status = response.status;
        throw error;
    }

    return data;
}

function formatDate(value) {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "Not available";

    return date.toLocaleString([], {
        dateStyle: "medium",
        timeStyle: "short"
    });
}

function isOpen(exam) {
    const now = Date.now();

    return now >= new Date(exam.startAt).getTime() &&
        now < new Date(exam.endAt).getTime();
}

function getExamState(exam) {
    if (exam.attemptStatus === "submitted") return "Submitted";
    if (exam.attemptStatus === "expired") return "Expired";
    if (exam.attemptStatus === "in_progress") return "In Progress";

    if (Date.now() < new Date(exam.startAt).getTime()) {
        return "Scheduled";
    }

    if (Date.now() >= new Date(exam.endAt).getTime()) {
        return "Closed";
    }

    return "Available";
}

function createExamCard(exam) {
    const card = document.createElement("article");
    card.className = "exam-card";

    const top = document.createElement("div");
    top.className = "exam-card-top";

    const titleArea = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = exam.title || "Untitled Examination";

    const subject = document.createElement("p");
    subject.textContent = `${exam.subject || "Subject"} · ${exam.teacherName || "Teacher"}`;

    titleArea.append(title, subject);

    const state = getExamState(exam);
    const badge = document.createElement("span");
    badge.className = "exam-badge";

    if (state === "Expired" || state === "Closed") {
        badge.classList.add("red");
    } else if (state === "Scheduled") {
        badge.classList.add("gold");
    }

    badge.textContent = state;
    top.append(titleArea, badge);

    const description = document.createElement("p");
    description.textContent = exam.description || "No additional examination details.";

    const details = document.createElement("div");
    details.className = "exam-details";

    const detailItems = [
        ["Class", `${exam.className || "-"} / ${exam.section || "-"}`],
        ["Semester", exam.semester || "-"],
        ["Duration", `${exam.durationMinutes} minutes`],
        ["Questions", exam.totalQuestions],
        ["Maximum Marks", exam.maxMarks],
        ["Starts", formatDate(exam.startAt)]
    ];

    detailItems.forEach(([label, value]) => {
        const item = document.createElement("div");
        const small = document.createElement("span");
        const strong = document.createElement("strong");

        small.textContent = label;
        strong.textContent = String(value ?? "-");

        item.append(small, strong);
        details.appendChild(item);
    });

    const button = document.createElement("button");
    button.type = "button";
    button.className = "card-action";

    if (exam.attemptStatus === "submitted") {
        button.textContent = "View Result";
        button.addEventListener("click", () => loadResult(exam));
    } else if (exam.attemptStatus === "expired") {
        button.textContent = "Time Expired";
        button.disabled = true;
    } else if (exam.attemptStatus === "in_progress") {
        button.textContent = "Resume Examination";
        button.addEventListener("click", () => startExam(exam));
    } else if (state === "Scheduled") {
        button.textContent = "Not Started Yet";
        button.disabled = true;
    } else if (state === "Closed") {
        button.textContent = "Examination Closed";
        button.disabled = true;
    } else {
        button.textContent = "Start Examination";
        button.addEventListener("click", () => startExam(exam));
    }

    card.append(top, description, details, button);

    return card;
}

function updateStats() {
    $("availableCount").textContent = exams.filter(
        exam => ["Available", "Scheduled"].includes(getExamState(exam))
    ).length;

    $("progressCount").textContent = exams.filter(
        exam => exam.attemptStatus === "in_progress"
    ).length;

    $("completedCount").textContent = exams.filter(
        exam => exam.attemptStatus === "submitted"
    ).length;
}

async function loadExams() {
    $("refreshExams").disabled = true;
    showMessage("Loading your examinations...");

    try {
        const data = await apiRequest("/online-exams/student");
        exams = data.exams || [];

        updateStats();

        const list = $("examList");
        list.replaceChildren();

        if (!exams.length) {
            showMessage("No examinations are currently assigned to your class and subject.");
            return;
        }

        showMessage(`${exams.length} examination(s) found.`);
        exams.forEach(exam => list.appendChild(createExamCard(exam)));

    } catch (error) {
        showMessage(error.message, true);
    } finally {
        $("refreshExams").disabled = false;
    }
}

function setView(view) {
    $("examListSection").hidden = view !== "list";
    $("activeExamSection").hidden = view !== "exam";
    $("resultSection").hidden = view !== "result";

    window.scrollTo({ top: 0, behavior: "smooth" });
}

async function startExam(exam) {
    if (!confirm(
        `Start "${exam.title}"?\n\nThe examination timer will begin immediately.`
    )) return;

    try {
        const data = await apiRequest(
            `/online-exams/${encodeURIComponent(exam.id)}/start`,
            { method: "POST" }
        );

        currentExam = exam;
        questions = data.questions || [];
        deadline = new Date(data.deadlineAt).getTime();
        currentQuestion = 0;

        const saved = localStorage.getItem(`campusos_exam_${exam.id}`);

        try {
            answers = saved ? JSON.parse(saved) : {};
        } catch {
            answers = {};
        }

        if (!questions.length) {
            throw new Error("This examination has no available questions.");
        }

        $("activeExamTitle").textContent = exam.title;
        $("activeExamSubject").textContent =
            `${exam.subject} · ${data.message}`;

        setView("exam");
        renderQuestion();
        startTimer();

    } catch (error) {
        if (error.status === 410) {
            showMessage(error.message, true);
            await loadExams();
        } else {
            alert(error.message);
        }
    }
}

function saveAnswers() {
    if (!currentExam) return;

    try {
        localStorage.setItem(
            `campusos_exam_${currentExam.id}`,
            JSON.stringify(answers)
        );
    } catch {
        console.warn("Unable to preserve answers in browser storage.");
    }
}

function renderQuestion() {
    const question = questions[currentQuestion];

    if (!question) return;

    $("questionCounter").textContent =
        `Question ${currentQuestion + 1} of ${questions.length}`;

    $("questionMarks").textContent = `${question.marks} marks`;
    $("questionText").textContent = question.text;

    const options = $("questionOptions");
    options.replaceChildren();

    question.options.forEach((option, index) => {
        const label = document.createElement("label");
        label.className = "option-item";

        if (answers[question.id] === index) {
            label.classList.add("selected");
        }

        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "examOption";
        radio.value = index;
        radio.checked = answers[question.id] === index;

        radio.addEventListener("change", () => {
            answers[question.id] = index;
            saveAnswers();
            renderQuestion();
        });

        const text = document.createElement("span");
        text.textContent = option;

        label.append(radio, text);
        options.appendChild(label);
    });

    $("previousQuestion").disabled = currentQuestion === 0;

    $("nextQuestion").textContent =
        currentQuestion === questions.length - 1 ? "Last Question" : "Next →";

    $("questionProgress").style.width =
        `${((currentQuestion + 1) / questions.length) * 100}%`;
}

function startTimer() {
    clearInterval(timerInterval);

    updateTimer();

    timerInterval = setInterval(updateTimer, 1000);
}

function updateTimer() {
    const remaining = Math.max(0, deadline - Date.now());

    const minutes = Math.floor(remaining / 60000);
    const seconds = Math.floor((remaining % 60000) / 1000);

    $("examTimer").textContent =
        `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;

    $("examTimer").parentElement.classList.toggle(
        "danger",
        remaining <= 60000
    );

    if (remaining <= 0) {
        clearInterval(timerInterval);
        submitExam(true);
    }
}

async function submitExam(automatic = false) {
    if (submitting || !currentExam) return;

    if (!automatic) {
        const answered = Object.keys(answers).length;

        if (!confirm(
            `You answered ${answered} of ${questions.length} questions.\n\nSubmit this examination?`
        )) return;
    }

    submitting = true;
    $("submitExam").disabled = true;
    $("submitExam").textContent = "Submitting...";

    try {
        await apiRequest(
            `/online-exams/${encodeURIComponent(currentExam.id)}/submit`,
            {
                method: "POST",
                body: JSON.stringify({ answers })
            }
        );

        clearInterval(timerInterval);
        localStorage.removeItem(`campusos_exam_${currentExam.id}`);

        await loadResult(currentExam);

    } catch (error) {
        alert(error.message);

        if (error.status === 410) {
            localStorage.removeItem(`campusos_exam_${currentExam.id}`);
            clearInterval(timerInterval);
            setView("list");
            await loadExams();
        }
    } finally {
        submitting = false;
        $("submitExam").disabled = false;
        $("submitExam").textContent = "Submit Examination";
    }
}

async function loadResult(exam) {
    try {
        const data = await apiRequest(
            `/online-exams/${encodeURIComponent(exam.id)}/result`
        );

        const result = data.result;

        $("resultScore").textContent =
            `${result.score} / ${result.maxMarks}`;

        $("resultCorrect").textContent = result.correctCount;
        $("resultTotal").textContent = result.totalQuestions;

        const percentage = result.maxMarks > 0
            ? Math.round((result.score / result.maxMarks) * 100)
            : 0;

        $("resultPercentage").textContent = `${percentage}%`;

        $("resultMessage").textContent =
            `You scored ${percentage}% in this examination.`;

        setView("result");

    } catch (error) {
        alert(error.message);
    }
}

$("refreshExams").addEventListener("click", loadExams);

$("previousQuestion").addEventListener("click", () => {
    if (currentQuestion > 0) {
        currentQuestion--;
        renderQuestion();
    }
});

$("nextQuestion").addEventListener("click", () => {
    if (currentQuestion < questions.length - 1) {
        currentQuestion++;
        renderQuestion();
    }
});

$("submitExam").addEventListener("click", () => submitExam(false));

$("backToExams").addEventListener("click", async () => {
    setView("list");
    currentExam = null;
    await loadExams();
});

if (!token) {
    showMessage("Please log in to your Student Portal to view examinations.", true);
} else {
    loadExams();
}
