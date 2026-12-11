const express = require("express");
const mongoose = require("mongoose");
const multer = require("multer");
const XLSX = require("xlsx");
const router = express.Router();
const User = require("../models/User");
const Department = require("../models/Department");
const Semester = require("../models/Semester");
const Section = require("../models/Section");
const { authenticate, requireRoles } = require("../middleware/auth");
const { logAudit } = require("../services/auditService");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
});

// GET /api/students - List students (Admin & Teacher)
router.get("/", authenticate, requireRoles("Admin", "Teacher"), async (req, res) => {
  try {
    const { department, semester, section, search } = req.query;
    const filter = { role: "Student" };
    if (department && mongoose.Types.ObjectId.isValid(department)) filter.department = department;
    if (semester && mongoose.Types.ObjectId.isValid(semester)) filter.semester = semester;
    if (section && mongoose.Types.ObjectId.isValid(section)) filter.section = section;
    if (search && search.trim()) {
      const regex = new RegExp(search.trim(), "i");
      filter.$or = [{ name: regex }, { email: regex }, { rollNumber: regex }];
    }

    const students = await User.find(filter)
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("section", "name")
      .sort({ rollNumber: 1, name: 1 });

    return res.status(200).json(students.map((s) => s.toSafeJSON()));
  } catch (error) {
    return res.status(500).json({ message: "Failed to fetch students" });
  }
});

// POST /api/students/bulk-import - Bulk import students from Excel (.xlsx/.xls) or CSV
router.post("/bulk-import", authenticate, requireRoles("Admin"), upload.single("file"), async (req, res) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ message: "Please upload an Excel or CSV file." });
    }

    const workbook = XLSX.read(req.file.buffer, { type: "buffer" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return res.status(400).json({ message: "The uploaded file contains no sheets." });
    }

    const rows = XLSX.utils.sheet_to_json(workbook.Sheets[firstSheetName], { defval: "" });
    if (!Array.isArray(rows) || rows.length === 0) {
      return res.status(400).json({ message: "No student records found in the uploaded file." });
    }

    const [departments, semesters, sections, existingUsers] = await Promise.all([
      Department.find({ isActive: true }).lean(),
      Semester.find({ isActive: true }).lean(),
      Section.find({ isActive: true }).lean(),
      User.find({}, "email rollNumber").lean(),
    ]);

    const existingEmails = new Set(existingUsers.map((u) => (u.email || "").toLowerCase()));
    const existingRolls = new Set(existingUsers.map((u) => (u.rollNumber || "").toUpperCase()).filter(Boolean));
    const seenEmailsInFile = new Set();
    const seenRollsInFile = new Set();

    const deptByCodeOrName = new Map();
    departments.forEach((d) => {
      deptByCodeOrName.set(d.code.toUpperCase(), d._id);
      deptByCodeOrName.set(d.name.toLowerCase(), d._id);
    });

    const errors = [];
    const toInsert = [];
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    for (let idx = 0; idx < rows.length; idx++) {
      const rowNum = idx + 2; // 1-indexed + header row
      const raw = rows[idx];

      // Support flexible column header casing
      const getField = (...keys) => {
        for (const k of keys) {
          for (const objKey of Object.keys(raw)) {
            if (objKey.trim().toLowerCase() === k.toLowerCase()) {
              return String(raw[objKey] ?? "").trim();
            }
          }
        }
        return "";
      };

      const name = getField("name", "student_name", "studentName", "full name");
      const email = getField("email", "student_email", "studentEmail").toLowerCase();
      const rollNumber = getField("rollNumber", "roll_number", "rollno", "roll no", "roll").toUpperCase();
      const password = getField("password") || `${rollNumber || "Campus"}@123`;
      const school = getField("school", "faculty_school");
      const deptVal = getField("department", "dept", "departmentCode");
      const semVal = getField("semester", "sem", "semesterNumber");
      const secVal = getField("section", "sec").toUpperCase();
      const phone = getField("phone", "mobile");

      if (!name || !email || !rollNumber) {
        errors.push({ row: rowNum, rollNumber, email, reason: "Missing required field (name, email, or rollNumber)" });
        continue;
      }

      if (!emailRegex.test(email)) {
        errors.push({ row: rowNum, rollNumber, email, reason: "Invalid email format" });
        continue;
      }

      if (existingEmails.has(email) || seenEmailsInFile.has(email)) {
        errors.push({ row: rowNum, rollNumber, email, reason: "Duplicate email address" });
        continue;
      }

      if (existingRolls.has(rollNumber) || seenRollsInFile.has(rollNumber)) {
        errors.push({ row: rowNum, rollNumber, email, reason: "Duplicate roll number" });
        continue;
      }

      let departmentId = null;
      if (deptVal) {
        departmentId = deptByCodeOrName.get(deptVal.toUpperCase()) || deptByCodeOrName.get(deptVal.toLowerCase()) || null;
      }

      let semesterId = null;
      if (semVal) {
        const semNum = parseInt(semVal.replace(/\D/g, ""), 10);
        const foundSem = semesters.find(
          (s) =>
            (s.number === semNum || s.name.toLowerCase() === semVal.toLowerCase()) &&
            (!departmentId || !s.department || s.department.toString() === departmentId.toString())
        );
        if (foundSem) semesterId = foundSem._id;
      }

      let sectionId = null;
      if (secVal && departmentId && semesterId) {
        const foundSec = sections.find(
          (sec) =>
            sec.name.toUpperCase() === secVal &&
            sec.department.toString() === departmentId.toString() &&
            sec.semester.toString() === semesterId.toString()
        );
        if (foundSec) sectionId = foundSec._id;
      }

      seenEmailsInFile.add(email);
      seenRollsInFile.add(rollNumber);

      const passwordHash = await User.hashPassword(password);
      toInsert.push({
        name,
        email,
        rollNumber,
        passwordHash,
        role: "Student",
        school,
        department: departmentId,
        semester: semesterId,
        section: sectionId,
        phone,
        isActive: true,
      });
    }

    let inserted = [];
    if (toInsert.length > 0) {
      inserted = await User.insertMany(toInsert, { ordered: false });
    }

    await logAudit({
      req,
      action: "STUDENTS_BULK_IMPORTED",
      targetType: "User",
      details: { importedCount: inserted.length, skippedCount: errors.length },
    });

    return res.status(200).json({
      message: `Imported ${inserted.length} student(s). ${errors.length} row(s) skipped due to validation errors.`,
      importedCount: inserted.length,
      skippedCount: errors.length,
      errors,
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Bulk import failed" });
  }
});

module.exports = router;
