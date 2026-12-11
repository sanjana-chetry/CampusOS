const Notification = require("../models/Notification");
const User = require("../models/User");

async function createNotification({ recipient, title, message, type = "system", relatedExam = null }) {
  try {
    if (!recipient) return null;
    return await Notification.create({ recipient, title, message, type, relatedExam });
  } catch (err) {
    console.warn("Failed to create notification:", err.message);
    return null;
  }
}

async function notifyEligibleStudents(exam, title, message, type = "exam_announced") {
  try {
    const query = { role: "Student", isActive: true };
    if (Array.isArray(exam.assignedStudents) && exam.assignedStudents.length > 0) {
      query._id = { $in: exam.assignedStudents };
    } else {
      if (exam.department) query.department = exam.department;
      if (exam.semester) query.semester = exam.semester;
      if (Array.isArray(exam.sections) && exam.sections.length > 0) {
        query.section = { $in: exam.sections };
      }
    }

    const students = await User.find(query, "_id email name").lean();
    if (students.length === 0) return 0;

    const docs = students.map((s) => ({
      recipient: s._id,
      title,
      message,
      type,
      relatedExam: exam._id,
      isRead: false,
    }));
    await Notification.insertMany(docs);
    return docs.length;
  } catch (err) {
    console.warn("Failed to notify students:", err.message);
    return 0;
  }
}

async function notifyFacultyOfIncident(exam, incident) {
  try {
    const recipients = new Set();
    if (exam.createdBy) recipients.add(exam.createdBy.toString());
    if (recipients.size === 0) {
      const teachers = await User.find({ role: { $in: ["Teacher", "Admin"] }, isActive: true }, "_id").limit(5).lean();
      teachers.forEach((t) => recipients.add(t._id.toString()));
    }

    const docs = Array.from(recipients).map((recipientId) => ({
      recipient: recipientId,
      title: `Proctoring Alert: ${incident.incidentType.replace(/_/g, " ").toUpperCase()}`,
      message: `${incident.studentName} (${incident.studentRollNo}) in "${exam.title}": ${incident.description}`,
      type: "proctoring_alert",
      relatedExam: exam._id,
      isRead: false,
    }));
    if (docs.length > 0) {
      await Notification.insertMany(docs);
    }
  } catch (err) {
    console.warn("Failed to notify faculty:", err.message);
  }
}

module.exports = {
  createNotification,
  notifyEligibleStudents,
  notifyFacultyOfIncident,
};
