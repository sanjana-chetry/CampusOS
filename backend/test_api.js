const mongoose = require("mongoose");
const http = require("http");
const app = require("./server");
const Exam = require("./models/Exam");
const Question = require("./models/Question");
const ExamAttempt = require("./models/ExamAttempt");
const User = require("./models/User");
const Department = require("./models/Department");
const Semester = require("./models/Semester");
const Section = require("./models/Section");
const AuditLog = require("./models/AuditLog");
const SystemSettings = require("./models/SystemSettings");
const ProctoringIncident = require("./models/ProctoringIncident");
const Notification = require("./models/Notification");

const TEST_MONGO_URI = "mongodb://127.0.0.1:27017/campusos_exam_demo_test";

async function runTests() {
  console.log("=== Starting CampusOS Exam Engine API & RBAC Tests ===");

  await mongoose.connect(TEST_MONGO_URI);
  console.log("Connected to test database");

  // Clear test DB
  await Exam.deleteMany({});
  await Question.deleteMany({});
  await ExamAttempt.deleteMany({});
  await User.deleteMany({});
  await Department.deleteMany({});
  await Semester.deleteMany({});
  await Section.deleteMany({});
  await AuditLog.deleteMany({});
  await SystemSettings.deleteMany({});

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(5099, resolve));
  const baseUrl = "http://127.0.0.1:5099/api";

  let activeToken = "";
  const request = async (method, path, body = null, tokenOverride = undefined) => {
    const headers = { "Content-Type": "application/json" };
    const token = tokenOverride !== undefined ? tokenOverride : activeToken;
    if (token) {
      headers["Authorization"] = `Bearer ${token}`;
    }
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : null,
    });
    const data = await res.json().catch(() => ({}));
    return { status: res.status, data };
  };

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`✓ PASS: ${message}`);
      passed++;
    } else {
      console.error(`✗ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    // 0. Auth & RBAC Bootstrap Tests
    const unauthExamsRes = await request("GET", "/exams", null, "");
    assert(unauthExamsRes.status === 401, "Unauthenticated GET /api/exams returns 401");

    const setupRes = await request("POST", "/auth/setup-admin", {
      name: "Root Admin",
      email: "admin@campus.edu",
      password: "Password123!",
    }, "");
    assert(setupRes.status === 201 && setupRes.data.token, "POST /api/auth/setup-admin creates initial Admin");
    const adminToken = setupRes.data.token;

    // Second setup-admin must fail with 403
    const secondSetupRes = await request("POST", "/auth/setup-admin", {
      name: "Rogue Admin",
      email: "rogue@campus.edu",
      password: "Password123!",
    }, "");
    assert(secondSetupRes.status === 403, "Second POST /api/auth/setup-admin is blocked with 403");

    // Admin creates Department, Semester, Section
    const deptRes = await request("POST", "/academic/departments", { name: "Computer Science", code: "CSE" }, adminToken);
    assert(deptRes.status === 201, "Admin creates department");
    const semRes = await request("POST", "/academic/semesters", { name: "Semester 1", number: 1, department: deptRes.data.department._id }, adminToken);
    assert(semRes.status === 201, "Admin creates semester");
    const secRes = await request("POST", "/academic/sections", { name: "A", department: deptRes.data.department._id, semester: semRes.data.semester._id }, adminToken);
    assert(secRes.status === 201, "Admin creates section");

    // Admin creates Teacher & Student
    const teacherCreateRes = await request("POST", "/admin/users", {
      name: "Prof. Alan Turing",
      email: "teacher@campus.edu",
      password: "Password123!",
      role: "Teacher",
      employeeId: "FAC-101",
      department: deptRes.data.department._id,
    }, adminToken);
    assert(teacherCreateRes.status === 201, "Admin creates Teacher account");

    const studentCreateRes = await request("POST", "/admin/users", {
      name: "Alex Johnson",
      email: "alex@campus.edu",
      password: "Password123!",
      role: "Student",
      rollNumber: "CS2026-042",
      department: deptRes.data.department._id,
      semester: semRes.data.semester._id,
      section: secRes.data.section._id,
    }, adminToken);
    assert(studentCreateRes.status === 201, "Admin creates Student account");

    const student2CreateRes = await request("POST", "/admin/users", {
      name: "Bob Smith",
      email: "bob@campus.edu",
      password: "Password123!",
      role: "Student",
      rollNumber: "CS2026-099",
    }, adminToken);
    assert(student2CreateRes.status === 201, "Admin creates second Student account");

    // Login as Teacher and Student
    const teacherLoginRes = await request("POST", "/auth/login", { identifier: "teacher@campus.edu", password: "Password123!" }, "");
    assert(teacherLoginRes.status === 200 && teacherLoginRes.data.token, "Teacher logs in");
    const teacherToken = teacherLoginRes.data.token;

    const studentLoginRes = await request("POST", "/auth/login", { identifier: "CS2026-042", password: "Password123!" }, "");
    assert(studentLoginRes.status === 200 && studentLoginRes.data.token, "Student logs in with rollNumber");
    const studentToken = studentLoginRes.data.token;

    const student2LoginRes = await request("POST", "/auth/login", { identifier: "bob@campus.edu", password: "Password123!" }, "");
    const student2Token = student2LoginRes.data.token;

    // RBAC checks
    const teacherAdminCheck = await request("GET", "/admin/users", null, teacherToken);
    assert(teacherAdminCheck.status === 403, "RBAC: Teacher cannot access /api/admin/users (403)");
    const studentExamCreateCheck = await request("POST", "/exams", { title: "Hack Exam" }, studentToken);
    assert(studentExamCreateCheck.status === 403, "RBAC: Student cannot create exams (403)");
    const studentQuestionsCheck = await request("GET", "/questions", null, studentToken);
    assert(studentQuestionsCheck.status === 403, "RBAC: Student cannot access /api/questions (403)");
    const studentAttemptsCheck = await request("GET", "/attempts", null, studentToken);
    assert(studentAttemptsCheck.status === 403, "RBAC: Student cannot list all /api/attempts (403)");

    // Use teacherToken as default for faculty operations below
    activeToken = teacherToken;

    // 1. Create an Exam
    const examRes = await request("POST", "/exams", {
      title: "Midterm Physics 2026",
      course: "PHY101",
      duration: 90,
      totalMarks: 50,
      description: "Midterm Physics Examination",
    });
    assert(examRes.status === 201, "POST /api/exams returns 201");
    assert(examRes.data.exam && examRes.data.exam._id, "Exam created with valid _id");
    const testExamId = examRes.data.exam._id;

    // 2. Retrieve All Exams
    const allExamsRes = await request("GET", "/exams");
    assert(allExamsRes.status === 200, "GET /api/exams returns 200");
    assert(Array.isArray(allExamsRes.data) && allExamsRes.data.length === 1, "Exams list contains 1 exam");

    // 3. Create MCQ Question
    const mcqRes = await request("POST", `/exams/${testExamId}/questions`, {
      questionText: "What is the speed of light in vacuum?",
      questionType: "MCQ",
      options: ["3 x 10^8 m/s", "1.5 x 10^8 m/s", "3 x 10^6 m/s", "300 m/s"],
      correctAnswer: "3 x 10^8 m/s",
      marks: 2,
    });
    assert(mcqRes.status === 201, "POST MCQ returns 201");
    assert(mcqRes.data.question.questionType === "MCQ", "MCQ question type is correct");
    assert(mcqRes.data.question.options.length === 4, "MCQ options preserved");
    assert(mcqRes.data.question.correctAnswer === "3 x 10^8 m/s", "MCQ correctAnswer saved");
    const mcqId = mcqRes.data.question._id;

    // 4. Create Descriptive Question
    const descRes = await request("POST", `/exams/${testExamId}/questions`, {
      questionText: "State and explain Newton's First Law of Motion.",
      questionType: "Descriptive",
      marks: 5,
    });
    assert(descRes.status === 201, "POST Descriptive returns 201");
    assert(descRes.data.question.questionType === "Descriptive", "Descriptive question type is correct");
    assert(descRes.data.question.options.length === 0, "Descriptive options array is empty");
    assert(descRes.data.question.correctAnswer === "", "Descriptive correctAnswer is empty");
    const descId = descRes.data.question._id;

    // 5. Validation: Invalid Exam ID
    const invalidExamRes = await request("POST", "/exams/123invalid/questions", {
      questionText: "Invalid exam test",
      questionType: "Descriptive",
      marks: 5,
    });
    assert(invalidExamRes.status === 400, "POST with invalid exam ID format returns 400");

    // 6. Validation: Non-existent Exam ID
    const fakeId = new mongoose.Types.ObjectId();
    const nonExistentExamRes = await request("POST", `/exams/${fakeId}/questions`, {
      questionText: "Nonexistent exam test",
      questionType: "Descriptive",
      marks: 5,
    });
    assert(nonExistentExamRes.status === 404, "POST with non-existent exam ID returns 404");

    // 7. Validation: Missing Question Text
    const missingTextRes = await request("POST", `/exams/${testExamId}/questions`, {
      questionText: "",
      questionType: "Descriptive",
      marks: 5,
    });
    assert(missingTextRes.status === 400, "POST with empty question text returns 400");

    // 8. Validation: Invalid Marks (<= 0)
    const invalidMarksRes = await request("POST", `/exams/${testExamId}/questions`, {
      questionText: "Valid question text",
      questionType: "Descriptive",
      marks: 0,
    });
    assert(invalidMarksRes.status === 400, "POST with marks <= 0 returns 400");

    // 9. Validation: Invalid Question Type
    const invalidTypeRes = await request("POST", `/exams/${testExamId}/questions`, {
      questionText: "Valid question text",
      questionType: "Essay",
      marks: 5,
    });
    assert(invalidTypeRes.status === 400, "POST with invalid questionType returns 400");

    // 10. Validation: MCQ with < 2 options
    const mcqFewOptionsRes = await request("POST", `/exams/${testExamId}/questions`, {
      questionText: "MCQ with 1 option",
      questionType: "MCQ",
      options: ["Only One"],
      correctAnswer: "Only One",
      marks: 2,
    });
    assert(mcqFewOptionsRes.status === 400, "MCQ with < 2 options returns 400");

    // 11. Validation: MCQ with missing correctAnswer
    const mcqNoAnswerRes = await request("POST", `/exams/${testExamId}/questions`, {
      questionText: "MCQ with missing answer",
      questionType: "MCQ",
      options: ["A", "B"],
      correctAnswer: "",
      marks: 2,
    });
    assert(mcqNoAnswerRes.status === 400, "MCQ without correctAnswer returns 400");

    // 12. Validation: MCQ correctAnswer does not match options
    const mcqMismatchRes = await request("POST", `/exams/${testExamId}/questions`, {
      questionText: "MCQ with answer mismatch",
      questionType: "MCQ",
      options: ["A", "B"],
      correctAnswer: "C",
      marks: 2,
    });
    assert(mcqMismatchRes.status === 400, "MCQ with answer not in options returns 400");

    // 13. GET Questions for Exam
    const listRes = await request("GET", `/exams/${testExamId}/questions`);
    assert(listRes.status === 200, "GET /api/exams/:examId/questions returns 200");
    assert(Array.isArray(listRes.data) && listRes.data.length === 2, "Returns 2 questions for exam");

    // 14. PATCH Question (update questionText and marks)
    const patchRes = await request("PATCH", `/questions/${mcqId}`, {
      questionText: "Updated: What is the exact speed of light in vacuum?",
      marks: 3,
    });
    assert(patchRes.status === 200, "PATCH /api/questions/:id returns 200");
    assert(patchRes.data.question.questionText.startsWith("Updated:"), "Question text updated");
    assert(patchRes.data.question.marks === 3, "Question marks updated");

    // 15. PATCH Question: Invalid Question ID
    const patchInvalidIdRes = await request("PATCH", "/questions/invalidId", { marks: 5 });
    assert(patchInvalidIdRes.status === 400, "PATCH with invalid question ID returns 400");

    // 16. PATCH Question: Non-existent Question ID
    const patchNonExistentRes = await request("PATCH", `/questions/${fakeId}`, { marks: 5 });
    assert(patchNonExistentRes.status === 404, "PATCH with non-existent question ID returns 404");

    // 17. DELETE Question
    const deleteRes = await request("DELETE", `/questions/${descId}`);
    assert(deleteRes.status === 200, "DELETE /api/questions/:id returns 200");

    // Verify deletion
    const listAfterDelete = await request("GET", `/exams/${testExamId}/questions`);
    assert(listAfterDelete.data.length === 1, "Question successfully removed from exam bank");

    // 18. DELETE Question: Non-existent ID returns 404
    const deleteNonExistentRes = await request("DELETE", `/questions/${fakeId}`);
    assert(deleteNonExistentRes.status === 404, "DELETE non-existent question returns 404");

    // 19. DELETE Question: Invalid ID returns 400
    const deleteInvalidIdRes = await request("DELETE", "/questions/123badid");
    assert(deleteInvalidIdRes.status === 400, "DELETE invalid question ID returns 400");

    // 20. GET /api/ai/status
    const aiStatusRes = await request("GET", "/ai/status");
    assert(aiStatusRes.status === 200, "GET /api/ai/status returns 200");
    assert(aiStatusRes.data.defaultProvider !== undefined, "AI status includes defaultProvider");

    // 21. POST /api/ai/upload-exam-pdf without file returns 400
    const noFileRes = await request("POST", "/ai/upload-exam-pdf", {});
    assert(noFileRes.status === 400, "POST /api/ai/upload-exam-pdf without file returns 400");

    // 22. POST /api/ai/upload-exam-pdf with sample_exam.pdf
    const fs = require("fs");
    const path = require("path");
    const samplePdfBuf = fs.readFileSync(path.join(__dirname, "sample_exam.pdf"));
    const formData = new FormData();
    const pdfBlob = new Blob([samplePdfBuf], { type: "application/pdf" });
    formData.append("file", pdfBlob, "sample_exam.pdf");
    formData.append("course", "Computer Science");

    const uploadRes = await fetch(`${baseUrl}/ai/upload-exam-pdf`, {
      method: "POST",
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: formData,
    });
    const uploadData = await uploadRes.json();

    assert(uploadRes.status === 201, "POST /api/ai/upload-exam-pdf returns 201");
    assert(uploadData.success === true, "AI response success is true");
    assert(uploadData.exam && uploadData.exam._id, "AI automatically created an Exam in MongoDB");
    assert(Array.isArray(uploadData.questions) && uploadData.questions.length >= 2, "AI extracted and created questions");

    // 23. Verify AI-created exam and questions can be queried via standard APIs
    const aiExamId = uploadData.exam._id;
    const aiExamQuestionsRes = await request("GET", `/exams/${aiExamId}/questions`);
    assert(aiExamQuestionsRes.status === 200, "GET questions for AI-created exam returns 200");
    assert(aiExamQuestionsRes.data.length === uploadData.questions.length, "Questions persisted and match count");

    // 23b. Draft exam is blocked for students until published/live
    const draftBlockedRes = await request("GET", `/student/exams/${aiExamId}/questions`, null, studentToken);
    assert(draftBlockedRes.status === 403, "Security: Draft exam is blocked for students (403)");

    // Teacher sets AI exam to Live
    const publishAiRes = await request("PATCH", `/exams/${aiExamId}/status`, { status: "Live" }, teacherToken);
    assert(publishAiRes.status === 200, "Teacher sets AI exam status to Live");

    // 23c. Student can list Live exams via GET /api/exams
    const studentExamsListRes = await request("GET", "/exams", null, studentToken);
    assert(
      studentExamsListRes.status === 200 &&
        Array.isArray(studentExamsListRes.data) &&
        studentExamsListRes.data.some((e) => e._id === aiExamId),
      "GET /api/exams returns 200 and includes Live exam for Student"
    );

    // 24. Student Exam Taking: GET /api/student/exams/:examId/questions (masks correctAnswer)
    const studentQRes = await request("GET", `/student/exams/${aiExamId}/questions`, null, studentToken);
    assert(studentQRes.status === 200, "GET /api/student/exams/:id/questions returns 200");
    assert(studentQRes.data.questions.length > 0, "Returns questions for student");
    assert(studentQRes.data.questions[0].correctAnswer === undefined, "Security: correctAnswer is masked for students");

    // 24b. Student starts timed attempt via /start
    const startRes = await request("POST", `/student/exams/${aiExamId}/start`, {}, studentToken);
    assert(startRes.status === 200 && startRes.data.attemptId, "POST /api/student/exams/:examId/start initializes timed attempt");

    // 25. Student Exam Submission: POST /api/exams/:examId/attempts (identity derived from token)
    const mcqQ = uploadData.questions.find((q) => q.questionType === "MCQ");
    const descQ = uploadData.questions.find((q) => q.questionType === "Descriptive");

    const submitRes = await request("POST", `/exams/${aiExamId}/attempts`, {
      attemptId: startRes.data.attemptId,
      studentName: "Spoofed Name",
      studentRollNo: "SPOOF-000",
      answers: [
        { questionId: mcqQ ? mcqQ._id : "", answer: mcqQ ? mcqQ.correctAnswer : "" },
        { questionId: descQ ? descQ._id : "", answer: "Object-oriented programming consists of encapsulation, inheritance, polymorphism, and abstraction." },
      ],
    }, studentToken);

    assert(submitRes.status === 201, "POST /api/exams/:examId/attempts returns 201");
    assert(submitRes.data.attempt.studentName === "Alex Johnson", "Student name derived from authenticated session (not spoofed body)");
    assert(submitRes.data.attempt.studentRollNo === "CS2026-042", "Student roll number derived from authenticated session");
    assert(submitRes.data.attempt.resultsPending === true, "Security: Score is masked from student before results are published");
    const attemptId = submitRes.data.attempt._id;

    // Duplicate/locked attempt submission must be rejected with 409
    const lockedRes = await request("POST", `/exams/${aiExamId}/attempts`, {
      attemptId: startRes.data.attemptId,
      answers: [],
    }, studentToken);
    assert(lockedRes.status === 409, "Security: Locked attempt cannot be resubmitted (409)");

    // Teacher publishes results & verifies score
    await request("PATCH", `/exams/${aiExamId}`, { resultsPublished: true }, teacherToken);
    const publishedAttemptRes = await request("GET", `/attempts/${attemptId}`, null, studentToken);
    assert(publishedAttemptRes.status === 200 && publishedAttemptRes.data.totalScore > 0, "MCQ auto-graded and visible after resultsPublished=true");

    // Security: Student 2 cannot view Student 1's attempt
    const otherStudentAttemptRes = await request("GET", `/attempts/${attemptId}`, null, student2Token);
    assert(otherStudentAttemptRes.status === 403, "RBAC: Student cannot access another student's attempt (403)");

    // 26. Faculty Results: GET /api/attempts
    const allAttemptsRes = await request("GET", "/attempts");
    assert(allAttemptsRes.status === 200, "GET /api/attempts returns 200 for faculty dashboard");
    assert(Array.isArray(allAttemptsRes.data) && allAttemptsRes.data.length === 1, "Faculty can view student submission in results");

    // 27. GET /api/attempts/:id
    const singleAttemptRes = await request("GET", `/attempts/${attemptId}`);
    assert(singleAttemptRes.status === 200, "GET /api/attempts/:id returns 200 with answer sheet");
    assert(singleAttemptRes.data.answers.length > 0, "Attempt details include question-by-question breakdown");

    // 28. Faculty Exam Live / Close Status Management
    // A) Close exam
    const closeRes = await request("PATCH", `/exams/${aiExamId}/status`, { status: "Closed" });
    assert(closeRes.status === 200, "PATCH /api/exams/:id/status with 'Closed' returns 200");
    assert(closeRes.data.exam.status === "Closed", "Exam status successfully changed to Closed");

    // B) Student blocked from accessing closed exam
    const closedQRes = await request("GET", `/student/exams/${aiExamId}/questions`);
    assert(closedQRes.status === 403, "GET questions for closed exam returns 403 Forbidden");

    // C) Student blocked from submitting attempt to closed exam
    const closedSubmitRes = await request("POST", `/exams/${aiExamId}/attempts`, {
      studentName: "Bob Smith",
      studentRollNo: "CS2026-099",
      answers: [],
    });
    assert(closedSubmitRes.status === 403, "POST attempt to closed exam returns 403 Forbidden");

    // D) Faculty re-opens / makes exam Live
    const liveRes = await request("PATCH", `/exams/${aiExamId}/status`, { status: "Live" });
    assert(liveRes.status === 200, "PATCH /api/exams/:id/status with 'Live' returns 200");
    assert(liveRes.data.exam.status === "Live", "Exam status successfully changed to Live");

    // E) Student can now access the Live exam
    const liveQRes = await request("GET", `/student/exams/${aiExamId}/questions`);
    assert(liveQRes.status === 200, "GET questions for live exam returns 200 OK");

    // F) Status validation
    const invalidStatusRes = await request("PATCH", `/exams/${aiExamId}/status`, { status: "NonExistentStatus" });
    assert(invalidStatusRes.status === 400, "PATCH invalid status returns 400 Bad Request");

    // 29. Strict Proctoring & Anti-Cheating Violation Logging
    const proctoredAttemptRes = await request("POST", `/exams/${aiExamId}/attempts`, {
      studentName: "Cheating Suspect",
      studentRollNo: "CS2026-666",
      studentEmail: "flagged@campus.edu",
      answers: [],
      violationsCount: 3,
      tabSwitchesCount: 2,
      fullscreenExitsCount: 1,
      proctorNotes: "Auto-submitted: Exceeded maximum tab switches (3 strikes)",
    });
    assert(proctoredAttemptRes.status === 201, "POST attempt with proctoring violations returns 201");
    assert(proctoredAttemptRes.data.attempt.violationsCount === 3, "Violations count recorded accurately");
    assert(proctoredAttemptRes.data.attempt.tabSwitchesCount === 2, "Tab switches count recorded");
    assert(proctoredAttemptRes.data.attempt.fullscreenExitsCount === 1, "Fullscreen exits count recorded");
    assert(proctoredAttemptRes.data.attempt.isFlagged === true, "Attempt correctly marked as isFlagged=true");
    assert(proctoredAttemptRes.data.attempt.proctorNotes.includes("Auto-submitted"), "Proctor notes recorded accurately");

    // 30. Multiple Displays Detection Logging
    const dualDisplayAttemptRes = await request("POST", `/exams/${aiExamId}/attempts`, {
      studentName: "Dual Display User",
      studentRollNo: "CS2026-777",
      answers: [],
      multipleDisplaysDetected: true,
      proctorNotes: "Dual display detected via Window Management API",
    });
    assert(dualDisplayAttemptRes.status === 201, "POST attempt with dual display returns 201");
    assert(dualDisplayAttemptRes.data.attempt.multipleDisplaysDetected === true, "multipleDisplaysDetected persisted as true");
    assert(dualDisplayAttemptRes.data.attempt.isFlagged === true, "Dual display attempt automatically marked as isFlagged=true");

    // 31. Live Proctoring Video & Audio Verification Logging
    const liveProctorAttemptRes = await request("POST", `/exams/${aiExamId}/attempts`, {
      studentName: "Proctored Candidate",
      studentRollNo: "CS2026-888",
      answers: [],
      candidatePhoto: "data:image/jpeg;base64,mockFaceSnapshot123",
      isLiveProctored: true,
      faceAbsenceCount: 1,
      multipleFacesCount: 0,
      phoneDetected: false,
      audioAnomaliesCount: 2,
      proctorNotes: "Live camera and microphone proctored session with in-browser AI telemetry",
    });
    assert(liveProctorAttemptRes.status === 201, "POST attempt with live proctoring returns 201");
    assert(liveProctorAttemptRes.data.attempt.isLiveProctored === true, "isLiveProctored is true");
    assert(liveProctorAttemptRes.data.attempt.candidatePhoto.includes("mockFaceSnapshot123"), "candidatePhoto preserved in MongoDB");
    assert(liveProctorAttemptRes.data.attempt.faceAbsenceCount === 1, "faceAbsenceCount persisted");
    assert(liveProctorAttemptRes.data.attempt.audioAnomaliesCount === 2, "audioAnomaliesCount persisted");

    // 32. In-Browser AI Prohibited Device & Multiple Face Detection Auto-Flagging
    const aiViolationAttemptRes = await request("POST", `/exams/${aiExamId}/attempts`, {
      studentName: "AI Detected Cheater",
      studentRollNo: "CS2026-999",
      answers: [],
      phoneDetected: true,
      multipleFacesCount: 2,
      proctorNotes: "AI detected mobile phone and secondary person in room",
    });
    assert(aiViolationAttemptRes.status === 201, "POST attempt with AI violations returns 201");
    assert(aiViolationAttemptRes.data.attempt.phoneDetected === true, "phoneDetected persisted as true");
    assert(aiViolationAttemptRes.data.attempt.multipleFacesCount === 2, "multipleFacesCount persisted as 2");
    assert(aiViolationAttemptRes.data.attempt.isFlagged === true, "Attempt with AI phone/multi-face detection is automatically flagged");

    // 33. Question Bank & Import into Exam
    const bankQRes = await request("POST", "/question-bank", {
      questionText: "What is Big-O of binary search?",
      questionType: "MCQ",
      options: ["O(n)", "O(log n)", "O(1)", "O(n^2)"],
      correctAnswer: "O(log n)",
      marks: 2,
      course: "CS101",
      difficulty: "Easy",
    }, teacherToken);
    assert(bankQRes.status === 201, "POST /api/question-bank creates reusable bank question");

    const importBankRes = await request("POST", `/exams/${testExamId}/import-from-bank`, {
      questionIds: [bankQRes.data.question._id],
    }, teacherToken);
    assert(importBankRes.status === 201 && importBankRes.data.questions.length === 1, "POST /api/exams/:id/import-from-bank clones bank question");

    // 34. Descriptive Evaluation with Marks Audit Trail
    const evalRes = await request("PATCH", `/attempts/${attemptId}/evaluate`, {
      evaluations: [{ questionId: descQ._id, marksAwarded: 4, evaluatorNotes: "Good explanation", reason: "Initial grading" }],
    }, teacherToken);
    assert(evalRes.status === 200 && evalRes.data.attempt.status === "Graded", "PATCH /api/attempts/:id/evaluate grades attempt");
    assert(evalRes.data.attempt.marksAuditTrail.length >= 1, "Marks audit trail recorded");

    // 35. Performance Analytics & Excel/PDF Exports
    const analyticsRes = await request("GET", "/analytics/performance", null, teacherToken);
    assert(analyticsRes.status === 200 && analyticsRes.data.totalAttempts > 0, "GET /api/analytics/performance returns metrics");

    const excelRes = await fetch(`${baseUrl}/results/export/excel`, { headers: { Authorization: `Bearer ${teacherToken}` } });
    assert(excelRes.status === 200, "GET /api/results/export/excel returns 200");

    const pdfRes = await fetch(`${baseUrl}/results/export/pdf`, { headers: { Authorization: `Bearer ${teacherToken}` } });
    assert(pdfRes.status === 200, "GET /api/results/export/pdf returns 200");

    // 36. Proctoring Incident Logging, Summary & Faculty Review
    const incRes = await request("POST", "/proctoring/incidents", {
      examId: aiExamId,
      attemptId,
      incidentType: "tab_hidden",
      severity: "critical",
      description: "Tab hidden during exam",
      triggeredAutoSubmit: true,
    }, studentToken);
    assert(incRes.status === 201, "POST /api/proctoring/incidents records incident");

    const summaryRes = await request("GET", `/proctoring/summary/${attemptId}`, null, teacherToken);
    assert(summaryRes.status === 200 && summaryRes.data.incidents.length >= 1, "GET /api/proctoring/summary/:attemptId returns incident summary");

    const reviewIncRes = await request("PATCH", `/proctoring/incidents/${incRes.data.incident._id}/review`, {
      reviewDecision: "confirmed_violation",
      reviewNotes: "Verified by faculty",
    }, teacherToken);
    assert(reviewIncRes.status === 200 && reviewIncRes.data.incident.reviewDecision === "confirmed_violation", "Faculty reviews proctoring incident");

    // 37. Bulk Student CSV Import with validation
    const csvContent = "name,email,rollNumber,department\nValid Student,valid@campus.edu,CS2026-501,CSE\nDup Roll,dup@campus.edu,CS2026-042,CSE\nBad Email,notanemail,CS2026-502,CSE";
    const csvForm = new FormData();
    csvForm.append("file", new Blob([csvContent], { type: "text/csv" }), "students.csv");
    const bulkRes = await fetch(`${baseUrl}/students/bulk-import`, {
      method: "POST",
      headers: { Authorization: `Bearer ${adminToken}` },
      body: csvForm,
    });
    const bulkData = await bulkRes.json();
    assert(bulkRes.status === 200 && bulkData.importedCount === 1 && bulkData.skippedCount === 2, "POST /api/students/bulk-import imports valid rows & rejects duplicates/invalid emails");

    // 38. Notifications & AI Syllabus Generation
    const notifRes = await request("GET", "/notifications", null, studentToken);
    assert(notifRes.status === 200 && Array.isArray(notifRes.data.notifications), "GET /api/notifications returns student notifications");

    const syllabusForm = new FormData();
    syllabusForm.append("syllabusText", "Data structures: Arrays, Linked Lists, Binary Search Trees, Hash Tables, Graph Traversal BFS and DFS.");
    syllabusForm.append("course", "CS201");
    syllabusForm.append("count", "3");
    const sylRes = await fetch(`${baseUrl}/ai/generate-from-syllabus`, {
      method: "POST",
      headers: { Authorization: `Bearer ${teacherToken}` },
      body: syllabusForm,
    });
    const sylData = await sylRes.json();
    assert(sylRes.status === 200 && sylData.questions.length > 0, "POST /api/ai/generate-from-syllabus generates questions for review");

  } finally {
    // Cleanup
    await Exam.deleteMany({});
    await Question.deleteMany({});
    await ExamAttempt.deleteMany({});
    await User.deleteMany({});
    await Department.deleteMany({});
    await Semester.deleteMany({});
    await Section.deleteMany({});
    await AuditLog.deleteMany({});
    await SystemSettings.deleteMany({});
    await ProctoringIncident.deleteMany({});
    await Notification.deleteMany({});
    await mongoose.connection.close();
    server.close();
  }

  console.log(`\n=== Test Results: ${passed} Passed, ${failed} Failed ===`);
  if (failed > 0) process.exit(1);
}

runTests().catch((err) => {
  console.error("Test runner error:", err);
  process.exit(1);
});

