const AuditLog = require("../models/AuditLog");

async function logAudit({ req = null, actor = null, action, targetType = "", targetId = "", details = {} }) {
  try {
    const user = actor || req?.user || null;
    const ipAddress =
      req?.headers?.["x-forwarded-for"]?.split(",")[0]?.trim() ||
      req?.socket?.remoteAddress ||
      "";

    await AuditLog.create({
      actor: user?._id || null,
      actorName: user?.name || details?.actorName || "System",
      actorRole: user?.role || details?.actorRole || "System",
      action,
      targetType,
      targetId: targetId ? String(targetId) : "",
      details,
      ipAddress,
    });
  } catch (err) {
    console.warn("Audit log write failed:", err.message);
  }
}

module.exports = { logAudit };
