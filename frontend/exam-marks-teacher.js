const EXAM_API_URL = window.location.origin;
const examToken = sessionStorage.getItem("token");

const examAssignmentSelect = document.getElementById("examAssignment");
const examNameInput = document.getElementById("examName");
const examMaxMarksInput = document.getElementById("examMaxMarks");
const examStudentsList = document.getElementById("examStudentsList");
const examStudentCount = document.getElementById("examStudentCount");
const examSubmitButton = document.getElementById("submitExamMarksBtn");
const examStatus = document.getElementById("examMarksStatus");

let examAssignmentGroups = [];

function showExamStatus(message, type = "") {
    examStatus.textContent = message;
    examStatus.className = "exam-status";

    if (type) {
        examStatus.classList.add(type);
    }
}

function createExamOption(value, label) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = label;
    return option;
}

// GENERATE EXAMINATIONS FOR SEMESTERS 1 TO 8
function updateExamOptions(semesterValue) {
    examNameInput.replaceChildren(
        createExamOption("", "Select examination")
    );

    const value = String(semesterValue || "").trim().toLowerCase();

    const romanSemesters = {
        i: 1,
        ii: 2,
        iii: 3,
        iv: 4,
        v: 5,
        vi: 6,
        vii: 7,
        viii: 8
    };

    const wordSemesters = {
        first: 1,
        second: 2,
        third: 3,
        fourth: 4,
        fifth: 5,
        sixth: 6,
        seventh: 7,
        eighth: 8
    };

    let semesterNumber = 0;

    const numberMatch = value.match(/[1-8]/);

    if (numberMatch) {
        semesterNumber = Number(numberMatch[0]);
    } else {
        const wordMatch = value.match(
            /\b(first|second|third|fourth|fifth|sixth|seventh|eighth)\b/
        );

        if (wordMatch) {
            semesterNumber = wordSemesters[wordMatch[0]];
        } else {
            const romanMatch = value.match(
                /\b(viii|vii|vi|iv|v|iii|ii|i)\b/
            );

            if (romanMatch) {
                semesterNumber = romanSemesters[romanMatch[0]];
            }
        }
    }

    if (!semesterNumber) {
        console.warn("Could not identify semester:", semesterValue);
        return;
    }

    const exams = [
        `Sem ${semesterNumber} Internal 1`,
        `Sem ${semesterNumber} Internal 2`,
        `Sem ${semesterNumber} Internal 3`,
        `Sem Exam ${semesterNumber}`
    ];

    exams.forEach(exam => {
        examNameInput.appendChild(createExamOption(exam, exam));
    });
}

