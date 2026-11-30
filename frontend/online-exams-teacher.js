/* CAMPUSOS - TEACHER ONLINE EXAMINATIONS */

(() => {
    "use strict";

    const API = window.location.origin;
    const token = sessionStorage.getItem("token");

    const $ = id => document.getElementById(id);

    const form = $("onlineExamCreateForm");
    const assignmentSelect = $("onlineExamAssignment");
    const questionsContainer = $("onlineExamQuestions");
    const questionCount = $("onlineExamQuestionCount");
    const status = $("onlineExamFormStatus");
    const list = $("onlineExamList");
    const results = $("onlineExamResults");

    if (!form || !assignmentSelect || !questionsContainer) return;

    let assignments = [];
    let questions = [];
    let exams = [];

    function showStatus(message, type = "") {
        status.textContent = message;
        status.className = type;
    }

    async function api(path, options = {}) {
        if (!token) throw new Error("Teacher login required. Please log in again.");

        const response = await fetch(`${API}${path}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                ...(options.headers || {})
            }
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Request failed.");
        }

        return data;
    }

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[char]);
    }

    function renderAssignmentOptions() {
        assignmentSelect.replaceChildren();

        const placeholder = document.createElement("option");
        placeholder.value = "";
        placeholder.textContent = "Select assigned class and subject";
        assignmentSelect.appendChild(placeholder);

        assignments.forEach((assignment, index) => {
            const option = document.createElement("option");
            option.value = String(index);
            option.textContent =
                `${assignment.className} | ${assignment.section} | ` +
                `Sem ${assignment.semester} | ${assignment.subject}`;

            assignmentSelect.appendChild(option);
        });

        if (!assignments.length) {
            placeholder.textContent = "No active assignments available";
        }
    }

    async function loadAssignments() {
        try {
            const data = await api("/api/teacher/assignments");
            const groups = new Map();

            (data.assignments || []).forEach(item => {
                const key = JSON.stringify([
                    item.className,
                    item.section,
                    item.semester,
                    item.subject
                ]);

                if (!groups.has(key)) {
                    groups.set(key, {
                        className: item.className,
                        section: item.section,
                        semester: item.semester,
                        subject: item.subject
                    });
                }
            });

            assignments = [...groups.values()];
            renderAssignmentOptions();

        } catch (error) {
            assignmentSelect.innerHTML =
                '<option value="">Unable to load assignments</option>';
            showStatus(error.message, "error");
        }
    }

    function updateQuestionCount() {
        questionCount.textContent =
            `${questions.length} Question${questions.length === 1 ? "" : "s"}`;
    }

    function renderQuestions() {
        questionsContainer.replaceChildren();

        questions.forEach((question, index) => {
            const card = document.createElement("div");
            card.className = "online-question-card";

            const top = document.createElement("div");
            top.className = "online-question-top";

            const title = document.createElement("span");
            title.textContent = `QUESTION ${index + 1}`;

            const remove = document.createElement("button");
            remove.type = "button";
            remove.className = "online-question-remove";
            remove.textContent = "Remove";
            remove.addEventListener("click", () => {
                questions.splice(index, 1);
                renderQuestions();
            });

            top.append(title, remove);

            const questionLabel = document.createElement("label");
            questionLabel.textContent = "Question";

            const questionInput = document.createElement("input");
            questionInput.type = "text";
            questionInput.maxLength = 1000;
            questionInput.required = true;
            questionInput.placeholder = "Enter your question";
            questionInput.value = question.text;

            questionInput.addEventListener("input", () => {
                question.text = questionInput.value;
            });

            questionLabel.appendChild(questionInput);
            card.append(top, questionLabel);

            const optionGrid = document.createElement("div");
            optionGrid.className = "online-question-options";

            question.options.forEach((value, optionIndex) => {
                const label = document.createElement("label");
                label.textContent = `Option ${optionIndex + 1}`;

                const input = document.createElement("input");
                input.type = "text";
                input.maxLength = 300;
                input.required = true;
                input.placeholder = `Enter option ${optionIndex + 1}`;
                input.value = value;

                input.addEventListener("input", () => {
                    question.options[optionIndex] = input.value;
                });

                label.appendChild(input);
                optionGrid.appendChild(label);
            });

            const answerLabel = document.createElement("label");
            answerLabel.textContent = "Correct Answer";

            const answerSelect = document.createElement("select");

            question.options.forEach((_, optionIndex) => {
                const option = document.createElement("option");
                option.value = String(optionIndex);
                option.textContent = `Option ${optionIndex + 1}`;
                answerSelect.appendChild(option);
            });

            answerSelect.value = String(question.correctOptionIndex);
            answerSelect.addEventListener("change", () => {
                question.correctOptionIndex = Number(answerSelect.value);
            });

            answerLabel.appendChild(answerSelect);

            const marksLabel = document.createElement("label");
            marksLabel.textContent = "Marks";

            const marksInput = document.createElement("input");
            marksInput.type = "number";
            marksInput.min = "1";
            marksInput.max = "100";
            marksInput.value = String(question.marks);
            marksInput.required = true;

            marksInput.addEventListener("input", () => {
                question.marks = Number(marksInput.value);
            });

            marksLabel.appendChild(marksInput);

            card.append(optionGrid, answerLabel, marksLabel);
            questionsContainer.appendChild(card);
        });

        updateQuestionCount();
    }

    function addQuestion() {
        if (questions.length >= 100) {
            showStatus("Maximum 100 questions allowed.", "error");
            return;
        }

        questions.push({
            text: "",
            options: ["", "", "", ""],
            correctOptionIndex: 0,
            marks: 1
        });

        renderQuestions();
    }

    function validateExam() {
        if (!assignments.length) {
            throw new Error("No active teacher assignments available.");
        }

        if (assignmentSelect.value === "") {
            throw new Error("Select your assigned class and subject.");
        }

        if (!questions.length) {
            throw new Error("Add at least one MCQ question.");
        }

        for (let i = 0; i < questions.length; i++) {
            const q = questions[i];

            if (!q.text.trim()) {
                throw new Error(`Enter Question ${i + 1}.`);
            }

            if (q.options.length < 2 || q.options.length > 6 ||
                q.options.some(option => !option.trim())) {
                throw new Error(`Complete all options in Question ${i + 1}.`);
            }

            if (!Number.isInteger(q.correctOptionIndex) ||
                q.correctOptionIndex < 0 ||
                q.correctOptionIndex >= q.options.length) {
                throw new Error(`Select the correct answer for Question ${i + 1}.`);
            }

            if (!Number.isInteger(q.marks) || q.marks < 1 || q.marks > 100) {
                throw new Error(`Enter valid marks for Question ${i + 1}.`);
            }
        }

        const startAt = new Date($("onlineExamStart").value);
        const endAt = new Date($("onlineExamEnd").value);
        const duration = Number($("onlineExamDuration").value);

        if (!Number.isFinite(startAt.getTime()) ||
            !Number.isFinite(endAt.getTime()) ||
            endAt <= startAt) {
            throw new Error("End time must be after start time.");
        }

        if (!Number.isInteger(duration) || duration < 1 || duration > 240) {
            throw new Error("Duration must be between 1 and 240 minutes.");
        }

        return {
            assignment: assignments[Number(assignmentSelect.value)],
            startAt,
            endAt,
            duration
        };
    }

    async function publishExam(event) {
        event.preventDefault();
        showStatus("");

        const publishButton = $("onlineExamPublishBtn");
        publishButton.disabled = true;

        try {
            const valid = validateExam();
            const assignment = valid.assignment;

            const payload = {
                title: $("onlineExamTitle").value.trim(),
                description: $("onlineExamDescription").value.trim(),
                className: assignment.className,
                section: assignment.section,
                semester: assignment.semester,
                subject: assignment.subject,
                durationMinutes: valid.duration,
                startAt: valid.startAt.toISOString(),
                endAt: valid.endAt.toISOString(),
                questions: questions.map(q => ({
                    text: q.text.trim(),
                    options: q.options.map(option => option.trim()),
                    correctOptionIndex: q.correctOptionIndex,
                    marks: q.marks
                }))
            };

            await api("/api/online-exams", {
                method: "POST",
                body: JSON.stringify(payload)
            });

            showStatus("Examination published successfully!");
            form.reset();
            questions = [];
            renderQuestions();

            await loadExams();

        } catch (error) {
            showStatus(error.message, "error");
        } finally {
            publishButton.disabled = false;
        }
    }

    async function loadExams() {
        try {
            const data = await api("/api/online-exams/teacher");
            exams = data.exams || [];

            $("onlineExamTotal").textContent = exams.length;
            $("onlineExamPublished").textContent =
                exams.filter(exam => exam.status === "published").length;

            list.replaceChildren();

            if (!exams.length) {
                list.textContent = "No examinations created yet.";
                return;
            }

            exams.forEach(exam => {
                const card = document.createElement("div");
                card.className = "online-exam-item";

                const heading = document.createElement("h4");
                heading.textContent = exam.title;

                const details = document.createElement("p");
                details.className = "online-exam-muted";
                details.textContent =
                    `${exam.subject} | ${exam.className} | ` +
                    `Section ${exam.section} | Semester ${exam.semester}`;

                const button = document.createElement("button");
                button.type = "button";
                button.textContent = "View Results";
                button.addEventListener("click", () => loadResults(exam.id));

                card.append(heading, details, button);
                list.appendChild(card);
            });

        } catch (error) {
            list.textContent = error.message;
        }
    }

    async function loadResults(examId) {
        results.textContent = "Loading student results...";

        try {
            const data = await api(
                `/api/online-exams/${encodeURIComponent(examId)}/results`
            );

            const submissions = data.results || [];
            $("onlineExamAttempts").textContent = submissions.length;

            results.replaceChildren();

            if (!submissions.length) {
                results.textContent = "No students have submitted this test yet.";
                return;
            }

            submissions.forEach(attempt => {
                const row = document.createElement("div");
                row.className = "online-exam-item";

                const name = document.createElement("strong");
                name.textContent = attempt.studentEmail || "Student";

                const score = document.createElement("p");
                score.textContent =
                    `Score: ${attempt.score ?? 0} / ${attempt.maxMarks ?? 0}`;

                const state = document.createElement("p");
                state.className = "online-exam-muted";
                state.textContent = attempt.status || "Submitted";

                row.append(name, score, state);
                results.appendChild(row);
            });

        } catch (error) {
            results.textContent = error.message;
        }
    }

    $("onlineExamAddQuestion").addEventListener("click", addQuestion);
    $("onlineExamRefresh").addEventListener("click", loadExams);
    form.addEventListener("submit", publishExam);

    if (!token) {
        showStatus("Teacher login required. Please log in again.", "error");
        assignmentSelect.innerHTML =
            '<option value="">Please log in again</option>';
    } else {
        loadAssignments();
        loadExams();
    }

    console.log("CampusOS Teacher Online Examinations loaded.");
})();
