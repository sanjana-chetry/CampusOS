const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Exam = require("../models/Exam");
const Question = require("../models/Question");
const { authenticate, requireRoles } = require("../middleware/auth");
const { logAudit } = require("../services/auditService");
const { notifyEligibleStudents } = require("../services/notificationService");

router.use(authenticate);

function extractId(val) {
  if (!val) return "";
  return val._id ? val._id.toString() : val.toString();
}

function isStudentEligibleForExam(exam, user) {
  if (user.role !== "Student") return true;
  if (exam.status === "Draft") return false;

  const hasAssignedStudents = Array.isArray(exam.assignedStudents) && exam.assignedStudents.length > 0;
  if (hasAssignedStudents) {
    return exam.assignedStudents.some((sId) => extractId(sId) === user._id.toString());
  }

  const examDeptId = extractId(exam.department);
  if (examDeptId) {
    const userDeptId = extractId(user.department);
    if (!userDeptId || examDeptId !== userDeptId) return false;
  }

  const examSemId = extractId(exam.semester);
  if (examSemId) {
    const userSemId = extractId(user.semester);
    if (!userSemId || examSemId !== userSemId) return false;
  }

  if (Array.isArray(exam.sections) && exam.sections.length > 0) {
    const userSecId = extractId(user.section);
    if (!userSecId || !exam.sections.some((secId) => extractId(secId) === userSecId)) return false;
  }

  return true;
}

function sanitizeExamForStudent(examDoc, userId = "") {
  const obj = examDoc.toObject ? examDoc.toObject() : { ...examDoc };
  delete obj.accessCode;
  obj.accessCodeRequired = Boolean(obj.accessCodeEnabled);
  obj.retakeAuthorized = Boolean(
    userId &&
      Array.isArray(obj.retakeAuthorizedStudents) &&
      obj.retakeAuthorizedStudents.some((id) => extractId(id) === userId.toString())
  );
  delete obj.retakeAuthorizedStudents;
  return obj;
}

// POST /api/exams - Create an exam
router.post("/", requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const {
      title,
      description,
      course,
      duration,
      totalMarks,
      status,
      scheduledStart,
      scheduledEnd,
      department,
      semester,
      sections,
      assignedStudents,
      randomizeQuestions,
      randomizeOptions,
      accessCodeEnabled,
      accessCode,
      maxAttempts,
      fullscreenPolicy,
      maxFullscreenExits,
    } = req.body;

    if (!title || !title.trim()) {
      return res.status(400).json({ message: "Exam title is required" });
    }

    if (scheduledStart && scheduledEnd && new Date(scheduledEnd) <= new Date(scheduledStart)) {
      return res.status(400).json({ message: "Scheduled end time must be after start time" });
    }

    if (accessCodeEnabled && (!accessCode || !String(accessCode).trim())) {
      return res.status(400).json({ message: "Access code is required when access code protection is enabled" });
    }

    const exam = new Exam({
      title: title.trim(),
      description: description ? description.trim() : "",
      course: course ? course.trim() : "General",
      duration: duration != null ? Number(duration) : 60,
      totalMarks: totalMarks != null ? Number(totalMarks) : 100,
      status: status || "Draft",
      createdBy: req.user._id,
      scheduledStart: scheduledStart || null,
      scheduledEnd: scheduledEnd || null,
      department: department || null,
      semester: semester || null,
      sections: Array.isArray(sections) ? sections : [],
      assignedStudents: Array.isArray(assignedStudents) ? assignedStudents : [],
      randomizeQuestions: Boolean(randomizeQuestions),
      randomizeOptions: Boolean(randomizeOptions),
      accessCodeEnabled: Boolean(accessCodeEnabled),
      accessCode: accessCode ? String(accessCode).trim() : "",
      maxAttempts: maxAttempts != null ? Math.max(1, Number(maxAttempts)) : 1,
      fullscreenPolicy: fullscreenPolicy || "warn",
      maxFullscreenExits: maxFullscreenExits != null ? Number(maxFullscreenExits) : 3,
    });

    const savedExam = await exam.save();

    await logAudit({
      req,
      action: "EXAM_CREATED",
      targetType: "Exam",
      targetId: savedExam._id,
      details: { title: savedExam.title, status: savedExam.status },
    });

    return res.status(201).json({
      message: "Exam created successfully",
      exam: savedExam,
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to create exam" });
  }
});

// GET /api/exams - List exams
router.get("/", async (req, res) => {
  try {
    const filter = req.user.role === "Student" ? { status: { $ne: "Draft" } } : {};
    const exams = await Exam.find(filter)
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("sections", "name")
      .populate("createdBy", "name email")
      .sort({ createdAt: -1 });

    if (req.user.role === "Student") {
      const eligible = exams
        .filter((e) => isStudentEligibleForExam(e, req.user))
        .map((e) => sanitizeExamForStudent(e, req.user._id));
      return res.status(200).json(eligible);
    }

    return res.status(200).json(exams);
  } catch (error) {
    return res.status(500).json({ message: "Failed to retrieve exams" });
  }
});

