(() => {
    "use strict";

    const API_URL = window.location.origin;
    const token = sessionStorage.getItem("token");

    const form = document.getElementById("teacherNoticeForm");
    if (!form) return;

    const classSelect = document.getElementById("teacherNoticeClass");
    const sectionSelect = document.getElementById("teacherNoticeSection");
    const semesterSelect = document.getElementById("teacherNoticeSemester");
    const subjectSelect = document.getElementById("teacherNoticeSubject");

    const titleInput = document.getElementById("teacherNoticeTitle");
    const messageInput = document.getElementById("teacherNoticeMessage");

    const statusBox = document.getElementById("teacherNoticeStatus");
    const saveButton = document.getElementById("teacherNoticeSave");
    const historyBox = document.getElementById("teacherNoticeHistory");
    const refreshButton = document.getElementById("teacherNoticeRefresh");

    let assignments = [];
    let isSaving = false;

    function showStatus(message, type = "info") {
        statusBox.textContent = message;
        statusBox.dataset.type = type;
    }

    function resetSelect(select, placeholder) {
        select.innerHTML = "";

        const option = document.createElement("option");
        option.value = "";
        option.textContent = placeholder;

        select.appendChild(option);
    }

    function uniqueValues(items, field) {
        return [...new Set(
            items
                .map(item => String(item[field] || "").trim())
                .filter(Boolean)
        )].sort();
    }

    function populateSelect(select, values, placeholder) {
        resetSelect(select, placeholder);

        values.forEach(value => {
            const option = document.createElement("option");
            option.value = value;
            option.textContent = value;
            select.appendChild(option);
        });

        select.disabled = values.length === 0;
    }

    function getMatchingAssignments() {
        return assignments.filter(item =>
            String(item.className || "").trim() === classSelect.value &&
            String(item.section || "").trim() === sectionSelect.value &&
            String(item.semester || "").trim() === semesterSelect.value
        );
    }

    function loadSections() {
        const matching = assignments.filter(item =>
            String(item.className || "").trim() === classSelect.value
        );

        populateSelect(
            sectionSelect,
            uniqueValues(matching, "section"),
            "Select section"
        );

        resetSelect(semesterSelect, "Select semester");
        semesterSelect.disabled = true;

        resetSelect(subjectSelect, "All assigned subjects");
        subjectSelect.disabled = true;
    }

    function loadSemesters() {
        const matching = assignments.filter(item =>
            String(item.className || "").trim() === classSelect.value &&
            String(item.section || "").trim() === sectionSelect.value
        );

        populateSelect(
            semesterSelect,
            uniqueValues(matching, "semester"),
            "Select semester"
        );

        resetSelect(subjectSelect, "All assigned subjects");
        subjectSelect.disabled = true;
    }

    function loadSubjects() {
        const matching = getMatchingAssignments();

        populateSelect(
            subjectSelect,
            uniqueValues(matching, "subject"),
            "All assigned subjects"
        );

        subjectSelect.disabled = false;
    }

    async function apiRequest(path, options = {}) {
        if (!token) {
            throw new Error("Teacher login required. Please login again.");
        }

        const response = await fetch(`${API_URL}${path}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                ...(options.headers || {})
            }
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok) {
            throw new Error(data.message || "Request failed.");
        }

        return data;
    }

    async function loadAssignments() {
        try {
            const data = await apiRequest("/api/teacher/assignments");

            assignments = data.assignments || [];

            populateSelect(
                classSelect,
                uniqueValues(assignments, "className"),
                "Select assigned class"
            );

            if (assignments.length) {
                showStatus(
                    `${assignments.length} active assignments loaded. Select your target class.`,
                    "success"
                );
            } else {
                showStatus(
                    "No active student assignments found. Contact your administrator.",
                    "warning"
                );
            }
        } catch (error) {
            showStatus(error.message, "error");
        }
    }

    function createHistoryCard(item) {
        const card = document.createElement("article");
        card.className = "teacher-notice-history-card";

        const heading = document.createElement("h4");
        heading.textContent = item.title || "Untitled notice";

        const message = document.createElement("p");
        message.textContent = item.message || "";

        const audience = document.createElement("p");
        const target = item.audience || {};

        audience.textContent = [
            target.className,
            target.section,
            target.semester,
            target.subject
        ].filter(Boolean).join(" • ");

        const meta = document.createElement("p");
        meta.className = "teacher-notice-meta";

        const status = String(item.status || "draft").toUpperCase();
        const count = Number(item.recipientCount || 0);

        meta.textContent = `${status} • ${count} assigned students`;

        card.append(heading, message, audience, meta);

        if (item.status === "draft" || item.status === "failed") {
            const publishButton = document.createElement("button");

            publishButton.type = "button";
            publishButton.className = "teacher-notice-publish";
            publishButton.textContent = "📤 Publish Notice";

            publishButton.addEventListener("click", () => {
                publishNotice(item.id, item.title);
            });

            card.appendChild(publishButton);
        }

        return card;
    }

    async function loadHistory() {
        historyBox.textContent = "Loading notice history...";

        try {
            const data = await apiRequest("/api/teacher/announcements");

            const notices = data.announcements || [];

            historyBox.innerHTML = "";

            if (!notices.length) {
                historyBox.textContent = "No notices created yet.";
                return;
            }

            notices.forEach(item => {
                historyBox.appendChild(createHistoryCard(item));
            });
        } catch (error) {
            historyBox.textContent = error.message;
        }
    }

    form.addEventListener("submit", async event => {
        event.preventDefault();

        if (isSaving) return;

        const title = titleInput.value.trim();
        const message = messageInput.value.trim();

        const audience = {
            className: classSelect.value,
            section: sectionSelect.value,
            semester: semesterSelect.value,
            subject: subjectSelect.value
        };

        if (!title || !message) {
            showStatus("Enter a notice title and message.", "error");
            return;
        }

        if (
            !audience.className ||
            !audience.section ||
            !audience.semester
        ) {
            showStatus("Select class, section and semester.", "error");
            return;
        }

        const selectedAssignments = getMatchingAssignments().filter(item =>
            !audience.subject ||
            String(item.subject || "").trim() === audience.subject
        );

        if (!selectedAssignments.length) {
            showStatus("No matching assigned students found.", "error");
            return;
        }

        isSaving = true;
        saveButton.disabled = true;
        saveButton.textContent = "Saving...";

        try {
            const data = await apiRequest("/api/teacher/announcements", {
                method: "POST",
                body: JSON.stringify({
                    title,
                    message,
                    audience
                })
            });

            showStatus(
                `Draft saved successfully! ${data.recipientCount} assigned students are in the target group.`,
                "success"
            );

            form.reset();
            loadSections();
            await loadHistory();

        } catch (error) {
            showStatus(error.message, "error");
        } finally {
            isSaving = false;
            saveButton.disabled = false;
            saveButton.textContent = "💾 Save Draft";
        }
    });

    async function publishNotice(id, title) {
        const confirmed = window.confirm(
            `Publish "${title}" to your currently assigned students?`
        );

        if (!confirmed) return;

        try {
            showStatus("Publishing notice...", "info");

            const data = await apiRequest(
                `/api/teacher/announcements/${encodeURIComponent(id)}/publish`,
                { method: "POST" }
            );

            showStatus(
                `Notice published successfully to ${data.recipientCount} students!`,
                "success"
            );

            await loadHistory();

        } catch (error) {
            showStatus(error.message, "error");
        }
    }

    classSelect.addEventListener("change", loadSections);
    sectionSelect.addEventListener("change", loadSemesters);
    semesterSelect.addEventListener("change", loadSubjects);

    refreshButton.addEventListener("click", async () => {
        await loadAssignments();
        await loadHistory();
    });

    loadAssignments();
    loadHistory();

})();
