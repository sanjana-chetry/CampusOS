const express = require("express");
const crypto = require("crypto");
const router = express.Router();
const User = require("../models/User");
const SystemSettings = require("../models/SystemSettings");
const { authenticate, signToken } = require("../middleware/auth");
const { logAudit } = require("../services/auditService");

// GET /api/auth/setup-status - Check if initial admin setup is required
router.get("/setup-status", async (req, res) => {
  try {
    const adminCount = await User.countDocuments({ role: "Admin" });
    const settings = await SystemSettings.findOne({ key: "global" });
    return res.status(200).json({
      needsInitialAdmin: adminCount === 0,
      allowStudentSelfRegistration: settings ? settings.allowStudentSelfRegistration : false,
      collegeName: settings ? settings.collegeName : "CampusOS University",
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to check setup status" });
  }
});

// POST /api/auth/setup-admin - Bootstrap the very first Admin account (only when 0 admins exist)
router.post("/setup-admin", async (req, res) => {
  try {
    const adminCount = await User.countDocuments({ role: "Admin" });
    if (adminCount > 0) {
      return res.status(403).json({ message: "Initial administrator already exists." });
    }

    const { name, email, password } = req.body;
    if (!name || !name.trim() || !email || !email.trim() || !password || password.length < 6) {
      return res.status(400).json({ message: "Name, valid email, and password (min 6 chars) are required." });
    }

    const existingEmail = await User.findOne({ email: email.trim().toLowerCase() });
    if (existingEmail) {
      return res.status(409).json({ message: "Email is already registered." });
    }

    const passwordHash = await User.hashPassword(password);
    const admin = await User.create({
      name: name.trim(),
      email: email.trim().toLowerCase(),
      passwordHash,
      role: "Admin",
      isActive: true,
    });

    await logAudit({
      req,
      actor: admin,
      action: "ADMIN_BOOTSTRAPPED",
      targetType: "User",
      targetId: admin._id,
      details: { email: admin.email },
    });

    const token = signToken(admin);
    return res.status(201).json({
      message: "Initial administrator account created.",
      token,
      user: admin.toSafeJSON(),
    });
  } catch (error) {
    return res.status(500).json({ message: error.message || "Failed to create initial admin" });
  }
});

// POST /api/auth/login - Login with email or rollNumber + password
router.post("/login", async (req, res) => {
  try {
    const { identifier, email, password } = req.body;
    const rawId = (identifier || email || "").trim();

    if (!rawId || !password) {
      return res.status(400).json({ message: "Email/Roll Number and password are required." });
    }

    const query = rawId.includes("@")
      ? { email: rawId.toLowerCase() }
      : { $or: [{ email: rawId.toLowerCase() }, { rollNumber: rawId.toUpperCase() }] };

    const user = await User.findOne(query)
      .select("+passwordHash")
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("section", "name");

    if (!user) {
      await logAudit({
        req,
        action: "LOGIN_FAILED",
        targetType: "Auth",
        details: { identifier: rawId, reason: "User not found" },
      });
      return res.status(401).json({ message: "Invalid credentials." });
    }

    if (!user.isActive) {
      await logAudit({
        req,
        actor: user,
        action: "LOGIN_BLOCKED_INACTIVE",
        targetType: "User",
        targetId: user._id,
      });
      return res.status(403).json({ message: "Your account has been deactivated. Contact an administrator." });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      await logAudit({
        req,
        actor: user,
        action: "LOGIN_FAILED",
        targetType: "User",
        targetId: user._id,
        details: { reason: "Incorrect password" },
      });
      return res.status(401).json({ message: "Invalid credentials." });
    }

    user.lastLoginAt = new Date();
    await user.save();

    await logAudit({
      req,
      actor: user,
      action: "LOGIN_SUCCESS",
      targetType: "User",
      targetId: user._id,
    });

    const token = signToken(user);
    return res.status(200).json({
      message: "Login successful",
      token,
      user: user.toSafeJSON(),
    });
  } catch (error) {
    return res.status(500).json({ message: "Authentication failed" });
  }
});

// POST /api/auth/register - Student self-registration (when enabled in SystemSettings)
router.post("/register", async (req, res) => {
  try {
    const settings = await SystemSettings.findOne({ key: "global" });
    if (!settings || !settings.allowStudentSelfRegistration) {
      return res.status(403).json({
        message: "Self-registration is disabled. Please contact your institution administrator.",
      });
    }

    const { name, email, password, rollNumber, department, semester, section, phone } = req.body;

    if (!name || !name.trim() || !email || !email.trim() || !password || password.length < 6 || !rollNumber || !rollNumber.trim()) {
      return res.status(400).json({
        message: "Name, email, roll number, and password (min 6 chars) are required.",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedRoll = rollNumber.trim().toUpperCase();

    const duplicate = await User.findOne({
      $or: [{ email: normalizedEmail }, { rollNumber: normalizedRoll }],
    });
    if (duplicate) {
      return res.status(409).json({ message: "An account with this email or roll number already exists." });
    }

    const passwordHash = await User.hashPassword(password);
    const student = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      passwordHash,
      role: "Student", // Strictly enforced, never taken from req.body
      rollNumber: normalizedRoll,
      department: department || null,
      semester: semester || null,
      section: section || null,
      phone: phone ? phone.trim() : "",
      isActive: true,
    });

    await logAudit({
      req,
      actor: student,
      action: "STUDENT_SELF_REGISTERED",
      targetType: "User",
      targetId: student._id,
      details: { rollNumber: normalizedRoll },
    });

    const populated = await User.findById(student._id)
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("section", "name");

    const token = signToken(populated);
    return res.status(201).json({
      message: "Student account registered successfully",
      token,
      user: populated.toSafeJSON(),
    });
  } catch (error) {
    return res.status(400).json({ message: error.message || "Registration failed" });
  }
});

// GET /api/auth/me - Get authenticated user profile
router.get("/me", authenticate, async (req, res) => {
  return res.status(200).json({ user: req.user.toSafeJSON() });
});

// PATCH /api/auth/me/profile - Update own profile photo or phone
router.patch("/me/profile", authenticate, async (req, res) => {
  try {
    const { profilePhoto, phone } = req.body;
    const updates = {};
    if (profilePhoto !== undefined) {
      if (typeof profilePhoto !== "string" || profilePhoto.length > 1500000) {
        return res.status(400).json({ message: "Profile photo is too large (max ~1MB)." });
      }
      updates.profilePhoto = profilePhoto;
    }
    if (phone !== undefined) {
      updates.phone = String(phone).trim();
    }

    const updated = await User.findByIdAndUpdate(req.user._id, updates, { returnDocument: "after" })
      .populate("department", "name code")
      .populate("semester", "name number")
      .populate("section", "name");

    return res.status(200).json({
      message: "Profile updated successfully",
      user: updated.toSafeJSON(),
    });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update profile" });
  }
});

// PATCH /api/auth/me/password - Change own password
router.patch("/me/password", authenticate, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: "Current password and new password (min 6 chars) are required." });
    }

    const user = await User.findById(req.user._id).select("+passwordHash");
    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({ message: "Current password is incorrect." });
    }

    user.passwordHash = await User.hashPassword(newPassword);
    await user.save();

    await logAudit({
      req,
      action: "PASSWORD_CHANGED",
      targetType: "User",
      targetId: user._id,
    });

    return res.status(200).json({ message: "Password updated successfully." });
  } catch (error) {
    return res.status(500).json({ message: "Failed to update password" });
  }
});

