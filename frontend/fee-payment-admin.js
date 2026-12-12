import { auth } from "./firebase.js";
import { onAuthStateChanged } from
  "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API = `${window.location.origin}/api/fee-payment`;

const $ = id => document.getElementById(id);

let authorized = false;
let allocations = [];
let selectedAllocation = null;
let selectedPayment = null;

function money(paise) {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2
  }).format((Number(paise) || 0) / 100);
}

function element(tag, text, className = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = String(text);
  return node;
}

function message(text, type = "") {
  const box = $("formMessage");
  box.hidden = false;
  box.textContent = text;
  box.className = `message ${type}`;
}

function statusLabel(status) {
  if (status === "paid") return ["Paid", "paid"];
  if (status === "partially_paid") return ["Partially Paid", "partial"];
  return ["Pending", ""];
}

async function apiRequest(path, options = {}) {
  if (!authorized || !auth.currentUser) {
    throw new Error("Administrator authentication required.");
  }

  const token = await auth.currentUser.getIdToken(true);
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers
    },
    cache: "no-store"
  });

  const data = await response.json();

  if (!response.ok || data.success !== true) {
    throw new Error(data.message || "Request failed.");
  }

  return data;
}

function updateSummary() {
  const total = allocations.reduce(
    (sum, item) => sum + (Number(item.totalAmountPaise) || 0), 0
  );
  const paid = allocations.reduce(
    (sum, item) => sum + (Number(item.paidAmountPaise) || 0), 0
  );
  const due = allocations.reduce(
    (sum, item) => sum + (Number(item.outstandingBalancePaise) || 0), 0
  );

  $("totalAllocated").textContent = money(total);
  $("totalCollected").textContent = money(paid);
  $("totalOutstanding").textContent = money(due);
}

function renderAllocations() {
  const body = $("allocationTable");
  body.replaceChildren();

  if (!allocations.length) {
    const row = element("tr");
    const cell = element("td", "No fee allocations found.", "empty-state");
    cell.colSpan = 8;
    row.append(cell);
    body.append(row);
    return;
  }

  allocations.forEach(item => {
    const row = element("tr");
    const values = [
      item.studentName || "Student",
      item.registrationNumber || "—",
      item.feeStructureTitle || "Fee Allocation",
      money(item.totalAmountPaise),
      money(item.paidAmountPaise),
      money(item.outstandingBalancePaise)
    ];

    values.forEach(value => row.append(element("td", value)));

    const statusCell = element("td");
    const [label, className] = statusLabel(item.paymentStatus);
    statusCell.append(element("span", label, `status ${className}`));
    row.append(statusCell);

    const actionCell = element("td");
    const selectButton = element("button", "Select", "action-button");
    selectButton.type = "button";
    selectButton.addEventListener("click", () => selectAllocation(item.id));
    actionCell.append(selectButton);
    row.append(actionCell);

    body.append(row);
  });
}

async function loadAllocations() {
  $("refreshButton").disabled = true;

  try {
    const data = await apiRequest("/admin/allocations");
    allocations = Array.isArray(data.allocations) ? data.allocations : [];
    updateSummary();
    renderAllocations();

    if (selectedAllocation) {
      const stillExists = allocations.some(item => item.id === selectedAllocation);
      if (stillExists) {
        await loadHistory();
      } else {
        resetSelection();
      }
    }
  } catch (error) {
    message(error.message || "Unable to load allocations.", "error");
  } finally {
    $("refreshButton").disabled = false;
  }
}

function resetForm() {
  $("paymentForm").reset();
  $("paymentDate").value = new Date().toLocaleDateString("en-CA");
  selectedPayment = null;
  $("formTitle").textContent = "Record Student Payment";
  $("savePaymentButton").textContent = "Record Payment";
  $("cancelEditButton").hidden = true;
  $("savePaymentButton").disabled = !selectedAllocation;
}

function resetSelection() {
  selectedAllocation = null;
  selectedPayment = null;
  $("selectedAllocation").textContent = "Select an allocation from the table first.";
  $("historyHeading").textContent = "Select an allocation to view its recorded payments.";
  $("paymentTable").replaceChildren();

  const row = element("tr");
  const cell = element("td", "No allocation selected.", "empty-state");
  cell.colSpan = 7;
  row.append(cell);
  $("paymentTable").append(row);

  resetForm();
}

async function selectAllocation(id) {
  selectedAllocation = id;
  selectedPayment = null;

  const item = allocations.find(allocation => allocation.id === id);
  if (!item) return;

  $("selectedAllocation").textContent =
    `${item.studentName || "Student"} • ${item.registrationNumber || "No registration number"} • ${item.feeStructureTitle || "Fee Allocation"} • Outstanding: ${money(item.outstandingBalancePaise)}`;

  $("historyHeading").textContent =
    `Payment records for ${item.studentName || "selected student"}`;

  resetForm();
  $("formMessage").hidden = true;
  await loadHistory();
}

