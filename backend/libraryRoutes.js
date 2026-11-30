const express = require("express");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

// Verify Library Admin Firebase token and active Firestore profile.
async function verifyLibraryAdmin(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        const token = header.startsWith("Bearer ")
            ? header.slice(7).trim()
            : "";

        if (!token) {
            return res.status(401).json({
                success: false,
                message: "Library Admin authentication required."
            });
        }

        const decoded = await auth.verifyIdToken(token);

        if (
            decoded.role !== "LibraryAdmin" ||
            decoded.libraryAdmin !== true
        ) {
            return res.status(403).json({
                success: false,
                message: "Library Admin access required."
            });
        }

        const profile = await db
            .collection("libraryAdmins")
            .doc(decoded.uid)
            .get();

        if (!profile.exists || profile.data().accountStatus !== "active") {
            return res.status(403).json({
                success: false,
                message: "Your Library Admin account is not active."
            });
        }

        const data = profile.data();

        req.libraryAdmin = {
            uid: decoded.uid,
            name: data.name || "",
            email: data.email || decoded.email || "",
            role: "LibraryAdmin"
        };

        next();
    } catch (error) {
        console.error("Library Admin authentication error:", error);
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Library Admin session."
        });
    }
}

// Verify the logged-in Library Admin account.
router.get("/admin/me", verifyLibraryAdmin, (req, res) => {
    return res.json({
        success: true,
        libraryAdmin: {
            ...req.libraryAdmin,
            accountStatus: "active"
        }
    });
});

// LIST BOOKS
router.get("/admin/books", verifyLibraryAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("libraryBooks")
            .orderBy("createdAt", "desc")
            .get();

        const books = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        return res.json({ success: true, books });
    } catch (error) {
        console.error("Library book list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load library books."
        });
    }
});

// ADD BOOK
router.post("/admin/books", verifyLibraryAdmin, async (req, res) => {
    try {
        const title = String(req.body?.title || "").trim();
        const author = String(req.body?.author || "").trim();
        const isbn = String(req.body?.isbn || "").trim();
        const category = String(req.body?.category || "").trim();
        const publisher = String(req.body?.publisher || "").trim();
        const shelfLocation = String(req.body?.shelfLocation || "").trim();
        const description = String(req.body?.description || "").trim();
        const totalCopies = Number(req.body?.totalCopies);

        if (!title || title.length > 200) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid book title (maximum 200 characters)."
            });
        }

        if (!author || author.length > 150) {
            return res.status(400).json({
                success: false,
                message: "Enter a valid author name (maximum 150 characters)."
            });
        }

        if (
            !Number.isSafeInteger(totalCopies) ||
            totalCopies < 1 ||
            totalCopies > 10000
        ) {
            return res.status(400).json({
                success: false,
                message: "Total copies must be a whole number between 1 and 10000."
            });
        }

        if (
            isbn.length > 30 ||
            category.length > 100 ||
            publisher.length > 150 ||
            shelfLocation.length > 100 ||
            description.length > 3000
        ) {
            return res.status(400).json({
                success: false,
                message: "One or more book details exceed the allowed length."
            });
        }

        const book = {
            title,
            author,
            isbn,
            category,
            publisher,
            shelfLocation,
            description,
            totalCopies,
            availableCopies: totalCopies,
            status: "active",
            createdAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
            createdBy: req.libraryAdmin.uid
        };

        const ref = await db.collection("libraryBooks").add(book);

        return res.status(201).json({
            success: true,
            message: "Book added to the library catalogue.",
            book: { id: ref.id, ...book }
        });
    } catch (error) {
        console.error("Add library book error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to add this book."
        });
    }
});

