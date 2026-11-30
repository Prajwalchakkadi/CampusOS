const API_URL = `${window.location.origin}/api/admin/library-admins`;
const token = sessionStorage.getItem("token");

const form = document.getElementById("libraryAdminCreateForm");
const nameInput = document.getElementById("libraryAdminName");
const emailInput = document.getElementById("libraryAdminEmail");
const createButton = document.getElementById("libraryAdminCreateButton");
const createMessage = document.getElementById("libraryAdminCreateMessage");
const refreshButton = document.getElementById("libraryAdminRefresh");
const listContainer = document.getElementById("libraryAdminList");

function showMessage(element, message, success = false) {
    element.textContent = message;
    element.style.color = success ? "#087443" : "#dc2626";
}

function createCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value || "—";
    row.appendChild(cell);
}

async function loadLibraryAdmins() {
    if (!token) {
        listContainer.textContent = "Administrator session missing. Please log in again.";
        return;
    }

    refreshButton.disabled = true;
    listContainer.textContent = "Loading Library Admin accounts...";

    try {
        const response = await fetch(API_URL, {
            headers: { Authorization: `Bearer ${token}` }
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to load accounts.");
        }

        listContainer.replaceChildren();

        if (!Array.isArray(data.libraryAdmins) || data.libraryAdmins.length === 0) {
            listContainer.textContent = "No Library Admin accounts created yet.";
            return;
        }

        const table = document.createElement("table");
        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");

        ["Name", "Email", "Account Status", "Password Setup"].forEach(label => {
            const th = document.createElement("th");
            th.textContent = label;
            headerRow.appendChild(th);
        });

        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");

        data.libraryAdmins.forEach(admin => {
            const row = document.createElement("tr");

            createCell(row, admin.name);
            createCell(row, admin.email);
            createCell(row, admin.accountStatus);
            createCell(row, admin.credentialStatus);

            tbody.appendChild(row);
        });

        table.appendChild(tbody);
        listContainer.appendChild(table);
    } catch (error) {
        listContainer.textContent = error.message || "Unable to load Library Admin accounts.";
    } finally {
        refreshButton.disabled = false;
    }
}

form?.addEventListener("submit", async event => {
    event.preventDefault();

    if (!token) {
        showMessage(createMessage, "Administrator session missing. Please log in again.");
        return;
    }

    createButton.disabled = true;
    showMessage(createMessage, "Creating Library Admin account...");

    try {
        const response = await fetch(API_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                name: nameInput.value.trim(),
                email: emailInput.value.trim()
            })
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to create account.");
        }

        form.reset();
        showMessage(createMessage, data.message, true);
        await loadLibraryAdmins();
    } catch (error) {
        showMessage(createMessage, error.message || "Unable to create account.");
    } finally {
        createButton.disabled = false;
    }
});

refreshButton?.addEventListener("click", loadLibraryAdmins);

console.log("CampusOS Library Admin management ready.");
