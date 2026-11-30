import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

let token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");

async function getFreshToken() {
    let user = auth.currentUser;

    if (!user) {
        user = await new Promise(resolve => {
            let unsubscribe;
            unsubscribe = onAuthStateChanged(auth, currentUser => {
                unsubscribe();
                resolve(currentUser);
            });
        });
    }

    if (!user) {
        throw new Error("Your Firebase session has expired. Please log in again.");
    }

    token = await user.getIdToken();
    sessionStorage.setItem("token", token);
    return token;
}


if (!token || role !== "Student") {
    alert("Please log in using your student account.");
    window.location.href = "index.html";
}

const $ = id => document.getElementById(id);

const API_URL = `${window.location.origin}/api/study-planner`;

const STUDY_PROGRESS_KEY = "campusos_study_progress";
const STUDY_GOAL_KEY = "campusos_study_goal";
const TASKS_KEY = "campusos_student_tasks";
const SUBJECT_PROGRESS_KEY = "campusos_subject_progress";

let timerInterval = null;
let timerRunning = false;
let remainingSeconds = 25 * 60;

let dailyProgress = {};
let subjectProgress = {};
let activeTimerSubject = "Programming in C";
let tasks = [];
let goalHours = 4;
let cloudAvailable = false;
let syncTimeout = null;
let lastCloudSync = 0;