// UPDATE BOOK DETAILS AND STOCK
router.patch("/admin/books/:id", verifyLibraryAdmin, async (req, res) => {
    try {
        const bookRef = db.collection("libraryBooks").doc(req.params.id);
        const allowedFields = [
            "title",
            "author",
            "isbn",
            "category",
            "publisher",
            "shelfLocation",
            "description"
        ];

        const updates = {};

        for (const field of allowedFields) {
            if (req.body?.[field] !== undefined) {
                if (typeof req.body[field] !== "string") {
                    return res.status(400).json({
                        success: false,
                        message: `Invalid ${field}.`
                    });
                }

                updates[field] = req.body[field].trim();
            }
        }

        const limits = {
            title: 200,
            author: 150,
            isbn: 30,
            category: 100,
            publisher: 150,
            shelfLocation: 100,
            description: 3000
        };

        for (const [field, value] of Object.entries(updates)) {
            if (value.length > limits[field]) {
                return res.status(400).json({
                    success: false,
                    message: `${field} exceeds its maximum length.`
                });
            }
        }

        if (updates.title !== undefined && !updates.title) {
            return res.status(400).json({
                success: false,
                message: "Book title cannot be empty."
            });
        }

        if (updates.author !== undefined && !updates.author) {
            return res.status(400).json({
                success: false,
                message: "Author cannot be empty."
            });
        }

        const result = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(bookRef);

            if (!snapshot.exists) {
                return { error: "Book not found.", status: 404 };
            }

            const current = snapshot.data();

            if (current.status !== "active") {
                return { error: "Archived books cannot be edited.", status: 409 };
            }

            if (req.body?.totalCopies !== undefined) {
                const newTotal = Number(req.body.totalCopies);

                if (
                    !Number.isSafeInteger(newTotal) ||
                    newTotal < 1 ||
                    newTotal > 10000
                ) {
                    return {
                        error: "Total copies must be a whole number between 1 and 10000.",
                        status: 400
                    };
                }

                const currentlyBorrowed =
                    Number(current.totalCopies || 0) -
                    Number(current.availableCopies || 0);

                if (newTotal < currentlyBorrowed) {
                    return {
                        error: `At least ${currentlyBorrowed} copies are currently borrowed.`,
                        status: 409
                    };
                }

                updates.totalCopies = newTotal;
                updates.availableCopies = newTotal - currentlyBorrowed;
            }

            if (Object.keys(updates).length === 0) {
                return {
                    error: "No valid book updates supplied.",
                    status: 400
                };
            }

            updates.updatedAt = FieldValue.serverTimestamp();
            transaction.update(bookRef, updates);

            return { success: true };
        });

        if (result.error) {
            return res.status(result.status).json({
                success: false,
                message: result.error
            });
        }

        return res.json({
            success: true,
            message: "Book details updated successfully."
        });
    } catch (error) {
        console.error("Update library book error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update this book."
        });
    }
});

// ARCHIVE BOOK WITHOUT DELETING ITS HISTORY
router.patch("/admin/books/:id/archive", verifyLibraryAdmin, async (req, res) => {
    try {
        const bookRef = db.collection("libraryBooks").doc(req.params.id);

        const result = await db.runTransaction(async transaction => {
            const snapshot = await transaction.get(bookRef);

            if (!snapshot.exists) {
                return { error: "Book not found.", status: 404 };
            }

            const book = snapshot.data();

            if (book.status === "archived") {
                return { error: "This book is already archived.", status: 409 };
            }

            const borrowed =
                Number(book.totalCopies || 0) -
                Number(book.availableCopies || 0);

            if (borrowed > 0) {
                return {
                    error: "This book has borrowed copies. Complete all returns before archiving.",
                    status: 409
                };
            }

            transaction.update(bookRef, {
                status: "archived",
                updatedAt: FieldValue.serverTimestamp(),
                archivedBy: req.libraryAdmin.uid
            });

            return { success: true };
        });

        if (result.error) {
            return res.status(result.status).json({
                success: false,
                message: result.error
            });
        }

        return res.json({
            success: true,
            message: "Book archived successfully."
        });
    } catch (error) {
        console.error("Archive library book error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to archive this book."
        });
    }
});


