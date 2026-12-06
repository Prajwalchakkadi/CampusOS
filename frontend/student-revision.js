import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const $ = id => document.getElementById(id);

const STORAGE = {
  cards: "campusos_revision_custom_cards",
  reviewed: "campusos_revision_reviewed",
  score: "campusos_revision_last_score",
  activity: "campusos_revision_activity"
};

const subjects = {
  "Programming in C": {
    cards: [
      ["What is a variable in C?", "A named memory location used to store data."],
      ["What is an array?", "A collection of elements of the same data type."],
      ["What is a pointer?", "A variable that stores the memory address of another variable."],
      ["What does a for loop do?", "Repeats a block of code while its condition remains true."],
      ["What is a function?", "A reusable block of code that performs a specific task."],
      ["What is recursion?", "A function calling itself to solve a problem."],
      ["What is the use of printf()?", "It displays formatted output on the screen."],
      ["What is the use of scanf()?", "It reads formatted input from the user."],
      ["What does sizeof() return?", "The size of a data type or object in bytes."],
      ["What is a NULL pointer?", "A pointer that does not point to a valid object."]
    ],
    quiz: [
      ["Which symbol ends a C statement?", [";", ":", ".", ","], 0, "A semicolon terminates most C statements."],
      ["Which function is the entry point of a C program?", ["start()", "main()", "run()", "printf()"], 1, "Execution normally begins in main()."],
      ["Which data type stores a whole number?", ["float", "char", "int", "double"], 2, "The int type stores integer values."],
      ["Which operator gives the address of a variable?", ["*", "&", "%", "#"], 1, "The & operator returns an object's address."],
      ["Which loop executes at least once?", ["for", "while", "do-while", "None"], 2, "A do-while checks its condition after executing the body."]
    ]
  },
  "Mathematics": {
    cards: [
      ["What is a matrix?", "A rectangular arrangement of numbers in rows and columns."],
      ["What is a determinant?", "A scalar value calculated from a square matrix."],
      ["What is the identity matrix?", "A square matrix with ones on its main diagonal and zeros elsewhere."],
      ["What is differentiation?", "The process of finding the rate of change of a function."],
      ["What is integration?", "The process of finding an antiderivative or accumulated quantity."],
      ["What is the derivative of x²?", "2x."],
      ["What is the integral of x?", "x²/2 + C."],
      ["What is a singular matrix?", "A square matrix whose determinant is zero."],
      ["What is the rank of a matrix?", "The maximum number of linearly independent rows or columns."],
      ["What is a limit?", "The value a function approaches as its input approaches a point."]
    ],
    quiz: [
      ["What is the derivative of x³?", ["x²", "2x", "3x²", "3x"], 2, "Using the power rule, d(x³)/dx = 3x²."],
      ["What is the determinant of a 2×2 identity matrix?", ["0", "1", "2", "-1"], 1, "The determinant of the identity matrix is 1."],
      ["What is the integral of 1 dx?", ["1", "x + C", "0", "x² + C"], 1, "The antiderivative of 1 is x + C."],
      ["A matrix with determinant zero is:", ["Identity", "Singular", "Diagonal", "Unit"], 1, "A zero determinant means the matrix is singular."],
      ["What is the derivative of a constant?", ["1", "x", "0", "Constant"], 2, "The derivative of a constant is zero."]
    ]
  },
  "Physics": {
    cards: [
      ["What is a semiconductor?", "A material with electrical conductivity between a conductor and an insulator."],
      ["What is doping?", "Adding controlled impurities to a semiconductor to change its conductivity."],
      ["What is an intrinsic semiconductor?", "A pure semiconductor without intentionally added impurities."],
      ["What is an extrinsic semiconductor?", "A semiconductor whose conductivity is modified by doping."],
      ["What is a superconductor?", "A material that exhibits zero electrical resistance below a critical temperature."],
      ["What is critical temperature?", "The temperature below which a material becomes superconducting."],
      ["What is a nanomaterial?", "A material with at least one dimension typically between 1 and 100 nanometres."],
      ["What is the photoelectric effect?", "Emission of electrons from a material when light of sufficient frequency falls on it."],
      ["What is band gap?", "The energy difference between the valence band and conduction band."],
      ["What is Hall effect?", "The development of a transverse voltage across a current-carrying conductor in a magnetic field."]
    ],
    quiz: [
      ["What is the typical size range of nanomaterials?", ["1–100 nm", "1–100 mm", "1–100 cm", "1–100 m"], 0, "Nanomaterials typically have dimensions in the 1–100 nm range."],
      ["Which material has zero resistance below critical temperature?", ["Copper", "Superconductor", "Glass", "Silicon"], 1, "A superconductor exhibits zero DC electrical resistance in its superconducting state."],
      ["What is added during semiconductor doping?", ["Heat", "Impurities", "Light", "Water"], 1, "Controlled impurities change the carrier concentration."],
      ["Which semiconductor has no intentional impurities?", ["Extrinsic", "Intrinsic", "P-type", "N-type"], 1, "An intrinsic semiconductor is ideally pure."],
      ["What is the SI unit of magnetic flux density?", ["Weber", "Tesla", "Henry", "Volt"], 1, "Magnetic flux density is measured in tesla."]
    ]
  },
  "Electronics": {
    cards: [
      ["What is a diode?", "A semiconductor device that primarily allows current to flow in one direction."],
      ["What is forward bias?", "A diode connection that allows significant current to flow."],
      ["What is reverse bias?", "A diode connection that blocks current except for a small leakage current."],
      ["What is a transistor?", "A semiconductor device used for switching or amplification."],
      ["What is an LED?", "A light-emitting diode that produces light when forward biased."],
      ["What is a rectifier?", "A circuit that converts AC into pulsating DC."],
      ["What is a logic gate?", "A digital circuit that performs a Boolean operation."],
      ["What is a NOT gate?", "A gate that produces the complement of its input."],
      ["What is a Zener diode?", "A diode designed to operate in reverse breakdown for voltage regulation."],
      ["What is a capacitor?", "A component that stores electrical energy in an electric field."]
    ],
    quiz: [
      ["Which component converts AC into pulsating DC?", ["Amplifier", "Rectifier", "Oscillator", "Transistor"], 1, "A rectifier performs AC-to-DC conversion."],
      ["Which gate produces the opposite of its input?", ["AND", "OR", "NOT", "XOR"], 2, "A NOT gate inverts its input."],
      ["Which device emits light?", ["Zener diode", "LED", "Resistor", "Capacitor"], 1, "LED stands for light-emitting diode."],
      ["A transistor can be used as:", ["Only a resistor", "A switch and amplifier", "Only a battery", "Only a capacitor"], 1, "Transistors are widely used for switching and amplification."],
      ["Which component stores energy in an electric field?", ["Capacitor", "Diode", "Fuse", "LED"], 0, "A capacitor stores energy in its electric field."]
    ]
  }
};

