const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const User = require("../models/User");
const AuditLog = require("../models/AuditLog");
const SystemSettings = require("../models/SystemSettings");
const Exam = require("../models/Exam");
const Question = require("../models/Question");
const ExamAttempt = require("../models/ExamAttempt");
const Department = require("../models/Department");
const Semester = require("../models/Semester");
const Section = require("../models/Section");
const { authenticate, requireRoles } = require("../middleware/auth");
const { logAudit } = require("../services/auditService");

// All routes in adminRoutes require Admin role
router.use(authenticate, requireRoles("Admin"));

// GET /api/admin/users - List users with optional filters
router.get("/users", async (req, res) => {
  try {
    const { role, department, semester, section, isActive, search } = req.query;
    const filter = {};
    if (role && ["Admin", "Teacher", "Student"].includes(role)) filter.role = role;
    if (department && mongoose.Types.ObjectId.isValid(department)) filter.department = department;
    if (semester && mongoose.Types.ObjectId.isValid(semester)) filter.semester = semester;
    if (section && mongoose.Types.ObjectId.isValid(section)) filter.section = section;
    if (isActive !== undefined && isActive !== "") filter.isActive = isActive === "true";
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), "i");
      filter.$or = [{ name: regex }, { email: regex }, { rollNumber: regex }, { employeeId: regex }];
    }

    const users = await User.find(filter)
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("section", "name")
      .sort({ createdAt: -1 });

    return res.status(200).json(users.map((u) => u.toSafeJSON()));
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch users" });
  }
});

// POST /api/admin/users - Create user (Admin, Teacher, or Student)
router.post("/users", async (req, res) => {
  try {
    const { name, email, password, role, rollNumber, employeeId, school, department, semester, section, phone } = req.body;

    if (!name || !name.trim() || !email || !email.trim() || !password || password.length < 6) {
      return res.status(400).json({ message: "Name, email, and password (min 6 chars) are required." });
    }

    if (!["Admin", "Teacher", "Student"].includes(role)) {
      return res.status(400).json({ message: "Role must be Admin, Teacher, or Student." });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const existingEmail = await User.findOne({ email: normalizedEmail });
    if (existingEmail) {
      return res.status(409).json({ message: "A user with this email already exists." });
    }

    let normalizedRoll = undefined;
    if (role === "Student") {
      if (!rollNumber || !rollNumber.trim()) {
        return res.status(400).json({ message: "Roll number is required for Student accounts." });
      }
      normalizedRoll = rollNumber.trim().toUpperCase();
      const existingRoll = await User.findOne({ rollNumber: normalizedRoll });
      if (existingRoll) {
        return res.status(409).json({ message: "A student with this roll number already exists." });
      }
    }

    const passwordHash = await User.hashPassword(password);
    const created = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role,
      rollNumber: normalizedRoll,
      employeeId: employeeId ? employeeId.trim() : "",
      school: school ? school.trim() : "",
      department: department || null,
      semester: semester || null,
      section: section || null,
      phone: phone ? phone.trim() : "",
      isActive: true,
    });

    await logAudit({
      req,
      action: "USER_CREATED",
      targetType: "User",
      targetId: created._id,
      details: { role: created.role, email: created.email, rollNumber: created.rollNumber },
    });

    const populated = await User.findById(created._id)
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("section", "name");

    return res.status(201).json({
      message: `${role} account created successfully`,
      user: populated.toSafeJSON(),
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to create user" });
  }
});

// PATCH /api/admin/users/:id - Update user role, status, or profile
router.patch("/users/:id", async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid user ID" });
    }

    const target = await User.findById(id);
    if (!target) {
      return res.status(404).json({ message: "User not found" });
    }

    const { name, role, isActive, rollNumber, employeeId, school, department, semester, section, phone } = req.body;

    if (id === req.user._id.toString() && isActive === false) {
      return res.status(400).json({ message: "You cannot deactivate your own Admin account." });
    }
    if (id === req.user._id.toString() && role && role !== "Admin") {
      return res.status(400).json({ message: "You cannot demote your own Admin account." });
    }

    const previousRole = target.role;
    const previousActive = target.isActive;

    if (name !== undefined && name.trim()) target.name = name.trim();
    if (role !== undefined) {
      if (!["Admin", "Teacher", "Student"].includes(role)) {
        return res.status(400).json({ message: "Invalid role" });
      }
      target.role = role;
    }
    if (isActive !== undefined) target.isActive = Boolean(isActive);
    if (rollNumber !== undefined) target.rollNumber = rollNumber ? rollNumber.trim().toUpperCase() : undefined;
    if (employeeId !== undefined) target.employeeId = employeeId ? employeeId.trim() : "";
    if (school !== undefined) target.school = school ? school.trim() : "";
    if (department !== undefined) target.department = department || null;
    if (semester !== undefined) target.semester = semester || null;
    if (section !== undefined) target.section = section || null;
    if (phone !== undefined) target.phone = phone ? phone.trim() : "";

    await target.save();

    await logAudit({
      req,
      action: previousRole !== target.role ? "USER_ROLE_CHANGED" : previousActive !== target.isActive ? "USER_STATUS_CHANGED" : "USER_UPDATED",
      targetType: "User",
      targetId: target._id,
      details: {
        previousRole,
        newRole: target.role,
        previousActive,
        newActive: target.isActive,
      },
    });

    const populated = await User.findById(target._id)
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("section", "name");

    return res.status(200).json({
      message: "User updated successfully",
      user: populated.toSafeJSON(),
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to update user" });
  }
});