// STUDENT FIREBASE AUTHENTICATION
async function authenticateLibraryStudent(req, res, next) {
    try {
        const header = req.headers.authorization || "";
        if (!header.startsWith("Bearer ")) {
            return res.status(401).json({
                success: false,
                message: "Firebase token required."
            });
        }

        const decoded = await auth.verifyIdToken(header.slice(7).trim());

        if (decoded.role !== "Student" || decoded.admin === true) {
            return res.status(403).json({
                success: false,
                message: "Student access required."
            });
        }

        req.libraryStudent = {
            uid: decoded.uid,
            name: decoded.name || decoded.userName || "",
            email: decoded.email || ""
        };

        return next();
    } catch (error) {
        console.error("Library student authentication error:", error);
        return res.status(401).json({
            success: false,
            message: "Invalid or expired Firebase token."
        });
    }
}

// STUDENT: LIST ACTIVE BOOKS
router.get("/student/books", authenticateLibraryStudent, async (req, res) => {
    try {
        const snapshot = await db.collection("libraryBooks")
            .where("status", "==", "active")
            .get();

        const books = snapshot.docs.map(doc => {
            const data = doc.data();
            return {
                id: doc.id,
                title: data.title || "",
                author: data.author || "",
                isbn: data.isbn || "",
                category: data.category || "",
                publisher: data.publisher || "",
                shelfLocation: data.shelfLocation || "",
                description: data.description || "",
                totalCopies: Number(data.totalCopies || 0),
                availableCopies: Number(data.availableCopies || 0),
                status: data.status
            };
        });

        books.sort((a, b) => a.title.localeCompare(b.title));

        return res.json({ success: true, books });
    } catch (error) {
        console.error("Student library catalogue error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load the library catalogue."
        });
    }
});

// STUDENT: VIEW OWN BORROWING REQUESTS
router.get("/student/requests", authenticateLibraryStudent, async (req, res) => {
    try {
        const snapshot = await db.collection("libraryRequests")
            .where("studentUid", "==", req.libraryStudent.uid)
            .get();

        const requests = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        requests.sort((a, b) => {
            const aTime = a.createdAt?.toMillis?.() || 0;
            const bTime = b.createdAt?.toMillis?.() || 0;
            return bTime - aTime;
        });

        return res.json({ success: true, requests });
    } catch (error) {
        console.error("Student library requests error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load your borrowing requests."
        });
    }
});

// STUDENT: REQUEST A BOOK
router.post("/student/requests", authenticateLibraryStudent, async (req, res) => {
    try {
        const bookId = typeof req.body?.bookId === "string"
            ? req.body.bookId.trim()
            : "";

        if (!bookId || bookId.length > 150 || bookId.includes("/")) {
            return res.status(400).json({
                success: false,
                message: "A valid book ID is required."
            });
        }

        const bookRef = db.collection("libraryBooks").doc(bookId);
        const requestRef = db.collection("libraryRequests").doc();
        const student = req.libraryStudent;

        const result = await db.runTransaction(async transaction => {
            const bookSnapshot = await transaction.get(bookRef);

            if (!bookSnapshot.exists || bookSnapshot.data().status !== "active") {
                return { error: "This book is not available in the catalogue.", status: 404 };
            }

            const book = bookSnapshot.data();
            const existingSnapshot = await transaction.get(
                db.collection("libraryRequests")
                    .where("studentUid", "==", student.uid)
            );

            const activeStatuses = ["pending", "approved", "issued"];
            const alreadyRequested = existingSnapshot.docs.some(doc => {
                const data = doc.data();
                return data.bookId === bookId && activeStatuses.includes(data.status);
            });

            if (alreadyRequested) {
                return {
                    error: "You already have an active request for this book.",
                    status: 409
                };
            }

            if (Number(book.availableCopies || 0) <= 0) {
                return {
                    error: "No copies are currently available.",
                    status: 409
                };
            }

            transaction.set(requestRef, {
                studentUid: student.uid,
                studentName: student.name,
                studentEmail: student.email,
                bookId,
                bookTitle: book.title || "",
                bookAuthor: book.author || "",
                status: "pending",
                createdAt: FieldValue.serverTimestamp(),
                updatedAt: FieldValue.serverTimestamp()
            });

            return { success: true };
        });

        if (result.error) {
            return res.status(result.status).json({
                success: false,
                message: result.error
            });
        }

        return res.status(201).json({
            success: true,
            message: "Book request submitted successfully.",
            requestId: requestRef.id
        });
    } catch (error) {
        console.error("Create library request error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to submit your book request."
        });
    }
});


