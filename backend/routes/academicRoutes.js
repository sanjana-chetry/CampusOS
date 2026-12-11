const express = require("express");
const mongoose = require("mongoose");
const router = express.Router();
const Department = require("../models/Department");
const Semester = require("../models/Semester");
const Section = require("../models/Section");
const { authenticate, requireRoles } = require("../middleware/auth");
const { logAudit } = require("../services/auditService");

// GET /api/academic/structure - Authenticated users can read departments, semesters, sections
router.get("/structure", authenticate, async (req, res) => {
  try {
    const [departments, semesters, sections] = await Promise.all([
      Department.find({ isActive: true }).sort({ name: 1 }),
      Semester.find({ isActive: true }).populate("department", "name code").sort({ number: 1 }),
      Section.find({ isActive: true })
        .populate("department", "name code")
        .populate("semester", "name number")
        .sort({ name: 1 }),
    ]);

    return res.status(200).json({ departments, semesters, sections });
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch academic structure" });
  }
});

// Admin-only mutations for Departments, Semesters, and Sections
router.post("/departments", authenticate, requireRoles("Admin"), async (req, res) => {
  try {
    const { name, code, description } = req.body;
    if (!name || !name.trim() || !code || !code.trim()) {
      return res.status(400).json({ message: "Department name and code are required." });
    }
    const dept = await Department.create({
      name: name.trim(),
      code: code.trim().toUpperCase(),
      description: description ? description.trim() : "",
    });
    await logAudit({ req, action: "DEPARTMENT_CREATED", targetType: "Department", targetId: dept._id, details: { name: dept.name, code: dept.code } });
    return res.status(201).json({ message: "Department created", department: dept });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to create department" });
  }
});

router.delete("/departments/:id", authenticate, requireRoles("Admin"), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid ID" });
    const dept = await Department.findByIdAndDelete(req.params.id);
    if (!dept) return res.status(404).json({ message: "Department not found" });
    await logAudit({ req, action: "DEPARTMENT_DELETED", targetType: "Department", targetId: dept._id, details: { name: dept.name } });
    return res.status(200).json({ message: "Department deleted" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to delete department" });
  }
});

router.post("/semesters", authenticate, requireRoles("Admin"), async (req, res) => {
  try {
    const { name, number, department } = req.body;
    if (!name || !name.trim() || !number) {
      return res.status(400).json({ message: "Semester name and number are required." });
    }
    const sem = await Semester.create({
      name: name.trim(),
      number: Number(number),
      department: department || null,
    });
    await logAudit({ req, action: "SEMESTER_CREATED", targetType: "Semester", targetId: sem._id, details: { name: sem.name, number: sem.number } });
    return res.status(201).json({ message: "Semester created", semester: sem });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to create semester" });
  }
});

router.delete("/semesters/:id", authenticate, requireRoles("Admin"), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid ID" });
    const sem = await Semester.findByIdAndDelete(req.params.id);
    if (!sem) return res.status(404).json({ message: "Semester not found" });
    await logAudit({ req, action: "SEMESTER_DELETED", targetType: "Semester", targetId: sem._id, details: { name: sem.name } });
    return res.status(200).json({ message: "Semester deleted" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to delete semester" });
  }
});

router.post("/sections", authenticate, requireRoles("Admin"), async (req, res) => {
  try {
    const { name, department, semester } = req.body;
    if (!name || !name.trim() || !department || !semester) {
      return res.status(400).json({ message: "Section name, department, and semester are required." });
    }
    const section = await Section.create({
      name: name.trim().toUpperCase(),
      department,
      semester,
    });
    const populated = await Section.findById(section._id)
      .populate("department", "name code")
      .populate("semester", "name number");
    await logAudit({ req, action: "SECTION_CREATED", targetType: "Section", targetId: section._id, details: { name: section.name } });
    return res.status(201).json({ message: "Section created", section: populated });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Failed to create section" });
  }
});

router.delete("/sections/:id", authenticate, requireRoles("Admin"), async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.id)) return res.status(400).json({ message: "Invalid ID" });
    const sec = await Section.findByIdAndDelete(req.params.id);
    if (!sec) return res.status(404).json({ message: "Section not found" });
    await logAudit({ req, action: "SECTION_DELETED", targetType: "Section", targetId: sec._id, details: { name: sec.name } });
    return res.status(200).json({ message: "Section deleted" });
  } catch (error) {
    return res.status(500).json({ message: "Failed to delete section" });
  }
});

module.exports = router;
