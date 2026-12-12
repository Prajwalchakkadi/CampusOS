// CampusOS - Student Fee Details (READ ONLY)

const API_URL = window.location.origin;
const token = sessionStorage.getItem("token");
const role = sessionStorage.getItem("userRole");

const $ = id => document.getElementById(id);

const formatMoney = paise =>
  new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
  }).format((Number(paise) || 0) / 100);

function setMessage(message, type = "") {
  const element = $("pageMessage");
  element.textContent = message;
  element.className = `message ${type}`;
}

function makeElement(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = String(text);
  return element;
}

function paymentStatus(status) {
  const value = String(status || "").toLowerCase();

  if (value === "paid") return ["Paid", "paid"];
  if (value === "partially_paid") return ["Partially Paid", "partial"];
  return ["Pending", ""];
}

function renderFees(fees) {
  const container = $("feeList");
  container.replaceChildren();

  if (!fees.length) {
    container.append(makeElement("p", "empty-state", "No fee allocations are available for your account."));
    return;
  }

  fees.forEach(fee => {
    const card = makeElement("article", "fee-card");
    const title = makeElement("h3", "", fee.feeStructureTitle || "Fee Allocation");
    const meta = makeElement(
      "p",
      "fee-meta",
      [fee.academicYear, fee.courseName, fee.semester ? `Semester ${fee.semester}` : ""]
        .filter(Boolean).join(" • ")
    );

    const values = makeElement("div", "fee-values");

    [
      ["Total Fee", fee.totalAmountPaise],
      ["Paid", fee.paidAmountPaise],
      ["Outstanding", fee.outstandingBalancePaise]
    ].forEach(([label, amount]) => {
      const item = makeElement("div");
      item.append(makeElement("span", "", label));
      item.append(makeElement("strong", "", formatMoney(amount)));
      values.append(item);
    });

    const [statusText, statusClass] = paymentStatus(fee.paymentStatus);
    const status = makeElement("span", `status ${statusClass}`, statusText);

    card.append(title, meta, values, status);

    if (Array.isArray(fee.feeItems) && fee.feeItems.length) {
      const list = makeElement("ul", "fee-items");

      fee.feeItems.forEach(item => {
        const name = item.name || item.title || item.feeHead || "Fee item";
        const amount = Number(item.amountPaise);
        const label = Number.isFinite(amount)
          ? `${name}: ${formatMoney(amount)}`
          : name;
        list.append(makeElement("li", "", label));
      });

      card.append(list);
    }

    container.append(card);
  });
}

function renderHistory(fees) {
  const body = $("paymentHistory");
  body.replaceChildren();

  const history = [];

  fees.forEach(fee => {
    (Array.isArray(fee.paymentHistory) ? fee.paymentHistory : []).forEach(payment => {
      history.push({
        title: fee.feeStructureTitle || "Fee Allocation",
        ...payment
      });
    });
  });

  history.sort((a, b) =>
    String(b.paymentDate || "").localeCompare(String(a.paymentDate || ""))
  );

  if (!history.length) {
    const row = makeElement("tr");
    const cell = makeElement("td", "empty-state", "No payments have been recorded yet.");
    cell.colSpan = 5;
    row.append(cell);
    body.append(row);
    return;
  }

  history.forEach(payment => {
    const row = makeElement("tr");
    [
      payment.title,
      payment.paymentDate || "—",
      formatMoney(payment.amountPaise),
      payment.paymentMethod || "—",
      payment.transactionReference || "—"
    ].forEach(value => row.append(makeElement("td", "", value)));

    body.append(row);
  });
}

async function loadFees() {
  const button = $("refreshButton");
  button.disabled = true;
  setMessage("Loading your fee details...");

  try {
    const response = await fetch(`${API_URL}/api/fee-payment/my-fees`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json"
      },
      cache: "no-store"
    });

    const result = await response.json();

    if (!response.ok || result.success !== true) {
      throw new Error(result.message || "Unable to load fee details.");
    }

    const fees = Array.isArray(result.fees) ? result.fees : [];

    const total = fees.reduce((sum, fee) => sum + (Number(fee.totalAmountPaise) || 0), 0);
    const paid = fees.reduce((sum, fee) => sum + (Number(fee.paidAmountPaise) || 0), 0);
    const due = fees.reduce((sum, fee) => sum + (Number(fee.outstandingBalancePaise) || 0), 0);

    $("totalFees").textContent = formatMoney(total);
    $("totalPaid").textContent = formatMoney(paid);
    $("totalDue").textContent = formatMoney(due);

    renderFees(fees);
    renderHistory(fees);
    setMessage("Your fee details were loaded successfully.", "success");
  } catch (error) {
    setMessage(error.message || "Unable to load your fee details.", "error");
    $("feeList").replaceChildren(
      makeElement("p", "empty-state", "Fee details could not be loaded. Please try again.")
    );
    $("paymentHistory").replaceChildren();
    const row = makeElement("tr");
    const cell = makeElement("td", "empty-state", "Payment history is unavailable.");
    cell.colSpan = 5;
    row.append(cell);
    $("paymentHistory").append(row);
  } finally {
    button.disabled = false;
  }
}

if (!token || role !== "Student") {
  window.location.replace("index.html");
} else {
  $("refreshButton").addEventListener("click", loadFees);
  loadFees();
}