function todayKey() {
    const date = new Date();

    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function readLocalProgress() {
    try {
        const saved = JSON.parse(
            localStorage.getItem(STUDY_PROGRESS_KEY) || "null"
        );

        if (
            saved &&
            saved.date === todayKey() &&
            Number.isFinite(Number(saved.seconds))
        ) {
            return Math.max(0, Number(saved.seconds));
        }
    } catch {}

    return 0;
}

function readLocalSubjectProgress() {
    try {
        const saved = JSON.parse(
            localStorage.getItem(SUBJECT_PROGRESS_KEY) || "{}"
        );

        if (!saved || typeof saved !== "object" || Array.isArray(saved)) {
            return {};
        }

        return saved;
    } catch {
        return {};
    }
}

function readLocalGoal() {
    const saved = Number(localStorage.getItem(STUDY_GOAL_KEY));

    return Number.isInteger(saved) && saved >= 1 && saved <= 12
        ? saved
        : 4;
}

function readLocalTasks() {
    try {
        const saved = JSON.parse(
            localStorage.getItem(TASKS_KEY) || "[]"
        );

        return Array.isArray(saved)
            ? saved.slice(0, 200).map(normalizeTask).filter(Boolean)
            : [];
    } catch {
        return [];
    }
}

function createTaskId() {
    if (window.crypto && crypto.randomUUID) {
        return crypto.randomUUID();
    }

    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function normalizeTask(task) {
    if (!task || typeof task !== "object") return null;

    const text = String(task.text || "").trim().slice(0, 100);

    if (!text) return null;

    return {
        id: String(task.id || createTaskId()),
        text,
        subject: String(task.subject || "General").trim().slice(0, 60),
        done: task.done === true
    };
}

function currentSeconds() {
    return Number(dailyProgress[todayKey()] || 0);
}

function saveLocalData() {
    localStorage.setItem(STUDY_GOAL_KEY, String(goalHours));

    localStorage.setItem(
        STUDY_PROGRESS_KEY,
        JSON.stringify({
            date: todayKey(),
            seconds: currentSeconds()
        })
    );

    localStorage.setItem(TASKS_KEY, JSON.stringify(tasks));
    localStorage.setItem(
        SUBJECT_PROGRESS_KEY,
        JSON.stringify(subjectProgress)
    );
}

function renderProgress() {
    const seconds = currentSeconds();
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);
    const remainder = minutes % 60;

    const percent = Math.min(
        100,
        seconds / (goalHours * 3600) * 100
    );

    $("studyGoalInput").value = goalHours;
    $("studyProgressBar").style.width = `${percent}%`;

    $("studyProgressText").textContent =
        `${hours} hour(s) ${remainder} minutes studied today · ${Math.round(percent)}% of goal`;

    renderWeeklyAnalytics();
    renderSubjectAnalytics();
    renderAchievements();
    renderAdvancedInsights();
}



function renderSubjectAnalytics() {
    const container = $("subjectAnalytics");
    if (!container) return;

    const subjects = [
        "Programming in C",
        "Mathematics",
        "Physics",
        "Electronics",
        "Other"
    ];

    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const offset = (monday.getDay() + 6) % 7;
    monday.setDate(monday.getDate() - offset);

    const totals = subjects.map(subject => {
        let seconds = 0;
        const records = subjectProgress[subject] || {};

        for (let i = 0; i < 7; i++) {
            const date = new Date(monday);
            date.setDate(monday.getDate() + i);

            const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

            seconds += Number(records[key]) || 0;
        }

        return { subject, seconds };
    });

    const maximum = Math.max(1, ...totals.map(item => item.seconds));

    container.replaceChildren();

    totals.forEach(item => {
        const row = document.createElement("div");
        row.className = "subject-stat";

        const heading = document.createElement("div");
        heading.className = "subject-stat-heading";

        const name = document.createElement("span");
        name.textContent = item.subject;

        const time = document.createElement("strong");
        const hours = Math.floor(item.seconds / 3600);
        const minutes = Math.floor((item.seconds % 3600) / 60);
        time.textContent = `${hours}h ${minutes}m`;

        heading.append(name, time);

        const track = document.createElement("div");
        track.className = "subject-progress-track";

        const fill = document.createElement("div");
        fill.className = "subject-progress-fill";
        fill.style.width = `${item.seconds / maximum * 100}%`;

        track.appendChild(fill);
        row.append(heading, track);
        container.appendChild(row);
    });
}




function renderAdvancedInsights() {
    const subjects = [
        "Programming in C",
        "Mathematics",
        "Physics",
        "Electronics",
        "Other"
    ];

    const formatDuration = seconds => {
        const minutes = Math.floor(seconds / 60);
        return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
    };

    // Overall study performance
    const allDates = Object.keys(dailyProgress);
    const totalSeconds = allDates.reduce(
        (sum, key) => sum + Math.max(0, Number(dailyProgress[key]) || 0),
        0
    );

    const activeDays = allDates.filter(
        key => (Number(dailyProgress[key]) || 0) > 0
    ).length;

    const average = activeDays ? totalSeconds / activeDays : 0;
    const dailyPercent = Math.min(
        100,
        Math.round(currentSeconds() / (goalHours * 3600) * 100)
    );

    $("insightTotalTime").textContent = formatDuration(totalSeconds);
    $("insightDailyAverage").textContent = formatDuration(average);
    $("insightGoalProgress").textContent = `${dailyPercent}%`;

    // Calculate weekly subject totals
    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

    const totals = subjects.map(subject => {
        const records = subjectProgress[subject] || {};
        let seconds = 0;

        for (let i = 0; i < 7; i++) {
            const date = new Date(monday);
            date.setDate(monday.getDate() + i);

            const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
            seconds += Math.max(0, Number(records[key]) || 0);
        }

        return { subject, seconds };
    });

    // Subject comparison
    const comparison = $("subjectComparison3D");
    comparison.replaceChildren();

    const maximum = Math.max(1, ...totals.map(item => item.seconds));

    totals.forEach(item => {
        const row = document.createElement("div");
        row.className = "comparison-3d-row";

        const heading = document.createElement("div");
        heading.className = "comparison-3d-heading";

        const name = document.createElement("span");
        name.textContent = item.subject;

        const time = document.createElement("strong");
        time.textContent = formatDuration(item.seconds);

        heading.append(name, time);

        const track = document.createElement("div");
        track.className = "comparison-3d-track";

        const fill = document.createElement("div");
        fill.className = "comparison-3d-fill";
        fill.style.width = `${item.seconds / maximum * 100}%`;

        track.appendChild(fill);
        row.append(heading, track);
        comparison.appendChild(row);
    });

    // Subjects needing attention
    const attention = $("subjectsNeedingAttention");
    attention.replaceChildren();

    const lowest = [...totals]
        .sort((a, b) => a.seconds - b.seconds)
        .slice(0, 2);

    lowest.forEach(item => {
        const card = document.createElement("div");
        card.className = "attention-3d-item";

        const title = document.createElement("strong");
        title.textContent = item.subject;

        const message = document.createElement("p");
        message.textContent = item.seconds > 0
            ? `You studied ${formatDuration(item.seconds)} this week. Consider giving this subject more attention.`
            : "No study time recorded this week. Try scheduling a short session.";

        card.append(title, message);
        attention.appendChild(card);
    });
}

function renderAchievements() {
    const today = todayKey();
    const dailyPercent = Math.min(
        100,
        Math.round(currentSeconds() / (goalHours * 3600) * 100)
    );

    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));

    let weeklySeconds = 0;

    for (let i = 0; i < 7; i++) {
        const date = new Date(monday);
        date.setDate(monday.getDate() + i);

        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
        weeklySeconds += Number(dailyProgress[key]) || 0;
    }

    const weeklyPercent = Math.min(
        100,
        Math.round(weeklySeconds / (goalHours * 7 * 3600) * 100)
    );

    let streak = 0;
    const cursor = new Date();

    while (true) {
        const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`;

        if ((Number(dailyProgress[key]) || 0) <= 0) break;

        streak++;
        cursor.setDate(cursor.getDate() - 1);
    }

    $("dailyCompletion").textContent = `${dailyPercent}%`;
    $("dailyCompletionBar").style.width = `${dailyPercent}%`;

    $("weeklyCompletion").textContent = `${weeklyPercent}%`;
    $("weeklyCompletionBar").style.width = `${weeklyPercent}%`;

    $("studyStreak").textContent = `${streak} day(s) 🔥`;

    const milestones = [
        { title: "First Steps", detail: "Study for your first day", days: 1, icon: "🌱" },
        { title: "3-Day Streak", detail: "Study 3 consecutive days", days: 3, icon: "🔥" },
        { title: "7-Day Streak", detail: "Study 7 consecutive days", days: 7, icon: "🏅" },
        { title: "14-Day Streak", detail: "Study 14 consecutive days", days: 14, icon: "🏆" },
        { title: "30-Day Streak", detail: "Study 30 consecutive days", days: 30, icon: "👑" }
    ];

    const badges = $("achievementBadges");
    badges.replaceChildren();

    milestones.forEach(item => {
        const unlocked = streak >= item.days;

        const badge = document.createElement("div");
        badge.className = `achievement-badge${unlocked ? " unlocked" : " locked"}`;

        const icon = document.createElement("span");
        icon.className = "achievement-badge-icon";
        icon.textContent = item.icon;

        const content = document.createElement("div");

        const title = document.createElement("strong");
        title.textContent = item.title;

        const detail = document.createElement("span");
        detail.textContent = unlocked ? "Unlocked!" : item.detail;

        content.append(title, detail);
        badge.append(icon, content);
        badges.appendChild(badge);
    });
}

function renderWeeklyAnalytics() {
    const dayNames = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
    const now = new Date();
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const mondayOffset = (monday.getDay() + 6) % 7;
    monday.setDate(monday.getDate() - mondayOffset);

    const days = dayNames.map((name, index) => {
        const date = new Date(monday);
        date.setDate(monday.getDate() + index);

        const key = [
            date.getFullYear(),
            String(date.getMonth() + 1).padStart(2, "0"),
            String(date.getDate()).padStart(2, "0")
        ].join("-");

        return {
            name,
            seconds: Number(dailyProgress[key]) || 0
        };
    });

    const total = days.reduce((sum, day) => sum + day.seconds, 0);
    const average = total / 7;
    const best = days.reduce(
        (highest, day) => day.seconds > highest.seconds ? day : highest,
        { name: "—", seconds: 0 }
    );

    const weeklyGoal = goalHours * 7 * 3600;
    const goalPercent = weeklyGoal > 0
        ? Math.round(Math.min(100, total / weeklyGoal * 100))
        : 0;

    const formatDuration = (seconds) => {
        const minutes = Math.floor(seconds / 60);
        const hours = Math.floor(minutes / 60);
        const remainingMinutes = minutes % 60;
        return `${hours}h ${remainingMinutes}m`;
    };

    $("weeklyTotal").textContent = formatDuration(total);
    $("weeklyAverage").textContent = formatDuration(average);
    $("weeklyBestDay").textContent = best.seconds > 0 ? best.name : "—";
    $("weeklyGoalPercent").textContent = `${goalPercent}%`;

    const chart = $("weeklyChart");
    const maxSeconds = Math.max(
        goalHours * 3600,
        ...days.map(day => day.seconds),
        1
    );

    chart.innerHTML = days.map(day => {
        const height = day.seconds > 0
            ? Math.max(3, day.seconds / maxSeconds * 100)
            : 0;

        return `
            <div class="weekly-bar-column">
                <span class="weekly-bar-value">${day.seconds > 0 ? formatDuration(day.seconds) : "0m"}</span>
                <div class="weekly-bar-track">
                    <div class="weekly-bar-fill" style="height: ${height}%"></div>
                </div>
                <span class="weekly-day-label">${day.name}</span>
            </div>
        `;
    }).join("");

    $("weeklyNote").textContent = total > 0
        ? "Keep going! Your weekly study progress is updated automatically."
        : "Your study activity will appear here as you use the Focus Timer.";
}

function formatTime(seconds) {
    const minutes = Math.floor(seconds / 60);
    const secs = seconds % 60;

    return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function updateTimer() {
    $("timerDisplay").textContent = formatTime(remainingSeconds);
}

function pauseTimer() {
    clearInterval(timerInterval);
    timerInterval = null;
    timerRunning = false;

    $("timerStartBtn").textContent = "Resume";

    scheduleCloudSync(0);
}

function buildPlan() {
    return {
        goalHours,
        dailyProgress,
        subjectProgress,
        tasks
    };
}

async function apiRequest(method, body = null) {
    const response = await fetch(API_URL, {
        method,
        headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${await getFreshToken()}`
        },
        body: body ? JSON.stringify(body) : undefined
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok) {
        throw new Error(data.message || "Study Planner cloud request failed.");
    }

    return data;
}