const requestedSubject = new URLSearchParams(window.location.search).get("subject");
const validSubject = Object.prototype.hasOwnProperty.call(subjects, requestedSubject)
  ? requestedSubject
  : null;

if (validSubject) {
  $("revisionSubject").value = validSubject;
}

let subject = $("revisionSubject").value;
let mode = "flashcards";
let cardIndex = 0;
let answerVisible = false;
let quizIndex = 0;
let quizScore = 0;
let quizAnswered = false;
let quizFinished = false;
let activeQuizQuestions = null;
let activeQuizLabel = "";

function readStorage(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

let customCards = readStorage(STORAGE.cards, {});
let reviewed = readStorage(STORAGE.reviewed, {});
let lastScore = localStorage.getItem(STORAGE.score) || "—";
let activity = readStorage(STORAGE.activity, []);
if (!Array.isArray(activity)) activity = [];

function saveStorage(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    scheduleRevisionCloudSync();
    return true;
  } catch {
    return false;
  }
}

const REVISION_API_URL = `${window.location.origin}/api/study-planner/revision`;
let revisionCloudReady = false;
let revisionSyncTimer = null;
let revisionSyncBusy = false;

function scheduleRevisionCloudSync() {
  if (!revisionCloudReady) return;

  clearTimeout(revisionSyncTimer);
  revisionSyncTimer = setTimeout(syncRevisionToCloud, 900);
}