// LIBRARY ADMIN: LIST ALL BORROWING REQUESTS
router.get("/admin/requests", verifyLibraryAdmin, async (req, res) => {
    try {
        const snapshot = await db.collection("libraryRequests").get();

        const requests = snapshot.docs.map(doc => ({
            id: doc.id,
            ...doc.data()
        }));

        requests.sort((a, b) =>
            (b.createdAt?.toMillis?.() || 0) -
            (a.createdAt?.toMillis?.() || 0)
        );

        return res.json({ success: true, requests });
    } catch (error) {
        console.error("Library admin request list error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to load borrowing requests."
        });
    }
});

// LIBRARY ADMIN: CHANGE REQUEST STATUS
router.patch("/admin/requests/:id/status", verifyLibraryAdmin, async (req, res) => {
    try {
        const requestId = String(req.params.id || "").trim();
        const action = String(req.body?.action || "").trim().toLowerCase();

        const transitions = {
            approve: { from: "pending", to: "approved" },
            reject: { from: "pending", to: "rejected" },
            issue: { from: "approved", to: "issued" },
            return: { from: "issued", to: "returned" }
        };

        const transition = transitions[action];

        if (!requestId || requestId.includes("/") || !transition) {
            return res.status(400).json({
                success: false,
                message: "Invalid request ID or action."
            });
        }

        const requestRef = db.collection("libraryRequests").doc(requestId);

        const result = await db.runTransaction(async transaction => {
            const requestSnapshot = await transaction.get(requestRef);

            if (!requestSnapshot.exists) {
                return { error: "Borrowing request not found.", status: 404 };
            }

            const request = requestSnapshot.data();

            if (request.status !== transition.from) {
                return {
                    error: `This request cannot be ${action}d from its current status.`,
                    status: 409
                };
            }

            let bookRef = null;
            let book = null;

            if (action === "issue" || action === "return") {
                if (!request.bookId) {
                    return { error: "Book information is missing from this request.", status: 409 };
                }

                bookRef = db.collection("libraryBooks").doc(request.bookId);
                const bookSnapshot = await transaction.get(bookRef);

                if (!bookSnapshot.exists) {
                    return { error: "The requested book no longer exists.", status: 404 };
                }

                book = bookSnapshot.data();
            }

            const updates = {
                status: transition.to,
                updatedAt: FieldValue.serverTimestamp(),
                processedBy: req.libraryAdmin.uid
            };

            if (action === "issue") {
                const available = Number(book.availableCopies || 0);

                if (book.status !== "active" || available < 1) {
                    return {
                        error: "No available copies can be issued for this book.",
                        status: 409
                    };
                }

                transaction.update(bookRef, {
                    availableCopies: available - 1,
                    updatedAt: FieldValue.serverTimestamp()
                });

                updates.issuedAt = FieldValue.serverTimestamp();
            }

            if (action === "return") {
                const available = Number(book.availableCopies || 0);
                const total = Number(book.totalCopies || 0);

                if (available >= total) {
                    return {
                        error: "Book stock is already at its maximum. Please verify this return.",
                        status: 409
                    };
                }

                transaction.update(bookRef, {
                    availableCopies: available + 1,
                    updatedAt: FieldValue.serverTimestamp()
                });

                updates.returnedAt = FieldValue.serverTimestamp();
            }

            transaction.update(requestRef, updates);
            return { success: true };
        });

        if (result.error) {
            return res.status(result.status).json({
                success: false,
                message: result.error
            });
        }

        return res.json({
            success: true,
            message: `Request ${action} action completed successfully.`
        });
    } catch (error) {
        console.error("Library request status update error:", error);
        return res.status(500).json({
            success: false,
            message: "Unable to update this borrowing request."
        });
    }
});

module.exports = router;
