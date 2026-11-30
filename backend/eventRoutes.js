const express = require("express");
const { db, auth } = require("./firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");

const router = express.Router();

// ==========================================
// FIREBASE STUDENT AUTHENTICATION
// ==========================================

async function verifyStudent(req, res, next) {
  try {
    const header = req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Firebase access token required."
      });
    }

    const token = header.slice(7).trim();
    const decoded = await auth.verifyIdToken(token);

    if (decoded.role !== "Student" || decoded.admin === true) {
      return res.status(403).json({
        success: false,
        message: "Student access required."
      });
    }

    req.student = decoded;
    return next();

  } catch (error) {
    console.error("Event authentication error:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired Firebase token."
    });
  }
}

function dateValue(value) {
  if (!value) return null;

  if (typeof value.toDate === "function") {
    return value.toDate().toISOString();
  }

  if (value instanceof Date) {
    return value.toISOString();
  }

  return value;
}

// ==========================================
// FIREBASE ADMIN AUTHENTICATION
// ==========================================

async function verifyAdmin(req, res, next) {
  try {
    const header = req.headers.authorization || "";

    if (!header.startsWith("Bearer ")) {
      return res.status(401).json({
        success: false,
        message: "Administrator Firebase token required."
      });
    }

    const decoded = await auth.verifyIdToken(header.slice(7).trim());

    if (decoded.admin !== true) {
      return res.status(403).json({
        success: false,
        message: "Administrator permission required."
      });
    }

    req.admin = decoded;
    return next();

  } catch (error) {
    console.error("Admin event authentication error:", error.message);

    return res.status(401).json({
      success: false,
      message: "Invalid or expired administrator token."
    });
  }
}

function adminDate(value, fieldName, required = false) {
  if (value === undefined || value === null || value === "") {
    if (required) throw new Error(fieldName + " is required.");
    return null;
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    throw new Error("Invalid " + fieldName + ".");
  }

  return date;
}

function validEventId(value) {
  return /^[a-zA-Z0-9_-]{1,150}$/.test(String(value || ""));
}

// ==========================================
// ADMIN: VIEW ALL EVENTS AND NOTICES
// ==========================================

router.get("/admin", verifyAdmin, async (req, res) => {
  try {
    const snapshot = await db.collection("events").get();

    const events = snapshot.docs.map(doc => {
      const data = doc.data();

      return {
        id: doc.id,
        title: data.title || "",
        description: data.description || "",
        type: data.type || "event",
        category: data.category || "General",
        venue: data.venue || "",
        date: dateValue(data.date || data.startAt),
        endDate: dateValue(data.endDate || data.endAt),
        registrationDeadline: dateValue(data.registrationDeadline),
        registrationOpen: data.registrationOpen !== false,
        maxCapacity: data.maxCapacity || null,
        registrationCount: data.registrationCount || 0,
        status: data.status || "draft",
        createdAt: dateValue(data.createdAt),
        updatedAt: dateValue(data.updatedAt)
      };
    });

    events.sort((a, b) =>
      new Date(b.createdAt || 0) - new Date(a.createdAt || 0)
    );

    return res.json({ success: true, total: events.length, events });

  } catch (error) {
    console.error("Admin load events error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load events."
    });
  }
});

// ==========================================
// ADMIN: CREATE EVENT OR NOTICE
// ==========================================

router.post("/admin", verifyAdmin, async (req, res) => {
  try {
    const body = req.body || {};

    const title = String(body.title || "").trim();
    const description = String(body.description || "").trim();
    const type = body.type === "notice" ? "notice" : "event";
    const category = String(body.category || "General").trim();
    const venue = String(body.venue || "").trim();
    const status = body.status || "draft";

    if (!title || title.length > 150) {
      return res.status(400).json({
        success: false,
        message: "Title is required and must be under 150 characters."
      });
    }

    if (!["draft", "published"].includes(status)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event status."
      });
    }

    if (description.length > 10000 || category.length > 80 || venue.length > 200) {
      return res.status(400).json({
        success: false,
        message: "One or more fields exceed the allowed length."
      });
    }

    const date = adminDate(body.date, "event date");
    const endDate = adminDate(body.endDate, "end date");
    const registrationDeadline = adminDate(
      body.registrationDeadline,
      "registration deadline"
    );

    if (date && endDate && endDate < date) {
      return res.status(400).json({
        success: false,
        message: "End date cannot be earlier than the event date."
      });
    }

    const capacity = body.maxCapacity === "" ||
      body.maxCapacity === null ||
      body.maxCapacity === undefined
      ? null
      : Number(body.maxCapacity);

    if (capacity !== null &&
        (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000000)) {
      return res.status(400).json({
        success: false,
        message: "Capacity must be a positive whole number."
      });
    }

    const eventData = {
      title,
      description,
      type,
      category: category || "General",
      venue,
      date,
      endDate,
      registrationDeadline,
      registrationOpen: type === "event" && body.registrationOpen !== false,
      maxCapacity: type === "event" ? capacity : null,
      registrationCount: 0,
      status,
      createdBy: req.admin.uid,
      createdByEmail: req.admin.email || "",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    };

    const reference = await db.collection("events").add(eventData);

    return res.status(201).json({
      success: true,
      message: "Event or notice created successfully.",
      eventId: reference.id
    });

  } catch (error) {
    console.error("Admin create event error:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Unable to create event."
    });
  }
});