async function syncRevisionToCloud() {
  if (!revisionCloudReady || revisionSyncBusy || !auth.currentUser) return;

  revisionSyncBusy = true;

  try {
    const token = await auth.currentUser.getIdToken(true);

    const response = await fetch(REVISION_API_URL, {
      method: "PUT",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        customCards,
        reviewed,
        lastScore,
        activity
      })
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Cloud save failed.");
    }

    setRevisionStatus("✓ Revision progress synced securely to your account.");
  } catch (error) {
    console.error("Revision cloud sync:", error);
    setRevisionStatus("Cloud sync unavailable. Your progress remains saved on this device.", true);
  } finally {
    revisionSyncBusy = false;
  }
}

async function loadRevisionFromCloud(user) {
  revisionCloudReady = false;

  try {
    const token = await user.getIdToken(true);

    const response = await fetch(REVISION_API_URL, {
      headers: {
        "Authorization": `Bearer ${token}`
      }
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Unable to load revision data.");
    }

    const cloud = result.revision || {};
    const cloudCards = cloud.customCards || {};
    const cloudReviewed = cloud.reviewed || {};
    const cloudActivity = Array.isArray(cloud.activity) ? cloud.activity : [];

    const mergedCards = {};
    const mergedReviewed = {};

    for (const name of Object.keys(subjects)) {
      const combined = [
        ...(Array.isArray(cloudCards[name]) ? cloudCards[name] : []),
        ...(Array.isArray(customCards[name]) ? customCards[name] : [])
      ];

      const unique = new Map();

      for (const card of combined) {
        if (
          card &&
          typeof card.id === "string" &&
          typeof card.question === "string" &&
          typeof card.answer === "string"
        ) {
          unique.set(card.id, card);
        }
      }

      if (unique.size) mergedCards[name] = [...unique.values()];

      const ids = [
        ...(Array.isArray(cloudReviewed[name]) ? cloudReviewed[name] : []),
        ...(Array.isArray(reviewed[name]) ? reviewed[name] : [])
      ];

      mergedReviewed[name] = [...new Set(ids.filter(id => typeof id === "string"))];
    }

    customCards = mergedCards;
    reviewed = mergedReviewed;

    const activityById = new Map();
    for (const event of [...cloudActivity, ...activity]) {
      if (
        event &&
        typeof event.id === "string" &&
        ["review", "quiz"].includes(event.type) &&
        Object.keys(subjects).includes(event.subject) &&
        typeof event.timestamp === "string" &&
        Number.isFinite(Date.parse(event.timestamp)) &&
        (event.type !== "quiz" ||
          (Number.isInteger(event.score) && event.score >= 0 && event.score <= 100))
      ) {
        activityById.set(event.id, event);
      }
    }
    activity = [...activityById.values()]
      .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
      .slice(-500);

    if (cloud.lastScore && cloud.lastScore !== "—") {
      lastScore = cloud.lastScore;
    }

    saveStorage(STORAGE.cards, customCards);
    saveStorage(STORAGE.reviewed, reviewed);
    saveStorage(STORAGE.activity, activity);
    localStorage.setItem(STORAGE.score, lastScore);

    renderCard();

    if (mode === "questionbank") renderQuestionBank();

    revisionCloudReady = true;

    setRevisionStatus("✓ Your revision data is loaded. Syncing with your account...");

    await syncRevisionToCloud();
  } catch (error) {
    console.error("Revision cloud load:", error);
    revisionCloudReady = false;
    setRevisionStatus("Cloud unavailable. Your existing device progress is preserved.", true);
  }
}

function allCards() {
  const builtIn = subjects[subject].cards.map((item, index) => ({
    id: `built-${subject}-${index}`,
    question: item[0],
    answer: item[1]
  }));

  const personal = (customCards[subject] || []).map((item, index) => ({
    id: item.id || `custom-${index}`,
    question: item.question,
    answer: item.answer
  }));

  return [...builtIn, ...personal];
}

function renderWeeklyRevisionActivity() {
  const chart = $("revisionWeeklyActivity");
  const totalLabel = $("revisionWeeklyTotal");
  const quizSummary = $("revisionWeeklyQuizSummary");
  if (!chart || !totalLabel || !quizSummary) return;

  const days = [];
  const today = new Date();

  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date(today);
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - offset);

    const key = [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, "0"),
      String(date.getDate()).padStart(2, "0")
    ].join("-");

    const events = activity.filter(event => {
      const eventDate = new Date(event.timestamp);
      if (!Number.isFinite(eventDate.getTime())) return false;

      const eventKey = [
        eventDate.getFullYear(),
        String(eventDate.getMonth() + 1).padStart(2, "0"),
        String(eventDate.getDate()).padStart(2, "0")
      ].join("-");

      return eventKey === key;
    });

    days.push({
      key,
      label: date.toLocaleDateString("en-IN", { weekday: "short" }),
      reviews: events.filter(event => event.type === "review").length,
      quizzes: events.filter(event => event.type === "quiz")
    });
  }

  const totalReviews = days.reduce((sum, day) => sum + day.reviews, 0);
  const maxReviews = Math.max(1, ...days.map(day => day.reviews));

  chart.replaceChildren();

  days.forEach(day => {
    const column = document.createElement("div");
    column.className = "revision-weekly-day";

    const count = document.createElement("span");
    count.className = "revision-weekly-count";
    count.textContent = String(day.reviews);

    const track = document.createElement("div");
    track.className = "revision-weekly-bar-track";

    const bar = document.createElement("div");
    bar.className = "revision-weekly-bar";
    bar.style.height = `${day.reviews ? Math.max(5, (day.reviews / maxReviews) * 100) : 0}%`;
    track.appendChild(bar);

    const label = document.createElement("span");
    label.className = "revision-weekly-label";
    label.textContent = day.label;

    column.append(count, track, label);
    chart.appendChild(column);
  });

  totalLabel.textContent = `${totalReviews} review${totalReviews === 1 ? "" : "s"}`;

  const quizzes = days.flatMap(day => day.quizzes);
  if (!quizzes.length) {
    quizSummary.textContent = "No quiz activity in the last 7 days yet.";
  } else {
    const average = Math.round(
      quizzes.reduce((sum, event) => sum + event.score, 0) / quizzes.length
    );
    quizSummary.textContent =
      `${quizzes.length} quiz${quizzes.length === 1 ? "" : "zes"} completed · Average score: ${average}%`;
  }
}

