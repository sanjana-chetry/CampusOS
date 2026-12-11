import { useState, useEffect } from "react";
import { apiFetch, downloadWithAuth } from "../api";
import type {
  User,
  Exam,
  Question,
  ExamAttempt,
  Department,
  Semester,
  Section,
  ProctoringIncident,
  PerformanceAnalytics,
} from "../types";

interface FacultyDashboardProps {
  currentUser: User;
  onNotify: (type: "success" | "error", message: string) => void;
}

export type FacultyTab =
  | "Overview"
  | "Examinations"
  | "Create Examination"
  | "Exam Scheduling"
  | "Question Bank"
  | "AI Question Paper Generator"
  | "Student Management"
  | "Results"
  | "Performance Analytics"
  | "Proctoring Reports";

const FACULTY_TABS: FacultyTab[] = [
  "Overview",
  "Examinations",
  "Create Examination",
  "Exam Scheduling",
  "Question Bank",
  "AI Question Paper Generator",
  "Student Management",
  "Results",
  "Performance Analytics",
  "Proctoring Reports",
];

export default function FacultyDashboard({ onNotify }: FacultyDashboardProps) {
  const [activeTab, setActiveTab] = useState<FacultyTab>("Overview");
  const [exams, setExams] = useState<Exam[]>([]);
  const [bankQuestions, setBankQuestions] = useState<Question[]>([]);
  const [examQuestions, setExamQuestions] = useState<Question[]>([]);
  const [selectedExamId, setSelectedExamId] = useState("");
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [students, setStudents] = useState<User[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [incidents, setIncidents] = useState<ProctoringIncident[]>([]);
  const [analytics, setAnalytics] = useState<PerformanceAnalytics | null>(null);

  // Create Exam state
  const [examForm, setExamForm] = useState({
    title: "",
    course: "",
    duration: "60",
    totalMarks: "100",
    description: "",
    status: "Draft",
    randomizeQuestions: false,
    randomizeOptions: false,
    accessCodeEnabled: false,
    accessCode: "",
    maxAttempts: "1",
    fullscreenPolicy: "warn" as "warn" | "auto_submit_on_exit" | "strike_limit",
    maxFullscreenExits: "3",
  });

  // Scheduling state
  const [scheduleExamId, setScheduleExamId] = useState("");
  const [scheduleForm, setScheduleForm] = useState({
    scheduledStart: "",
    scheduledEnd: "",
    department: "",
    semester: "",
    sections: [] as string[],
    status: "Scheduled",
  });

  // Question Bank state
  const [qForm, setQForm] = useState({
    questionText: "",
    questionType: "MCQ" as "MCQ" | "Descriptive",
    options: ["", "", "", ""],
    correctAnswer: "",
    marks: "2",
    course: "",
    difficulty: "Medium" as "Easy" | "Medium" | "Hard",
    topic: "",
  });

  // AI Generator state (with mandatory faculty review before saving)
  const [aiMode, setAiMode] = useState<"pdf" | "syllabus">("pdf");
  const [aiPdfFile, setAiPdfFile] = useState<File | null>(null);
  const [syllabusText, setSyllabusText] = useState("");
  const [aiCourse, setAiCourse] = useState("Computer Science");
  const [aiCount, setAiCount] = useState("8");
  const [aiDifficulty, setAiDifficulty] = useState("Mixed");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiPreviewQuestions, setAiPreviewQuestions] = useState<Question[]>([]);
  const [aiProviderUsed, setAiProviderUsed] = useState("");
  const [aiTargetExamId, setAiTargetExamId] = useState("");
  const [aiSaveToBank, setAiSaveToBank] = useState(true);

  // Descriptive Evaluation Modal
  const [evalAttempt, setEvalAttempt] = useState<ExamAttempt | null>(null);
  const [evalMarks, setEvalMarks] = useState<Record<string, number>>({});
  const [evalNotes, setEvalNotes] = useState<Record<string, string>>({});
  const [evalReason, setEvalReason] = useState("Faculty evaluation");

  // Analytics filters
  const [analyticsFilter, setAnalyticsFilter] = useState({ examId: "", department: "", semester: "" });

  // Student filter
  const [studentSearch, setStudentSearch] = useState("");

  const loadData = async () => {
    try {
      const [examsRes, bankRes, attemptsRes, studentsRes, acadRes, incRes] = await Promise.all([
        apiFetch<Exam[]>("/exams"),
        apiFetch<Question[]>("/question-bank"),
        apiFetch<ExamAttempt[]>("/attempts"),
        apiFetch<User[]>("/students"),
        apiFetch<{ departments: Department[]; semesters: Semester[]; sections: Section[] }>("/academic/structure"),
        apiFetch<ProctoringIncident[]>("/proctoring/incidents"),
      ]);
      setExams(examsRes);
      setBankQuestions(bankRes);
      setAttempts(attemptsRes);
      setStudents(studentsRes);
      setDepartments(acadRes.departments);
      setSemesters(acadRes.semesters);
      setSections(acadRes.sections);
      setIncidents(incRes);
      if (examsRes.length > 0 && !selectedExamId) {
        setSelectedExamId(examsRes[0]._id);
      }
    } catch (err: any) {
      onNotify("error", err.message || "Failed to load faculty data");
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (selectedExamId) {
      apiFetch<Question[]>(`/exams/${selectedExamId}/questions`)
        .then(setExamQuestions)
        .catch(() => setExamQuestions([]));
    }
  }, [selectedExamId]);

  useEffect(() => {
    if (activeTab === "Performance Analytics") {
      const params = new URLSearchParams();
      if (analyticsFilter.examId) params.set("examId", analyticsFilter.examId);
      if (analyticsFilter.department) params.set("department", analyticsFilter.department);
      if (analyticsFilter.semester) params.set("semester", analyticsFilter.semester);
      apiFetch<PerformanceAnalytics>(`/analytics/performance?${params.toString()}`)
        .then(setAnalytics)
        .catch(() => {});
    }
  }, [activeTab, analyticsFilter]);

  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/exams", {
        method: "POST",
        body: JSON.stringify({
          ...examForm,
          duration: Number(examForm.duration),
          totalMarks: Number(examForm.totalMarks),
          maxAttempts: Number(examForm.maxAttempts),
          maxFullscreenExits: Number(examForm.maxFullscreenExits),
        }),
      });
      onNotify("success", "Examination created successfully.");
      setActiveTab("Examinations");
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleUpdateExamStatus = async (examId: string, status: string) => {
    try {
      await apiFetch(`/exams/${examId}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
      onNotify("success", `Exam status updated to ${status}.`);
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleTogglePublishResults = async (exam: Exam) => {
    try {
      await apiFetch(`/exams/${exam._id}/publish-results`, {
        method: "PATCH",
        body: JSON.stringify({ resultsPublished: !exam.resultsPublished }),
      });
      onNotify("success", !exam.resultsPublished ? "Results published to students." : "Results hidden from students.");
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleDeleteExam = async (examId: string) => {
    if (!confirm("Delete this examination and all its questions?")) return;
    try {
      await apiFetch(`/exams/${examId}`, { method: "DELETE" });
      onNotify("success", "Exam deleted.");
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleSaveSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleExamId) return;
    try {
      await apiFetch(`/exams/${scheduleExamId}`, {
        method: "PATCH",
        body: JSON.stringify({
          scheduledStart: scheduleForm.scheduledStart || null,
          scheduledEnd: scheduleForm.scheduledEnd || null,
          department: scheduleForm.department || null,
          semester: scheduleForm.semester || null,
          sections: scheduleForm.sections,
          status: scheduleForm.status,
        }),
      });
      onNotify("success", "Exam schedule & class assignment saved.");
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleAddBankQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const cleanOpts = qForm.options.map((o) => o.trim()).filter(Boolean);
      await apiFetch("/question-bank", {
        method: "POST",
        body: JSON.stringify({
          ...qForm,
          options: qForm.questionType === "MCQ" ? cleanOpts : [],
          correctAnswer: qForm.questionType === "MCQ" ? qForm.correctAnswer : "",
          marks: Number(qForm.marks),
        }),
      });
      onNotify("success", "Question added to Question Bank.");
      setQForm({
        questionText: "",
        questionType: "MCQ",
        options: ["", "", "", ""],
        correctAnswer: "",
        marks: "2",
        course: qForm.course,
        difficulty: "Medium",
        topic: "",
      });
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleImportBankToExam = async (qId: string) => {
    if (!selectedExamId) {
      onNotify("error", "Select a target exam first.");
      return;
    }
    try {
      await apiFetch(`/exams/${selectedExamId}/import-from-bank`, {
        method: "POST",
        body: JSON.stringify({ questionIds: [qId] }),
      });
      onNotify("success", "Question imported into selected exam.");
      const updated = await apiFetch<Question[]>(`/exams/${selectedExamId}/questions`);
      setExamQuestions(updated);
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleGenerateAiPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setAiLoading(true);
    setAiPreviewQuestions([]);
    try {
      if (aiMode === "pdf") {
        if (!aiPdfFile) throw new Error("Please select a PDF file.");
        const fd = new FormData();
        fd.append("file", aiPdfFile);
        fd.append("course", aiCourse);
        fd.append("previewOnly", "true");
        const res = await apiFetch<{ questions: Question[]; provider: string }>("/ai/upload-exam-pdf", {
          method: "POST",
          body: fd,
        });
        setAiPreviewQuestions(res.questions);
        setAiProviderUsed(res.provider);
      } else {
        const fd = new FormData();
        fd.append("syllabusText", syllabusText);
        fd.append("course", aiCourse);
        fd.append("count", aiCount);
        fd.append("difficulty", aiDifficulty);
        if (aiPdfFile) fd.append("file", aiPdfFile);
        const res = await apiFetch<{ questions: Question[]; provider: string }>("/ai/generate-from-syllabus", {
          method: "POST",
          body: fd,
        });
        setAiPreviewQuestions(res.questions);
        setAiProviderUsed(res.provider);
      }
      onNotify("success", "Questions generated for review. Verify answers before saving.");
    } catch (err: any) {
      onNotify("error", err.message);
    } finally {
      setAiLoading(false);
    }
  };

  const handleApproveAiQuestions = async () => {
    try {
      await apiFetch("/ai/approve-questions", {
        method: "POST",
        body: JSON.stringify({
          targetExamId: aiTargetExamId || null,
          saveToBank: aiSaveToBank,
          course: aiCourse,
          questions: aiPreviewQuestions,
        }),
      });
      onNotify("success", "Approved questions saved successfully.");
      setAiPreviewQuestions([]);
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const openEvalModal = (attempt: ExamAttempt) => {
    setEvalAttempt(attempt);
    const m: Record<string, number> = {};
    const n: Record<string, string> = {};
    attempt.answers.forEach((a) => {
      m[a.question] = a.marksAwarded ?? 0;
      n[a.question] = a.evaluatorNotes ?? "";
    });
    setEvalMarks(m);
    setEvalNotes(n);
  };

  const handleSaveEvaluation = async () => {
    if (!evalAttempt) return;
    try {
      const evaluations = evalAttempt.answers.map((a) => ({
        questionId: a.question,
        marksAwarded: evalMarks[a.question] ?? 0,
        evaluatorNotes: evalNotes[a.question] ?? "",
        reason: evalReason,
      }));
      await apiFetch(`/attempts/${evalAttempt._id}/evaluate`, {
        method: "PATCH",
        body: JSON.stringify({ evaluations }),
      });
      onNotify("success", "Marks updated with audit trail.");
      setEvalAttempt(null);
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleReviewIncident = async (id: string, reviewDecision: string) => {
    try {
      await apiFetch(`/proctoring/incidents/${id}/review`, {
        method: "PATCH",
        body: JSON.stringify({ reviewDecision }),
      });
      onNotify("success", `Incident marked as ${reviewDecision.replace(/_/g, " ")}.`);
      loadData();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleAuthorizeRetake = async (examId: string, studentId: string) => {
    try {
      await apiFetch(`/exams/${examId}/authorize-retake`, {
        method: "POST",
        body: JSON.stringify({ studentId }),
      });
      onNotify("success", "Student authorized for retake.");
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-gray-200 pb-3">
        {FACULTY_TABS.map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-3 py-1.5 text-xs sm:text-sm font-semibold rounded-lg transition-colors ${
              activeTab === tab ? "bg-gray-900 text-white" : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50"
            }`}
          >
            {tab}
          </button>
        ))}
      </div>

      {/* 1. OVERVIEW */}
      {activeTab === "Overview" && (
        <div className="space-y-6">
          <div>
            <h2 className="text-2xl font-bold text-gray-900">Faculty Dashboard</h2>
            <p className="text-sm text-gray-500">Manage examinations, scheduling, question banks, AI generation, and proctoring.</p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div onClick={() => setActiveTab("Examinations")} className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm cursor-pointer hover:border-gray-300">
              <div className="text-xs font-bold text-gray-500 uppercase">Examinations</div>
              <div className="text-3xl font-extrabold text-gray-900 mt-2">{exams.length}</div>
              <div className="text-xs text-green-700 font-semibold mt-1">{exams.filter((e) => e.status === "Live").length} Live</div>
            </div>
            <div onClick={() => setActiveTab("Question Bank")} className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm cursor-pointer hover:border-gray-300">
              <div className="text-xs font-bold text-gray-500 uppercase">Question Bank</div>
              <div className="text-3xl font-extrabold text-gray-900 mt-2">{bankQuestions.length}</div>
              <div className="text-xs text-gray-500 mt-1">Reusable items</div>
            </div>
            <div onClick={() => setActiveTab("Results")} className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm cursor-pointer hover:border-gray-300">
              <div className="text-xs font-bold text-gray-500 uppercase">Submissions</div>
              <div className="text-3xl font-extrabold text-gray-900 mt-2">{attempts.length}</div>
              <div className="text-xs text-gray-500 mt-1">{attempts.filter((a) => a.status !== "Graded").length} Pending Review</div>
            </div>
            <div onClick={() => setActiveTab("Proctoring Reports")} className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm cursor-pointer hover:border-gray-300">
              <div className="text-xs font-bold text-gray-500 uppercase">Proctoring Alerts</div>
              <div className="text-3xl font-extrabold text-amber-600 mt-2">{incidents.filter((i) => i.reviewDecision === "pending").length}</div>
              <div className="text-xs text-gray-500 mt-1">Pending faculty review</div>
            </div>
          </div>
        </div>
      )}

      {/* 2. EXAMINATIONS */}
      {activeTab === "Examinations" && (
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-gray-900">Examinations</h3>
            <button onClick={() => setActiveTab("Create Examination")} className="px-4 py-2 bg-gray-900 text-white text-xs font-bold rounded-lg">
              + New Examination
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="p-3">Title & Course</th>
                  <th className="p-3">Duration / Marks</th>
                  <th className="p-3">Lifecycle Status</th>
                  <th className="p-3">Results</th>
                  <th className="p-3">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {exams.map((exam) => (
                  <tr key={exam._id}>
                    <td className="p-3">
                      <div className="font-bold text-gray-900">{exam.title}</div>
                      <div className="text-xs text-gray-500">{exam.course} {exam.accessCodeEnabled ? "· 🔒 Access Code" : ""}</div>
                    </td>
                    <td className="p-3 text-xs">{exam.duration}m · {exam.totalMarks} marks</td>
                    <td className="p-3">
                      <select
                        value={exam.status}
                        onChange={(e) => handleUpdateExamStatus(exam._id, e.target.value)}
                        className="px-2 py-1 border rounded text-xs font-semibold"
                      >
                        {["Draft", "Scheduled", "Published", "Live", "Completed", "Closed"].map((st) => (
                          <option key={st} value={st}>{st}</option>
                        ))}
                      </select>
                    </td>
                    <td className="p-3">
                      <button
                        onClick={() => handleTogglePublishResults(exam)}
                        className={`px-2.5 py-1 rounded text-xs font-bold ${
                          exam.resultsPublished ? "bg-green-100 text-green-800" : "bg-gray-100 text-gray-700"
                        }`}
                      >
                        {exam.resultsPublished ? "Published" : "Hidden"}
                      </button>
                    </td>
                    <td className="p-3 space-x-2">
                      <button
                        onClick={() => {
                          setSelectedExamId(exam._id);
                          setActiveTab("Question Bank");
                        }}
                        className="text-xs font-semibold text-blue-600 hover:underline"
                      >
                        Questions
                      </button>
                      <button onClick={() => handleDeleteExam(exam._id)} className="text-xs font-semibold text-red-600 hover:underline">
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 3. CREATE EXAMINATION */}
      {activeTab === "Create Examination" && (
        <form onSubmit={handleCreateExam} className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4 max-w-2xl">
          <h3 className="text-lg font-bold text-gray-900">Create New Examination</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input required placeholder="Exam Title" value={examForm.title} onChange={(e) => setExamForm({ ...examForm, title: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input required placeholder="Course / Subject" value={examForm.course} onChange={(e) => setExamForm({ ...examForm, course: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input required type="number" min={1} placeholder="Duration (mins)" value={examForm.duration} onChange={(e) => setExamForm({ ...examForm, duration: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input required type="number" min={1} placeholder="Total Marks" value={examForm.totalMarks} onChange={(e) => setExamForm({ ...examForm, totalMarks: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <input type="number" min={1} placeholder="Max Attempts" value={examForm.maxAttempts} onChange={(e) => setExamForm({ ...examForm, maxAttempts: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            <select value={examForm.fullscreenPolicy} onChange={(e) => setExamForm({ ...examForm, fullscreenPolicy: e.target.value as any })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="warn">Fullscreen Policy: Warn & Log</option>
              <option value="strike_limit">Fullscreen Policy: Strike Limit</option>
              <option value="auto_submit_on_exit">Fullscreen Policy: Auto-Submit on Exit</option>
            </select>
          </div>
          <textarea placeholder="Instructions / Description" value={examForm.description} onChange={(e) => setExamForm({ ...examForm, description: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" rows={3} />
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={examForm.randomizeQuestions} onChange={(e) => setExamForm({ ...examForm, randomizeQuestions: e.target.checked })} />
              Randomize Question Order
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={examForm.randomizeOptions} onChange={(e) => setExamForm({ ...examForm, randomizeOptions: e.target.checked })} />
              Randomize MCQ Options
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={examForm.accessCodeEnabled} onChange={(e) => setExamForm({ ...examForm, accessCodeEnabled: e.target.checked })} />
              Require Access Code
            </label>
          </div>
          {examForm.accessCodeEnabled && (
            <input required placeholder="Enter Exam Access Code" value={examForm.accessCode} onChange={(e) => setExamForm({ ...examForm, accessCode: e.target.value })} className="px-3 py-2 border rounded-lg text-sm w-64" />
          )}
          <button type="submit" className="px-6 py-2.5 bg-gray-900 text-white font-bold rounded-lg text-sm">Create Examination</button>
        </form>
      )}

      {/* 4. EXAM SCHEDULING */}
      {activeTab === "Exam Scheduling" && (
        <form onSubmit={handleSaveSchedule} className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4 max-w-2xl">
          <h3 className="text-lg font-bold text-gray-900">Schedule & Assign Examination</h3>
          <select required value={scheduleExamId} onChange={(e) => setScheduleExamId(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm">
            <option value="">Select Examination...</option>
            {exams.map((ex) => <option key={ex._id} value={ex._id}>{ex.title} ({ex.status})</option>)}
          </select>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-600 uppercase mb-1">Start Date & Time</label>
              <input type="datetime-local" value={scheduleForm.scheduledStart} onChange={(e) => setScheduleForm({ ...scheduleForm, scheduledStart: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-600 uppercase mb-1">End Date & Time</label>
              <input type="datetime-local" value={scheduleForm.scheduledEnd} onChange={(e) => setScheduleForm({ ...scheduleForm, scheduledEnd: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            </div>
            <select value={scheduleForm.department} onChange={(e) => setScheduleForm({ ...scheduleForm, department: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="">All Departments</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
            <select value={scheduleForm.semester} onChange={(e) => setScheduleForm({ ...scheduleForm, semester: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="">All Semesters</option>
              {semesters.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
            <select
              multiple
              value={scheduleForm.sections}
              onChange={(e) =>
                setScheduleForm({
                  ...scheduleForm,
                  sections: Array.from(e.target.selectedOptions, (opt) => opt.value),
                })
              }
              className="px-3 py-2 border rounded-lg text-sm sm:col-span-2"
            >
              {sections.map((sec) => (
                <option key={sec._id} value={sec._id}>
                  Section {sec.name}
                </option>
              ))}
            </select>
          </div>
          <select value={scheduleForm.status} onChange={(e) => setScheduleForm({ ...scheduleForm, status: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
            <option value="Scheduled">Set Status: Scheduled</option>
            <option value="Published">Set Status: Published</option>
            <option value="Live">Set Status: Live</option>
          </select>
          <button type="submit" className="px-6 py-2.5 bg-gray-900 text-white font-bold rounded-lg text-sm">Save Schedule & Assignment</button>
        </form>
      )}

      {/* 5. QUESTION BANK */}
      {activeTab === "Question Bank" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleAddBankQuestion} className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="font-bold text-gray-900">Add to Question Bank</h3>
            <textarea required placeholder="Question text..." value={qForm.questionText} onChange={(e) => setQForm({ ...qForm, questionText: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" rows={3} />
            <div className="grid grid-cols-2 gap-2">
              <select value={qForm.questionType} onChange={(e) => setQForm({ ...qForm, questionType: e.target.value as any })} className="px-3 py-2 border rounded-lg text-sm">
                <option value="MCQ">MCQ</option>
                <option value="Descriptive">Descriptive</option>
              </select>
              <select value={qForm.difficulty} onChange={(e) => setQForm({ ...qForm, difficulty: e.target.value as any })} className="px-3 py-2 border rounded-lg text-sm">
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
              <input placeholder="Course" value={qForm.course} onChange={(e) => setQForm({ ...qForm, course: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
              <input type="number" min={1} placeholder="Marks" value={qForm.marks} onChange={(e) => setQForm({ ...qForm, marks: e.target.value })} className="px-3 py-2 border rounded-lg text-sm" />
            </div>
            {qForm.questionType === "MCQ" && (
              <div className="space-y-2">
                {qForm.options.map((opt, idx) => (
                  <input
                    key={idx}
                    placeholder={`Option ${idx + 1}`}
                    value={opt}
                    onChange={(e) => {
                      const next = [...qForm.options];
                      next[idx] = e.target.value;
                      setQForm({ ...qForm, options: next });
                    }}
                    className="w-full px-3 py-1.5 border rounded-lg text-sm"
                  />
                ))}
                <select required value={qForm.correctAnswer} onChange={(e) => setQForm({ ...qForm, correctAnswer: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm">
                  <option value="">Select Correct Option...</option>
                  {qForm.options.filter(Boolean).map((o, i) => <option key={i} value={o}>{o}</option>)}
                </select>
              </div>
            )}
            <button type="submit" className="w-full py-2 bg-gray-900 text-white font-bold rounded-lg text-sm">Save to Bank</button>
          </form>

          <div className="lg:col-span-2 bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-bold text-gray-900">Reusable Question Bank ({bankQuestions.length})</h3>
              <select value={selectedExamId} onChange={(e) => setSelectedExamId(e.target.value)} className="px-3 py-1.5 border rounded-lg text-xs">
                <option value="">Target Exam for Import...</option>
                {exams.map((ex) => <option key={ex._id} value={ex._id}>{ex.title} ({examQuestions.length} Qs)</option>)}
              </select>
            </div>
            <div className="divide-y divide-gray-100 max-h-[500px] overflow-y-auto">
              {bankQuestions.map((q) => (
                <div key={q._id} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <div className="text-sm font-semibold text-gray-900">{q.questionText}</div>
                    <div className="text-xs text-gray-500 mt-0.5">
                      {q.questionType} · {q.difficulty || "Medium"} · {q.marks} marks · {q.course}
                    </div>
                  </div>
                  <button
                    onClick={() => q._id && handleImportBankToExam(q._id)}
                    className="px-3 py-1 bg-yellow-400 text-black text-xs font-bold rounded-lg shrink-0"
                  >
                    + Add to Exam
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 6. AI QUESTION PAPER GENERATOR */}
      {activeTab === "AI Question Paper Generator" && (
        <div className="space-y-6">
          <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4">
            <div className="flex gap-2">
              <button onClick={() => setAiMode("pdf")} className={`px-4 py-2 text-xs font-bold rounded-lg ${aiMode === "pdf" ? "bg-gray-900 text-white" : "bg-gray-100"}`}>
                Extract from PDF (Supports Scanned OCR)
              </button>
              <button onClick={() => setAiMode("syllabus")} className={`px-4 py-2 text-xs font-bold rounded-lg ${aiMode === "syllabus" ? "bg-gray-900 text-white" : "bg-gray-100"}`}>
                Generate from Syllabus / Study Material
              </button>
            </div>
            <form onSubmit={handleGenerateAiPreview} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input placeholder="Course" value={aiCourse} onChange={(e) => setAiCourse(e.target.value)} className="px-3 py-2 border rounded-lg text-sm" />
                {aiMode === "syllabus" && (
                  <>
                    <input type="number" min={1} max={30} placeholder="Count" value={aiCount} onChange={(e) => setAiCount(e.target.value)} className="px-3 py-2 border rounded-lg text-sm" />
                    <select value={aiDifficulty} onChange={(e) => setAiDifficulty(e.target.value)} className="px-3 py-2 border rounded-lg text-sm">
                      <option value="Mixed">Mixed Difficulty</option>
                      <option value="Easy">Easy</option>
                      <option value="Medium">Medium</option>
                      <option value="Hard">Hard</option>
                    </select>
                  </>
                )}
              </div>
              {aiMode === "syllabus" && (
                <textarea rows={4} placeholder="Paste syllabus topics or study material..." value={syllabusText} onChange={(e) => setSyllabusText(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
              )}
              <label className="flex flex-col items-center justify-center w-full p-6 border-2 border-dashed border-yellow-400 bg-yellow-50/60 hover:bg-yellow-50 rounded-xl cursor-pointer transition-colors">
                <div className="w-11 h-11 rounded-full bg-yellow-400 text-black flex items-center justify-center text-xl font-bold shadow-sm mb-2">
                  📄
                </div>
                <span className="text-sm font-bold text-gray-900">
                  {aiPdfFile ? `Selected: ${aiPdfFile.name}` : "Click here to choose a PDF file"}
                </span>
                <span className="text-xs text-gray-500 mt-1">
                  {aiMode === "pdf"
                    ? "Supports digital & scanned PDFs (OCR) up to 20MB"
                    : "Optional: attach a syllabus or study material PDF"}
                </span>
                <input
                  type="file"
                  accept=".pdf"
                  onChange={(e) => setAiPdfFile(e.target.files?.[0] || null)}
                  className="hidden"
                />
              </label>
              {aiPdfFile && (
                <div className="flex items-center justify-between px-3 py-2 bg-green-50 border border-green-200 rounded-lg text-xs text-green-800 font-semibold">
                  <span>✓ Ready to process: {aiPdfFile.name} ({(aiPdfFile.size / 1024).toFixed(1)} KB)</span>
                  <button type="button" onClick={() => setAiPdfFile(null)} className="text-red-600 hover:underline font-bold">
                    Remove
                  </button>
                </div>
              )}
              <button type="submit" disabled={aiLoading} className="px-5 py-2.5 bg-gray-900 text-white font-bold rounded-lg text-sm hover:bg-gray-800">
                {aiLoading ? "Processing with AI..." : "Generate Questions for Faculty Review"}
              </button>
            </form>
          </div>

          {aiPreviewQuestions.length > 0 && (
            <div className="bg-white p-6 rounded-xl border border-yellow-300 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-bold text-gray-900">Faculty Review & Approval ({aiPreviewQuestions.length} questions)</h4>
                  <p className="text-xs text-gray-500">Provider: {aiProviderUsed}. Verify every MCQ answer before saving.</p>
                </div>
                <div className="flex items-center gap-3">
                  <select value={aiTargetExamId} onChange={(e) => setAiTargetExamId(e.target.value)} className="px-3 py-1.5 border rounded-lg text-xs">
                    <option value="">Save to Question Bank Only</option>
                    {exams.map((ex) => <option key={ex._id} value={ex._id}>Exam: {ex.title}</option>)}
                  </select>
                  <label className="text-xs flex items-center gap-1">
                    <input type="checkbox" checked={aiSaveToBank} onChange={(e) => setAiSaveToBank(e.target.checked)} />
                    Also save to Bank
                  </label>
                  <button onClick={handleApproveAiQuestions} className="px-4 py-2 bg-green-700 text-white text-xs font-bold rounded-lg">
                    Approve & Save
                  </button>
                </div>
              </div>

              <div className="space-y-3">
                {aiPreviewQuestions.map((q, idx) => (
                  <div key={idx} className="p-4 border rounded-lg space-y-2 bg-gray-50">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold uppercase text-gray-500">Q{idx + 1} · {q.questionType} · {q.difficulty || "Medium"} · {q.marks}m</span>
                      <button onClick={() => setAiPreviewQuestions(aiPreviewQuestions.filter((_, i) => i !== idx))} className="text-xs text-red-600 font-semibold">Remove</button>
                    </div>
                    <input
                      value={q.questionText}
                      onChange={(e) => {
                        const copy = [...aiPreviewQuestions];
                        copy[idx] = { ...copy[idx], questionText: e.target.value };
                        setAiPreviewQuestions(copy);
                      }}
                      className="w-full px-3 py-1.5 border rounded bg-white text-sm"
                    />
                    {q.questionType === "MCQ" && (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold">Correct Answer:</span>
                        <select
                          value={q.correctAnswer || ""}
                          onChange={(e) => {
                            const copy = [...aiPreviewQuestions];
                            copy[idx] = { ...copy[idx], correctAnswer: e.target.value };
                            setAiPreviewQuestions(copy);
                          }}
                          className={`px-2 py-1 border rounded text-xs ${!q.correctAnswer ? "border-red-400 bg-red-50" : "bg-white"}`}
                        >
                          <option value="">-- Select Correct Option --</option>
                          {q.options.map((opt, oi) => <option key={oi} value={opt}>{opt}</option>)}
                        </select>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 7. STUDENT MANAGEMENT */}
      {activeTab === "Student Management" && (
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-gray-900">Students ({students.length})</h3>
            <input placeholder="Search roll no or name..." value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} className="px-3 py-1.5 border rounded-lg text-sm" />
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="p-3">Roll No</th>
                  <th className="p-3">Name</th>
                  <th className="p-3">Email</th>
                  <th className="p-3">School & Class</th>
                  <th className="p-3">Retake Authorization</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {students
                  .filter((s) => !studentSearch || s.name.toLowerCase().includes(studentSearch.toLowerCase()) || (s.rollNumber || "").toLowerCase().includes(studentSearch.toLowerCase()))
                  .map((s) => (
                    <tr key={s._id}>
                      <td className="p-3 font-mono font-bold">{s.rollNumber || "—"}</td>
                      <td className="p-3 font-semibold">{s.name}</td>
                      <td className="p-3 text-gray-500">{s.email}</td>
                      <td className="p-3 text-xs">
                        {s.school ? <div className="font-semibold text-gray-800">{s.school}</div> : null}
                        {s.department?.code || "—"} {s.semester?.name || ""} {s.section?.name || ""}
                      </td>
                      <td className="p-3">
                        {selectedExamId && (
                          <button onClick={() => handleAuthorizeRetake(selectedExamId, s._id)} className="text-xs font-semibold text-blue-600 hover:underline">
                            Authorize Retake
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 8. RESULTS */}
      {activeTab === "Results" && (
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-lg font-bold text-gray-900">Student Submissions & Descriptive Grading</h3>
            <div className="flex gap-2">
              <button onClick={() => downloadWithAuth("/results/export/excel", "campusos_results.xlsx")} className="px-3 py-1.5 bg-green-700 text-white text-xs font-bold rounded-lg">Export Excel</button>
              <button onClick={() => downloadWithAuth("/results/export/pdf", "campusos_results.pdf")} className="px-3 py-1.5 bg-gray-900 text-white text-xs font-bold rounded-lg">Export PDF</button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="p-3">Student</th>
                  <th className="p-3">Exam</th>
                  <th className="p-3">Score</th>
                  <th className="p-3">Status</th>
                  <th className="p-3">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {attempts.map((a) => (
                  <tr key={a._id}>
                    <td className="p-3"><div className="font-semibold">{a.studentName}</div><div className="text-xs text-gray-500">{a.studentRollNo}</div></td>
                    <td className="p-3">{a.examTitle}</td>
                    <td className="p-3 font-bold">{a.totalScore}/{a.totalMaxMarks} ({a.percentage}%)</td>
                    <td className="p-3"><span className="px-2 py-0.5 rounded-full text-xs font-bold bg-gray-100">{a.status}</span></td>
                    <td className="p-3">
                      <button onClick={() => openEvalModal(a)} className="px-3 py-1 bg-yellow-400 text-black text-xs font-bold rounded-lg">
                        Evaluate / Edit Marks
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 9. PERFORMANCE ANALYTICS */}
      {activeTab === "Performance Analytics" && (
        <div className="space-y-6">
          <div className="bg-white p-4 rounded-xl border border-gray-200 flex flex-wrap gap-3">
            <select value={analyticsFilter.examId} onChange={(e) => setAnalyticsFilter({ ...analyticsFilter, examId: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="">All Examinations</option>
              {exams.map((ex) => <option key={ex._id} value={ex._id}>{ex.title}</option>)}
            </select>
            <select value={analyticsFilter.department} onChange={(e) => setAnalyticsFilter({ ...analyticsFilter, department: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="">All Departments</option>
              {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
            </select>
            <select value={analyticsFilter.semester} onChange={(e) => setAnalyticsFilter({ ...analyticsFilter, semester: e.target.value })} className="px-3 py-2 border rounded-lg text-sm">
              <option value="">All Semesters</option>
              {semesters.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
            </select>
          </div>

          {analytics && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-4">
                <div className="bg-white p-4 rounded-xl border shadow-sm"><div className="text-xs text-gray-500 font-bold uppercase">Submissions</div><div className="text-2xl font-extrabold mt-1">{analytics.totalAttempts}</div></div>
                <div className="bg-white p-4 rounded-xl border shadow-sm"><div className="text-xs text-gray-500 font-bold uppercase">Average Marks</div><div className="text-2xl font-extrabold mt-1">{analytics.averageMarks} ({analytics.averagePercentage}%)</div></div>
                <div className="bg-white p-4 rounded-xl border shadow-sm"><div className="text-xs text-gray-500 font-bold uppercase">Highest Marks</div><div className="text-2xl font-extrabold text-green-700 mt-1">{analytics.highestMarks}</div></div>
                <div className="bg-white p-4 rounded-xl border shadow-sm"><div className="text-xs text-gray-500 font-bold uppercase">Lowest Marks</div><div className="text-2xl font-extrabold text-red-700 mt-1">{analytics.lowestMarks}</div></div>
                <div className="bg-white p-4 rounded-xl border shadow-sm"><div className="text-xs text-gray-500 font-bold uppercase">Pass Rate</div><div className="text-2xl font-extrabold text-blue-700 mt-1">{analytics.passPercentage}%</div></div>
              </div>
              <div className="bg-white p-6 rounded-xl border shadow-sm space-y-3">
                <h4 className="font-bold text-gray-900">Examination Breakdown</h4>
                {analytics.examBreakdown.map((b) => (
                  <div key={b.examId} className="space-y-1">
                    <div className="flex justify-between text-xs font-semibold">
                      <span>{b.examTitle} ({b.attemptsCount} attempts)</span>
                      <span>Avg: {b.averagePercentage}% · Pass: {b.passPercentage}%</span>
                    </div>
                    <div className="w-full h-2.5 bg-gray-100 rounded-full overflow-hidden">
                      <div className="h-full bg-yellow-400" style={{ width: `${b.averagePercentage}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* 10. PROCTORING REPORTS */}
      {activeTab === "Proctoring Reports" && (
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4">
          <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
            <strong>Faculty Review Policy:</strong> AI-generated risk scores and automated submissions are indicators for faculty review, not proof of cheating. Please review evidence before making disciplinary decisions.
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">Student</th>
                  <th className="p-3">Incident</th>
                  <th className="p-3">Severity</th>
                  <th className="p-3">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {incidents.map((inc) => (
                  <tr key={inc._id}>
                    <td className="p-3 text-xs text-gray-500">{new Date(inc.occurredAt).toLocaleString()}</td>
                    <td className="p-3"><div className="font-semibold">{inc.studentName}</div><div className="text-xs text-gray-500">{inc.studentRollNo}</div></td>
                    <td className="p-3">
                      <div className="font-semibold">{inc.incidentType.replace(/_/g, " ")} {inc.triggeredAutoSubmit ? "· [Auto-Submitted]" : ""}</div>
                      <div className="text-xs text-gray-600">{inc.description}</div>
                    </td>
                    <td className="p-3"><span className={`px-2 py-0.5 rounded-full text-xs font-bold ${inc.severity === "critical" || inc.severity === "high" ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800"}`}>{inc.severity}</span></td>
                    <td className="p-3">
                      <select value={inc.reviewDecision} onChange={(e) => handleReviewIncident(inc._id, e.target.value)} className="px-2 py-1 border rounded text-xs font-semibold">
                        <option value="pending">Pending Review</option>
                        <option value="cleared">Cleared (False Positive)</option>
                        <option value="warning_issued">Warning Issued</option>
                        <option value="confirmed_violation">Confirmed Violation</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DESCRIPTIVE EVALUATION MODAL */}
      {evalAttempt && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-3xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex justify-between items-center border-b pb-3">
              <div>
                <h3 className="text-lg font-bold">{evalAttempt.studentName} ({evalAttempt.studentRollNo})</h3>
                <p className="text-xs text-gray-500">{evalAttempt.examTitle} · Risk Score: {evalAttempt.riskScore || 0}/100</p>
              </div>
              <button onClick={() => setEvalAttempt(null)} className="text-gray-500 font-bold">✕</button>
            </div>
            <div className="space-y-3">
              {evalAttempt.answers.map((a, idx) => (
                <div key={idx} className="p-3 border rounded-lg bg-gray-50 space-y-2">
                  <div className="text-sm font-bold">Q{idx + 1} ({a.questionType}, max {a.maxMarks}m): {a.questionText}</div>
                  <div className="text-xs bg-white p-2 rounded border"><strong>Student Answer:</strong> {a.selectedAnswer || "(No answer)"}</div>
                  <div className="flex items-center gap-3">
                    <label className="text-xs font-bold">Marks:</label>
                    <input
                      type="number"
                      min={0}
                      max={a.maxMarks}
                      value={evalMarks[a.question] ?? 0}
                      onChange={(e) => setEvalMarks({ ...evalMarks, [a.question]: Number(e.target.value) })}
                      className="w-20 px-2 py-1 border rounded text-sm"
                    />
                    <input
                      placeholder="Evaluator notes..."
                      value={evalNotes[a.question] ?? ""}
                      onChange={(e) => setEvalNotes({ ...evalNotes, [a.question]: e.target.value })}
                      className="flex-1 px-2 py-1 border rounded text-xs"
                    />
                  </div>
                </div>
              ))}
            </div>
            <input placeholder="Audit reason for mark change" value={evalReason} onChange={(e) => setEvalReason(e.target.value)} className="w-full px-3 py-2 border rounded-lg text-sm" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setEvalAttempt(null)} className="px-4 py-2 border rounded-lg text-sm">Cancel</button>
              <button onClick={handleSaveEvaluation} className="px-5 py-2 bg-gray-900 text-white font-bold rounded-lg text-sm">Save Evaluation</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