// ==========================================
// ADMIN: EDIT, PUBLISH, UNPUBLISH OR CANCEL
// ==========================================

router.patch("/admin/:eventId", verifyAdmin, async (req, res) => {
  try {
    const eventId = req.params.eventId;

    if (!validEventId(eventId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event ID."
      });
    }

    const reference = db.collection("events").doc(eventId);
    const snapshot = await reference.get();

    if (!snapshot.exists) {
      return res.status(404).json({
        success: false,
        message: "Event not found."
      });
    }

    const body = req.body || {};
    const updates = {};

    if (body.title !== undefined) {
      const title = String(body.title).trim();
      if (!title || title.length > 150) throw new Error("Invalid title.");
      updates.title = title;
    }

    if (body.description !== undefined) {
      const description = String(body.description).trim();
      if (description.length > 10000) throw new Error("Description is too long.");
      updates.description = description;
    }

    if (body.type !== undefined) {
      if (!["event", "notice"].includes(body.type)) {
        throw new Error("Invalid type.");
      }
      updates.type = body.type;
      if (body.type === "notice") {
        updates.registrationOpen = false;
        updates.maxCapacity = null;
      }
    }

    if (body.category !== undefined) {
      updates.category = String(body.category).trim().slice(0, 80) || "General";
    }

    if (body.venue !== undefined) {
      updates.venue = String(body.venue).trim().slice(0, 200);
    }

    for (const field of ["date", "endDate", "registrationDeadline"]) {
      if (Object.prototype.hasOwnProperty.call(body, field)) {
        updates[field] = adminDate(body[field], field);
      }
    }

    if (body.status !== undefined) {
      if (!["draft", "published", "cancelled"].includes(body.status)) {
        throw new Error("Status must be draft, published or cancelled.");
      }
      updates.status = body.status;
    }

    if (body.registrationOpen !== undefined) {
      if (typeof body.registrationOpen !== "boolean") {
        throw new Error("Registration status must be true or false.");
      }
      updates.registrationOpen = body.registrationOpen;
    }

    if (body.maxCapacity !== undefined) {
      const capacity = body.maxCapacity === "" || body.maxCapacity === null
        ? null
        : Number(body.maxCapacity);

      if (capacity !== null &&
          (!Number.isInteger(capacity) || capacity < 1 || capacity > 1000000)) {
        throw new Error("Invalid registration capacity.");
      }

      updates.maxCapacity = capacity;
    }

    const existing = snapshot.data();
    const finalDate = Object.prototype.hasOwnProperty.call(updates, "date")
      ? updates.date : existing.date;
    const finalEndDate = Object.prototype.hasOwnProperty.call(updates, "endDate")
      ? updates.endDate : existing.endDate;

    if (finalDate && finalEndDate && finalEndDate < finalDate) {
      throw new Error("End date cannot be earlier than event date.");
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({
        success: false,
        message: "No editable fields supplied."
      });
    }

    updates.updatedAt = FieldValue.serverTimestamp();

    await reference.update(updates);

    return res.json({
      success: true,
      message: "Event updated successfully."
    });

  } catch (error) {
    console.error("Admin update event error:", error);

    return res.status(400).json({
      success: false,
      message: error.message || "Unable to update event."
    });
  }
});

// ==========================================
// ADMIN: VIEW STUDENT REGISTRATIONS
// ==========================================