function renderRevisionAnalytics() {
  const subjectNames = [
    "Programming in C",
    "Mathematics",
    "Physics",
    "Electronics"
  ];

  let totalCards = 0;
  let totalReviewed = 0;

  const container = document.getElementById("revisionSubjectAnalytics");
  if (!container) return;

  container.replaceChildren();

  subjectNames.forEach(name => {
    const builtIn = subjects[name].cards.map((item, index) => ({
      id: `built-${name}-${index}`
    }));

    const personal = (customCards[name] || []).map((item, index) => ({
      id: item.id || `custom-${index}`
    }));

    const cards = [...builtIn, ...personal];
    const reviewedIds = reviewed[name] || [];

    const completed = cards.filter(card =>
      reviewedIds.includes(card.id)
    ).length;

    const percentage = cards.length
      ? Math.round((completed / cards.length) * 100)
      : 0;

    totalCards += cards.length;
    totalReviewed += completed;

    const row = document.createElement("div");
    row.className = "revision-analytics-subject";

    const heading = document.createElement("div");
    heading.className = "revision-analytics-subject-heading";

    const label = document.createElement("span");
    label.textContent = name;

    const count = document.createElement("span");
    count.textContent = `${completed} / ${cards.length} (${percentage}%)`;

    heading.append(label, count);

    const track = document.createElement("div");
    track.className = "revision-analytics-track";
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", String(percentage));
    track.setAttribute("aria-label", `${name} revision progress`);

    const fill = document.createElement("div");
    fill.className = "revision-analytics-fill";
    fill.style.width = `${percentage}%`;

    track.appendChild(fill);
    row.append(heading, track);
    container.appendChild(row);
  });

  $("analyticsTotalCards").textContent = totalCards;
  $("analyticsReviewedCards").textContent = totalReviewed;
  $("analyticsQuizScore").textContent = lastScore;
  renderWeeklyRevisionActivity();
}

