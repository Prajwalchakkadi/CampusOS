(() => {
    "use strict";

    const $ = id => document.getElementById(id);
    const STORAGE_KEY = "campusos_placement_progress_v1";

    const token = sessionStorage.getItem("token");
    const role = sessionStorage.getItem("userRole");

    if (!token || role !== "Student") {
        alert("Please log in using your student account.");
        window.location.replace("index.html");
        return;
    }

    const roadmaps = {
        aptitude: {
            title: "Aptitude Roadmap",
            icon: "🧠",
            description: "Build quantitative, logical and verbal reasoning skills for placement assessments.",
            topics: [
                "Number systems, percentages, ratios and averages",
                "Profit, loss, simple and compound interest",
                "Time, speed, distance and work",
                "Logical reasoning, puzzles and analytical thinking",
                "Verbal ability, grammar and reading comprehension",
                "Timed aptitude tests and mock assessments"
            ],
            tasks: [
                "Practise quantitative aptitude",
                "Complete logical reasoning exercises",
                "Improve verbal ability",
                "Attempt a timed aptitude mock test"
            ]
        },
        coding: {
            title: "Coding Roadmap",
            icon: "💻",
            description: "Develop programming fundamentals, data structures and problem-solving ability.",
            topics: [
                "C, C++ and Python programming fundamentals",
                "Variables, loops, functions and recursion",
                "Arrays, strings and searching",
                "Stacks, queues, linked lists and trees",
                "Sorting, searching and algorithm fundamentals",
                "Timed coding challenges and assessments"
            ],
            tasks: [
                "Revise programming fundamentals",
                "Practise arrays and strings",
                "Solve basic data structure problems",
                "Complete a timed coding practice test"
            ]
        },
        technical: {
            title: "Technical Interview Roadmap",
            icon: "⚙️",
            description: "Strengthen core computer science concepts and learn to explain your projects confidently.",
            topics: [
                "Object-oriented programming concepts",
                "DBMS, database design and SQL queries",
                "Operating systems and process management",
                "Computer networks and internet fundamentals",
                "Programming language and problem-solving questions",
                "Project explanation and technical mock interviews"
            ],
            tasks: [
                "Revise OOP and programming concepts",
                "Study DBMS and SQL fundamentals",
                "Revise operating systems and computer networks",
                "Practise explaining your projects"
            ]
        },
        hr: {
            title: "HR Interview Roadmap",
            icon: "🤝",
            description: "Improve communication, confidence and professional interview skills.",
            topics: [
                "Prepare a clear self-introduction",
                "Strengths, weaknesses and career goals",
                "Why should we hire you?",
                "Teamwork and problem-solving examples",
                "Situational and behavioural questions",
                "Mock HR interviews and communication practice"
            ],
            tasks: [
                "Prepare your self-introduction",
                "Practise common HR interview questions",
                "Prepare examples of teamwork and problem-solving",
                "Complete a mock HR interview"
            ]
        },
        resume: {
            title: "Resume & Portfolio Roadmap",
            icon: "📄",
            description: "Build a professional profile that presents your education, skills and projects.",
            topics: [
                "Create a clear one-page student resume",
                "Present education, skills and achievements",
                "Organise projects and code on GitHub",
                "Build a professional LinkedIn profile",
                "Prepare project demonstrations and documentation",
                "Review your portfolio for internship applications"
            ],
            tasks: [
                "Prepare or update your student resume",
                "Organise your GitHub projects",
                "Update your LinkedIn profile",
                "Prepare a project demonstration"
            ]
        }
    };

    const page = document.body.dataset.roadmap;
    const content = $("roadmapContent");
    const status = $("roadmapStatus");
    const menuButton = $("menuBtn");

    let completedTasks = {};

    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
        if (saved && typeof saved === "object" && !Array.isArray(saved)) {
            completedTasks = saved;
        }
    } catch (error) {
        console.warn("Could not read placement progress:", error);
    }

    function saveProgress() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(completedTasks));
            if (status) status.textContent = "Your progress has been saved.";
        } catch (error) {
            console.error("Could not save placement progress:", error);
            if (status) status.textContent = "Unable to save progress. Check browser storage.";
        }
    }

    function getCompletedCount() {
        return Object.values(completedTasks).filter(value => value === true).length;
    }

    function makeTask(sectionIndex, taskIndex, task) {
        const taskId = "placement-" + sectionIndex + "-" + taskIndex;
        const label = document.createElement("label");
        label.className = "tracker-task";

        const checkbox = document.createElement("input");
        checkbox.type = "checkbox";
        checkbox.checked = completedTasks[taskId] === true;

        checkbox.addEventListener("change", () => {
            completedTasks[taskId] = checkbox.checked;
            saveProgress();
            render();
        });

        const text = document.createElement("span");
        text.textContent = task;

        label.append(checkbox, text);
        return label;
    }

    function makeGroup(section, sectionIndex) {
        const group = document.createElement("section");
        group.className = "tracker-group";

        const heading = document.createElement("h3");
        heading.textContent = section.title;
        group.appendChild(heading);

        if (section.topics) {
            const topicHeading = document.createElement("p");
            topicHeading.textContent = "Learning topics";
            topicHeading.className = "roadmap-subheading";
            group.appendChild(topicHeading);

            const list = document.createElement("ul");
            list.className = "roadmap-topic-list";

            section.topics.forEach(topic => {
                const item = document.createElement("li");
                item.textContent = topic;
                list.appendChild(item);
            });

            group.appendChild(list);
        }

        const taskHeading = document.createElement("p");
        taskHeading.textContent = "Your completion milestones";
        taskHeading.className = "roadmap-subheading";
        group.appendChild(taskHeading);

        section.tasks.forEach((task, taskIndex) => {
            group.appendChild(makeTask(sectionIndex, taskIndex, task));
        });

        return group;
    }

    function render() {
        if (!content) return;

        content.replaceChildren();

        const selected = roadmaps[page];

        const sections = page === "tracker"
            ? Object.values(roadmaps).map(section => section)
            : selected ? [selected] : [];

        sections.forEach((section, index) => {
            const originalIndex = page === "tracker"
                ? Object.keys(roadmaps).indexOf(
                    Object.keys(roadmaps).find(key => roadmaps[key] === section)
                )
                : Object.keys(roadmaps).indexOf(page);

            content.appendChild(makeGroup(section, originalIndex));
        });

        const completed = getCompletedCount();
        const total = 20;
        const percentage = Math.round((completed / total) * 100);

        const count = $("roadmapCompleted");
        const progress = $("roadmapPercentage");
        const bar = $("roadmapProgressBar");

        if (count) count.textContent = completed + " / " + total + " completed";
        if (progress) progress.textContent = percentage + "% complete";
        if (bar) bar.style.width = percentage + "%";
    }

    if (menuButton) {
        menuButton.addEventListener("click", () => {
            $("sidebar").classList.toggle("open");
        });
    }

    const resetButton = $("resetPlacementProgress");
    if (resetButton) {
        resetButton.addEventListener("click", () => {
            if (!confirm("Are you sure you want to reset all placement preparation progress?")) {
                return;
            }

            completedTasks = {};
            saveProgress();
            render();

            if (status) status.textContent = "Your placement progress has been reset.";
        });
    }

    render();
})();
