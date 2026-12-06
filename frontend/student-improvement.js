(() => {
  "use strict";

  const API = window.location.origin;
  const token = sessionStorage.getItem("token");

  const $ = id => document.getElementById(id);

  let results = [];
  let attendanceRecords = [];
  let homework = [];

  function element(tag, className, content) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content !== undefined) node.textContent = content;
    return node;
  }

  async function api(url) {
    const response = await fetch(`${API}${url}`, {
      headers: {
        Authorization: `Bearer ${token}`
      }
    });

    let data;

    try {
      data = await response.json();
    } catch {
      throw new Error("Invalid response from the server.");
    }

    if (!response.ok || !data.success) {
      throw new Error(data.message || "Unable to load academic data.");
    }

    return data;
  }

  function setEmpty(container, message) {
    container.replaceChildren(
      element("p", "empty-state", message)
    );
  }

  function formatDate(value) {
    if (!value) return "Date unavailable";

    const date = new Date(value);

    return Number.isFinite(date.getTime())
      ? date.toLocaleDateString()
      : "Date unavailable";
  }

  function percentage(value) {
    return `${Math.round(value * 10) / 10}%`;
  }

  function addProgress(parent, value) {
    const track = element("div", "progress-track");
    const fill = element("div", "progress-fill");

    fill.style.width = `${Math.max(0, Math.min(100, value))}%`;

    track.appendChild(fill);
    parent.appendChild(track);
  }

  function addDataRow(parent, title, description, value, progress) {
    const row = element("div", "data-row");
    const main = element("div", "data-main");

    main.appendChild(element("strong", "", title));
    main.appendChild(element("small", "", description));

    if (Number.isFinite(progress)) {
      addProgress(main, progress);
    }

    row.appendChild(main);
    row.appendChild(element("div", "data-value", value));

    parent.appendChild(row);
  }

  function getSubjectGroups() {
    const groups = new Map();

    function getGroup(subject) {
      const name = String(subject || "Unspecified subject").trim();
      const key = name.toLowerCase();

      if (!groups.has(key)) {
        groups.set(key, {
          name,
          marks: [],
          attendance: [],
          homework: []
        });
      }

      return groups.get(key);
    }

    results.forEach(item => getGroup(item.subject).marks.push(item));

    attendanceRecords.forEach(item =>
      getGroup(item.subject).attendance.push(item)
    );

    homework.forEach(item => getGroup(item.subject).homework.push(item));

    return groups;
  }

  function getExamAverage() {
    let obtained = 0;
    let maximum = 0;

    results.forEach(item => {
      const marks = Number(item.marks);
      const maxMarks = Number(item.maxMarks);

      if (
        Number.isFinite(marks) &&
        Number.isFinite(maxMarks) &&
        maxMarks > 0 &&
        marks >= 0 &&
        marks <= maxMarks
      ) {
        obtained += marks;
        maximum += maxMarks;
      }
    });

    return maximum > 0 ? (obtained / maximum) * 100 : null;
  }

  function getHomeworkStatus(item) {
    if (item.submission?.status === "evaluated") {
      return "evaluated";
    }

    if (item.submission) {
      return "submitted";
    }

    const due = new Date(item.dueAt).getTime();

    if (Number.isFinite(due) && due < Date.now()) {
      return "overdue";
    }

    return "pending";
  }

  function renderOverview() {
    const average = getExamAverage();
    const groups = getSubjectGroups();

    const present = attendanceRecords.filter(
      item => item.status === "Present"
    ).length;

    const attendancePercentage = attendanceRecords.length
      ? (present / attendanceRecords.length) * 100
      : null;

    const pending = homework.filter(item =>
      ["pending", "overdue"].includes(getHomeworkStatus(item))
    ).length;

    $("examAverage").textContent =
      average === null ? "—" : percentage(average);

    $("examCount").textContent =
      `${results.length} approved examination result(s)`;

    $("attendancePercentage").textContent =
      attendancePercentage === null
        ? "—"
        : percentage(attendancePercentage);

    $("attendanceCount").textContent =
      `${present} present / ${attendanceRecords.length} classes`;

    $("pendingHomework").textContent =
      homework.length ? pending : "—";

    $("homeworkCount").textContent =
      `${homework.length} published homework item(s)`;

    $("subjectCount").textContent =
      groups.size || "—";
  }

  function renderMarks() {
    const container = $("marksContent");
    container.replaceChildren();

    if (!results.length) {
      setEmpty(container, "No approved examination results are available yet.");
      return;
    }

    const groups = getSubjectGroups();
    const list = element("div", "data-list");

    groups.forEach(group => {
      if (!group.marks.length) return;

      let obtained = 0;
      let maximum = 0;

      group.marks.forEach(item => {
        const marks = Number(item.marks);
        const maxMarks = Number(item.maxMarks);

        if (
          Number.isFinite(marks) &&
          Number.isFinite(maxMarks) &&
          maxMarks > 0 &&
          marks >= 0 &&
          marks <= maxMarks
        ) {
          obtained += marks;
          maximum += maxMarks;
        }
      });

      if (!maximum) return;

      const average = (obtained / maximum) * 100;

      const row = element("div", "data-row");
      const main = element("div", "data-main");

      main.appendChild(element("strong", "", group.name));
      main.appendChild(
        element(
          "small",
          "",
          `${group.marks.length} examination(s) · ${obtained} / ${maximum} marks`
        )
      );

      addProgress(main, average);

      group.marks.forEach(item => {
        const detail = element(
          "small",
          "",
          `${item.examName || "Examination"}: ${item.marks} / ${item.maxMarks}`
        );
        main.appendChild(detail);
      });

      row.appendChild(main);
      row.appendChild(
        element("div", "data-value", percentage(average))
      );

      list.appendChild(row);
    });

    if (!list.children.length) {
      setEmpty(container, "No valid examination marks are available.");
      return;
    }

    container.appendChild(list);
  }

  function renderAttendance() {
    const container = $("attendanceContent");
    container.replaceChildren();

    if (!attendanceRecords.length) {
      setEmpty(container, "No attendance records are available yet.");
      return;
    }

    const groups = getSubjectGroups();
    const list = element("div", "data-list");

    groups.forEach(group => {
      if (!group.attendance.length) return;

      const total = group.attendance.length;

      const present = group.attendance.filter(
        item => item.status === "Present"
      ).length;

      const absent = group.attendance.filter(
        item => item.status === "Absent"
      ).length;

      const rate = (present / total) * 100;

      addDataRow(
        list,
        group.name,
        `${present} present · ${absent} absent · ${total} total classes`,
        percentage(rate),
        rate
      );
    });

    container.appendChild(list);
  }

  function renderHomework() {
    const container = $("homeworkContent");
    container.replaceChildren();

    if (!homework.length) {
      setEmpty(container, "No published homework is currently assigned to you.");
      return;
    }

    const list = element("div", "data-list");

    homework.forEach(item => {
      const status = getHomeworkStatus(item);

      const row = element("div", "data-row");
      const main = element("div", "data-main");

      main.appendChild(
        element("strong", "", item.title || "Untitled homework")
      );

      main.appendChild(
        element(
          "small",
          "",
          `${item.subject || "Subject unavailable"} · Due: ${formatDate(item.dueAt)}`
        )
      );

      const pillClass =
        status === "evaluated" || status === "submitted"
          ? "status-pill good"
          : status === "overdue"
            ? "status-pill danger"
            : "status-pill warning";

      const pill = element("span", pillClass, status);
      main.appendChild(pill);

      if (item.submission?.status === "evaluated") {
        main.appendChild(
          element(
            "small",
            "",
            `Evaluated marks: ${item.submission.marks ?? "Not available"} / ${item.maxMarks ?? "—"}`
          )
        );

        if (item.submission.feedback) {
          main.appendChild(
            element("small", "", `Feedback: ${item.submission.feedback}`)
          );
        }
      }

      row.appendChild(main);
      list.appendChild(row);
    });

    container.appendChild(list);
  }

  function renderRecommendations() {
    const container = $("recommendationsContent");
    container.replaceChildren();

    const recommendations = [];

    const average = getExamAverage();

    const present = attendanceRecords.filter(
      item => item.status === "Present"
    ).length;

    const attendanceRate = attendanceRecords.length
      ? (present / attendanceRecords.length) * 100
      : null;

    if (average === null) {
      recommendations.push({
        title: "Build your performance baseline",
        text: "Your approved exam results are not available yet. Check the Marks & Results section when your results are published."
      });
    } else if (average < 60) {
      recommendations.push({
        title: "Focus on examination preparation",
        text: `Your current overall exam average is ${percentage(average)}. Review the topics covered in your examinations and practise questions regularly.`
      });
    } else if (average < 75) {
      recommendations.push({
        title: "Strengthen subject understanding",
        text: `Your current exam average is ${percentage(average)}. Revise difficult concepts and practise additional questions before your next assessment.`
      });
    } else {
      recommendations.push({
        title: "Maintain your academic progress",
        text: `Your current exam average is ${percentage(average)}. Continue consistent revision and aim to improve your performance in upcoming assessments.`
      });
    }

    if (attendanceRate === null) {
      recommendations.push({
        title: "Start tracking attendance",
        text: "No attendance records are available yet. Check your attendance section after your classes are recorded."
      });
    } else if (attendanceRate < 75) {
      recommendations.push({
        title: "Attendance needs attention",
        text: `Your recorded attendance is ${percentage(attendanceRate)}. Prioritise attending upcoming classes and monitor your attendance regularly.`
      });
    } else if (attendanceRate < 85) {
      recommendations.push({
        title: "Improve class participation",
        text: `Your attendance is ${percentage(attendanceRate)}. Try to attend every upcoming class to build a stronger attendance record.`
      });
    } else {
      recommendations.push({
        title: "Keep attendance consistent",
        text: `Your attendance is ${percentage(attendanceRate)}. Maintain your current class participation.`
      });
    }

    const overdue = homework.filter(
      item => getHomeworkStatus(item) === "overdue"
    ).length;

    const pending = homework.filter(
      item => getHomeworkStatus(item) === "pending"
    ).length;

    if (overdue > 0) {
      recommendations.push({
        title: "Complete overdue homework",
        text: `You have ${overdue} overdue homework item(s). Review the instructions and submit the outstanding work as soon as possible.`
      });
    }

    if (pending > 0) {
      recommendations.push({
        title: "Plan upcoming submissions",
        text: `You have ${pending} pending homework item(s). Set aside study time and complete them before their deadlines.`
      });
    }

    if (!homework.length) {
      recommendations.push({
        title: "Keep your study routine active",
        text: "No published homework is currently assigned. Use this time for revision and practice in your semester subjects."
      });
    }

    const groups = getSubjectGroups();

    groups.forEach(group => {
      if (!group.marks.length) return;

      let obtained = 0;
      let maximum = 0;

      group.marks.forEach(item => {
        const marks = Number(item.marks);
        const maxMarks = Number(item.maxMarks);

        if (
          Number.isFinite(marks) &&
          Number.isFinite(maxMarks) &&
          maxMarks > 0 &&
          marks >= 0 &&
          marks <= maxMarks
        ) {
          obtained += marks;
          maximum += maxMarks;
        }
      });

      if (!maximum) return;

      const rate = (obtained / maximum) * 100;

      if (rate < 60) {
        recommendations.push({
          title: `Review ${group.name}`,
          text: `Your recorded marks in ${group.name} average ${percentage(rate)}. Give this subject additional revision and practice time.`
        });
      }
    });

    recommendations.forEach(item => {
      const card = element("article", "recommendation-card");

      card.appendChild(element("h3", "", item.title));
      card.appendChild(element("p", "", item.text));

      container.appendChild(card);
    });
  }

  async function loadSection(url, onSuccess, onError) {
    try {
      const data = await api(url);
      onSuccess(data);
      return true;
    } catch (error) {
      onError(error);
      return false;
    }
  }

  async function loadAcademicData() {
    const button = $("refreshImprovement");
    const status = $("improvementStatus");

    if (!token) {
      status.textContent = "Please log in as a student to view your academic records.";

      setEmpty($("marksContent"), "Student login is required.");
      setEmpty($("attendanceContent"), "Student login is required.");
      setEmpty($("homeworkContent"), "Student login is required.");

      $("recommendationsContent").replaceChildren(
        element("p", "empty-state", "Please log in to view your improvement plan.")
      );

      return;
    }

    button.disabled = true;
    button.textContent = "↻ Loading academic data...";
    status.textContent = "Loading your academic records...";

    const outcomes = await Promise.all([
      loadSection(
        "/api/student/exam-marks",
        data => {
          results = Array.isArray(data.results) ? data.results : [];
          renderMarks();
        },
        error => {
          results = [];
          setEmpty($("marksContent"), error.message);
        }
      ),

      loadSection(
        "/api/student/attendance",
        data => {
          attendanceRecords = Array.isArray(data.records)
            ? data.records
            : [];
          renderAttendance();
        },
        error => {
          attendanceRecords = [];
          setEmpty($("attendanceContent"), error.message);
        }
      ),

      loadSection(
        "/api/homework/student",
        data => {
          homework = Array.isArray(data.homework)
            ? data.homework
            : [];
          renderHomework();
        },
        error => {
          homework = [];
          setEmpty($("homeworkContent"), error.message);
        }
      )
    ]);

    renderOverview();
    renderRecommendations();

    const successful = outcomes.filter(Boolean).length;

    status.textContent =
      successful === 3
        ? "All academic records loaded successfully."
        : `${successful} of 3 academic sections loaded. Some records could not be retrieved.`;

    button.disabled = false;
    button.textContent = "↻ Refresh Academic Data";
  }

  $("refreshImprovement").addEventListener("click", loadAcademicData);

  loadAcademicData();
})();