function updateStats() {
  const cards = allCards();
  $("revisionTotalCards").textContent = cards.length;
  $("revisionCompleted").textContent = (reviewed[subject] || []).filter(id =>
    cards.some(card => card.id === id)
  ).length;
  $("revisionQuizScore").textContent = lastScore;

  renderRevisionAnalytics();
}

function setRevisionStatus(message, error = false) {
  $("revisionStatus").textContent = message;
  $("revisionStatus").style.color = error ? "#b45353" : "#047857";
}

function renderCard() {
  const cards = allCards();
  const card = cards[cardIndex];

  if (!card) return;

  $("revisionCardPosition").textContent = `Card ${cardIndex + 1} / ${cards.length}`;
  $("revisionCardProgress").style.width = `${((cardIndex + 1) / cards.length) * 100}%`;
  $("revisionCardQuestion").textContent = card.question;
  $("revisionCardAnswer").textContent = card.answer;
  $("revisionCardAnswer").hidden = !answerVisible;
  $("revisionCardLabel").textContent = answerVisible ? "ANSWER" : "QUESTION";
  $("revisionCardHint").textContent = answerVisible
    ? "Choose how well you remembered"
    : "Tap the card to reveal the answer";
  $("revisionConfidence").hidden = !answerVisible;
  $("revisionPrevious").disabled = cardIndex === 0;
  $("revisionNext").disabled = cardIndex >= cards.length - 1;
  $("revisionReveal").textContent = answerVisible ? "Hide Answer" : "Reveal Answer";
  updateStats();
}

function revealCard() {
  answerVisible = !answerVisible;
  renderCard();
}

function moveCard(direction) {
  const cards = allCards();
  cardIndex = Math.max(0, Math.min(cards.length - 1, cardIndex + direction));
  answerVisible = false;
  renderCard();
}

function recordRevisionActivity(type, score) {
  const event = {
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    type,
    subject,
    timestamp: new Date().toISOString()
  };

  if (type === "quiz") event.score = score;

  activity.push(event);
  activity = activity.slice(-500);
  saveStorage(STORAGE.activity, activity);
}

function markReviewed(confidence) {
  const card = allCards()[cardIndex];
  if (!card) return;

  recordRevisionActivity("review");

  if (!reviewed[subject]) reviewed[subject] = [];
  if (!reviewed[subject].includes(card.id)) reviewed[subject].push(card.id);

  if (saveStorage(STORAGE.reviewed, reviewed)) {
    setRevisionStatus(
      confidence === "good" ? "✓ Great work! Card marked as remembered." :
      "Card reviewed. Revisit it again to strengthen recall."
    );
  } else {
    setRevisionStatus("Unable to save progress on this device.", true);
  }

  if (cardIndex < allCards().length - 1) moveCard(1);
  else renderCard();
}

function showMode(nextMode) {
  mode = nextMode;

  document.querySelectorAll(".revision-mode").forEach(button => {
    const active = button.dataset.revisionMode === mode;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", String(active));
  });

  $("revisionFlashcardPanel").hidden = mode !== "flashcards";
  $("revisionQuizPanel").hidden = mode !== "quiz";
  $("revisionQuestionBankPanel").hidden = mode !== "questionbank";

  if (mode === "quiz") startQuiz();
  if (mode === "questionbank") renderQuestionBank();
}