// LOAD TEACHER ASSIGNMENTS
async function loadExamAssignments() {
    if (!examToken) {
        examAssignmentSelect.replaceChildren(
            createExamOption("", "Please login again")
        );
        showExamStatus("Teacher login required.");
        return;
    }

    try {
        examAssignmentSelect.replaceChildren(
            createExamOption("", "Loading assignments...")
        );

        const response = await fetch(
            `${EXAM_API_URL}/api/teacher/assignments`,
            {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${examToken}`
                }
            }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to load assignments.");
        }

        const assignments = data.assignments || [];
        const groups = new Map();

        assignments.forEach(assignment => {
            if (!assignment.studentUid) return;

            const key = JSON.stringify([
                assignment.className || "",
                assignment.section || "",
                assignment.semester || "",
                assignment.subject || ""
            ]);

            if (!groups.has(key)) {
                groups.set(key, {
                    className: assignment.className || "",
                    section: assignment.section || "",
                    semester: assignment.semester || "",
                    subject: assignment.subject || "",
                    students: new Map()
                });
            }

            const group = groups.get(key);

            group.students.set(assignment.studentUid, {
                studentUid: assignment.studentUid,
                studentName: assignment.studentName || "Student",
                studentEmail: assignment.studentEmail || ""
            });
        });

        examAssignmentGroups = Array.from(groups.values());

        examAssignmentSelect.replaceChildren(
            createExamOption("", "Select class and subject")
        );

        examAssignmentGroups.forEach((group, index) => {
            const label =
                `${group.className} | Section ${group.section} | ` +
                `Semester ${group.semester} | ${group.subject}`;

            examAssignmentSelect.appendChild(
                createExamOption(String(index), label)
            );
        });

        if (examAssignmentGroups.length === 0) {
            examAssignmentSelect.replaceChildren(
                createExamOption("", "No valid assignments found")
            );

            showExamStatus(
                "No assigned students with valid student IDs were found."
            );
        } else {
            showExamStatus(
                `${examAssignmentGroups.length} assigned class/subject group(s) loaded.`,
                "success"
            );
        }

    } catch (error) {
        console.error("Exam assignments error:", error);

        examAssignmentSelect.replaceChildren(
            createExamOption("", "Could not load assignments")
        );

        showExamStatus(error.message, "error");
    }
}

// DISPLAY STUDENTS FOR SELECTED SUBJECT
function renderExamStudents() {
    const selectedIndex = examAssignmentSelect.value;

    examStudentsList.replaceChildren();
    examStudentCount.textContent = "0 students";

    if (selectedIndex === "") {
        const empty = document.createElement("div");
        empty.className = "exam-empty";
        empty.textContent = "Select an assigned subject to load students.";
        examStudentsList.appendChild(empty);
        return;
    }

    const group = examAssignmentGroups[Number(selectedIndex)];

    if (!group) return;

    const students = Array.from(group.students.values());

    if (students.length === 0) {
        const empty = document.createElement("div");
        empty.className = "exam-empty";
        empty.textContent = "No students found in this assignment.";
        examStudentsList.appendChild(empty);
        return;
    }

    examStudentCount.textContent = `${students.length} students`;

    const table = document.createElement("table");
    table.className = "exam-table";

    const thead = document.createElement("thead");
    const headingRow = document.createElement("tr");

    ["Student Name", "Email", "Marks Obtained"].forEach(label => {
        const th = document.createElement("th");
        th.textContent = label;
        headingRow.appendChild(th);
    });

    thead.appendChild(headingRow);

    const tbody = document.createElement("tbody");

    students.forEach(student => {
        const row = document.createElement("tr");

        const nameCell = document.createElement("td");
        nameCell.textContent = student.studentName;

        const emailCell = document.createElement("td");
        emailCell.textContent = student.studentEmail || "Not available";

        const marksCell = document.createElement("td");
        const marksInput = document.createElement("input");

        marksInput.type = "number";
        marksInput.className = "exam-marks-input";
        marksInput.min = "0";
        marksInput.step = "0.01";
        marksInput.placeholder = "Enter marks";
        marksInput.required = true;
        marksInput.dataset.studentUid = student.studentUid;
        marksInput.setAttribute(
            "aria-label",
            `Marks for ${student.studentName}`
        );

        marksCell.appendChild(marksInput);

        row.append(nameCell, emailCell, marksCell);
        tbody.appendChild(row);
    });

    table.append(thead, tbody);
    examStudentsList.appendChild(table);

    showExamStatus(
        `${students.length} student(s) loaded. Enter marks for everyone before submitting.`
    );
}

// UPDATE MARKS INPUT LIMIT
examMaxMarksInput.addEventListener("input", () => {
    const maximum = Number(examMaxMarksInput.value);

    document.querySelectorAll(".exam-marks-input").forEach(input => {
        input.max = maximum > 0 ? String(maximum) : "10000";
    });
});

// ASSIGNMENT SELECTION
examAssignmentSelect.addEventListener("change", () => {
    const selectedIndex = examAssignmentSelect.value;
    const group = examAssignmentGroups[Number(selectedIndex)];

    updateExamOptions(group ? group.semester : "");
    renderExamStudents();
});

// SUBMIT EXAM MARKS
examSubmitButton.addEventListener("click", async () => {
    if (!examToken) {
        showExamStatus("Please login again as a teacher.", "error");
        return;
    }

    const selectedIndex = examAssignmentSelect.value;
    const group = examAssignmentGroups[Number(selectedIndex)];

    if (selectedIndex === "" || !group) {
        showExamStatus("Please select an assigned class and subject.", "error");
        return;
    }

    const examName = examNameInput.value.trim();
    const maxMarks = Number(examMaxMarksInput.value);

    if (!examName) {
        showExamStatus("Please enter the examination name.", "error");
        examNameInput.focus();
        return;
    }

    if (!Number.isFinite(maxMarks) || maxMarks <= 0 || maxMarks > 10000) {
        showExamStatus("Maximum marks must be between 1 and 10000.", "error");
        examMaxMarksInput.focus();
        return;
    }

    const marksInputs = Array.from(
        document.querySelectorAll(".exam-marks-input")
    );

    if (marksInputs.length === 0) {
        showExamStatus("No students are available for marks entry.", "error");
        return;
    }

    const entries = [];

    for (const input of marksInputs) {
        const value = input.value.trim();
        const marks = Number(value);

        if (
            value === "" ||
            !Number.isFinite(marks) ||
            marks < 0 ||
            marks > maxMarks
        ) {
            showExamStatus(
                "Enter valid marks for every student. Marks cannot exceed maximum marks.",
                "error"
            );
            input.focus();
            return;
        }

        entries.push({
            studentUid: input.dataset.studentUid,
            marks
        });
    }

    const payload = {
        className: group.className,
        section: group.section,
        semester: group.semester,
        subject: group.subject,
        examName,
        maxMarks,
        entries
    };

    examSubmitButton.disabled = true;
    showExamStatus("Submitting marks for administrator approval...");

    try {
        const response = await fetch(
            `${EXAM_API_URL}/api/exam-marks/submit`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${examToken}`
                },
                body: JSON.stringify(payload)
            }
        );

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Marks submission failed.");
        }

        showExamStatus(
            "Marks submitted successfully! They are now waiting for administrator approval.",
            "success"
        );

        examNameInput.value = "";
        examMaxMarksInput.value = "";

        document.querySelectorAll(".exam-marks-input").forEach(input => {
            input.value = "";
        });

    } catch (error) {
        console.error("Exam marks submission error:", error);
        showExamStatus(error.message, "error");
    } finally {
        examSubmitButton.disabled = false;
    }
});

// INITIAL LOAD
loadExamAssignments();
