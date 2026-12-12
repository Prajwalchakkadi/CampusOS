const form = document.getElementById("registrationForm");
const message = document.getElementById("message");
const courseSelect = document.getElementById("courseName");
const semesterSelect = document.getElementById("semester");
const classInput = document.getElementById("className");

const emailGate = document.getElementById("emailVerification");
const emailInput = document.getElementById("verificationEmail");
const otpEntry = document.getElementById("otpEntry");
const otpInput = document.getElementById("verificationOtp");
const sendButton = document.getElementById("sendOtpButton");
const verifyButton = document.getElementById("verifyOtpButton");
const resendButton = document.getElementById("resendOtpButton");
const verificationMessage = document.getElementById("verificationMessage");
const studentEmail = document.getElementById("studentEmail");

let verificationToken = null;
let applicationId = null;
let applicationMode = null;
let resendTimer = null;

function getValue(data, name) {
  return String(data.get(name) || "").trim();
}

function showVerificationMessage(text) {
  verificationMessage.textContent = text;
}

function startResendCooldown(seconds = 60) {
  clearInterval(resendTimer);
  let remaining = seconds;
  resendButton.disabled = true;
  resendButton.textContent = `Resend code (${remaining}s)`;

  resendTimer = setInterval(() => {
    remaining--;
    if (remaining <= 0) {
      clearInterval(resendTimer);
      resendButton.disabled = false;
      resendButton.textContent = "Resend verification code";
    } else {
      resendButton.textContent = `Resend code (${remaining}s)`;
    }
  }, 1000);
}

async function sendOtp() {
  const email = emailInput.value.trim().toLowerCase();

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    showVerificationMessage("Enter a valid student email address.");
    emailInput.focus();
    return;
  }

  sendButton.disabled = true;
  resendButton.disabled = true;
  showVerificationMessage("Sending verification code...");

  try {
    const response = await fetch("/api/registration/email/send-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email })
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Unable to send verification code.");
    }

    emailInput.readOnly = true;
    otpEntry.hidden = false;
    otpInput.value = "";
    otpInput.focus();
    showVerificationMessage(result.message || "Code sent. Check your email.");
    startResendCooldown(60);
  } catch (error) {
    showVerificationMessage(error.message);
    sendButton.disabled = false;
    resendButton.disabled = false;
  }
}

async function verifyOtp() {
  const email = emailInput.value.trim().toLowerCase();
  const otp = otpInput.value.trim();

  if (!/^\d{6}$/.test(otp)) {
    showVerificationMessage("Enter the six-digit verification code.");
    otpInput.focus();
    return;
  }

  verifyButton.disabled = true;
  showVerificationMessage("Verifying your email...");

  try {
    const response = await fetch("/api/registration/email/verify-code", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, otp })
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Email verification failed.");
    }

    if (!result.verificationToken) {
      throw new Error("Verification token was not received. Please try again.");
    }

    if (result.applicationId &&
        result.applicationStatus !== "pending") {
      verificationToken = null;
      applicationId = null;
      applicationMode = null;
      showVerificationMessage(
        `This email already has an application with status "${result.applicationStatus}". ` +
        "Student editing is not allowed. Please contact the college administrator."
      );
      return;
    }

    verificationToken = result.verificationToken;
    applicationId = result.applicationId || null;
    applicationMode = applicationId ? "edit" : "new";

    studentEmail.value = email;

    if (applicationMode === "edit") {
      populateApplication(result.application || {});
      showVerificationMessage(
        "Email verified. Your pending application is loaded. You can edit and resubmit it."
      );
    } else {
      form.reset();
      studentEmail.value = email;
      showVerificationMessage(
        "Email verified. Complete the registration form to submit a new application."
      );
    }

    emailGate.hidden = true;
    form.hidden = false;
    form.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) {
    showVerificationMessage(error.message);
  } finally {
    verifyButton.disabled = false;
  }
}

function populateApplication(application) {
  const fields = [
    "studentName", "fatherName", "motherName", "dob", "gender",
    "caste", "collegeName", "section", "registrationNumber",
    "dateOfJoining", "phone", "fatherPhone", "motherPhone",
    "fatherOccupation", "motherOccupation", "parentEmail",
    "village", "accommodation"
  ];

  for (const name of fields) {
    const field = form.elements.namedItem(name);
    if (field && application[name] != null) {
      field.value = String(application[name]);
    }
  }

  courseSelect.value = application.courseName || "";
  updateAcademicFields();

  semesterSelect.value = String(application.semester || "");
  updateClassYear();

  if (application.className) {
    classInput.value = application.className;
  }

  studentEmail.value = emailInput.value.trim().toLowerCase();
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

sendButton.addEventListener("click", sendOtp);
resendButton.addEventListener("click", sendOtp);
verifyButton.addEventListener("click", verifyOtp);

form.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!verificationToken || !applicationMode) {
    message.textContent = "Verify your email before submitting.";
    return;
  }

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
    email: studentEmail.value.trim().toLowerCase(),
    phone: studentPhone,
    fatherPhone,
    motherPhone,
    fatherOccupation: getValue(data, "fatherOccupation"),
    motherOccupation: getValue(data, "motherOccupation"),
    parentEmail: getValue(data, "parentEmail").toLowerCase(),
    village: getValue(data, "village"),
    accommodation: getValue(data, "accommodation"),
    verificationToken
  };

  try {
    button.disabled = true;
    message.textContent = applicationMode === "edit"
      ? "Updating your pending application..."
      : "Submitting your application...";

    const isEdit = applicationMode === "edit";
    const url = isEdit
      ? `/api/registration/applications/${encodeURIComponent(applicationId)}`
      : "/api/registration/applications";

    const response = await fetch(url, {
      method: isEdit ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(application)
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      throw new Error(result.message || "Registration submission failed.");
    }

    message.textContent = result.message ||
      (isEdit
        ? "Your application was updated successfully."
        : "Your registration application was submitted successfully.");

    verificationToken = null;
    button.disabled = true;
  } catch (error) {
    console.error("Registration error:", error);
    message.textContent = "Registration failed: " + error.message;
    button.disabled = false;
  }
});