function startQuiz(questions = subjects[subject].quiz, label = subject) {
  if (!Array.isArray(questions) || questions.length === 0) {
    setRevisionStatus("No quiz questions are available.", true);
    return;
  }
  activeQuizQuestions = questions;
  activeQuizLabel = label;
  quizIndex = 0;
  quizScore = 0;
  quizAnswered = false;
  quizFinished = false;
  renderQuiz();
}

function renderQuiz() {
  const questions = activeQuizQuestions || subjects[subject].quiz;
  $("revisionQuizSubject").textContent = activeQuizLabel.toUpperCase();
  $("revisionFeedback").textContent = "";
  $("revisionQuizNext").hidden = false;
  $("revisionQuizNext").disabled = true;
  $("revisionQuizResult").hidden = true;

  if (quizIndex >= questions.length) {
    finishQuiz();
    return;
  }

  const question = questions[quizIndex];
  $("revisionQuizPosition").textContent =
    `Question ${quizIndex + 1} / ${questions.length}`;
  $("revisionQuestion").textContent = question[0];
  $("revisionOptions").replaceChildren();

  question[1].forEach((option, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "revision-option";
    button.textContent = `${String.fromCharCode(65 + index)}. ${option}`;
    button.addEventListener("click", () => chooseAnswer(index));
    $("revisionOptions").appendChild(button);
  });

  $("revisionQuizNext").textContent =
    quizIndex === questions.length - 1 ? "View Results →" : "Next Question →";
}

function chooseAnswer(selected) {
  if (quizAnswered || quizFinished) return;
  quizAnswered = true;

  const question = (activeQuizQuestions || subjects[subject].quiz)[quizIndex];
  const buttons = [...$("revisionOptions").children];
  const correct = selected === question[2];

  if (correct) quizScore++;

  buttons.forEach((button, index) => {
    button.disabled = true;
    if (index === question[2]) button.classList.add("correct");
    else if (index === selected) button.classList.add("incorrect");
  });

  $("revisionFeedback").textContent =
    `${correct ? "✓ Correct!" : "✗ Not quite."} ${question[3]}`;
  $("revisionQuizNext").disabled = false;
}

function finishQuiz() {
  quizFinished = true;
  const total = (activeQuizQuestions || subjects[subject].quiz).length;
  const percentage = Math.round((quizScore / total) * 100);

  lastScore = `${percentage}%`;
  recordRevisionActivity("quiz", percentage);
  try {
    localStorage.setItem(STORAGE.score, lastScore);
    scheduleRevisionCloudSync();
  } catch {}

  $("revisionQuestion").textContent = "Quiz completed!";
  $("revisionOptions").replaceChildren();
  $("revisionFeedback").textContent = "";
  $("revisionQuizPosition").textContent = "Completed";
  $("revisionQuizNext").hidden = true;

  const result = $("revisionQuizResult");
  result.hidden = false;
  result.replaceChildren();

  const heading = document.createElement("h3");
  heading.textContent = `${quizScore} / ${total} correct`;
  const message = document.createElement("p");
  message.textContent = `Your accuracy: ${percentage}%. ${
    percentage >= 80 ? "Excellent work!" :
    percentage >= 60 ? "Good effort. Keep revising!" :
    "Review the concepts and try again."
  }`;

  const retry = document.createElement("button");
  retry.type = "button";
  retry.textContent = "↻ Try Again";
  retry.addEventListener("click", () => startQuiz(activeQuizQuestions, activeQuizLabel));

  result.append(heading, message, retry);
  updateStats();
}

function renderQuestionBank() {
  const container = $("revisionQuestionBank");
  container.replaceChildren();

  allCards().forEach((card, index) => {
    const item = document.createElement("details");
    item.className = "revision-question-item";

    const summary = document.createElement("summary");
    summary.textContent = `${index + 1}. ${card.question}`;

    const answer = document.createElement("p");
    answer.textContent = card.answer;

    item.append(summary, answer);
    container.appendChild(item);
  });
}

