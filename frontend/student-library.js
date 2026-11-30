(() => {
    "use strict";

    const API = window.location.origin;
    const token = sessionStorage.getItem("token");
    const $ = id => document.getElementById(id);

    const catalogue = $("bookCatalogue");
    const history = $("borrowingHistory");
    const search = $("bookSearch");
    const filters = $("categoryFilters");
    const message = $("libraryMessage");

    let books = [];
    let requests = [];
    let activeCategory = "All";
    let messageTimer = null;

    function element(tag, className, content) {
        const node = document.createElement(tag);
        if (className) node.className = className;
        if (content !== undefined) node.textContent = content;
        return node;
    }

    async function api(url, options = {}) {
        const response = await fetch(`${API}${url}`, {
            ...options,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(options.body ? { "Content-Type": "application/json" } : {}),
                ...options.headers
            }
        });

        const data = await response.json().catch(() => ({}));

        if (!response.ok || data.success !== true) {
            throw new Error(data.message || "Unable to complete the request.");
        }

        return data;
    }

    function showMessage(text) {
        message.textContent = text;
        message.classList.add("show");
        clearTimeout(messageTimer);
        messageTimer = setTimeout(() => {
            message.classList.remove("show");
        }, 3500);
    }

    function dateText(value) {
        if (!value) return "—";

        let date;

        if (typeof value.toDate === "function") {
            date = value.toDate();
        } else if (value.seconds || value._seconds) {
            date = new Date((value.seconds || value._seconds) * 1000);
        } else {
            date = new Date(value);
        }

        return Number.isNaN(date.getTime())
            ? "—"
            : date.toLocaleDateString("en-IN");
    }

    function updateStats() {
        $("totalBooks").textContent = books.length;

        $("availableBooks").textContent = books.reduce(
            (sum, book) => sum + Math.max(0, Number(book.availableCopies || 0)),
            0
        );

        $("myRequests").textContent = requests.length;

        $("myIssuedBooks").textContent = requests.filter(
            request => request.status === "issued"
        ).length;
    }

    function hasActiveRequest(bookId) {
        return requests.some(request =>
            request.bookId === bookId &&
            ["pending", "approved", "issued"].includes(request.status)
        );
    }

    function renderFilters() {
        filters.replaceChildren();

        const categories = [
            "All",
            ...new Set(
                books.map(book => book.category).filter(Boolean).sort()
            )
        ];

        categories.forEach(category => {
            const button = element(
                "button",
                `filter-chip${activeCategory === category ? " active" : ""}`,
                category
            );

            button.type = "button";
            button.addEventListener("click", () => {
                activeCategory = category;
                renderFilters();
                renderBooks();
            });

            filters.appendChild(button);
        });
    }

    function renderBooks() {
        catalogue.replaceChildren();

        const query = search.value.trim().toLowerCase();

        const filtered = books.filter(book => {
            const matchesCategory =
                activeCategory === "All" || book.category === activeCategory;

            const text = [
                book.title,
                book.author,
                book.isbn,
                book.category
            ].join(" ").toLowerCase();

            return matchesCategory && text.includes(query);
        });

        if (!filtered.length) {
            catalogue.appendChild(element(
                "div",
                "empty-message",
                books.length
                    ? "No books match your search."
                    : "No books have been added to the library yet."
            ));
            return;
        }

        filtered.forEach(book => {
            const card = element("article", "book-card");

            const cover = element(
                "div",
                "book-cover",
                (book.title || "B").charAt(0).toUpperCase()
            );

            const title = element("h3", "", book.title || "Untitled book");
            const author = element(
                "p",
                "book-author",
                `By ${book.author || "Unknown author"}`
            );

            const meta = element("div", "book-meta");
            meta.append(
                element("span", "", book.category || "General"),
                element("span", "", book.shelfLocation || "Shelf not assigned")
            );

            const available = Number(book.availableCopies || 0);
            const availability = element(
                "p",
                `availability${available <= 0 ? " unavailable" : ""}`,
                available > 0
                    ? `${available} cop${available === 1 ? "y" : "ies"} available`
                    : "Currently unavailable"
            );

            const button = element(
                "button",
                "request-button",
                hasActiveRequest(book.id) ? "Request already active" : "Request this book"
            );

            button.type = "button";
            button.disabled = available <= 0 || hasActiveRequest(book.id);

            button.addEventListener("click", async () => {
                button.disabled = true;
                button.textContent = "Submitting...";

                try {
                    const result = await api("/api/library/student/requests", {
                        method: "POST",
                        body: JSON.stringify({ bookId: book.id })
                    });

                    showMessage(result.message || "Book request submitted.");
                    await loadData();
                } catch (error) {
                    showMessage(error.message);
                    button.disabled = false;
                    button.textContent = "Request this book";
                }
            });

            card.append(cover, title, author, meta, availability, button);
            catalogue.appendChild(card);
        });
    }

    function renderHistory() {
        history.replaceChildren();

        if (!requests.length) {
            history.textContent = "You have not submitted any book requests yet.";
            return;
        }

        const table = element("table", "history-table");
        const thead = document.createElement("thead");
        const headerRow = document.createElement("tr");

        ["Book", "Author", "Request date", "Status"].forEach(label => {
            headerRow.appendChild(element("th", "", label));
        });

        thead.appendChild(headerRow);

        const tbody = document.createElement("tbody");

        requests.forEach(request => {
            const row = document.createElement("tr");

            [
                request.bookTitle || "Book",
                request.bookAuthor || "—",
                dateText(request.createdAt),
                String(request.status || "pending").toUpperCase()
            ].forEach(value => {
                row.appendChild(element("td", "", value));
            });

            tbody.appendChild(row);
        });

        table.append(thead, tbody);
        history.appendChild(table);
    }

    async function loadData() {
        catalogue.replaceChildren(
            element("div", "loading-message", "Loading library catalogue...")
        );

        const [bookData, requestData] = await Promise.all([
            api("/api/library/student/books"),
            api("/api/library/student/requests")
        ]);

        books = Array.isArray(bookData.books) ? bookData.books : [];
        requests = Array.isArray(requestData.requests) ? requestData.requests : [];

        updateStats();
        renderFilters();
        renderBooks();
        renderHistory();
    }

    search.addEventListener("input", renderBooks);

    $("refreshRequests").addEventListener("click", async () => {
        try {
            await loadData();
            showMessage("Library information refreshed.");
        } catch (error) {
            showMessage(error.message);
        }
    });

    if (!token) {
        catalogue.replaceChildren(
            element("div", "empty-message", "Please sign in through CampusOS to view the library.")
        );
        history.textContent = "Please sign in to view your borrowing activity.";
        showMessage("CampusOS login required.");
        return;
    }

    loadData().catch(error => {
        console.error("Student Library loading error:", error);

        catalogue.replaceChildren(
            element("div", "empty-message", error.message)
        );

        history.textContent = "Unable to load borrowing activity.";
        showMessage(error.message);
    });
})();
