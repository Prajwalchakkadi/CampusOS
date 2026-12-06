(() => {
    "use strict";

    const root = document.getElementById("aptitudeLearningCentre");
    if (!root) return;

    const chapters = [
        {
            title: "Number Systems",
            icon: "🔢",
            level: "Beginner",
            concepts: [
                "Natural numbers: 1, 2, 3, ...",
                "Whole numbers: 0, 1, 2, 3, ...",
                "Integers include positive and negative numbers.",
                "Prime numbers have exactly two factors.",
                "HCF is the greatest common factor; LCM is the smallest common multiple."
            ],
            formulas: [
                "For two numbers: HCF × LCM = Product of the numbers",
                "Sum of first n natural numbers = n(n + 1) / 2",
                "A number divisible by 3 has a digit sum divisible by 3."
            ],
            example: "Find the HCF of 12 and 18. Factors of 12: 1, 2, 3, 4, 6, 12. Factors of 18: 1, 2, 3, 6, 9, 18. Answer: 6."
        },
        {
            title: "Percentages",
            icon: "📊",
            level: "Beginner",
            concepts: [
                "Percentage means a value out of 100.",
                "Convert a fraction into a percentage by multiplying by 100.",
                "Percentage increase compares the increase with the original value.",
                "Percentage decrease compares the decrease with the original value."
            ],
            formulas: [
                "Percentage = (Part / Whole) × 100",
                "Percentage change = (Change / Original value) × 100",
                "New value after increase = Original × (1 + Rate / 100)",
                "New value after decrease = Original × (1 − Rate / 100)"
            ],
            example: "Find 20% of 500. Calculation: (20 / 100) × 500 = 100. Answer: 100."
        },
        {
            title: "Ratio & Proportion",
            icon: "⚖️",
            level: "Beginner",
            concepts: [
                "A ratio compares two quantities.",
                "Simplify a ratio by dividing both terms by their HCF.",
                "Equivalent ratios represent the same relationship.",
                "Proportion means two ratios are equal."
            ],
            formulas: [
                "a : b = a / b",
                "If a : b = c : d, then a × d = b × c",
                "Share = (Individual ratio / Total ratio) × Total amount"
            ],
            example: "Divide ₹600 in the ratio 2:3. Total parts = 5. First share = 2/5 × 600 = ₹240. Second share = 3/5 × 600 = ₹360."
        },
        {
            title: "Averages",
            icon: "📈",
            level: "Beginner",
            concepts: [
                "Average represents the central value of a group.",
                "The average changes when values are added or removed.",
                "Weighted averages account for different weights.",
                "Always calculate the total before dividing."
            ],
            formulas: [
                "Average = Sum of observations / Number of observations",
                "Sum = Average × Number of observations",
                "Combined average = Total sum / Total observations"
            ],
            example: "Find the average of 10, 20, 30 and 40. Sum = 100. Number of values = 4. Average = 100/4 = 25."
        },
        {
            title: "Profit & Loss",
            icon: "💰",
            level: "Intermediate",
            concepts: [
                "Cost Price (CP) is the purchase price.",
                "Selling Price (SP) is the selling price.",
                "Profit occurs when SP is greater than CP.",
                "Loss occurs when SP is less than CP.",
                "Discount is calculated on the marked price."
            ],
            formulas: [
                "Profit = SP − CP",
                "Loss = CP − SP",
                "Profit % = (Profit / CP) × 100",
                "Loss % = (Loss / CP) × 100",
                "Discount = Marked Price − Selling Price"
            ],
            example: "An item costs ₹800 and sells for ₹1,000. Profit = ₹200. Profit percentage = (200/800) × 100 = 25%."
        },
        {
            title: "Time & Work",
            icon: "⏱️",
            level: "Intermediate",
            concepts: [
                "Work done depends on the rate and time.",
                "If a person finishes work in n days, one-day work is 1/n.",
                "Combined work rates are added when people work together.",
                "More workers generally reduce completion time when efficiency is equal."
            ],
            formulas: [
                "Work = Efficiency × Time",
                "One-day work = 1 / Number of days",
                "Combined rate = Individual rate A + Individual rate B",
                "Time together = 1 / Combined rate"
            ],
            example: "A completes a job in 10 days and B in 15 days. Combined daily work = 1/10 + 1/15 = 1/6. Together they finish in 6 days."
        }
    ];

    const questions = [
        {
            topic: "Number Systems",
            q: "What is the HCF of 12 and 18?",
            options: ["3", "6", "9", "12"],
            answer: 1,
            explanation: "The common factors are 1, 2, 3 and 6. The greatest is 6."
        },
        {
            topic: "Number Systems",
            q: "What is the sum of the first 10 natural numbers?",
            options: ["45", "50", "55", "60"],
            answer: 2,
            explanation: "Using n(n + 1)/2: 10 × 11 / 2 = 55."
        },
        {
            topic: "Percentages",
            q: "What is 25% of 240?",
            options: ["40", "50", "60", "80"],
            answer: 2,
            explanation: "25/100 × 240 = 60."
        },
        {
            topic: "Percentages",
            q: "A price of ₹500 increases by 10%. What is the new price?",
            options: ["₹510", "₹525", "₹550", "₹600"],
            answer: 2,
            explanation: "10% of 500 is 50. New price = 500 + 50 = ₹550."
        },
        {
            topic: "Ratio & Proportion",
            q: "Simplify the ratio 20:30.",
            options: ["1:2", "2:3", "3:4", "4:5"],
            answer: 1,
            explanation: "Divide both terms by their HCF, 10. The result is 2:3."
        },
        {
            topic: "Ratio & Proportion",
            q: "Divide 100 in the ratio 2:3. What is the first share?",
            options: ["20", "30", "40", "60"],
            answer: 2,
            explanation: "Total parts = 5. First share = 2/5 × 100 = 40."
        },
        {
            topic: "Averages",
            q: "What is the average of 10, 20 and 30?",
            options: ["15", "20", "25", "30"],
            answer: 1,
            explanation: "(10 + 20 + 30) / 3 = 20."
        },
        {
            topic: "Averages",
            q: "The average of 5 numbers is 12. What is their sum?",
            options: ["50", "55", "60", "65"],
            answer: 2,
            explanation: "Sum = Average × Count = 12 × 5 = 60."
        },
        {
            topic: "Profit & Loss",
            q: "An item costs ₹400 and sells for ₹500. What is the profit percentage?",
            options: ["20%", "25%", "30%", "40%"],
            answer: 1,
            explanation: "Profit = 100. Profit percentage = 100/400 × 100 = 25%."
        },
        {
            topic: "Profit & Loss",
            q: "An item bought for ₹800 is sold for ₹720. Find the loss.",
            options: ["₹60", "₹70", "₹80", "₹100"],
            answer: 2,
            explanation: "Loss = CP − SP = 800 − 720 = ₹80."
        },
        {
            topic: "Time & Work",
            q: "A finishes a job in 5 days. What fraction of the work does A complete in one day?",
            options: ["1/2", "1/3", "1/4", "1/5"],
            answer: 3,
            explanation: "One-day work = 1 / Total days = 1/5."
        },
        {
            topic: "Time & Work",
            q: "A can complete work in 6 days and B in 6 days. How long together?",
            options: ["2 days", "3 days", "6 days", "12 days"],
            answer: 1,
            explanation: "Combined daily work = 1/6 + 1/6 = 1/3. They finish in 3 days."
        }
    ];

    const el = (tag, className, value) => {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (value !== undefined) node.textContent = value;
        return node;
    };

    root.replaceChildren();

    const heading = el("div", "aptitude-section-heading");
    heading.append(
        el("span", "aptitude-eyebrow", "CAMPUSOS • SMART LEARNING"),
        el("h2", "", "Aptitude Learning Centre"),
        el("p", "", "Learn the concept, understand the formula, study a solved example and practise.")
    );
    root.appendChild(heading);

    const contentArea = el("div", "aptitude-content-area");
    const chapterViews = new Map();

    function buildChapterQuiz(chapter) {
        const chapterQuestions = questions.filter(
            question => question.topic === chapter.title
        );

        const quiz = el("section", "aptitude-quiz");
        quiz.append(
            el("span", "aptitude-eyebrow", "CHAPTER PRACTICE"),
            el("h3", "", `Quiz: ${chapter.title}`),
            el("p", "", `${chapterQuestions.length} questions • Instant feedback • Separate chapter score`)
        );

        const quizInfo = el("div", "aptitude-quiz-info");
        const questionNumber = el("strong", "", "");
        const scoreLabel = el("span", "", "Score: 0");
        quizInfo.append(questionNumber, scoreLabel);

        const progress = el("div", "aptitude-quiz-progress");
        const progressBar = el("div", "");
        progress.appendChild(progressBar);

        const topic = el("span", "aptitude-question-topic", chapter.title);
        const questionText = el("h3", "aptitude-question-text", "");
        const options = el("div", "aptitude-options");
        const feedback = el("div", "aptitude-feedback");
        feedback.setAttribute("aria-live", "polite");

        const next = el("button", "aptitude-next-btn", "Next question");
        next.type = "button";
        next.hidden = true;

        const restart = el("button", "aptitude-restart-btn", "Restart this quiz");
        restart.type = "button";
        restart.hidden = true;

        quiz.append(
            quizInfo, progress, topic, questionText,
            options, feedback, next, restart
        );

        let current = 0;
        let score = 0;
        let answered = false;

        function finishQuiz() {
            questionNumber.textContent = "Chapter quiz completed";
            scoreLabel.textContent = `Final score: ${score} / ${chapterQuestions.length}`;
            progressBar.style.width = "100%";
            topic.textContent = "CHAPTER RESULT";

            questionText.textContent = score === chapterQuestions.length
                ? "Excellent! You answered every question correctly."
                : score >= Math.ceil(chapterQuestions.length / 2)
                    ? "Good effort! Review the explanations and try again."
                    : "Keep practising! Revise this chapter and attempt the quiz again.";

            options.replaceChildren();
            feedback.textContent =
                `Your ${chapter.title} score: ${score} out of ${chapterQuestions.length}.`;
            next.hidden = true;
            restart.hidden = false;
        }

        function showQuestion() {
            const item = chapterQuestions[current];
            answered = false;

            questionNumber.textContent =
                `Question ${current + 1} of ${chapterQuestions.length}`;
            scoreLabel.textContent = `Score: ${score}`;
            progressBar.style.width =
                `${(current / chapterQuestions.length) * 100}%`;

            topic.textContent = chapter.title;
            questionText.textContent = item.q;
            feedback.textContent = "";
            feedback.className = "aptitude-feedback";
            options.replaceChildren();
            next.hidden = true;

            item.options.forEach((answer, index) => {
                const button = el("button", "aptitude-option", answer);
                button.type = "button";

                button.addEventListener("click", () => {
                    if (answered) return;
                    answered = true;

                    const correct = index === item.answer;
                    if (correct) score++;

                    Array.from(options.children).forEach((option, optionIndex) => {
                        option.disabled = true;

                        if (optionIndex === item.answer) {
                            option.classList.add("correct");
                        } else if (optionIndex === index) {
                            option.classList.add("incorrect");
                        }
                    });

                    feedback.className =
                        `aptitude-feedback ${correct ? "is-correct" : "is-incorrect"}`;
                    feedback.textContent =
                        `${correct ? "Correct!" : "Not quite."} ${item.explanation}`;

                    scoreLabel.textContent = `Score: ${score}`;
                    next.textContent =
                        current === chapterQuestions.length - 1
                            ? "See chapter result"
                            : "Next question";
                    next.hidden = false;
                });

                options.appendChild(button);
            });
        }

        next.addEventListener("click", () => {
            current++;
            if (current >= chapterQuestions.length) {
                finishQuiz();
            } else {
                showQuestion();
            }
        });

        restart.addEventListener("click", () => {
            current = 0;
            score = 0;
            restart.hidden = true;
            showQuestion();
        });

        if (chapterQuestions.length) {
            showQuestion();
        } else {
            questionNumber.textContent = "No questions available";
            questionText.textContent = "Questions for this chapter will be added soon.";
            progressBar.style.width = "0%";
        }

        return quiz;
    }

    function renderChapterList() {
        contentArea.replaceChildren();

        const grid = el("div", "aptitude-chapter-grid");

        chapters.forEach((chapter, index) => {
            const card = el("button", "aptitude-chapter-card");
            card.type = "button";

            const top = el("div", "aptitude-chapter-top");
            top.append(
                el("span", "aptitude-chapter-icon", chapter.icon),
                el("span", "aptitude-level", chapter.level)
            );

            card.append(
                top,
                el("h3", "", `${index + 1}. ${chapter.title}`),
                el("span", "aptitude-chapter-card-open", "Open chapter →")
            );

            card.addEventListener("click", () => openChapter(chapter, index));
            grid.appendChild(card);
        });

        contentArea.appendChild(grid);
    }

    function openChapter(chapter, index) {
        contentArea.replaceChildren();

        const back = el("button", "aptitude-chapter-back", "← Back to Chapters");
        back.type = "button";
        back.addEventListener("click", renderChapterList);
        contentArea.appendChild(back);

        if (!chapterViews.has(index)) {
            const detail = el("div", "aptitude-chapter-detail");

            const roadmap = el("section", "aptitude-roadmap");
            roadmap.append(
        el("span", "aptitude-section-icon aptitude-roadmap-icon", "🗺️"),
                el("span", "aptitude-eyebrow", "YOUR LEARNING PATH"),
                el("h3", "", `${chapter.title} Roadmap`),
                el("p", "", "Follow these steps in order to complete this chapter.")
            );

            const roadmapList = el("ol", "aptitude-roadmap-list");

            const conceptStep = el("li", "aptitude-roadmap-step");
            conceptStep.append(
                el("strong", "", "Step 1: Learn the core concepts"),
                el("p", "", "Understand each topic before moving to formulas.")
            );
            const conceptTopics = el("ul", "aptitude-roadmap-topics");
            chapter.concepts.forEach(item => {
                conceptTopics.appendChild(el("li", "", item));
            });
            conceptStep.appendChild(conceptTopics);
            roadmapList.appendChild(conceptStep);

            const formulaStep = el("li", "aptitude-roadmap-step");
            formulaStep.append(
                el("strong", "", "Step 2: Study the important formulas"),
                el("p", "", "Understand when and how to apply each formula.")
            );
            const formulaTopics = el("ul", "aptitude-roadmap-topics");
            chapter.formulas.forEach(item => {
                formulaTopics.appendChild(el("li", "", item));
            });
            formulaStep.appendChild(formulaTopics);
            roadmapList.appendChild(formulaStep);

            const exampleStep = el("li", "aptitude-roadmap-step");
            exampleStep.append(
                el("strong", "", "Step 3: Understand the solved example"),
                el("p", "", "Follow the calculation carefully and practise solving it yourself.")
            );
            roadmapList.appendChild(exampleStep);

            const quizStep = el("li", "aptitude-roadmap-step");
            quizStep.append(
                el("strong", "", "Step 4: Complete the chapter quiz"),
                el("p", "", "Test your understanding and review the explanations.")
            );
            roadmapList.appendChild(quizStep);

            roadmap.appendChild(roadmapList);



            const synopsis = el("section", "aptitude-synopsis");
            const synopsisTop = el("div", "aptitude-chapter-top");
            synopsisTop.append(
                el("span", "aptitude-section-icon aptitude-synopsis-icon", "📚"),
                el("span", "aptitude-level", chapter.level)
            );

            synopsis.append(
                synopsisTop,
                el("span", "aptitude-eyebrow", "CHAPTER SYNOPSIS"),
                el("h3", "", chapter.title),
                el("h4", "", "Key concepts")
            );

            const concepts = el("ul", "aptitude-concept-list");
            chapter.concepts.forEach(item => {
                concepts.appendChild(el("li", "", item));
            });

            synopsis.append(concepts, el("h4", "", "Important formulas"));

            const formulas = el("ul", "aptitude-formula-list");
            chapter.formulas.forEach(item => {
                formulas.appendChild(el("li", "", item));
            });

            const example = el("div", "aptitude-example");
            example.append(
                el("strong", "", "Solved example"),
                el("p", "", chapter.example)
            );

            synopsis.append(formulas, example);

            const quizSection = el("section", "aptitude-quiz-section");
            quizSection.append(
                el("span", "aptitude-section-icon aptitude-quiz-icon", "🎯"),
        el("span", "aptitude-eyebrow", "CHAPTER QUIZ"),
                buildChapterQuiz(chapter)
            );

            const sectionNav = el("div", "aptitude-section-nav");
            const sectionContent = el("div", "aptitude-section-content");

            const sectionOptions = [
                { id: "roadmap", label: "🗺️ Roadmap", section: roadmap },
                { id: "synopsis", label: "📚 Synopsis", section: synopsis },
                { id: "quiz", label: "🎯 Quiz", section: quizSection }
            ];

            function showSection(selectedSection, activeButton) {
                sectionContent.replaceChildren(selectedSection);

                sectionNav.querySelectorAll("button").forEach(button => {
                    button.classList.toggle("active", button === activeButton);
                });
            }

            sectionOptions.forEach((option, optionIndex) => {
                const button = el("button", "aptitude-section-nav-button", option.label);
                button.type = "button";
                button.addEventListener("click", () => {
                    showSection(option.section, button);
                });
                sectionNav.appendChild(button);

                if (optionIndex === 0) {
                    showSection(option.section, button);
                }
            });

            detail.append(sectionNav, sectionContent);
            chapterViews.set(index, detail);
        }

        contentArea.appendChild(chapterViews.get(index));
    }

    renderChapterList();
    root.appendChild(contentArea);

    console.log("CampusOS Aptitude Learning Centre ready.");
})();