function scheduleCloudSync(delay = 1500) {
    saveLocalData();

    if (!cloudAvailable) return;

    clearTimeout(syncTimeout);

    syncTimeout = setTimeout(syncToCloud, delay);
}

async function syncToCloud() {
    if (!cloudAvailable) return;

    try {
        await apiRequest("PUT", buildPlan());

        lastCloudSync = Date.now();
        $("timerStatus").textContent = "Study Planner synced to Firebase.";
    } catch (error) {
        console.error("Study Planner sync error:", error);

        $("timerStatus").textContent =
            "Cloud sync unavailable. Your progress is saved on this device.";
    }
}

async function initializeCloud() {
    goalHours = readLocalGoal();

    dailyProgress = {
        [todayKey()]: readLocalProgress()
    };

    tasks = readLocalTasks();
    subjectProgress = readLocalSubjectProgress();

    try {
        const result = await apiRequest("GET");

        if (result.exists && result.plan) {
            const plan = result.plan;

            goalHours = Number(plan.goalHours) || 4;

            if (goalHours < 1 || goalHours > 12) {
                goalHours = 4;
            }

            dailyProgress =
                plan.dailyProgress &&
                typeof plan.dailyProgress === "object" &&
                !Array.isArray(plan.dailyProgress)
                    ? plan.dailyProgress
                    : {};

            subjectProgress =
                plan.subjectProgress &&
                typeof plan.subjectProgress === "object" &&
                !Array.isArray(plan.subjectProgress)
                    ? plan.subjectProgress
                    : subjectProgress;

            tasks = Array.isArray(plan.tasks)
                ? plan.tasks.map(normalizeTask).filter(Boolean).slice(0, 200)
                : [];

            cloudAvailable = true;

            saveLocalData();
        } else {
            // First-time migration: preserve existing local planner data.
            const initialized = await fetch(`${API_URL}/initialize`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${await getFreshToken()}`
                },
                body: JSON.stringify({
                goalHours,
                dailyProgress,
                subjectProgress,
                tasks
                })
            }).then(async response => {
                const data = await response.json().catch(() => ({}));
                if (!response.ok) {
                    throw new Error(data.message || "Study Planner initialization failed.");
                }
                return data;
            });

            if (!initialized.created && initialized.plan) {
                goalHours = Number(initialized.plan.goalHours) || 4;
                dailyProgress = initialized.plan.dailyProgress || {};
                subjectProgress =
                    initialized.plan.subjectProgress &&
                    typeof initialized.plan.subjectProgress === "object" &&
                    !Array.isArray(initialized.plan.subjectProgress)
                        ? initialized.plan.subjectProgress
                        : subjectProgress;
                tasks = Array.isArray(initialized.plan.tasks)
                    ? initialized.plan.tasks.map(normalizeTask).filter(Boolean)
                    : [];
            }

            cloudAvailable = true;
            saveLocalData();
        }

        $("timerStatus").textContent = "Your Study Planner is connected to Firebase.";
    } catch (error) {
        cloudAvailable = false;

        console.error("Study Planner cloud connection error:", error);

        $("timerStatus").textContent =
            "Offline mode: changes are saved on this device and can sync when reconnected.";
    }
}

$("studyGoalInput").addEventListener("change", () => {
    goalHours = Math.min(
        12,
        Math.max(1, Number($("studyGoalInput").value) || 4)
    );

    $("studyGoalInput").value = goalHours;

    renderProgress();
    scheduleCloudSync();
});

$("studyDurationSelect").addEventListener("change", () => {
    if (timerRunning) {
        $("timerStatus").textContent =
            "Pause the timer before changing session length.";
        return;
    }

    remainingSeconds =
        Number($("studyDurationSelect").value) * 60;

    updateTimer();

    $("timerStatus").textContent =
        "Session length updated. Ready to focus!";
});

$("timerStartBtn").addEventListener("click", () => {
    if (timerRunning) {
        pauseTimer();

        $("timerStatus").textContent = "Timer paused.";
        return;
    }

    activeTimerSubject = $("timerSubjectSelect").value || "Other";
    timerRunning = true;

    $("timerStartBtn").textContent = "Pause";
    $("timerStatus").textContent = "Stay focused!";

    timerInterval = setInterval(() => {
        if (remainingSeconds > 0) {
            remainingSeconds--;

            const studyDate = todayKey();

            dailyProgress[studyDate] = currentSeconds() + 1;

            if (
                !subjectProgress[activeTimerSubject] ||
                typeof subjectProgress[activeTimerSubject] !== "object" ||
                Array.isArray(subjectProgress[activeTimerSubject])
            ) {
                subjectProgress[activeTimerSubject] = {};
            }

            subjectProgress[activeTimerSubject][studyDate] =
                (Number(subjectProgress[activeTimerSubject][studyDate]) || 0) + 1;

            saveLocalData();
            renderProgress();
            updateTimer();

            // Cloud writes are limited to approximately once every 30 seconds.
            if (Date.now() - lastCloudSync >= 30000) {
                syncToCloud();
            }
        }

        if (remainingSeconds <= 0) {
            pauseTimer();

            $("timerStartBtn").textContent = "Start";
            $("timerStatus").textContent = "Study session complete!";

            showToast("Great work! Take a short break.");
        }
    }, 1000);
});

$("timerResetBtn").addEventListener("click", () => {
    pauseTimer();

    const duration =
        Number($("studyDurationSelect").value) || 25;

    remainingSeconds = duration * 60;

    updateTimer();

    $("timerStartBtn").textContent = "Start";
    $("timerStatus").textContent =
        `Timer reset to ${duration} minutes.`;
});

function renderTasks() {
    const list = $("taskList");

    list.replaceChildren();

    const completed = tasks.filter(task => task.done).length;

    $("taskCount").textContent = `${tasks.length} task(s)`;
    $("completedCount").textContent = `${completed} completed`;

    if (!tasks.length) {
        const empty = document.createElement("li");

        empty.className = "empty-task";
        empty.textContent = "No tasks yet. Add your first study task!";

        list.appendChild(empty);
        return;
    }

    tasks.forEach((task, index) => {
        const item = document.createElement("li");

        if (task.done) item.classList.add("done");

        const checkbox = document.createElement("input");

        checkbox.type = "checkbox";
        checkbox.checked = Boolean(task.done);
        checkbox.setAttribute("aria-label", "Mark task complete");

        checkbox.addEventListener("change", () => {
            tasks[index].done = checkbox.checked;

            renderTasks();
            scheduleCloudSync();
        });

        const textBox = document.createElement("div");

        textBox.className = "task-text";

        const taskText = document.createElement("span");

        taskText.textContent = task.text || "Untitled task";

        textBox.appendChild(taskText);

        const subject = document.createElement("span");

        subject.className = "task-subject";
        subject.textContent = task.subject || "General";

        textBox.appendChild(subject);

        const remove = document.createElement("button");

        remove.type = "button";
        remove.className = "delete-task";
        remove.textContent = "Delete";

        remove.addEventListener("click", () => {
            tasks.splice(index, 1);

            renderTasks();
            scheduleCloudSync();

            showToast("Task deleted.");
        });

        item.append(checkbox, textBox, remove);

        list.appendChild(item);
    });
}

function addTask() {
    const input = $("taskInput");
    const text = input.value.trim();

    if (!text) {
        showToast("Enter a study task first.");
        input.focus();
        return;
    }

    if (tasks.length >= 200) {
        showToast("Maximum 200 tasks allowed.");
        return;
    }

    tasks.push({
        id: createTaskId(),
        text: text.slice(0, 100),
        subject: $("taskSubject").value,
        done: false
    });

    input.value = "";

    renderTasks();
    scheduleCloudSync();

    showToast("Study task added.");
}

$("addTaskBtn").addEventListener("click", addTask);

$("taskInput").addEventListener("keydown", event => {
    if (event.key === "Enter") addTask();
});



function generateLocalStudyRecommendations() {
    const dates = [];

    for (let i = 6; i >= 0; i--) {
        const date = new Date();
        date.setDate(date.getDate() - i);

        dates.push(
            `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
        );
    }

    const subjects = Object.entries(subjectProgress || {})
        .map(([subject, records]) => {
            const seconds = dates.reduce(
                (sum, date) => sum + Math.max(0, Number(records?.[date]) || 0),
                0
            );

            return { subject, hours: seconds / 3600 };
        })
        .sort((a, b) => a.hours - b.hours);

    const pending = (tasks || []).filter(task => !task.done);
    const todayHours =
        Math.max(0, Number(dailyProgress[todayKey()]) || 0) / 3600;

    const lines = [
        "CAMPUSOS SMART STUDY FALLBACK",
        "(Gemini is temporarily unavailable. These recommendations are generated locally.)",
        "",
        "1. SUBJECTS NEEDING ATTENTION"
    ];

    if (subjects.length && subjects.some(item => item.hours > 0)) {
        subjects.slice(0, 3).forEach(item => {
            lines.push(`• ${item.subject}: ${item.hours.toFixed(2)} hours in the last 7 days`);
        });
        lines.push(`Priority: Give extra revision time to ${subjects[0].subject}.`);
    } else {
        lines.push("• No subject-wise study time is recorded yet. Start tracking each subject.");
    }

    lines.push(
        "",
        "2. TOMORROW'S STUDY PLAN",
        `• Daily target: ${goalHours} hours`,
        "• First session: 45 minutes revising a difficult topic.",
        "• Second session: 45 minutes solving practice questions.",
        "• Third session: 45 minutes working on an assignment or pending task.",
        "• Final session: 30 minutes reviewing what you learned.",
        "• Take short breaks between sessions."
    );

    lines.push("", "3. PENDING TASKS");

    if (pending.length) {
        pending.slice(0, 5).forEach((task, index) => {
            lines.push(`${index + 1}. ${task.text} (${task.subject})`);
        });

        if (pending.length > 5) {
            lines.push(`And ${pending.length - 5} more pending tasks.`);
        }
    } else {
        lines.push("• No pending tasks. Use this time for revision and practice.");
    }

    lines.push(
        "",
        "4. THREE ACTIONS TOWARD YOUR 9 SGPA TARGET",
        "• Study consistently and track time separately for each subject.",
        "• Practise problems and revise important concepts regularly.",
        "• Complete pending assignments and review mistakes after tests.",
        "",
        `Today's recorded study time: ${todayHours.toFixed(2)} hours.`,
        `Completed tasks: ${(tasks || []).filter(task => task.done).length}.`,
        "",
        "Remember: These are planning suggestions, not a prediction of your SGPA."
    );

    return lines.join("\n");
}

async function generateAIStudyRecommendations() {
    const button = $("generateStudyRecommendations");
    const output = $("aiStudyRecommendations");

    button.disabled = true;
    button.textContent = "Generating recommendations...";
    output.textContent = "Analyzing your study progress with Gemini AI...";
    output.style.whiteSpace = "pre-wrap";

    try {
        const today = todayKey();
        const totalSeconds = Object.values(dailyProgress).reduce(
            (sum, value) => sum + Math.max(0, Number(value) || 0),
            0
        );

        const recentDates = [];
        for (let i = 6; i >= 0; i--) {
            const date = new Date();
            date.setDate(date.getDate() - i);
            recentDates.push(
                `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
            );
        }

        const subjectSummary = Object.entries(subjectProgress).map(
            ([subject, dates]) => {
                const seconds = recentDates.reduce(
                    (sum, date) => sum + Math.max(0, Number(dates?.[date]) || 0),
                    0
                );

                return `${subject}: ${(seconds / 3600).toFixed(2)} hours`;
            }
        );

        const pendingTasks = tasks
            .filter(task => !task.done)
            .slice(0, 15)
            .map(task => `${task.text} (${task.subject})`);

        const completedTasks = tasks.filter(task => task.done).length;

        const studyData = {
            dailyGoalHours: goalHours,
            todayStudyHours: (
                Math.max(0, Number(dailyProgress[today]) || 0) / 3600
            ).toFixed(2),
            totalRecordedStudyHours: (totalSeconds / 3600).toFixed(2),
            subjectWiseStudyTimeLast7Days: subjectSummary,
            pendingTasks,
            completedTasks,
            totalTasks: tasks.length
        };

        const message =
            "Act as a supportive academic study coach for a first-year CSE engineering student. " +
            "The student's target is 9 SGPA. Analyze this actual Study Planner data:\n" +
            JSON.stringify(studyData) +
            "\nGive practical, personalized recommendations. Include: " +
            "1. Subjects needing more attention based on recorded study time. " +
            "2. A realistic study plan for tomorrow. " +
            "3. How to balance pending tasks and revision. " +
            "4. Three specific actions to improve academic performance toward 9 SGPA. " +
            "Do not invent marks, exam dates, or performance results. " +
            "If data is missing, say so. Use simple beginner-friendly language.";

        const response = await fetch(
            `${window.location.origin}/api/student/ai/chat`,
            {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${await getFreshToken()}`
                },
                body: JSON.stringify({ message })
            }
        );

        const data = await response.json().catch(() => ({}));

        if (!response.ok || !data.success || !data.answer) {
            throw new Error(data.message || "Gemini could not generate recommendations.");
        }

        output.textContent = data.answer;
    } catch (error) {
        const unavailable =
            /Gemini AI is currently busy|AI assistant is temporarily unavailable|fetch failed|network error/i
                .test(error.message || "");

        if (unavailable) {
            output.textContent = generateLocalStudyRecommendations();
        } else {
            output.textContent =
                "Unable to generate recommendations right now.\n" +
                (error.message || "Please try again.");
        }
    } finally {
        button.disabled = false;
        button.textContent = "✨ Generate Study Recommendations";
    }
}

$("generateStudyRecommendations").addEventListener(
    "click",
    generateAIStudyRecommendations
);

let toastTimeout;

function showToast(message) {
    const toast = $("toast");

    toast.textContent = message;
    toast.classList.add("show");

    clearTimeout(toastTimeout);

    toastTimeout = setTimeout(
        () => toast.classList.remove("show"),
        2500
    );
}

// Save the latest local state immediately when leaving the page.
// A final cloud sync is also attempted if the network is available.
window.addEventListener("pagehide", () => {
    saveLocalData();

    if (cloudAvailable) {
        fetch(API_URL, {
            method: "PUT",
            keepalive: true,
            headers: {
                "Content-Type": "application/json",
                "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify(buildPlan())
        }).catch(() => {});
    }
});

async function startPlanner() {
    await initializeCloud();

    updateTimer();
    renderProgress();
    renderTasks();
}

startPlanner();
