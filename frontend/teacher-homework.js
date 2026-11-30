(() => {
    "use strict";

    const API = window.location.origin;
    const token = sessionStorage.getItem("token");

    const $ = id => document.getElementById(id);

    const form = $("homeworkForm");
    if (!form) return;

    const classSelect = $("homeworkClass");
    const sectionSelect = $("homeworkSection");
    const semesterSelect = $("homeworkSemester");
    const subjectSelect = $("homeworkSubject");
    const status = $("homeworkStatus");
    const list = $("homeworkList");
    const refreshBtn = $("refreshHomeworkBtn");
    const publishBtn = $("publishHomeworkBtn");

    let assignments = [];
    let homeworkItems = [];

    async function request(url, options = {}) {
        const response = await fetch(`${API}${url}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(options.body ? { "Content-Type": "application/json" } : {}),
                ...options.headers
            }
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Request failed.");
        }

        return data;
    }

    function setOptions(select, values, placeholder) {
        select.replaceChildren();

        const first = document.createElement("option");
        first.value = "";
        first.textContent = placeholder;
        select.appendChild(first);

        [...new Set(values.filter(Boolean))].sort().forEach(value => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = value;
            select.appendChild(option);
        });

        select.disabled = values.length === 0;
    }

    function matchingAssignments(level) {
        return assignments.filter(item => {
            if (level >= 1 && item.className !== classSelect.value) return false;
            if (level >= 2 && item.section !== sectionSelect.value) return false;
            if (level >= 3 && item.semester !== semesterSelect.value) return false;
            return true;
        });
    }

    function updateSections() {
        setOptions(
            sectionSelect,
            matchingAssignments(1).map(item => item.section),
            "Select section"
        );
        setOptions(semesterSelect, [], "Select semester");
        setOptions(subjectSelect, [], "Select subject");
    }

    function updateSemesters() {
        setOptions(
            semesterSelect,
            matchingAssignments(2).map(item => item.semester),
            "Select semester"
        );
        setOptions(subjectSelect, [], "Select subject");
    }

    function updateSubjects() {
        setOptions(
            subjectSelect,
            matchingAssignments(3).map(item => item.subject),
            "Select subject"
        );
    }

    classSelect.addEventListener("change", updateSections);
    sectionSelect.addEventListener("change", updateSemesters);
    semesterSelect.addEventListener("change", updateSubjects);

    function formatDate(value) {
        const date = new Date(value);
        return Number.isFinite(date.getTime())
            ? date.toLocaleString()
            : "Date unavailable";
    }

    function element(tag, className, content) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (content !== undefined) node.textContent = content;
        return node;
    }

    async function loadAssignments() {
        const data = await request("/api/teacher/assignments");

        assignments = (data.assignments || []).filter(item =>
            item.status === "active" &&
            item.className &&
            item.section &&
            item.semester &&
            item.subject
        );

        setOptions(
            classSelect,
            assignments.map(item => item.className),
            "Select assigned class"
        );

        status.textContent = assignments.length
            ? "Your assigned classes are ready."
            : "No active class assignments found.";
    }

    async function loadHomework() {
        list.replaceChildren(element("p", "", "Loading published homework..."));

        try {
            const data = await request("/api/homework/teacher");
            homeworkItems = data.homework || [];
            list.replaceChildren();

            if (!homeworkItems.length) {
                list.appendChild(element(
                    "p",
                    "",
                    "No homework published yet. Create your first homework using the form."
                ));
                return;
            }

            homeworkItems.sort((a, b) =>
                new Date(a.dueAt) - new Date(b.dueAt)
            );

            homeworkItems.forEach(item => {
                const card = element("article", "homework-item");
                card.appendChild(element("h4", "", item.title));
                card.appendChild(element(
                    "p",
                    "",
                    `${item.subject} · ${item.className} · Section ${item.section}`
                ));
                card.appendChild(element(
                    "p",
                    "",
                    `Semester: ${item.semester}`
                ));
                card.appendChild(element(
                    "p",
                    "",
                    `Deadline: ${formatDate(item.dueAt)}`
                ));
                card.appendChild(element(
                    "p",
                    "",
                    `Maximum marks: ${item.maxMarks}`
                ));
                card.appendChild(element(
                    "p",
                    "",
                    item.instructions
                ));

                const button = element(
                    "button",
                    "",
                    "View Student Submissions"
                );

                button.type = "button";
                button.addEventListener("click", () =>
                    loadSubmissions(item)
                );

                card.appendChild(button);
                list.appendChild(card);
            });
        } catch (error) {
            list.replaceChildren(element("p", "", error.message));
        }
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (!token) {
            status.textContent = "Please log in again.";
            return;
        }

        const dueValue = $("homeworkDueAt").value;
        const dueDate = new Date(dueValue);

        if (!Number.isFinite(dueDate.getTime())) {
            status.textContent = "Please choose a valid deadline.";
            return;
        }

        const details = {
            className: classSelect.value,
            section: sectionSelect.value,
            semester: semesterSelect.value,
            subject: subjectSelect.value,
            title: $("homeworkTitle").value.trim(),
            instructions: $("homeworkInstructions").value.trim(),
            dueAt: dueDate.toISOString(),
            maxMarks: Number($("homeworkMaxMarks").value)
        };

        if (
            !details.className ||
            !details.section ||
            !details.semester ||
            !details.subject ||
            !details.title ||
            !details.instructions ||
            !Number.isInteger(details.maxMarks) ||
            details.maxMarks < 1 ||
            details.maxMarks > 1000
        ) {
            status.textContent = "Please complete all homework fields correctly.";
            return;
        }

        publishBtn.disabled = true;
        status.textContent = "Publishing homework...";

        try {
            const data = await request("/api/homework", {
                method: "POST",
                body: JSON.stringify(details)
            });

            status.textContent = data.message;
            form.reset();
            updateSections();
            await loadHomework();
        } catch (error) {
            status.textContent = error.message;
        } finally {
            publishBtn.disabled = false;
        }
    });

    async function loadSubmissions(item) {
        const panel = $("homeworkSubmissions");
        const container = $("homeworkSubmissionsList");

        panel.hidden = false;
        container.replaceChildren(
            element("p", "", "Loading student submissions...")
        );

        try {
            const data = await request(
                `/api/homework/${encodeURIComponent(item.id)}/submissions`
            );

            container.replaceChildren();

            if (!data.submissions.length) {
                container.appendChild(element(
                    "p",
                    "",
                    "No students have submitted this homework yet."
                ));
                return;
            }

            const assignedStudents = new Map(
                assignments.map(student => [
                    student.studentUid,
                    student.studentName || "Student"
                ])
            );

            data.submissions.forEach(submission => {
                const card = element("article", "homework-submission");
                const name = assignedStudents.get(submission.studentUid) ||
                    "Student";

                card.appendChild(element("h4", "", name));
                card.appendChild(element(
                    "p",
                    "",
                    `Status: ${submission.status}`
                ));
                card.appendChild(element(
                    "p",
                    "",
                    `Submitted: ${formatDate(submission.submittedAt)}`
                ));

                if (submission.text) {
                    const text = element("p", "", submission.text);
                    text.style.whiteSpace = "pre-wrap";
                    card.appendChild(text);
                }

                if (submission.attachmentUrl) {
                    try {
                        const url = new URL(submission.attachmentUrl);
                        if (url.protocol === "https:") {
                            const link = element("a", "", "Open attachment");
                            link.href = url.href;
                            link.target = "_blank";
                            link.rel = "noopener noreferrer";
                            card.appendChild(link);
                        }
                    } catch {}
                }

                if (submission.status === "evaluated") {
                    card.appendChild(element(
                        "p",
                        "",
                        `Marks: ${submission.marks}/${item.maxMarks}`
                    ));
                    card.appendChild(element(
                        "p",
                        "",
                        `Feedback: ${submission.feedback || "No feedback"}`
                    ));
                } else {
                    const evaluation = element("div", "homework-evaluation");
                    const marks = element("input");
                    marks.type = "number";
                    marks.min = "0";
                    marks.max = String(item.maxMarks);
                    marks.step = "0.5";
                    marks.placeholder = `Marks out of ${item.maxMarks}`;
                    marks.required = true;

                    const feedback = element("textarea");
                    feedback.maxLength = 5000;
                    feedback.placeholder = "Teacher feedback (optional)";

                    const save = element("button", "", "Save Evaluation");
                    save.type = "button";

                    save.addEventListener("click", async () => {
                        const score = Number(marks.value);

                        if (
                            marks.value === "" ||
                            !Number.isFinite(score) ||
                            score < 0 ||
                            score > item.maxMarks
                        ) {
                            alert(`Enter marks between 0 and ${item.maxMarks}.`);
                            return;
                        }

                        save.disabled = true;

                        try {
                            const result = await request(
                                `/api/homework/${encodeURIComponent(item.id)}/submissions/${encodeURIComponent(submission.studentUid)}`,
                                {
                                    method: "PATCH",
                                    body: JSON.stringify({
                                        marks: score,
                                        feedback: feedback.value.trim()
                                    })
                                }
                            );

                            alert(result.message);
                            await loadSubmissions(item);
                        } catch (error) {
                            alert(error.message);
                            save.disabled = false;
                        }
                    });

                    evaluation.append(marks, feedback, save);
                    card.appendChild(evaluation);
                }

                container.appendChild(card);
            });
        } catch (error) {
            container.replaceChildren(element("p", "", error.message));
        }
    }

    refreshBtn.addEventListener("click", loadHomework);

    async function initialise() {
        if (!token) {
            status.textContent = "Please log in as a teacher.";
            return;
        }

        try {
            await loadAssignments();
            await loadHomework();
        } catch (error) {
            status.textContent = error.message;
        }
    }

    initialise();
})();
