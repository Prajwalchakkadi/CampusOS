(() => {
    "use strict";

    const API_URL = window.location.origin;
    const token = sessionStorage.getItem("token");
    const role = sessionStorage.getItem("userRole");

    const $ = id => document.getElementById(id);

    if (!token || role !== "Student") {
        alert("Please log in using your student account.");
        window.location.replace("index.html");
        return;
    }

    const chatArea = $("chatArea");
    const messages = $("messages");
    const welcomeScreen = $("welcomeScreen");
    const typing = $("typingIndicator");
    const input = $("messageInput");
    const sendBtn = $("sendBtn");
    const chatForm = $("chatForm");

    const STORAGE_KEY = "campusOS_AI_chat_history";
    let activeMode = "General";
    let chatHistory = [];

    const modeInstructions = {
        General: "Answer as a helpful and accurate student assistant.",
        Study: "Use Study Mode. Explain concepts in simple beginner-friendly steps, with examples and a short recap.",
        Programming: "Use Programming Help Mode. Explain code line by line, identify errors, and provide working examples suitable for beginners.",
        Exam: "Use Exam Preparation Mode. Give exam-focused explanations, important points, practice questions and revision tips. Do not claim questions will definitely appear in an exam.",
        Notes: "Use Notes Generator Mode. Create organized notes with headings, definitions, examples, key points and a short summary."
    };

    function saveHistory() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(chatHistory.slice(-60)));
        } catch (error) {
            console.warn("Could not save AI chat history:", error);
        }
    }

    function loadHistory() {
        try {
            const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
            if (Array.isArray(saved)) {
                chatHistory = saved.filter(item =>
                    item &&
                    ["user", "assistant"].includes(item.role) &&
                    typeof item.text === "string"
                ).slice(-60);
            }
        } catch {
            chatHistory = [];
        }

        chatHistory.forEach(item => renderMessage(item.role, item.text, Array.isArray(item.sources) ? item.sources : []));
        updateWelcome();
    }

    function updateWelcome() {
        welcomeScreen.classList.toggle("hidden", chatHistory.length > 0);
    }

    function renderMessage(role, text, sources = []) {
        const row = document.createElement("div");
        row.className = `message ${role === "user" ? "user" : "assistant"}`;

        const avatar = document.createElement("div");
        avatar.className = "message-avatar";
        avatar.textContent = role === "user" ? "YOU" : "AI";

        const content = document.createElement("div");
        content.className = "message-content";
        content.textContent = text;

        row.append(avatar, content);

        if (role === "assistant" && Array.isArray(sources) && sources.length) {
            const sourceBox = document.createElement("div");
            sourceBox.className = "ai-sources";

            const heading = document.createElement("strong");
            heading.textContent = "Sources";
            sourceBox.appendChild(heading);

            sources.forEach(source => {
                if (!source || typeof source.filename !== "string") return;

                const item = document.createElement("div");
                item.className = "ai-source-item";
                const statusLabel = source.status === "verified"
                    ? "Verified Official"
                    : source.status === "sample"
                        ? "Sample / Test — Not Official"
                        : "Unverified";

                item.textContent =
                    statusLabel + ": " +
                    source.filename +
                    " (lines " +
                    Number(source.startLine) +
                    "-" +
                    Number(source.endLine) +
                    ")";

                sourceBox.appendChild(item);
            });

            if (sourceBox.children.length > 1) {
                content.appendChild(sourceBox);
            }
        }

        messages.appendChild(row);
        chatArea.scrollTop = chatArea.scrollHeight;
    }

    function addMessage(role, text, sources = []) {
        chatHistory.push({ role, text, time: Date.now(), sources });
        saveHistory();
        renderMessage(role, text, sources);
        updateWelcome();
    }

    function setMode(mode) {
        if (!modeInstructions[mode]) return;

        activeMode = mode;

        document.querySelectorAll(".mode-side").forEach(button => {
            button.classList.toggle("active", button.dataset.mode === mode);
        });

        $("activeModeLabel").textContent = mode.toUpperCase() +
            (mode === "General" ? " ASSISTANT" : " MODE");
    }

    async function sendMessage(message) {
        const cleanMessage = message.trim();

        if (!cleanMessage || sendBtn.disabled) return;

        if (cleanMessage.length > 4000) {
            alert("Please keep your question under 4000 characters.");
            return;
        }

        addMessage("user", cleanMessage);
        input.value = "";
        input.style.height = "auto";

        sendBtn.disabled = true;
        typing.classList.remove("hidden");

        try {
            const contextualMessage =
                `[${activeMode} Mode]\n` +
                `${modeInstructions[activeMode]}\n\n` +
                `Student question:\n${cleanMessage}`;

            const response = await fetch(`${API_URL}/api/student/ai/chat`, {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${sessionStorage.getItem("token")}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({ message: contextualMessage })
            });

            const result = await response.json();

            if (response.status === 401) {
                sessionStorage.clear();
                alert("Your login session has expired. Please log in again.");
                window.location.replace("index.html");
                return;
            }

            if (!response.ok) {
                throw new Error(result.message || "AI request failed.");
            }

            if (!result.answer) {
                throw new Error("AI did not return an answer.");
            }

            addMessage("assistant", result.answer, result.sources || []);

        } catch (error) {
            console.error("CampusOS AI error:", error);
            addMessage(
                "assistant",
                "Sorry, I could not get a response right now.\n\n" +
                error.message +
                "\n\nPlease check your internet connection and try again."
            );
        } finally {
            typing.classList.add("hidden");
            sendBtn.disabled = false;
            input.focus();
        }
    }

    chatForm.addEventListener("submit", event => {
        event.preventDefault();
        sendMessage(input.value);
    });

    input.addEventListener("input", () => {
        input.style.height = "auto";
        input.style.height = Math.min(input.scrollHeight, 130) + "px";
    });

    input.addEventListener("keydown", event => {
        if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            chatForm.requestSubmit();
        }
    });

    document.querySelectorAll(".mode-side").forEach(button => {
        button.addEventListener("click", () => {
            setMode(button.dataset.mode);
            $("sidebar").classList.remove("open");
        });
    });

    document.querySelectorAll(".suggestion").forEach(button => {
        button.addEventListener("click", () => {
            sendMessage(button.dataset.prompt || "");
        });
    });

    $("newChatBtn").addEventListener("click", () => {
        chatHistory = [];
        saveHistory();
        messages.replaceChildren();
        updateWelcome();
        input.focus();
        $("sidebar").classList.remove("open");
    });

    $("clearHistoryBtn").addEventListener("click", () => {
        if (!confirm("Delete all saved AI conversation history on this device?")) return;

        chatHistory = [];
        saveHistory();
        messages.replaceChildren();
        updateWelcome();
    });

    $("menuBtn").addEventListener("click", () => {
        $("sidebar").classList.toggle("open");
    });


    // NEXUS AI - SMART STUDY PLANNER
    const smartPlannerBtn = $("smartPlannerBtn");
    const smartPlannerView = $("smartPlannerView");
    const generateSmartPlanBtn = $("generateSmartPlanBtn");
    const careerGuidanceBtn = $("careerGuidanceBtn");
    const careerGuidanceView = $("careerGuidanceView");
    const generateCareerPlanBtn = $("generateCareerPlanBtn");

    function readPlannerStorage(key, fallback) {
        try {
            const value = JSON.parse(localStorage.getItem(key) || "null");
            return value === null ? fallback : value;
        } catch {
            return fallback;
        }
    }

    function getSmartPlannerData() {
        const goalValue = Number(localStorage.getItem("campusos_study_goal"));
        const dailyGoalHours =
            Number.isInteger(goalValue) && goalValue >= 1 && goalValue <= 12
                ? goalValue
                : 4;

        const today = new Date();
        const todayKey =
            today.getFullYear() + "-" +
            String(today.getMonth() + 1).padStart(2, "0") + "-" +
            String(today.getDate()).padStart(2, "0");

        const progress = readPlannerStorage("campusos_study_progress", {});
        const todaySeconds =
            progress && progress.date === todayKey &&
            Number.isFinite(Number(progress.seconds))
                ? Math.max(0, Number(progress.seconds))
                : 0;

        const subjectProgress = readPlannerStorage(
            "campusos_subject_progress", {}
        );

        const savedTasks = readPlannerStorage("campusos_student_tasks", []);
        const tasks = Array.isArray(savedTasks)
            ? savedTasks.slice(0, 200).filter(task =>
                task && typeof task === "object" &&
                typeof task.text === "string"
            ).map(task => ({
                task: task.text.slice(0, 100),
                subject: String(task.subject || "General").slice(0, 60),
                completed: task.done === true
            }))
            : [];

        return {
            dailyGoalHours,
            todayStudyHours: Number((todaySeconds / 3600).toFixed(2)),
            subjectProgress:
                subjectProgress && typeof subjectProgress === "object" &&
                !Array.isArray(subjectProgress)
                    ? subjectProgress
                    : {},
            pendingTasks: tasks.filter(task => !task.completed).slice(0, 30),
            completedTaskCount: tasks.filter(task => task.completed).length,
            totalTaskCount: tasks.length
        };
    }

    function showSmartPlanner() {
        smartPlannerView.hidden = false;
        careerGuidanceView.hidden = true;
        careerGuidanceBtn.classList.remove("active");
        chatArea.hidden = true;
        $("chatForm").parentElement.hidden = true;
        smartPlannerBtn.classList.add("active");

        const data = getSmartPlannerData();
        const pending = data.pendingTasks.length;

        $("smartPlannerSummary").textContent =
            "Daily study goal: " + data.dailyGoalHours + " hours\n" +
            "Study time recorded today: " + data.todayStudyHours + " hours\n" +
            "Pending tasks: " + pending + "\n" +
            "Completed tasks: " + data.completedTaskCount + "\n" +
            "Total saved tasks: " + data.totalTaskCount;

        $("sidebar").classList.remove("open");
    }

    function showChat() {
        smartPlannerView.hidden = true;
        careerGuidanceView.hidden = true;
        careerGuidanceBtn.classList.remove("active");
        chatArea.hidden = false;
        $("chatForm").parentElement.hidden = false;
        smartPlannerBtn.classList.remove("active");
    }

    function showCareerGuidance() {
        smartPlannerView.hidden = true;
        careerGuidanceView.hidden = false;
        chatArea.hidden = true;
        $("chatForm").parentElement.hidden = true;
        smartPlannerBtn.classList.remove("active");
        careerGuidanceBtn.classList.add("active");
        $("sidebar").classList.remove("open");
    }

    smartPlannerBtn.addEventListener("click", showSmartPlanner);
    careerGuidanceBtn.addEventListener("click", showCareerGuidance);

    document.querySelectorAll(".mode-side[data-mode]").forEach(button => {
        button.addEventListener("click", showChat);
    });

    async function generateSmartStudyPlan() {
        const status = $("smartPlannerStatus");
        const resultCard = $("smartPlannerResult");
        const answer = $("smartPlannerAnswer");

        if (generateSmartPlanBtn.disabled) return;

        const data = getSmartPlannerData();
        const examDate = $("smartExamDate").value;
        const priorityTopics = $("smartPriorityTopics").value.trim();

        if (examDate) {
            const selectedDate = new Date(examDate + "T00:00:00");
            const today = new Date();
            today.setHours(0, 0, 0, 0);

            if (Number.isNaN(selectedDate.getTime()) || selectedDate < today) {
                status.textContent = "Please select today or a future exam date.";
                return;
            }
        }

        let prompt = [
            "Act as Nexus AI, a practical and supportive engineering study coach.",
            "Create a realistic personalised study timetable using the student's actual data below.",
            "Use simple beginner-friendly language.",
            "The daily study goal is in hours. Do not schedule more focused study than that goal.",
            "Include short breaks, topic revision, practice questions and a final recap.",
            "Prioritise pending tasks and the student's priority topics.",
            "If an exam date is provided, plan backwards from that date.",
            "Never invent exam dates, completed work, marks or subject progress.",
            "If information is missing, clearly say that it was not provided.",
            "Keep the schedule achievable and include a suggested time allocation for each session.",
            "Do not claim that this is an official college timetable.",
            "",
            "STUDENT STUDY DATA:",
            JSON.stringify(data, null, 2),
            "",
            "UPCOMING EXAM DATE: " + (examDate || "Not provided"),
            "PRIORITY TOPICS: " + (priorityTopics || "Not provided"),
            "",
            "Return the timetable with clear headings:",
            "1. Study strategy",
            "2. Daily timetable with times and breaks",
            "3. Subject and pending-task priorities",
            "4. Revision and practice plan",
            "5. Tips to stay consistent"
        ].join("\n");

        // Keep the request within the backend's 4,000-character limit.
        if (prompt.length > 3900) {
            const compactData = {
                dailyGoalHours: data.dailyGoalHours,
                todayStudyHours: data.todayStudyHours,
                subjectProgress: Object.entries(data.subjectProgress)
                    .slice(0, 6)
                    .map(([subject, progress]) => [
                        String(subject).slice(0, 50),
                        String(progress).slice(0, 100)
                    ]),
                pendingTasks: data.pendingTasks.slice(0, 6),
                completedTaskCount: data.completedTaskCount,
                totalTaskCount: data.totalTaskCount
            };

            prompt = [
                "Create a realistic beginner-friendly engineering study timetable.",
                "Respect the daily study-hour goal. Include breaks, revision and practice.",
                "Prioritise pending tasks and topics. Never invent missing information.",
                "Exam date: " + (examDate || "Not provided"),
                "Priority topics: " + (priorityTopics || "Not provided").slice(0, 500),
                "Student study data: " + JSON.stringify(compactData),
                "Use headings for strategy, daily timetable, priorities, revision and tips."
            ].join("\n");
        }

        if (prompt.length > 4000) {
            throw new Error("Study data is too large. Reduce priority topics and try again.");
        }

        generateSmartPlanBtn.disabled = true;
        generateSmartPlanBtn.textContent = "Generating your timetable...";
        status.textContent = "Nexus AI is analysing your study data...";
        resultCard.hidden = true;
        answer.textContent = "";

        try {
            const response = await fetch(`${API_URL}/api/student/ai/chat`, {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${sessionStorage.getItem("token")}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    message: prompt,
                    searchQuery: (
                        "Study planning, revision strategies, engineering subjects, exam preparation. Priority topics: " +
                        (priorityTopics || "general subject revision")
                    ).slice(0, 999)
                })
            });

            const result = await response.json().catch(() => ({}));

            if (response.status === 401) {
                sessionStorage.clear();
                alert("Your login session has expired. Please log in again.");
                window.location.replace("index.html");
                return;
            }

            if (!response.ok || !result.success || !result.answer) {
                throw new Error(result.message || "Could not generate your study timetable.");
            }

            answer.textContent = result.answer;
            resultCard.hidden = false;
            status.textContent = "Your personalised study timetable is ready.";
        } catch (error) {
            console.error("Nexus AI Smart Planner error:", error);
            status.textContent = error.message ||
                "Unable to generate your timetable. Please try again.";
        } finally {
            generateSmartPlanBtn.disabled = false;
            generateSmartPlanBtn.textContent = "✦ Generate my study timetable";
        }
    }

    generateSmartPlanBtn.addEventListener("click", generateSmartStudyPlan);

    async function generateCareerRoadmap() {
        const status = $("careerGuidanceStatus");
        const resultCard = $("careerGuidanceResult");
        const answer = $("careerGuidanceAnswer");

        if (generateCareerPlanBtn.disabled) return;

        const target = $("careerTarget").value;
        const year = $("careerYear").value;
        const skills = $("careerSkills").value.trim();
        const weeklyHours = Number($("careerWeeklyHours").value);
        const goal = $("careerGoal").value.trim();

        if (!Number.isInteger(weeklyHours) || weeklyHours < 1 || weeklyHours > 60) {
            status.textContent = "Please enter between 1 and 60 hours per week.";
            return;
        }

        const prompt = [
            "Act as Nexus AI, a practical and beginner-friendly engineering career and placement coach.",
            "Create a personalised career and placement roadmap using this student profile:",
            "Target career: " + target,
            "Current engineering year: " + year,
            "Current skills: " + (skills || "Not specified; assume beginner level and do not invent skills."),
            "Available preparation time: " + weeklyHours + " hours per week",
            "Placement goal or interests: " + (goal || "General internship and placement preparation"),
            "",
            "Write a structured, actionable response with these sections:",
            "1. Career overview: explain the target career, suitable entry-level roles, and what the work involves.",
            "2. Skill-gap analysis: separate known skills from skills to learn; mark assumptions clearly.",
            "3. Learning roadmap: beginner, intermediate, and advanced phases with topics, order, and realistic milestones.",
            "4. Project portfolio: suggest at least three projects of increasing difficulty, with features and skills demonstrated.",
            "5. Placement preparation: coding/problem-solving, aptitude, CS fundamentals, technical interviews, and HR interviews.",
            "6. Resume and profile: practical resume, GitHub, LinkedIn, and project presentation guidance.",
            "7. Weekly timetable: distribute the available " + weeklyHours + " hours across learning, practice, projects, and revision.",
            "8. Progress milestones: measurable goals for the next 30, 60, and 90 days.",
            "9. Job-readiness checklist: explain how the student can assess readiness for internships and placements.",
            "",
            "Adapt expectations to the student's current engineering year. For a first-year student, prioritise programming fundamentals, mathematics, communication, and consistent project practice; do not create unnecessary pressure to apply immediately.",
            "Use clear headings, numbered steps, practical examples, and simple language. Explain unfamiliar technical terms briefly.",
            "Be realistic. Do not guarantee jobs, salaries, internships, or placement outcomes. Do not invent the student's qualifications or claim that company requirements are universal.",
            "Finish with three concrete actions the student can start this week."
        ].join("\n");

        generateCareerPlanBtn.disabled = true;
        generateCareerPlanBtn.textContent = "Generating your roadmap...";
        status.textContent = "Nexus AI is analysing your career profile...";
        resultCard.hidden = true;

        try {
            const response = await fetch(`${API_URL}/api/student/ai/chat`, {
                method: "POST",
                headers: {
                    "Authorization": `Bearer ${sessionStorage.getItem("token")}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    message: prompt,
                    searchQuery: (
                        "Career roadmap skills gap learning projects aptitude coding technical interviews resume placement preparation " +
                        target
                    ).slice(0, 999)
                })
            });

            const result = await response.json().catch(() => ({}));

            if (response.status === 401) {
                sessionStorage.clear();
                alert("Your login session has expired. Please log in again.");
                window.location.replace("index.html");
                return;
            }

            if (!response.ok || !result.success || !result.answer) {
                throw new Error(result.message || "Could not generate your career roadmap.");
            }

            answer.textContent = result.answer;
            resultCard.hidden = false;
            status.textContent = "Your personalised career roadmap is ready.";
        } catch (error) {
            console.error("Nexus AI Career Guidance error:", error);
            status.textContent = error.message || "Unable to generate your career roadmap. Please try again.";
        } finally {
            generateCareerPlanBtn.disabled = false;
            generateCareerPlanBtn.textContent = "✦ Generate my career roadmap";
        }
    }

    generateCareerPlanBtn.addEventListener("click", generateCareerRoadmap);

    loadHistory();
    setMode("General");
})();
