import { auth } from "./firebase.js";
import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API_URL = window.location.origin;

const form = document.getElementById("feeStructureForm");
const itemsContainer = document.getElementById("feeItemsContainer");
const addItemButton = document.getElementById("feeAddItem");
const totalDisplay = document.getElementById("feeStructureTotal");
const message = document.getElementById("feeStructureMessage");
const list = document.getElementById("feeStructureList");
const refreshButton = document.getElementById("feeStructureRefresh");
const submitButton = document.getElementById("feeStructureSubmit");

let adminAuthorized = false;

function showMessage(text, isError = false) {
    message.textContent = text;
    message.style.color = isError ? "#b91c1c" : "#15803d";
}

function formatINR(paise) {
    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR"
    }).format(paise / 100);
}

function getFeeRows() {
    return [...itemsContainer.querySelectorAll(".fee-item-row")];
}

function calculateTotal() {
    let totalPaise = 0;

    for (const row of getFeeRows()) {
        const amount = Number(row.querySelector(".fee-item-amount").value);

        if (Number.isFinite(amount) && amount > 0) {
            totalPaise += Math.round(amount * 100);
        }
    }

    totalDisplay.textContent = formatINR(totalPaise);
    return totalPaise;
}

function updateRemoveButtons() {
    const rows = getFeeRows();

    rows.forEach(row => {
        row.querySelector(".fee-remove-item").disabled = rows.length === 1;
    });
}

function createFeeRow() {
    const row = document.createElement("div");
    row.className = "fee-item-row";

    const nameLabel = document.createElement("label");
    nameLabel.textContent = "Fee Category";

    const nameInput = document.createElement("input");
    nameInput.type = "text";
    nameInput.className = "fee-item-name";
    nameInput.maxLength = 80;
    nameInput.placeholder = "Example: Library Fee";
    nameInput.required = true;
    nameLabel.appendChild(nameInput);

    const amountLabel = document.createElement("label");
    amountLabel.textContent = "Amount (₹)";

    const amountInput = document.createElement("input");
    amountInput.type = "number";
    amountInput.className = "fee-item-amount";
    amountInput.min = "0.01";
    amountInput.max = "1000000000";
    amountInput.step = "0.01";
    amountInput.placeholder = "Enter amount";
    amountInput.required = true;
    amountLabel.appendChild(amountInput);

    const removeButton = document.createElement("button");
    removeButton.type = "button";
    removeButton.className = "fee-remove-item";
    removeButton.textContent = "Remove";

    removeButton.addEventListener("click", () => {
        if (getFeeRows().length <= 1) return;
        row.remove();
        updateRemoveButtons();
        calculateTotal();
    });

    amountInput.addEventListener("input", calculateTotal);

    row.append(nameLabel, amountLabel, removeButton);
    itemsContainer.appendChild(row);

    updateRemoveButtons();
}

async function getAdminToken() {
    if (!adminAuthorized || !auth.currentUser) {
        throw new Error("Administrator login required.");
    }

    return auth.currentUser.getIdToken(true);
}