// POST /api/auth/forgot-password - Request password reset token
router.post("/forgot-password", async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || !email.trim()) {
      return res.status(400).json({ message: "Email is required." });
    }

    const user = await User.findOne({ email: email.trim().toLowerCase() });
    if (!user) {
      // Do not reveal whether the email exists
      return res.status(200).json({
        message: "If an account with that email exists, a password reset token has been generated.",
      });
    }

    const rawToken = crypto.randomBytes(16).toString("hex");
    const hashedToken = crypto.createHash("sha256").update(rawToken).digest("hex");

    user.resetPasswordToken = hashedToken;
    user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
    await user.save();

    await logAudit({
      req,
      actor: user,
      action: "PASSWORD_RESET_REQUESTED",
      targetType: "User",
      targetId: user._id,
    });

    const response = {
      message: "If an account with that email exists, a password reset token has been generated.",
    };

    // In non-production mode without SMTP, expose token for local testing/recovery
    if (process.env.NODE_ENV !== "production" && !process.env.SMTP_HOST) {
      response.devResetToken = rawToken;
    }

    return res.status(200).json(response);
  } catch (error) {
    return res.status(500).json({ message: "Failed to process password reset request" });
  }
});

// POST /api/auth/reset-password - Complete password reset using token
router.post("/reset-password", async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if (!token || !newPassword || newPassword.length < 6) {
      return res.status(400).json({ message: "Valid reset token and new password (min 6 chars) are required." });
    }

    const hashedToken = crypto.createHash("sha256").update(token.trim()).digest("hex");
    const user = await User.findOne({
      resetPasswordToken: hashedToken,
      resetPasswordExpires: { $gt: new Date() },
    }).select("+passwordHash +resetPasswordToken +resetPasswordExpires");

    if (!user) {
      return res.status(400).json({ message: "Reset token is invalid or has expired." });
    }

    user.passwordHash = await User.hashPassword(newPassword);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();

    await logAudit({
      req,
      actor: user,
      action: "PASSWORD_RESET_COMPLETED",
      targetType: "User",
      targetId: user._id,
    });

    return res.status(200).json({ message: "Password has been reset successfully. You can now log in." });
  } catch (error) {
    return res.status(500).json({ message: "Failed to reset password" });
  }
});

module.exports = router;
