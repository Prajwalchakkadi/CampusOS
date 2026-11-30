const API_URL = `${window.location.origin}/api/admin/bus-admins`;
const token = sessionStorage.getItem("token");

const form = document.getElementById("busAdminCreateForm");
const nameInput = document.getElementById("busAdminName");
const emailInput = document.getElementById("busAdminEmail");
const createButton = document.getElementById("busAdminCreateButton");
const createMessage = document.getElementById("busAdminCreateMessage");
const refreshButton = document.getElementById("busAdminRefresh");
const listContainer = document.getElementById("busAdminList");

function showMessage(element, message, success = false) {
    element.textContent = message;
    element.style.color = success ? "#087443" : "#dc2626";
}

function createCell(row, value) {
    const cell = document.createElement("td");
    cell.textContent = value || "—";
    row.appendChild(cell);
}

async function loadBusAdmins() {
    if (!token) {
        listContainer.textContent = "Administrator session missing. Please log in again.";
        return;
    }

    refreshButton.disabled = true;
    listContainer.textContent = "Loading Bus Admin accounts...";

    try {
        const response = await fetch(API_URL, {
            headers: { Authorization: `Bearer ${token}` }
        });

        const data = await response.json();

        if (!response.ok || !data.success) {
            throw new Error(data.message || "Unable to load accounts.");
        }

        listContainer.replaceChildren();

        if (!Array.isArray(data.busAdmins) || data.busAdmins.length === 0) {
            listContainer.textContent = "No Bus Admin accounts created yet.";
            return;
        }

        const table = document.createElement("table");
        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");

        ["Name", "Email", "Account Status", "Password Setup", "Actions"].forEach(label => {
            const th = document.createElement("th");
            th.textContent = label;
            headerRow.appendChild(th);
        });

        thead.appendChild(headerRow);
        table.appendChild(thead);

        const tbody = document.createElement("tbody");

        data.busAdmins.forEach(admin => {
            const row = document.createElement("tr");
            createCell(row, admin.name);
            createCell(row, admin.email);
            createCell(row, admin.accountStatus);
            createCell(row, admin.credentialStatus);

            const actionCell = document.createElement("td");
            const revokeButton = document.createElement("button");
            revokeButton.type = "button";
            revokeButton.textContent = "Revoke Access";
            revokeButton.addEventListener("click", async () => {
                const confirmed = window.confirm(
                    `Remove Bus Admin access from ${admin.email}? Their other account roles will remain unchanged.`
                );

                if (!confirmed) return;

                revokeButton.disabled = true;
                revokeButton.textContent = "Revoking...";

                try {
                    const response = await fetch(
                        `${API_URL}/${encodeURIComponent(admin.uid)}`,
                        {
                            method: "DELETE",
                            headers: {
                                Authorization: `Bearer ${token}`
                            }
                        }
                    );

                    const result = await response.json();

                    if (!response.ok || !result.success) {
                        throw new Error(result.message || "Unable to revoke access.");
                    }

                    window.alert(result.message);
                    await loadBusAdmins();
                } catch (error) {
                    window.alert(error.message || "Unable to revoke access.");
                    revokeButton.disabled = false;
                    revokeButton.textContent = "Revoke Access";
                }
            });

            actionCell.appendChild(revokeButton);
            row.appendChild(actionCell);
            tbody.appendChild(row);
        });

        table.appendChild(tbody);
        listContainer.appendChild(table);
    } catch (error) {
        listContainer.textContent = error.message || "Unable to load Bus Admin accounts.";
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
    showMessage(createMessage, "Creating Bus Admin account...");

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
        await loadBusAdmins();
    } catch (error) {
        showMessage(createMessage, error.message || "Unable to create account.");
    } finally {
        createButton.disabled = false;
    }
});

refreshButton?.addEventListener("click", loadBusAdmins);

console.log("CampusOS Bus Admin management ready.");
