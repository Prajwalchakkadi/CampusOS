const form = document.getElementById("registrationForm");
const message = document.getElementById("message");
const courseSelect = document.getElementById("courseName");
const semesterSelect = document.getElementById("semester");
const classInput = document.getElementById("className");
const studentEmail = document.getElementById("studentEmail");

function getValue(data, name) {
  return String(data.get(name) || "").trim();
}

function updateAcademicFields() {
  const isMBA = courseSelect.value === "MBA";
  const totalSemesters = isMBA ? 4 : 8;

  semesterSelect.innerHTML =
    '<option value="">Select semester</option>';

  for (let i = 1; i <= totalSemesters; i++) {
    const option = document.createElement("option");
    option.value = String(i);
    option.textContent = "Semester " + i;
    semesterSelect.appendChild(option);
  }

  classInput.value = "";
}

function updateClassYear() {
  const semester = Number(semesterSelect.value);

  if (!semester) {
    classInput.value = "";
    return;
  }

  const yearNumber = Math.ceil(semester / 2);
  const yearNames = ["", "1st Year", "2nd Year", "3rd Year", "4th Year"];

  classInput.value = yearNames[yearNumber] || "";
}

courseSelect.addEventListener("change", updateAcademicFields);
semesterSelect.addEventListener("change", updateClassYear);

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!form.checkValidity()) {
    form.reportValidity();
    return;
  }

  const button = form.querySelector('button[type="submit"]');
  const data = new FormData(form);

  const studentPhone = getValue(data, "phone");
  const fatherPhone = getValue(data, "fatherPhone");
  const motherPhone = getValue(data, "motherPhone");
  const phonePattern = /^[0-9]{10}$/;

  if (!phonePattern.test(studentPhone) ||
      !phonePattern.test(fatherPhone) ||
      !phonePattern.test(motherPhone)) {
    message.textContent = "Enter valid 10-digit phone numbers.";
    return;
  }

  const email = getValue(data, "email").toLowerCase();
  const parentEmail = getValue(data, "parentEmail").toLowerCase();

  const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  if (!emailPattern.test(email) || !emailPattern.test(parentEmail)) {
    message.textContent = "Enter valid student and parent email addresses.";
    return;
  }

  const dob = getValue(data, "dob");
  const dateOfJoining = getValue(data, "dateOfJoining");
  const today = new Date().toISOString().slice(0, 10);

  if (dob > today) {
    message.textContent = "Date of birth cannot be in the future.";
    return;
  }

  const minimumBirthDate = new Date(`${today}T00:00:00.000Z`);
  minimumBirthDate.setUTCFullYear(
    minimumBirthDate.getUTCFullYear() - 17
  );

  const minimumAgeDate = minimumBirthDate.toISOString().slice(0, 10);

  if (!dob || dob > minimumAgeDate) {
    message.textContent = "Student must be at least 17 years old to register.";
    return;
  }

  if (dateOfJoining > today) {
    message.textContent = "Date of joining cannot be in the future.";
    return;
  }

  if (dateOfJoining < dob) {
    message.textContent = "Date of joining cannot be before date of birth.";
    return;
  }

  if (!getValue(data, "courseName") || !getValue(data, "semester")) {
    message.textContent = "Select your course and semester.";
    return;
  }

  const application = {
    studentName: getValue(data, "studentName"),
    fatherName: getValue(data, "fatherName"),
    motherName: getValue(data, "motherName"),
    dob,
    gender: getValue(data, "gender"),
    caste: getValue(data, "caste"),
    collegeName: getValue(data, "collegeName"),
    courseName: getValue(data, "courseName"),
    semester: getValue(data, "semester"),
    className: getValue(data, "className"),
    section: getValue(data, "section"),
    dateOfJoining,
    registrationNumber: getValue(data, "registrationNumber"),
    email,
    phone: studentPhone,
    fatherPhone,
    motherPhone,
    fatherOccupation: getValue(data, "fatherOccupation"),
    motherOccupation: getValue(data, "motherOccupation"),
    parentEmail,
    village: getValue(data, "village"),
    accommodation: getValue(data, "accommodation")
  };

  try {
    button.disabled = true;
    message.textContent = "Submitting your registration...";

    const response = await fetch("/api/registration/applications", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(application)
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Registration submission failed.");
    }

    message.textContent =
      "Registration submitted successfully. Your application is pending college administrator approval.";

    button.disabled = true;
  } catch (error) {
    console.error("Registration error:", error);
    message.textContent = "Registration failed: " + error.message;
    button.disabled = false;
  }
});
