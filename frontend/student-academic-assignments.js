(() => {
    "use strict";

    const API = window.location.origin;
    const token = sessionStorage.getItem("token");

    const $ = id => document.getElementById(id);

    const list = $("assignmentList");
    const statusMessage = $("assignmentStatus");
    const filter = $("assignmentFilter");
    const panel = $("submissionPanel");
    const form = $("submissionForm");
    const submitButton = $("submitAssignmentBtn");

    let assignments = [];
    let selectedAssignment = null;

    function makeElement(tag, className, content) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (content !== undefined) node.textContent = content;
        return node;
    }

    async function api(url, options = {}) {
        const response = await fetch(`${API}${url}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(options.body && !(options.body instanceof FormData) ? { "Content-Type": "application/json" } : {}),
                ...options.headers
            }
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to complete the request.");
        }

        return data;
    }

    function openProtectedPdf(path) {
        const tab = window.open("about:blank", "_blank");
        api(path)
            .then(data => {
                if (!data.url) throw new Error("PDF link was not returned.");
                if (tab) tab.location.replace(data.url);
                else window.location.href = data.url;
            })
            .catch(error => {
                if (tab) tab.close();
                alert(error.message);
            });
    }

    function formatDate(value) {
        const date = new Date(value);
        return Number.isFinite(date.getTime())
            ? date.toLocaleString()
            : "Date unavailable";
    }

    function isOverdue(item) {
        return !item.submission &&
            new Date(item.dueAt).getTime() < Date.now();
    }

    function getStatus(item) {
        if (item.submission?.status === "evaluated") return "evaluated";
        if (item.submission) return "submitted";
        if (isOverdue(item)) return "overdue";
        return "pending";
    }

    function updateStats() {
        $("totalCount").textContent = assignments.length;
        $("pendingCount").textContent =
            assignments.filter(item => getStatus(item) === "pending").length;
        $("submittedCount").textContent =
            assignments.filter(item =>
                ["submitted", "evaluated"].includes(getStatus(item))
            ).length;
        $("overdueCount").textContent =
            assignments.filter(item => getStatus(item) === "overdue").length;
    }

    function showEvaluation(item, card) {
        if (item.submission?.status !== "evaluated") return;

        const evaluation = makeElement("div", "evaluation-box");
        evaluation.appendChild(makeElement(
            "strong",
            "",
            `Marks: ${item.submission.marks ?? "Not available"} / ${item.maxMarks}`
        ));
        evaluation.appendChild(makeElement(
            "p",
            "",
            `Teacher feedback: ${item.submission.feedback || "No feedback provided."}`
        ));
        card.appendChild(evaluation);
    }

    function openSubmission(item) {
        selectedAssignment = item;

        $("submissionTitle").textContent = item.title;
        $("submissionSubject").textContent =
            `${item.subject} · Deadline: ${formatDate(item.dueAt)}`;
        $("submissionInstructions").textContent = item.instructions;
        const questionButton = $("downloadQuestionPdf");
        questionButton.hidden = !item.questionPdfAvailable;
        questionButton.onclick = () =>
            openProtectedPdf(`/api/homework/${encodeURIComponent(item.id)}/question-pdf`);

        $("submissionText").value = "";
        $("attachmentUrl").value = "";
        $("submissionStatus").textContent = "";

        panel.hidden = false;
        panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    function renderAssignments() {
        list.replaceChildren();

        const selectedFilter = filter.value;
        const visible = assignments.filter(item =>
            selectedFilter === "all" ||
            getStatus(item) === selectedFilter
        );

        if (!visible.length) {
            list.appendChild(makeElement(
                "div",
                "empty-state",
                assignments.length
                    ? "No assignments match this filter."
                    : "No homework has been assigned to you yet."
            ));
            return;
        }

        visible.forEach(item => {
            const state = getStatus(item);
            const card = makeElement("article", "assignment-card");

            card.appendChild(makeElement(
                "span",
                "assignment-subject",
                item.subject
            ));
            card.appendChild(makeElement("h3", "", item.title));
            card.appendChild(makeElement(
                "p",
                "",
                `Teacher: ${item.teacherName || "Not specified"}`
            ));
            card.appendChild(makeElement(
                "p",
                "",
                `${item.className} · Section ${item.section} · Semester ${item.semester}`
            ));
            card.appendChild(makeElement(
                "p",
                "",
                `Deadline: ${formatDate(item.dueAt)}`
            ));
            card.appendChild(makeElement(
                "p",
                "",
                `Maximum marks: ${item.maxMarks}`
            ));

            const badge = makeElement(
                "span",
                `assignment-badge ${state}`,
                state === "evaluated" ? "Evaluated" :
                state === "submitted" ? "Submitted" :
                state === "overdue" ? "Overdue" : "Pending"
            );
            card.appendChild(badge);

            const actions = makeElement("div", "assignment-actions");

            if (item.questionPdfAvailable) {
                const questionPdfButton = makeElement("button", "", "Download Question PDF");
                questionPdfButton.type = "button";
                questionPdfButton.addEventListener("click", () =>
                    openProtectedPdf(`/api/homework/${encodeURIComponent(item.id)}/question-pdf`)
                );
                actions.appendChild(questionPdfButton);
            }

            if (!item.submission) {
                const submit = makeElement(
                    "button",
                    "",
                    state === "overdue" ? "Submit Late Assignment" : "Submit Assignment"
                );
                submit.type = "button";
                submit.addEventListener("click", () => openSubmission(item));
                actions.appendChild(submit);
            } else {
                actions.appendChild(makeElement(
                    "span",
                    "",
                    `Submitted: ${formatDate(item.submission.submittedAt)}`
                ));
            }

            card.appendChild(actions);
            showEvaluation(item, card);
            list.appendChild(card);
        });
    }

    async function loadAssignments() {
        if (!token) {
            statusMessage.textContent = "Please log in as a student to view assignments.";
            return;
        }

        statusMessage.textContent = "Loading your assignments...";
        list.replaceChildren();

        try {
            const data = await api("/api/homework/student");
            assignments = data.homework || [];

            updateStats();
            renderAssignments();

            statusMessage.textContent = assignments.length
                ? `${assignments.length} assignment(s) loaded successfully.`
                : "No assignments are currently available.";
        } catch (error) {
            statusMessage.textContent = error.message;
            list.appendChild(makeElement(
                "div",
                "empty-state",
                "Unable to load assignments. Please refresh or log in again."
            ));
        }
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (!selectedAssignment) return;

        const text = $("submissionText").value.trim();
        const attachmentUrl = $("attachmentUrl").value.trim();
        const answerPdf = $("submissionAnswerPdf").files[0];

        if (
            !answerPdf ||
            !/\.pdf$/i.test(answerPdf.name) ||
            answerPdf.size > 10 * 1024 * 1024 ||
            (answerPdf.type && !["application/pdf", "application/octet-stream"].includes(answerPdf.type))
        ) {
            $("submissionStatus").textContent = "Choose a valid answer PDF (maximum 10 MB).";
            return;
        }

        if (attachmentUrl) {
            try {
                const url = new URL(attachmentUrl);
                if (url.protocol !== "https:") throw new Error();
            } catch {
                $("submissionStatus").textContent =
                    "Please enter a valid HTTPS attachment link.";
                return;
            }
        }

        submitButton.disabled = true;
        $("submissionStatus").textContent = "Submitting your assignment...";

        try {
            const formData = new FormData();
            formData.append("answerPdf", answerPdf);
            formData.append("text", text);
            formData.append("attachmentUrl", attachmentUrl);

            const result = await api(
                `/api/homework/${encodeURIComponent(selectedAssignment.id)}/submit-pdf`,
                {
                    method: "POST",
                    body: formData
                }
            );

            $("submissionStatus").textContent =
                result.message || "Assignment submitted successfully.";

            selectedAssignment = null;
            form.reset();

            await loadAssignments();

            panel.hidden = true;
            $("assignmentWorkspace").scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        } catch (error) {
            $("submissionStatus").textContent = error.message;
        } finally {
            submitButton.disabled = false;
        }
    });

    $("refreshAssignments").addEventListener("click", loadAssignments);
    $("closeSubmission").addEventListener("click", () => {
        panel.hidden = true;
        selectedAssignment = null;
    });

    filter.addEventListener("change", renderAssignments);

    loadAssignments();
})();