// GET /api/exams/:id - Get a single exam
router.get("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    const exam = await Exam.findById(id)
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("sections", "name")
      .populate("createdBy", "name email");

    if (!exam) {
      return res.status(404).json({ message: "Exam not found" });
    }

    if (req.user.role === "Student") {
      if (!isStudentEligibleForExam(exam, req.user)) {
        return res.status(403).json({ message: "You are not assigned to this examination." });
      }
      return res.status(200).json(sanitizeExamForStudent(exam, req.user._id));
    }

    return res.status(200).json(exam);
  } catch (error) {
    return res.status(500).json({ message: "Failed to retrieve exam" });
  }
});

// PATCH /api/exams/:id/status - Update exam status
router.patch("/:id/status", requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    const allowedStatuses = ["Draft", "Scheduled", "Published", "Live", "Completed", "Closed"];
    if (!status || !allowedStatuses.includes(status)) {
      return res.status(400).json({
        message: `Invalid status. Allowed values: ${allowedStatuses.join(", ")}`,
      });
    }

    const exam = await Exam.findByIdAndUpdate(id, { status }, { returnDocument: "after", runValidators: true });
    if (!exam) {
      return res.status(404).json({ message: "Exam not found" });
    }

    await logAudit({
      req,
      action: "EXAM_STATUS_UPDATED",
      targetType: "Exam",
      targetId: exam._id,
      details: { title: exam.title, status },
    });

    if (["Published", "Live"].includes(status)) {
      await notifyEligibleStudents(
        exam,
        `Exam ${status}: ${exam.title}`,
        `${exam.title} (${exam.course}) is now ${status}. Duration: ${exam.duration} mins.`,
        "exam_announced"
      );
    }

    return res.status(200).json({
      message: `Exam status successfully updated to ${status}`,
      exam,
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update exam status" });
  }
});

// PATCH /api/exams/:id - Update exam general details & scheduling
router.patch("/:id", requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    const allowedUpdates = [
      "title",
      "description",
      "course",
      "duration",
      "totalMarks",
      "status",
      "scheduledStart",
      "scheduledEnd",
      "department",
      "semester",
      "sections",
      "assignedStudents",
      "randomizeQuestions",
      "randomizeOptions",
      "accessCodeEnabled",
      "accessCode",
      "maxAttempts",
      "fullscreenPolicy",
      "maxFullscreenExits",
      "resultsPublished",
    ];
    const updates = {};
    for (const key of allowedUpdates) {
      if (req.body[key] !== undefined) {
        updates[key] = req.body[key];
      }
    }

    if (updates.status && !["Draft", "Scheduled", "Published", "Live", "Completed", "Closed"].includes(updates.status)) {
      return res.status(400).json({ message: "Invalid status value" });
    }

    const exam = await Exam.findByIdAndUpdate(id, updates, { returnDocument: "after", runValidators: true });
    if (!exam) {
      return res.status(404).json({ message: "Exam not found" });
    }

    await logAudit({
      req,
      action: "EXAM_UPDATED",
      targetType: "Exam",
      targetId: exam._id,
      details: { updatedFields: Object.keys(updates) },
    });

    return res.status(200).json({
      message: "Exam updated successfully",
      exam,
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to update exam" });
  }
});

// POST /api/exams/:id/authorize-retake - Authorize a student for an additional attempt
router.post("/:id/authorize-retake", requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;
    const { studentId } = req.body;
    if (!mongoose.Types.ObjectId.isValid(id) || !mongoose.Types.ObjectId.isValid(studentId)) {
      return res.status(400).json({ message: "Invalid exam or student ID" });
    }

    const exam = await Exam.findByIdAndUpdate(
      id,
      { $addToSet: { retakeAuthorizedStudents: studentId } },
      { returnDocument: "after" }
    );
    if (!exam) return res.status(404).json({ message: "Exam not found" });

    await logAudit({
      req,
      action: "RETAKE_AUTHORIZED",
      targetType: "Exam",
      targetId: exam._id,
      details: { studentId },
    });

    return res.status(200).json({ message: "Student authorized for exam retake", exam });
  } catch (error) {
    return res.status(500).json({ message: "Failed to authorize retake" });
  }
});

// DELETE /api/exams/:id - Delete an exam and its associated questions
router.delete("/:id", requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid exam ID format" });
    }

    const exam = await Exam.findByIdAndDelete(id);
    if (!exam) {
      return res.status(404).json({ message: "Exam not found" });
    }

    await Question.deleteMany({ exam: id });

    await logAudit({
      req,
      action: "EXAM_DELETED",
      targetType: "Exam",
      targetId: id,
      details: { title: exam.title },
    });

    return res.status(200).json({ message: "Exam and associated questions deleted successfully" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to delete exam" });
  }
});

module.exports = router;