async function loadFeeStructures() {
    if (!adminAuthorized) return;

    list.textContent = "Loading fee structures...";
    refreshButton.disabled = true;

    try {
        const token = await getAdminToken();

        const response = await fetch(`${API_URL}/api/fee-structures/structures`, {
            headers: {
                Authorization: "Bearer " + token
            }
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Unable to load fee structures.");
        }

        list.replaceChildren();

        if (!result.structures.length) {
            list.textContent = "No fee structures created yet.";
            return;
        }

        for (const structure of result.structures) {
            const card = document.createElement("article");
            card.className = "fee-structure-card";

            const heading = document.createElement("h3");
            heading.textContent = structure.title || "Untitled Fee Structure";

            const details = document.createElement("p");
            details.textContent =
                `${structure.courseName || ""} | ` +
                `${structure.semester || ""} | ` +
                `${structure.academicYear || ""}`;

            const itemsHeading = document.createElement("h4");
            itemsHeading.textContent = "Fee Breakdown";

            const itemList = document.createElement("ul");

            for (const item of structure.feeItems || []) {
                const li = document.createElement("li");
                li.textContent =
                    `${item.name}: ${formatINR(item.amountPaise)}`;
                itemList.appendChild(li);
            }

            const total = document.createElement("p");
            total.textContent =
                "Total: " + formatINR(structure.totalAmountPaise || 0);

            const status = document.createElement("p");
            status.textContent = structure.active ? "Status: Active" : "Status: Inactive";

            card.append(heading, details, itemsHeading, itemList, total, status);
            list.appendChild(card);
        }
    } catch (error) {
        console.error("Fee structure loading:", error);
        list.textContent = error.message || "Unable to load fee structures.";
    } finally {
        refreshButton.disabled = false;
    }
}

addItemButton.addEventListener("click", () => {
    if (getFeeRows().length >= 30) {
        showMessage("You can add a maximum of 30 fee categories.", true);
        return;
    }

    createFeeRow();
});

itemsContainer.addEventListener("input", event => {
    if (event.target.classList.contains("fee-item-amount")) {
        calculateTotal();
    }
});

refreshButton.addEventListener("click", loadFeeStructures);

form.addEventListener("submit", async event => {
    event.preventDefault();

    if (!adminAuthorized) {
        showMessage("Administrator access is required.", true);
        return;
    }

    const selectedCourse = document.getElementById("feeCourseName").value;
    const selectedSemester = Number(document.getElementById("feeSemester").value);

    if (
        !selectedCourse ||
        !Number.isInteger(selectedSemester) ||
        selectedSemester < 1 ||
        selectedSemester > (selectedCourse === "MBA" ? 4 : 8)
    ) {
        showMessage("Select a valid semester for the chosen course.", true);
        return;
    }

    const rows = getFeeRows();

    if (rows.length < 1 || rows.length > 30) {
        showMessage("Add between 1 and 30 fee categories.", true);
        return;
    }

    const feeItems = [];

    for (const row of rows) {
        const name = row.querySelector(".fee-item-name").value.trim();
        const amount = Number(row.querySelector(".fee-item-amount").value);
        const amountPaise = Math.round(amount * 100);

        if (
            !name ||
            name.length > 80 ||
            !Number.isFinite(amount) ||
            amount <= 0 ||
            !Number.isSafeInteger(amountPaise) ||
            amountPaise > 100000000000
        ) {
            showMessage("Check every fee category and amount.", true);
            return;
        }

        feeItems.push({ name, amountPaise });
    }

    const totalPaise = feeItems.reduce(
        (total, item) => total + item.amountPaise, 0
    );

    if (!Number.isSafeInteger(totalPaise)) {
        showMessage("The total fee amount is too large.", true);
        return;
    }

    const payload = {
        title: document.getElementById("feeStructureTitle").value.trim(),
        academicYear: document.getElementById("feeAcademicYear").value.trim(),
        semester: document.getElementById("feeSemester").value.trim(),
        courseName: document.getElementById("feeCourseName").value.trim(),
        feeItems
    };

    submitButton.disabled = true;
    submitButton.textContent = "Creating...";
    showMessage("");

    try {
        const token = await getAdminToken();

        const response = await fetch(`${API_URL}/api/fee-structures/structures`, {
            method: "POST",
            headers: {
                Authorization: "Bearer " + token,
                "Content-Type": "application/json"
            },
            body: JSON.stringify(payload)
        });

        const result = await response.json();

        if (!response.ok || !result.success) {
            throw new Error(result.message || "Fee structure creation failed.");
        }

        showMessage(
            `Fee structure created successfully. Total: ${formatINR(result.totalAmountPaise)}`
        );

        form.reset();

        const firstRow = getFeeRows()[0];
        itemsContainer.replaceChildren(firstRow);
        updateRemoveButtons();
        calculateTotal();

        await loadFeeStructures();
    } catch (error) {
        console.error("Fee structure creation:", error);
        showMessage(error.message || "Unable to create fee structure.", true);
    } finally {
        submitButton.disabled = false;
        submitButton.textContent = "Create Fee Structure";
    }
});

onAuthStateChanged(auth, async user => {
    adminAuthorized = false;

    if (!user) {
        showMessage("Please sign in with the Main Administrator account.", true);
        list.textContent = "Administrator login required.";
        return;
    }

    try {
        const tokenResult = await user.getIdTokenResult(true);

        if (tokenResult.claims.admin !== true) {
            showMessage("Main Administrator access required.", true);
            list.textContent = "You are not authorized to manage fee structures.";
            return;
        }

        adminAuthorized = true;
        showMessage("Administrator access verified.");
        await loadFeeStructures();
    } catch (error) {
        console.error("Fee structure admin verification:", error);
        showMessage("Unable to verify Administrator access.", true);
    }
});

const initialRow = getFeeRows()[0];

if (initialRow) {
    initialRow.querySelector(".fee-remove-item").addEventListener("click", () => {
        if (getFeeRows().length <= 1) return;
        initialRow.remove();
        updateRemoveButtons();
        calculateTotal();
    });
}

updateRemoveButtons();
calculateTotal();