// POST /api/admin/users/:id/reset-password - Admin resets a user's password
router.post("/users/:id/reset-password", async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid user ID" });
    }
    if (!newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: "New password must be at least 6 characters." });
    }

    const user = await User.findById(id).select("+passwordHash");
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    user.passwordHash = await User.hashPassword(newPassword);
    await user.save();

    await logAudit({
      req,
      action: "ADMIN_RESET_USER_PASSWORD",
      targetType: "User",
      targetId: user._id,
      details: { email: user.email },
    });

    return res.status(200).json({ message: `Password reset for ${user.email}` });
  } catch (error) {
    return res.status(500).json({ message: "Failed to reset user password" });
  }
});

// GET /api/admin/settings - Fetch system settings
router.get("/settings", async (req, res) => {
  try {
    let settings = await SystemSettings.findOne({ key: "global" });
    if (!settings) {
      settings = await SystemSettings.create({ key: "global" });
    }
    return res.status(200).json(settings);
  } catch (error) {
    return res.status(500).json({ message: "Failed to load system settings" });
  }
});

// PATCH /api/admin/settings - Update system settings
router.patch("/settings", async (req, res) => {
  try {
    let settings = await SystemSettings.findOne({ key: "global" });
    if (!settings) {
      settings = new SystemSettings({ key: "global" });
    }

    const allowed = [
      "collegeName",
      "allowStudentSelfRegistration",
      "defaultFullscreenPolicy",
      "defaultMaxFullscreenExits",
      "passPercentage",
      "emailNotificationsEnabled",
      "proctoringEnabledByDefault",
    ];

    for (const key of allowed) {
      if (req.body[key] !== undefined) {
        settings[key] = req.body[key];
      }
    }
    settings.updatedBy = req.user._id;
    await settings.save();

    await logAudit({
      req,
      action: "SYSTEM_SETTINGS_UPDATED",
      targetType: "SystemSettings",
      targetId: settings._id,
      details: req.body,
    });

    return res.status(200).json({
      message: "System settings updated successfully",
      settings,
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to update system settings" });
  }
});

// GET /api/admin/audit-logs - View audit logs
router.get("/audit-logs", async (req, res) => {
  try {
    const { action, actorRole, limit = 100 } = req.query;
    const filter = {};
    if (action && action.trim()) filter.action = new RegExp(action.trim(), "i");
    if (actorRole && actorRole.trim()) filter.actorRole = actorRole.trim();

    const logs = await AuditLog.find(filter)
      .sort({ createdAt: -1 })
      .limit(Math.min(Number(limit) || 100, 500));

    return res.status(200).json(logs);
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch audit logs" });
  }
});

// GET /api/admin/backup - Export JSON backup snapshot for disaster recovery
router.get("/backup", async (req, res) => {
  try {
    const [departments, semesters, sections, users, exams, questions, attempts, settings] = await Promise.all([
      Department.find().lean(),
      Semester.find().lean(),
      Section.find().lean(),
      User.find().select("-passwordHash -resetPasswordToken -resetPasswordExpires").lean(),
      Exam.find().lean(),
      Question.find().lean(),
      ExamAttempt.find().lean(),
      SystemSettings.find().lean(),
    ]);

    await logAudit({
      req,
      action: "DATABASE_BACKUP_EXPORTED",
      targetType: "System",
      details: {
        counts: {
          users: users.length,
          exams: exams.length,
          questions: questions.length,
          attempts: attempts.length,
        },
      },
    });

    return res.status(200).json({
      exportedAt: new Date().toISOString(),
      version: "2.0",
      data: { departments, semesters, sections, users, exams, questions, attempts, settings },
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to generate backup" });
  }
});

module.exports = router;
