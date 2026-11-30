const subjectLibrary = {
  "Programming in C": {
    number: "01",
    icon: "💻",
    description: "Explore programming concepts and strengthen your C programming skills."
  },
  "Mathematics": {
    number: "02",
    icon: "📐",
    description: "Organise your mathematical learning and practise your problem-solving skills."
  },
  "Physics": {
    number: "03",
    icon: "⚛️",
    description: "Explore physics concepts and strengthen your understanding through revision."
  },
  "Electronics": {
    number: "04",
    icon: "🔌",
    description: "Explore electronics concepts and practise your knowledge of circuits."
  }
};

const params = new URLSearchParams(window.location.search);
const requestedSubject = params.get("subject");
const subject = Object.prototype.hasOwnProperty.call(
  subjectLibrary,
  requestedSubject
) ? requestedSubject : null;

const title = document.getElementById("subjectTitle");
const number = document.getElementById("subjectNumber");
const description = document.getElementById("subjectDescription");
const object = document.getElementById("subjectObject");
const practiceButton = document.getElementById("practiceButton");
const revisionLink = document.getElementById("revisionLink");
const progressLink = document.getElementById("progressLink");

if (!subject) {
  title.textContent = "Subject Not Found";
  number.textContent = "INVALID SUBJECT";
  description.textContent = "Please return to your Subjects library and choose a valid subject.";
  object.textContent = "📚";
  practiceButton.hidden = true;
  revisionLink.hidden = true;
  progressLink.hidden = true;
} else {
  const details = subjectLibrary[subject];
  document.title = `CampusOS | ${subject}`;

  title.textContent = subject;
  number.textContent = `SUBJECT ${details.number}`;
  description.textContent = details.description;
  object.textContent = details.icon;

  const plannerUrl =
    "student-planner.html?view=revision&subject=" +
    encodeURIComponent(subject);

  practiceButton.href = plannerUrl;
  revisionLink.href = plannerUrl;

  progressLink.href = plannerUrl;
}