$("revisionSubject").addEventListener("change", event => {
  subject = event.target.value;
  cardIndex = 0;
  answerVisible = false;
  setRevisionStatus(`Switched to ${subject}. Happy learning!`);
  renderCard();

  if (mode === "quiz") startQuiz();
  if (mode === "questionbank") renderQuestionBank();
});

document.querySelectorAll(".revision-mode").forEach(button => {
  button.addEventListener("click", () => {
    showMode(button.dataset.revisionMode);
  });
});

$("revisionFlashcard").addEventListener("click", revealCard);
$("revisionFlashcard").addEventListener("keydown", event => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    revealCard();
  }
});

$("revisionReveal").addEventListener("click", revealCard);
$("revisionPrevious").addEventListener("click", () => moveCard(-1));
$("revisionNext").addEventListener("click", () => moveCard(1));

document.querySelectorAll(".revision-confidence button").forEach(button => {
  button.addEventListener("click", () => {
    markReviewed(button.dataset.confidence);
  });
});

$("revisionQuizNext").addEventListener("click", () => {
  if (!quizAnswered) return;
  quizIndex++;
  quizAnswered = false;
  renderQuiz();
});

$("revisionAiGenerate").addEventListener("click", async () => {
  const button = $("revisionAiGenerate");
  const status = $("revisionAiStatus");
  const topic = $("revisionAiTopic").value.trim();
  const difficulty = $("revisionAiDifficulty").value;
  const count = Number($("revisionAiCount").value);

  if (!topic) {
    status.textContent = "Please enter a topic first.";
    $("revisionAiTopic").focus();
    return;
  }

  if (!auth.currentUser) {
    status.textContent = "Please sign in to generate AI practice.";
    return;
  }

  button.disabled = true;
  button.textContent = "Generating practice...";
  status.textContent = "Nexus AI is preparing your questions. Please wait.";

  try {
    const token = await auth.currentUser.getIdToken(true);
    const response = await fetch(`${window.location.origin}/api/student/ai/practice`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${token}`
      },
      body: JSON.stringify({
        subject,
        topic,
        difficulty,
        count
      })
    });

    const result = await response.json();

    if (!response.ok || !result.success || !Array.isArray(result.questions) || !result.questions.length) {
      throw new Error(result.message || "Unable to generate practice questions.");
    }

    startQuiz(result.questions, `${subject} · ${topic} · AI`);
    status.textContent = `Your ${result.questions.length}-question AI practice quiz is ready!`;
  } catch (error) {
    console.error("Nexus AI practice:", error);
    status.textContent = error.message || "AI practice is temporarily unavailable. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "✦ Generate AI Practice";
  }
});

$("revisionCreateForm").addEventListener("submit", event => {
  event.preventDefault();

  const question = $("revisionNewQuestion").value.trim();
  const answer = $("revisionNewAnswer").value.trim();

  if (!question || !answer) {
    setRevisionStatus("Please enter both a question and an answer.", true);
    return;
  }

  if (!customCards[subject]) customCards[subject] = [];

  if (allCards().length >= 100) {
    setRevisionStatus("Maximum of 100 cards per subject reached.", true);
    return;
  }

  customCards[subject].push({
    id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    question,
    answer
  });

  if (!saveStorage(STORAGE.cards, customCards)) {
    customCards[subject].pop();
    setRevisionStatus("Unable to save. Check your device storage.", true);
    return;
  }

  $("revisionCreateForm").reset();
  cardIndex = allCards().length - 1;
  answerVisible = false;
  renderCard();
  renderQuestionBank();
  setRevisionStatus("✓ Your custom flashcard has been saved on this device.");
});

renderCard();
setRevisionStatus("✓ Revision workspace loaded. Choose a subject and start learning.");

onAuthStateChanged(auth, user => {
  if (user) {
    loadRevisionFromCloud(user);
  } else {
    revisionCloudReady = false;
    setRevisionStatus("Please sign in to sync revision progress. Device storage is available.");
  }
});