router.get("/admin/:eventId/registrations", verifyAdmin, async (req, res) => {
  try {
    const eventId = req.params.eventId;

    if (!validEventId(eventId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event ID."
      });
    }

    const eventRef = db.collection("events").doc(eventId);
    const eventSnapshot = await eventRef.get();

    if (!eventSnapshot.exists) {
      return res.status(404).json({
        success: false,
        message: "Event not found."
      });
    }

    const snapshot = await eventRef.collection("registrations").get();

    const registrations = snapshot.docs.map(doc => {
      const data = doc.data();

      return {
        id: doc.id,
        studentUid: data.studentUid || doc.id,
        studentName: data.studentName || "",
        email: data.email || "",
        status: data.status || "registered",
        registeredAt: dateValue(data.registeredAt)
      };
    });

    return res.json({
      success: true,
      event: {
        id: eventId,
        title: eventSnapshot.data().title || ""
      },
      total: registrations.length,
      registrations
    });

  } catch (error) {
    console.error("Admin registrations error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load student registrations."
    });
  }
});

// ==========================================
// GET PUBLISHED EVENTS AND NOTICES
// ==========================================

router.get("/", verifyStudent, async (req, res) => {
  try {
    const snapshot = await db
      .collection("events")
      .where("status", "==", "published")
      .get();

    const events = await Promise.all(
      snapshot.docs.map(async (doc) => {
        const data = doc.data();

        const registrationRef = db
          .collection("events")
          .doc(doc.id)
          .collection("registrations")
          .doc(req.student.uid);

        const registration = await registrationRef.get();

        return {
          id: doc.id,
          title: data.title || "",
          description: data.description || "",
          type: data.type || "event",
          category: data.category || "General",
          venue: data.venue || "",
          date: dateValue(data.date || data.startAt),
          endDate: dateValue(data.endDate || data.endAt),
          registrationDeadline: dateValue(
            data.registrationDeadline
          ),
          registrationOpen: data.registrationOpen !== false,
          maxCapacity: data.maxCapacity || null,
          registrationCount: data.registrationCount || 0,
          registrationStatus: registration.exists
            ? registration.data().status || "registered"
            : null,
          createdAt: dateValue(data.createdAt)
        };
      })
    );

    events.sort((a, b) => {
      const dateA = a.date ? new Date(a.date).getTime() : 0;
      const dateB = b.date ? new Date(b.date).getTime() : 0;
      return dateA - dateB;
    });

    return res.json({
      success: true,
      total: events.length,
      events
    });

  } catch (error) {
    console.error("Load events error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load campus events."
    });
  }
});

// ==========================================
// REGISTER STUDENT FOR AN EVENT
// ==========================================

router.post("/:eventId/register", verifyStudent, async (req, res) => {
  try {
    const eventId = String(req.params.eventId || "");

    if (!/^[a-zA-Z0-9_-]{1,150}$/.test(eventId)) {
      return res.status(400).json({
        success: false,
        message: "Invalid event ID."
      });
    }

    const eventRef = db.collection("events").doc(eventId);
    const registrationRef = eventRef
      .collection("registrations")
      .doc(req.student.uid);

    const result = await db.runTransaction(async (transaction) => {
      const eventSnapshot = await transaction.get(eventRef);

      if (!eventSnapshot.exists) {
        return { status: "not_found" };
      }

      const event = eventSnapshot.data();

      if (event.status !== "published") {
        return { status: "unavailable" };
      }

      const registrationSnapshot =
        await transaction.get(registrationRef);

      if (registrationSnapshot.exists) {
        return { status: "duplicate" };
      }

      if (event.registrationOpen === false) {
        return { status: "closed" };
      }

      const deadline = event.registrationDeadline
        ? new Date(dateValue(event.registrationDeadline))
        : null;

      if (deadline && !Number.isNaN(deadline.getTime()) &&
          Date.now() > deadline.getTime()) {
        return { status: "closed" };
      }

      const capacity = Number(event.maxCapacity);
      const count = Number(event.registrationCount || 0);

      if (Number.isFinite(capacity) && capacity > 0 &&
          count >= capacity) {
        return { status: "full" };
      }

      transaction.set(registrationRef, {
        studentUid: req.student.uid,
        email: req.student.email || "",
        studentName: req.student.name ||
          req.student.displayName || "",
        status: "registered",
        registeredAt: FieldValue.serverTimestamp()
      });

      transaction.update(eventRef, {
        registrationCount: FieldValue.increment(1)
      });

      return { status: "registered" };
    });

    const responses = {
      not_found: [404, "Event not found."],
      unavailable: [400, "This event is not published."],
      duplicate: [409, "You are already registered for this event."],
      closed: [400, "Event registration is closed."],
      full: [409, "Event registration is full."],
      registered: [201, "Event registration successful."]
    };

    const [httpStatus, message] = responses[result.status];

    return res.status(httpStatus).json({
      success: result.status === "registered",
      message
    });

  } catch (error) {
    console.error("Event registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to register for this event."
    });
  }
});

module.exports = router;