async function loadHistory() {
  if (!selectedAllocation) return;

  const body = $("paymentTable");
  body.replaceChildren();

  try {
    const data = await apiRequest(
      `/admin/allocations/${encodeURIComponent(selectedAllocation)}/payments`
    );

    const records = Array.isArray(data.payments) ? data.payments : [];

    if (!records.length) {
      const row = element("tr");
      const cell = element("td", "No payments recorded for this allocation.", "empty-state");
      cell.colSpan = 7;
      row.append(cell);
      body.append(row);
      return;
    }

    records.forEach(payment => {
      const row = element("tr");

      [
        payment.paymentDate || "—",
        payment.studentName || "—",
        money(payment.amountPaise),
        payment.paymentMethod || "—",
        payment.transactionReference || "—",
        payment.remarks || "—"
      ].forEach(value => row.append(element("td", value)));

      const actionCell = element("td");
      const editButton = element("button", "Correct", "action-button");
      editButton.type = "button";
      editButton.addEventListener("click", () => startCorrection(payment));
      actionCell.append(editButton);
      row.append(actionCell);

      body.append(row);
    });
  } catch (error) {
    const row = element("tr");
    const cell = element("td", error.message || "Unable to load payment history.", "empty-state");
    cell.colSpan = 7;
    row.append(cell);
    body.append(row);
  }
}

function startCorrection(payment) {
  selectedPayment = payment.id;

  $("formTitle").textContent = "Correct Existing Payment";
  $("savePaymentButton").textContent = "Save Correction";
  $("cancelEditButton").hidden = false;

  $("amount").value = (Number(payment.amountPaise) / 100).toFixed(2);
  $("paymentMethod").value = payment.paymentMethod || "Cash";
  $("transactionReference").value = payment.transactionReference || "";
  $("paymentDate").value = payment.paymentDate || "";
  $("remarks").value = payment.remarks || "";

  $("formMessage").hidden = true;
  $("paymentPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function parseAmount(value) {
  const normalized = String(value || "").trim();

  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new Error("Enter a valid amount with no more than two decimal places.");
  }

  const [rupees, fraction = ""] = normalized.split(".");
  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, "0"));

  if (!Number.isSafeInteger(paise) || paise <= 0) {
    throw new Error("Enter a valid positive payment amount.");
  }

  return paise;
}

$("paymentForm").addEventListener("submit", async event => {
  event.preventDefault();

  if (!authorized || !selectedAllocation) {
    message("Select a fee allocation before recording a payment.", "error");
    return;
  }

  const method = $("paymentMethod").value;
  const reference = $("transactionReference").value.trim();

  if (method !== "Cash" && !reference) {
    message("Transaction reference is required for UPI and Bank Transfer.", "error");
    return;
  }

  let amountPaise;

  try {
    amountPaise = parseAmount($("amount").value);
  } catch (error) {
    message(error.message, "error");
    return;
  }

  const payload = {
    allocationId: selectedAllocation,
    amountPaise,
    paymentMethod: method,
    transactionReference: reference,
    paymentDate: $("paymentDate").value,
    remarks: $("remarks").value.trim()
  };

  const correcting = Boolean(selectedPayment);
  const confirmation = correcting
    ? "Save this correction? The change will be recorded in the finance audit log."
    : "Record this payment? The student's outstanding balance will be updated.";

  if (!window.confirm(confirmation)) return;

  const button = $("savePaymentButton");
  button.disabled = true;

  try {
    if (correcting) {
      await apiRequest(`/admin/payments/${encodeURIComponent(selectedPayment)}`, {
        method: "PATCH",
        body: JSON.stringify(payload)
      });
      message("Payment corrected successfully. Audit log updated.", "success");
    } else {
      await apiRequest("/admin/payments", {
        method: "POST",
        body: JSON.stringify(payload)
      });
      message("Payment recorded successfully.", "success");
    }

    resetForm();
    await loadAllocations();
    await loadHistory();
  } catch (error) {
    message(error.message || "Unable to save payment.", "error");
  } finally {
    button.disabled = false;
  }
});

$("cancelEditButton").addEventListener("click", () => {
  resetForm();
  $("formMessage").hidden = true;
});

$("refreshButton").addEventListener("click", loadAllocations);

$("paymentMethod").addEventListener("change", () => {
  const cash = $("paymentMethod").value === "Cash";
  $("transactionReference").required = !cash;
});

$("paymentDate").value = new Date().toLocaleDateString("en-CA");

onAuthStateChanged(auth, async user => {
  authorized = false;
  $("dashboardContent").hidden = true;

  if (!user) {
    $("accessMessage").textContent =
      "Please sign in with the Main Administrator account.";
    return;
  }

  try {
    const tokenResult = await user.getIdTokenResult(true);

    if (tokenResult.claims.admin !== true) {
      $("accessMessage").textContent =
        "Access denied. Administrator permission is required.";
      return;
    }

    authorized = true;
    $("accessMessage").textContent = "Administrator verified.";
    $("accessMessage").className = "message success";
    $("dashboardContent").hidden = false;
    resetSelection();
    await loadAllocations();
  } catch (error) {
    $("accessMessage").textContent =
      error.message || "Unable to verify administrator access.";
  }
});
