import { auth } from "./firebase.js";
import { signOut } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";

const API = "/api/library";
const token = sessionStorage.getItem("token");

const elements = {
    form: document.getElementById("libraryBookForm"),
    message: document.getElementById("bookFormMessage"),
    books: document.getElementById("libraryBooksList"),
    search: document.getElementById("bookSearchInput"),
    logout: document.getElementById("libraryLogoutButton")
};

function showMessage(message, success = false) {
    if (!elements.message) return;
    elements.message.textContent = message;
    elements.message.style.color = success ? "#047857" : "#dc2626";
}

async function apiRequest(path, options = {}) {
    const response = await fetch(`${API}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });

    const data = await response.json().catch(() => ({}));

    if (!response.ok || data.success === false) {
        throw new Error(data.message || "Request failed.");
    }

    return data;
}

function clearCampusSession() {
    [
        "token", "userRole", "userName",
        "userEmail", "userUid", "user"
    ].forEach(key => sessionStorage.removeItem(key));
}

function showSection(sectionId) {
    document.querySelectorAll(".dashboard-section").forEach(section => {
        section.hidden = section.id !== sectionId;
    });

    document.querySelectorAll("[data-section]").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.section === sectionId
        );
    });
}

document.querySelectorAll("[data-section]").forEach(button => {
    button.addEventListener("click", () => {
        showSection(button.dataset.section);
        if (button.dataset.section === "requests-section") {
            loadRequests();
        }
    });
});

let allBooks = [];
let allRequests = [];

function createCell(value) {
    const cell = document.createElement("td");
    cell.textContent = value ?? "—";
    return cell;
}

function renderBooks(books) {
    if (!elements.books) return;

    elements.books.replaceChildren();

    if (!books.length) {
        elements.books.textContent = "No books found.";
        return;
    }

    const table = document.createElement("table");
    const header = document.createElement("tr");

    [
        "Book",
        "Author",
        "Category",
        "Total Copies",
        "Available",
        "Status"
    ].forEach(label => {
        const th = document.createElement("th");
        th.textContent = label;
        header.appendChild(th);
    });

    const thead = document.createElement("thead");
    thead.appendChild(header);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    books.forEach(book => {
        const row = document.createElement("tr");

        row.appendChild(createCell(book.title));
        row.appendChild(createCell(book.author));
        row.appendChild(createCell(book.category));
        row.appendChild(createCell(book.totalCopies));
        row.appendChild(createCell(book.availableCopies));
        row.appendChild(createCell(book.status));

        tbody.appendChild(row);
    });

    table.appendChild(tbody);
    elements.books.appendChild(table);
}

function updateMetrics(books) {
    const activeBooks = books.filter(book => book.status === "active");

    const titles = activeBooks.length;
    const copies = activeBooks.reduce(
        (sum, book) => sum + (Number(book.totalCopies) || 0), 0
    );
    const available = activeBooks.reduce(
        (sum, book) => sum + (Number(book.availableCopies) || 0), 0
    );

    const titleElement = document.getElementById("totalBookTitles");
    const copiesElement = document.getElementById("totalBookCopies");
    const availableElement = document.getElementById("availableBookCopies");
    const requestsElement = document.getElementById("pendingBookRequests");

    if (titleElement) titleElement.textContent = titles;
    if (copiesElement) copiesElement.textContent = copies;
    if (availableElement) availableElement.textContent = available;

    const pendingRequests = allRequests.filter(
        request => request.status === "pending"
    ).length;
    if (requestsElement) requestsElement.textContent = pendingRequests;
}

function filterBooks() {
    const query = (elements.search?.value || "").trim().toLowerCase();

    const filtered = allBooks.filter(book =>
        [
            book.title,
            book.author,
            book.isbn,
            book.category
        ].some(value => String(value || "").toLowerCase().includes(query))
    );

    renderBooks(filtered);
}

async function loadBooks() {
    if (elements.books) {
        elements.books.textContent = "Loading books...";
    }

    try {
        const data = await apiRequest("/admin/books");
        allBooks = Array.isArray(data.books) ? data.books : [];

        updateMetrics(allBooks);
        filterBooks();
    } catch (error) {
        if (elements.books) {
            elements.books.textContent = error.message;
        }
    }
}


function formatRequestDate(value) {
    if (!value) return "—";
    const seconds = value.seconds || value._seconds;
    const date = seconds ? new Date(seconds * 1000) : new Date(value);
    return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}

function renderRequests() {
    if (!requestsList) return;

    requestsList.replaceChildren();

    const toolbar = document.createElement("div");
    toolbar.className = "library-request-toolbar";

    const refresh = document.createElement("button");
    refresh.type = "button";
    refresh.textContent = "Refresh Requests";
    refresh.className = "refresh-button";
    refresh.addEventListener("click", loadRequests);
    toolbar.appendChild(refresh);
    requestsList.appendChild(toolbar);

    if (!allRequests.length) {
        const empty = document.createElement("p");
        empty.textContent = "No borrowing requests yet.";
        empty.className = "empty-message";
        requestsList.appendChild(empty);
        return;
    }

    const table = document.createElement("table");
    table.className = "history-table";

    const thead = document.createElement("thead");
    const header = document.createElement("tr");

    ["Student", "Book", "Requested", "Status", "Actions"].forEach(label => {
        const th = document.createElement("th");
        th.textContent = label;
        header.appendChild(th);
    });

    thead.appendChild(header);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");

    allRequests.forEach(request => {
        const row = document.createElement("tr");

        const student = document.createElement("td");
        const studentName = document.createElement("strong");
        studentName.textContent = request.studentName || "Student";
        student.appendChild(studentName);

        const studentEmail = document.createElement("div");
        studentEmail.textContent = request.studentEmail || request.studentUid || "";
        student.appendChild(studentEmail);
        row.appendChild(student);

        const book = document.createElement("td");
        const bookTitle = document.createElement("strong");
        bookTitle.textContent = request.bookTitle || "Book";
        book.appendChild(bookTitle);

        const bookAuthor = document.createElement("div");
        bookAuthor.textContent = request.bookAuthor || "";
        book.appendChild(bookAuthor);
        row.appendChild(book);

        row.appendChild(createCell(formatRequestDate(request.createdAt)));

        const status = createCell(String(request.status || "unknown").toUpperCase());
        status.className = "request-status";
        row.appendChild(status);

        const actions = document.createElement("td");
        const actionMap = {
            pending: [["approve", "Approve"], ["reject", "Reject"]],
            approved: [["issue", "Issue Book"]],
            issued: [["return", "Mark Returned"]]
        };

        (actionMap[request.status] || []).forEach(([action, label]) => {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = label;
            button.className = "request-action-button";
            button.dataset.requestId = request.id;
            button.dataset.action = action;
            actions.appendChild(button);
        });

        if (!actions.children.length) {
            actions.textContent = "—";
        }

        row.appendChild(actions);
        tbody.appendChild(row);
    });

    table.appendChild(tbody);
    requestsList.appendChild(table);
}

async function loadRequests() {
    if (!requestsList) return;

    requestsList.textContent = "Loading borrowing requests...";

    try {
        const data = await apiRequest("/admin/requests");
        allRequests = Array.isArray(data.requests) ? data.requests : [];
        updateMetrics(allBooks);
        renderRequests();
    } catch (error) {
        requestsList.textContent = error.message;
    }
}

async function verifyLibraryAdmin() {
    if (!token || sessionStorage.getItem("userRole") !== "LibraryAdmin") {
        window.location.replace("library-admin-login.html");
        return;
    }

    try {
        const data = await apiRequest("/admin/me");

        if (!data.success || !data.libraryAdmin) {
            throw new Error("Library Admin account could not be verified.");
        }

        const name = data.libraryAdmin.name || sessionStorage.getItem("userName") || "Library Admin";
        const email = data.libraryAdmin.email || sessionStorage.getItem("userEmail") || "";

        const nameElement = document.getElementById("profileAdminName");
        const emailElement = document.getElementById("profileAdminEmail");

        if (nameElement) nameElement.textContent = name;
        if (emailElement) emailElement.textContent = email;

        const greeting = document.getElementById("welcomeAdminName");
        if (greeting) greeting.textContent = `Welcome, ${name}`;

        await loadBooks();
        await loadRequests();
    } catch (error) {
        alert(error.message);
        clearCampusSession();

        if (auth.currentUser) {
            await signOut(auth).catch(() => {});
        }

        window.location.replace("library-admin-login.html");
    }
}

if (elements.form) {
    elements.form.addEventListener("submit", async event => {
        event.preventDefault();

        const book = {
            title: document.getElementById("bookTitle")?.value.trim(),
            author: document.getElementById("bookAuthor")?.value.trim(),
            isbn: document.getElementById("bookIsbn")?.value.trim(),
            category: document.getElementById("bookCategory")?.value.trim(),
            publisher: document.getElementById("bookPublisher")?.value.trim(),
            shelfLocation: document.getElementById("bookShelf")?.value.trim(),
            totalCopies: Number(document.getElementById("bookCopies")?.value),
            description: document.getElementById("bookDescription")?.value.trim()
        };

        if (!book.title || !book.author || !Number.isInteger(book.totalCopies) ||
            book.totalCopies < 1) {
            showMessage("Enter a valid title, author, and number of copies.");
            return;
        }

        const saveButton = document.getElementById("saveBookButton");
        if (saveButton) saveButton.disabled = true;

        showMessage("Saving book...");

        try {
            await apiRequest("/admin/books", {
                method: "POST",
                body: JSON.stringify(book)
            });

            elements.form.reset();
            showMessage("Book added successfully.", true);
            await loadBooks();
        } catch (error) {
            showMessage(error.message);
        } finally {
            if (saveButton) saveButton.disabled = false;
        }
    });
}

if (elements.search) {
    elements.search.addEventListener("input", filterBooks);
}

const refreshButton = document.getElementById("refreshBooksButton");
if (refreshButton) {
    refreshButton.addEventListener("click", loadBooks);
}

if (elements.logout) {
    elements.logout.addEventListener("click", async () => {
        elements.logout.disabled = true;

        try {
            await signOut(auth);
        } catch (error) {
            console.error("Firebase logout error:", error);
        }

        clearCampusSession();
        window.location.replace("library-admin-login.html");
    });
}

const requestsList = document.getElementById("libraryRequestsList");

if (requestsList) {
    requestsList.addEventListener("click", async event => {
        const button = event.target.closest("button[data-request-id][data-action]");
        if (!button || button.disabled) return;

        const requestId = button.dataset.requestId;
        const action = button.dataset.action;
        button.disabled = true;
        button.textContent = "Updating...";

        try {
            await apiRequest(
                `/admin/requests/${encodeURIComponent(requestId)}/status`,
                {
                    method: "PATCH",
                    body: JSON.stringify({ action })
                }
            );

            await loadRequests();

            if (action === "issue" || action === "return") {
                await loadBooks();
            }
        } catch (error) {
            alert(error.message);
            await loadRequests();
        }
    });
}

showSection("overview-section");
verifyLibraryAdmin();
