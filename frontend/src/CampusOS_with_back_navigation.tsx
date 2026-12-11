import { useState, useEffect, useRef } from "react";
import * as tf from "@tensorflow/tfjs";
import * as blazeface from "@tensorflow-models/blazeface";
import * as cocoSsd from "@tensorflow-models/coco-ssd";

interface Exam {
  _id: string;
  title: string;
  description?: string;
  course?: string;
  duration: number;
  totalMarks: number;
  status?: string;
  createdAt?: string;
}

interface Question {
  _id: string;
  exam: string | { _id: string; title: string };
  questionText: string;
  questionType: "MCQ" | "Descriptive";
  options: string[];
  correctAnswer?: string;
  marks: number;
  createdAt?: string;
}

interface AttemptAnswer {
  question: string;
  questionText: string;
  questionType: "MCQ" | "Descriptive";
  selectedAnswer: string;
  correctAnswer?: string;
  isCorrect?: boolean;
  marksAwarded: number;
  maxMarks: number;
}

interface ExamAttempt {
  _id: string;
  exam: string | { _id: string; title: string; course?: string };
  examTitle: string;
  course: string;
  studentName: string;
  studentRollNo: string;
  studentEmail?: string;
  answers: AttemptAnswer[];
  totalScore: number;
  totalMaxMarks: number;
  percentage: number;
  status: string;
  violationsCount?: number;
  tabSwitchesCount?: number;
  fullscreenExitsCount?: number;
  multipleDisplaysDetected?: boolean;
  candidatePhoto?: string;
  isLiveProctored?: boolean;
  faceAbsenceCount?: number;
  multipleFacesCount?: number;
  phoneDetected?: boolean;
  audioAnomaliesCount?: number;
  isFlagged?: boolean;
  proctorNotes?: string;
  submittedAt: string;
}

const API_BASE = "http://localhost:5000/api";

function App() {
  const [activeTab, setActiveTabState] = useState("Dashboard");
  const [exams, setExams] = useState<Exam[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [selectedExamId, setSelectedExamId] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [notification, setNotification] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  // Modals & Panels toggle
  const [showCreateExamModal, setShowCreateExamModal] = useState(false);
  const [showAiExamModal, setShowAiExamModal] = useState(false);
  const [showAddQuestionModal, setShowAddQuestionModal] = useState(false);
  const [showAiImportModal, setShowAiImportModal] = useState(false);
  const [selectedAttemptForView, setSelectedAttemptForViewState] = useState<ExamAttempt | null>(null);

  // Navigation history for tabs, student screens, and the answer-sheet modal.
  type NavigationSnapshot = {
    activeTab: string;
    studentStep: "list" | "details" | "taking" | "result";
    selectedAttemptForView: ExamAttempt | null;
  };

  const currentNavigationRef = useRef<NavigationSnapshot>({
    activeTab: "Dashboard",
    studentStep: "list",
    selectedAttemptForView: null,
  });
  const navigationHistoryRef = useRef<NavigationSnapshot[]>([]);
  const [canGoBack, setCanGoBack] = useState(false);

  const saveCurrentNavigation = () => {
    navigationHistoryRef.current.push({ ...currentNavigationRef.current });
    setCanGoBack(true);
  };

  const setActiveTab = (nextTab: string) => {
    if (nextTab !== currentNavigationRef.current.activeTab) {
      saveCurrentNavigation();
      currentNavigationRef.current = {
        ...currentNavigationRef.current,
        activeTab: nextTab,
      };
    }
    setActiveTabState(nextTab);
  };

  const setStudentStep = (nextStep: "list" | "details" | "taking" | "result") => {
    if (nextStep !== currentNavigationRef.current.studentStep) {
      saveCurrentNavigation();
      currentNavigationRef.current = {
        ...currentNavigationRef.current,
        studentStep: nextStep,
      };
    }
    setStudentStepState(nextStep);
  };

  const setSelectedAttemptForView = (attempt: ExamAttempt | null) => {
    const current = currentNavigationRef.current.selectedAttemptForView;

    if (attempt && !current) {
      saveCurrentNavigation();
    } else if (!attempt && current) {
      // Closing the modal is not a new navigation entry.
      if (navigationHistoryRef.current.length > 0) {
        navigationHistoryRef.current.pop();
      }
      setCanGoBack(navigationHistoryRef.current.length > 0);
    }

    currentNavigationRef.current = {
      ...currentNavigationRef.current,
      selectedAttemptForView: attempt,
    };
    setSelectedAttemptForViewState(attempt);
  };

  const handleBack = () => {
    // Do not allow accidental navigation away from an active exam or its result.
    if (
      activeTab === "Student View" &&
      (studentStep === "taking" || studentStep === "result")
    ) {
      return;
    }

    const previous = navigationHistoryRef.current.pop();
    if (!previous) {
      setCanGoBack(false);
      return;
    }

    currentNavigationRef.current = previous;
    setActiveTabState(previous.activeTab);
    setStudentStepState(previous.studentStep);
    setSelectedAttemptForViewState(previous.selectedAttemptForView);
    setCanGoBack(navigationHistoryRef.current.length > 0);
  };


  // AI Upload State
  const [aiPdfFile, setAiPdfFile] = useState<File | null>(null);
  const [aiCustomTitle, setAiCustomTitle] = useState("");
  const [aiCustomCourse, setAiCustomCourse] = useState("");
  const [aiProcessing, setAiProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const importFileInputRef = useRef<HTMLInputElement | null>(null);

  // Manual Exam Form State
  const [examTitle, setExamTitle] = useState("");
  const [examCourse, setExamCourse] = useState("");
  const [examDuration, setExamDuration] = useState("60");
  const [examTotalMarks, setExamTotalMarks] = useState("100");
  const [examDescription, setExamDescription] = useState("");
  const [examStatus, setExamStatus] = useState("Live");
  const [examSubmitting, setExamSubmitting] = useState(false);

  // Question Form State
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(null);
  const [questionText, setQuestionText] = useState("");
  const [questionType, setQuestionType] = useState<"MCQ" | "Descriptive">("MCQ");
  const [marks, setMarks] = useState<number | string>(5);
  const [options, setOptions] = useState<string[]>(["", "", "", ""]);
  const [correctAnswer, setCorrectAnswer] = useState("");
  const [questionSubmitting, setQuestionSubmitting] = useState(false);

  // Student Flow State
  const [studentStep, setStudentStepState] = useState<"list" | "details" | "taking" | "result">("list");
  const [studentSelectedExam, setStudentSelectedExam] = useState<Exam | null>(null);
  const [studentQuestions, setStudentQuestions] = useState<Question[]>([]);
  const [candidateName, setCandidateName] = useState("");
  const [candidateRollNo, setCandidateRollNo] = useState("");
  const [candidateEmail, setCandidateEmail] = useState("");
  const [studentAnswers, setStudentAnswers] = useState<{ [qId: string]: string }>({});
  const [studentResult, setStudentResult] = useState<ExamAttempt | null>(null);
  const [examTimeRemaining, setExamTimeRemaining] = useState<number>(0);
  const [studentSubmitting, setStudentSubmitting] = useState(false);

  // Strict Proctoring State
  const [violationsCount, setViolationsCount] = useState<number>(0);
  const [tabSwitchesCount, setTabSwitchesCount] = useState<number>(0);
  const [fullscreenExitsCount, setFullscreenExitsCount] = useState<number>(0);
  const [multipleDisplaysDetected, setMultipleDisplaysDetected] = useState<boolean>(false);
  const [displayChecking, setDisplayChecking] = useState<boolean>(false);
  const [proctorWarningModal, setProctorWarningModal] = useState<{
    show: boolean;
    title: string;
    message: string;
    strike: number;
    isTerminated?: boolean;
  }>({ show: false, title: "", message: "", strike: 0 });

  // Live Camera & Audio Proctoring State
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [cameraPermission, setCameraPermission] = useState<"prompt" | "granted" | "denied">("prompt");
  const [micPermission, setMicPermission] = useState<"prompt" | "granted" | "denied">("prompt");
  const [candidateSnapshot, setCandidateSnapshot] = useState<string>("");
  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  // Automated In-Browser AI Proctoring Telemetry State
  const [faceAbsenceCount, setFaceAbsenceCount] = useState<number>(0);
  const [multipleFacesCount, setMultipleFacesCount] = useState<number>(0);
  const [phoneDetected, setPhoneDetected] = useState<boolean>(false);
  const [audioAnomaliesCount, setAudioAnomaliesCount] = useState<number>(0);
  const [aiFaceStatus, setAiFaceStatus] = useState<"loading" | "ok" | "absent" | "multiple">("loading");
  const [aiObjectStatus, setAiObjectStatus] = useState<"ok" | "phone">("ok");
  const [aiAudioStatus, setAiAudioStatus] = useState<"ok" | "noisy">("ok");
  const [aiModelReady, setAiModelReady] = useState<boolean>(false);

  const lastAiStrikeTimeRef = useRef<number>(0);
  const absenceCounterRef = useRef<number>(0);
  const noiseCounterRef = useRef<number>(0);
  const faceModelRef = useRef<blazeface.BlazeFaceModel | null>(null);
  const objectModelRef = useRef<cocoSsd.ObjectDetection | null>(null);

  // Single-flight Submission & Termination Guards (Prevents duplicate attempt submissions)
  const hasSubmittedRef = useRef<boolean>(false);
  const isAutoSubmittingRef = useRef<boolean>(false);
  const isTerminatedRef = useRef<boolean>(false);

  const showNotification = (type: "success" | "error", message: string) => {
    setNotification({ type, message });
    setTimeout(() => {
      setNotification((prev) => (prev?.message === message ? null : prev));
    }, 4000);
  };

  const fetchExams = async () => {
    try {
      const res = await fetch(`${API_BASE}/exams`);
      if (res.ok) {
        const data = await res.json();
        setExams(data);
        if (data.length > 0 && !selectedExamId) {
          setSelectedExamId(data[0]._id);
        }
      }
    } catch {
      // Offline
    }
  };

  const fetchAllQuestions = async () => {
    try {
      const res = await fetch(`${API_BASE}/questions`);
      if (res.ok) {
        const data = await res.json();
        setQuestions(data);
      }
    } catch {
      // Offline
    }
  };

  const fetchAttempts = async () => {
    try {
      const res = await fetch(`${API_BASE}/attempts`);
      if (res.ok) {
        const data = await res.json();
        setAttempts(data);
      }
    } catch {
      // Offline
    }
  };

  const fetchQuestionsForExam = async (examId: string) => {
    if (!examId) return;
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/exams/${examId}/questions`);
      if (res.ok) {
        const data = await res.json();
        setQuestions(data);
      }
    } catch {
      showNotification("error", "Failed to load questions");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchExams();
    fetchAllQuestions();
    fetchAttempts();
  }, []);

  useEffect(() => {
    if (activeTab === "Question Bank" && selectedExamId) {
      fetchQuestionsForExam(selectedExamId);
    } else if (activeTab === "Dashboard" || activeTab === "Results") {
      fetchExams();
      fetchAttempts();
    }
  }, [activeTab, selectedExamId]);

  // Exam Countdown Timer
  useEffect(() => {
    if (activeTab === "Student View" && studentStep === "taking" && examTimeRemaining > 0) {
      const timer = setInterval(() => {
        setExamTimeRemaining((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            handleAutoSubmitExam();
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      return () => clearInterval(timer);
    }
  }, [activeTab, studentStep, examTimeRemaining]);

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  // AI Exam Generator Handler
  const handleAiExamGenerate = async (targetExamId?: string) => {
    if (!aiPdfFile) {
      showNotification("error", "Please select a PDF file first");
      return;
    }

    setAiProcessing(true);
    try {
      const formData = new FormData();
      formData.append("file", aiPdfFile);
      if (aiCustomTitle.trim()) formData.append("examTitle", aiCustomTitle.trim());
      if (aiCustomCourse.trim()) formData.append("course", aiCustomCourse.trim());
      if (targetExamId) formData.append("targetExamId", targetExamId);

      const res = await fetch(`${API_BASE}/ai/upload-exam-pdf`, {
        method: "POST",
        body: formData,
      });
      const data = await res.json();

      if (res.ok && data.success) {
        showNotification("success", data.message || "Exam created successfully with AI!");
        setAiPdfFile(null);
        setAiCustomTitle("");
        setAiCustomCourse("");
        setShowAiExamModal(false);
        setShowAiImportModal(false);
        if (fileInputRef.current) fileInputRef.current.value = "";
        if (importFileInputRef.current) importFileInputRef.current.value = "";

        await fetchExams();
        await fetchAllQuestions();
        if (data.exam && data.exam._id) {
          setSelectedExamId(data.exam._id);
          setActiveTab("Question Bank");
        }
      } else {
        showNotification("error", data.message || "Failed to process PDF");
      }
    } catch {
      showNotification("error", "Network error during AI processing");
    } finally {
      setAiProcessing(false);
    }
  };

  // Create Exam Manually
  const handleCreateExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!examTitle.trim()) {
      showNotification("error", "Exam title is required");
      return;
    }

    setExamSubmitting(true);
    try {
      const res = await fetch(`${API_BASE}/exams`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: examTitle.trim(),
          course: examCourse.trim() || "General",
          duration: Number(examDuration) || 60,
          totalMarks: Number(examTotalMarks) || 100,
          description: examDescription.trim(),
          status: examStatus,
        }),
      });

      const data = await res.json();
      if (res.ok) {
        showNotification("success", "Exam created successfully");
        setExamTitle("");
        setExamCourse("");
        setExamDuration("60");
        setExamTotalMarks("100");
        setExamDescription("");
        setExamStatus("Live");
        setShowCreateExamModal(false);
        await fetchExams();
        if (data.exam && data.exam._id) {
          setSelectedExamId(data.exam._id);
        }
      } else {
        showNotification("error", data.message || "Failed to create exam");
      }
    } catch {
      showNotification("error", "Network error creating exam");
    } finally {
      setExamSubmitting(false);
    }
  };

  // Toggle Exam Live / Closed Status
  const handleToggleExamStatus = async (exam: Exam) => {
    const newStatus = exam.status === "Closed" ? "Live" : "Closed";
    try {
      const res = await fetch(`${API_BASE}/exams/${exam._id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: newStatus }),
      });
      const data = await res.json();
      if (res.ok) {
        showNotification("success", `Exam "${exam.title}" is now ${newStatus}`);
        setExams((prev) =>
          prev.map((e) => (e._id === exam._id ? { ...e, status: newStatus } : e))
        );
      } else {
        showNotification("error", data.message || "Failed to update exam status");
      }
    } catch {
      showNotification("error", "Network error updating exam status");
    }
  };

  // Delete Exam
  const handleDeleteExam = async (id: string, title: string) => {
    if (!window.confirm(`Delete exam "${title}" and all its questions?`)) return;

    try {
      const res = await fetch(`${API_BASE}/exams/${id}`, { method: "DELETE" });
      if (res.ok) {
        showNotification("success", "Exam deleted");
        fetchExams();
        fetchAllQuestions();
        fetchAttempts();
        if (selectedExamId === id) setSelectedExamId("");
      }
    } catch {
      showNotification("error", "Failed to delete exam");
    }
  };

  // Question Form Helpers
  const handleAddOption = () => setOptions([...options, ""]);

  const handleRemoveOption = (index: number) => {
    if (options.length <= 2) {
      showNotification("error", "Minimum 2 options required");
      return;
    }
    const removed = options[index];
    const updated = options.filter((_, i) => i !== index);
    setOptions(updated);
    if (correctAnswer === removed) setCorrectAnswer("");
  };

  const handleOptionChange = (index: number, val: string) => {
    const prev = options[index];
    const updated = [...options];
    updated[index] = val;
    setOptions(updated);
    if (correctAnswer === prev && prev !== "") setCorrectAnswer(val);
  };

  const resetQuestionForm = () => {
    setEditingQuestionId(null);
    setQuestionText("");
    setQuestionType("MCQ");
    setMarks(5);
    setOptions(["", "", "", ""]);
    setCorrectAnswer("");
    setShowAddQuestionModal(false);
  };

  const handleEditQuestion = (q: Question) => {
    setEditingQuestionId(q._id);
    setQuestionText(q.questionText);
    setQuestionType(q.questionType);
    setMarks(q.marks);
    if (q.questionType === "MCQ") {
      setOptions(q.options && q.options.length >= 2 ? [...q.options] : ["", ""]);
      setCorrectAnswer(q.correctAnswer || "");
    } else {
      setOptions(["", "", "", ""]);
      setCorrectAnswer("");
    }
    setShowAddQuestionModal(true);
  };

  const handleSaveQuestion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedExamId) {
      showNotification("error", "Select an exam first");
      return;
    }
    if (!questionText.trim()) {
      showNotification("error", "Question text is required");
      return;
    }

    const numMarks = Number(marks);
    if (isNaN(numMarks) || numMarks <= 0) {
      showNotification("error", "Marks must be at least 1");
      return;
    }

    let payloadOptions: string[] = [];
    let payloadAnswer = "";

    if (questionType === "MCQ") {
      const cleanOpts = options.map((o) => o.trim()).filter((o) => o.length > 0);
      if (cleanOpts.length < 2) {
        showNotification("error", "MCQs need at least 2 options");
        return;
      }
      if (!correctAnswer || !correctAnswer.trim()) {
        showNotification("error", "Select the correct answer");
        return;
      }
      payloadOptions = cleanOpts;
      payloadAnswer = correctAnswer.trim();
    }

    setQuestionSubmitting(true);
    try {
      const url = editingQuestionId
        ? `${API_BASE}/questions/${editingQuestionId}`
        : `${API_BASE}/exams/${selectedExamId}/questions`;
      const method = editingQuestionId ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          questionText: questionText.trim(),
          questionType,
          options: payloadOptions,
          correctAnswer: payloadAnswer,
          marks: numMarks,
        }),
      });

      if (res.ok) {
        showNotification("success", editingQuestionId ? "Question updated" : "Question saved");
        resetQuestionForm();
        fetchQuestionsForExam(selectedExamId);
      } else {
        const err = await res.json();
        showNotification("error", err.message || "Error saving question");
      }
    } catch {
      showNotification("error", "Network error saving question");
    } finally {
      setQuestionSubmitting(false);
    }
  };

  const handleDeleteQuestion = async (questionId: string) => {
    if (!window.confirm("Delete this question?")) return;
    try {
      const res = await fetch(`${API_BASE}/questions/${questionId}`, { method: "DELETE" });
      if (res.ok) {
        showNotification("success", "Question deleted");
        fetchQuestionsForExam(selectedExamId);
      }
    } catch {
      showNotification("error", "Failed to delete question");
    }
  };

  // Multiple Displays Detection Utility
  const checkMultipleDisplays = async (): Promise<boolean> => {
    try {
      // 1. Direct Chrome/Edge property
      if ("isExtended" in window.screen && (window.screen as any).isExtended) {
        return true;
      }
      // 2. Window Management API if supported
      if ("getScreenDetails" in window) {
        // @ts-ignore
        const screenDetails = await window.getScreenDetails().catch(() => null);
        if (screenDetails && screenDetails.screens && screenDetails.screens.length > 1) {
          return true;
        }
      }
    } catch {}
    return false;
  };

  const performDisplayCheck = async () => {
    setDisplayChecking(true);
    const hasMultiple = await checkMultipleDisplays();
    setMultipleDisplaysDetected(hasMultiple);
    setDisplayChecking(false);
    return hasMultiple;
  };

  // Request Live Camera & Microphone Permissions
  const requestMediaPermissions = async (): Promise<boolean> => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: "user" },
        audio: true,
      });
      setMediaStream(stream);
      setCameraPermission("granted");
      setMicPermission("granted");

      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
        previewVideoRef.current.play().catch(() => {});
      }
      return true;
    } catch (err) {
      console.warn("Camera/Mic access denied:", err);
      setCameraPermission("denied");
      setMicPermission("denied");
      showNotification("error", "Camera and microphone access is required for proctoring. Please allow permissions in your browser.");
      return false;
    }
  };

  const captureSnapshot = (): string => {
    const video = previewVideoRef.current || liveVideoRef.current;
    if (!video) return "";
    try {
      const canvas = document.createElement("canvas");
      canvas.width = video.videoWidth || 320;
      canvas.height = video.videoHeight || 240;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
        setCandidateSnapshot(dataUrl);
        return dataUrl;
      }
    } catch {}
    return "";
  };

  const stopMediaStream = () => {
    try {
      if (mediaStream) {
        mediaStream.getTracks().forEach((track) => track.stop());
        setMediaStream(null);
      }
    } catch {}
  };

  // Connect media stream to live proctoring face video in top-left corner
  useEffect(() => {
    if (studentStep === "taking" && mediaStream && liveVideoRef.current) {
      liveVideoRef.current.srcObject = mediaStream;
      liveVideoRef.current.play().catch(() => {});
    }
  }, [studentStep, mediaStream]);

  // Connect media stream to preview video on details page
  useEffect(() => {
    if (studentStep === "details" && mediaStream && previewVideoRef.current) {
      previewVideoRef.current.srcObject = mediaStream;
      previewVideoRef.current.play().catch(() => {});
    }
  }, [studentStep, mediaStream, cameraPermission]);

  // Student Flow Handlers
  const handleStudentSelectExam = (exam: Exam) => {
    if (exam.status === "Closed") {
      showNotification("error", "This exam is currently closed by the faculty.");
      return;
    }
    setStudentSelectedExam(exam);
    setCandidateName("");
    setCandidateRollNo("");
    setCandidateEmail("");
    setStudentAnswers({});
    setStudentResult(null);
    setStudentStep("details");
    performDisplayCheck();
    requestMediaPermissions();
  };

  const handleStartExam = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentSelectedExam) return;
    if (!candidateName.trim() || !candidateRollNo.trim()) {
      showNotification("error", "Name and Roll Number are required");
      return;
    }

    const hasMultiple = await performDisplayCheck();
    if (hasMultiple) {
      showNotification("error", "Multiple displays detected! Disconnect external monitors before starting.");
      return;
    }

    if (cameraPermission !== "granted" || !mediaStream) {
      const granted = await requestMediaPermissions();
      if (!granted) {
        showNotification("error", "Camera and microphone permissions are required for live proctoring.");
        return;
      }
    }

    // Capture verification photo of candidate's face
    captureSnapshot();

    setLoading(true);
    try {
      const res = await fetch(`${API_BASE}/student/exams/${studentSelectedExam._id}/questions`);
      const data = await res.json();
      if (!res.ok) {
        showNotification("error", data.message || "Failed to start exam");
        return;
      }
      if (data.questions && data.questions.length > 0) {
        setStudentQuestions(data.questions);
        setStudentAnswers({});
        setViolationsCount(0);
        setTabSwitchesCount(0);
        setFullscreenExitsCount(0);
        setFaceAbsenceCount(0);
        setMultipleFacesCount(0);
        setPhoneDetected(false);
        setAudioAnomaliesCount(0);
        setAiFaceStatus("loading");
        setAiObjectStatus("ok");
        setAiAudioStatus("ok");
        absenceCounterRef.current = 0;
        noiseCounterRef.current = 0;
        lastAiStrikeTimeRef.current = 0;
        hasSubmittedRef.current = false;
        isAutoSubmittingRef.current = false;
        isTerminatedRef.current = false;
        setProctorWarningModal({ show: false, title: "", message: "", strike: 0 });
        setExamTimeRemaining((studentSelectedExam.duration || 60) * 60);
        setStudentStep("taking");

        // Request Fullscreen
        try {
          if (document.documentElement.requestFullscreen) {
            document.documentElement.requestFullscreen().catch(() => {});
          }
        } catch {}
      } else {
        showNotification("error", "This exam has no questions yet.");
      }
    } catch {
      showNotification("error", "Unable to start exam");
    } finally {
      setLoading(false);
    }
  };

  const submitStudentExamCore = async (reasonNotes?: string) => {
    if (!studentSelectedExam) return;
    if (hasSubmittedRef.current) return; // Atomic single-flight guard: strictly prevent duplicate submissions
    hasSubmittedRef.current = true;
    isTerminatedRef.current = true;
    isAutoSubmittingRef.current = true;
    setStudentSubmitting(true);

    try {
      if (document.fullscreenElement) {
        document.exitFullscreen().catch(() => {});
      }
    } catch {}

    try {
      const answersPayload = studentQuestions.map((q) => ({
        questionId: q._id,
        answer: studentAnswers[q._id] || "",
      }));

      const res = await fetch(`${API_BASE}/exams/${studentSelectedExam._id}/attempts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentName: candidateName.trim(),
          studentRollNo: candidateRollNo.trim(),
          studentEmail: candidateEmail.trim(),
          answers: answersPayload,
          violationsCount,
          tabSwitchesCount,
          fullscreenExitsCount,
          multipleDisplaysDetected,
          candidatePhoto: candidateSnapshot,
          isLiveProctored: true,
          faceAbsenceCount,
          multipleFacesCount,
          phoneDetected,
          audioAnomaliesCount,
          proctorNotes: reasonNotes || (violationsCount > 0 ? `${violationsCount} strike(s) recorded during exam` : "Clean proctoring session"),
        }),
      });

      const data = await res.json();
      if (res.ok && data.attempt) {
        stopMediaStream();
        setStudentResult(data.attempt);
        setStudentStep("result");
        setProctorWarningModal({ show: false, title: "", message: "", strike: 0 });
        fetchAttempts();
      } else {
        showNotification("error", data.message || "Failed to submit exam");
      }
    } catch {
      showNotification("error", "Failed to submit exam");
    } finally {
      setStudentSubmitting(false);
    }
  };

  const handleSubmitStudentExam = async () => {
    if (!studentSelectedExam) return;
    if (!window.confirm("Submit your examination? You cannot change answers after submitting.")) return;
    await submitStudentExamCore();
  };

  const handleAutoSubmitExam = async () => {
    if (!studentSelectedExam || studentStep !== "taking") return;
    await submitStudentExamCore("Auto-submitted: Time expired");
  };

  const handleReEnterFullscreen = () => {
    try {
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch {}
    lastAiStrikeTimeRef.current = Date.now();
    absenceCounterRef.current = 0;
    noiseCounterRef.current = 0;
    setProctorWarningModal((prev) => ({ ...prev, show: false }));
  };

  // Helper to trigger automated AI violations with cooldown and 3-strike enforcement
  const triggerAiViolation = (title: string, message: string, reasonNote: string, isSevere: boolean = false) => {
    if (isTerminatedRef.current || isAutoSubmittingRef.current || hasSubmittedRef.current) return;
    const now = Date.now();
    // 6-second grace cooldown between strikes to allow candidate to rectify
    if (now - lastAiStrikeTimeRef.current < 6000) return;
    lastAiStrikeTimeRef.current = now;

    setViolationsCount((prev) => {
      const next = isSevere ? Math.max(prev + 1, 3) : prev + 1;
      if (next >= 3) {
        isTerminatedRef.current = true;
        isAutoSubmittingRef.current = true;
        setProctorWarningModal({
          show: true,
          title: "Maximum Violations Exceeded!",
          message: `${message} Your exam is being automatically submitted for faculty review.`,
          strike: next,
          isTerminated: true,
        });
        setTimeout(() => {
          submitStudentExamCore(`Auto-submitted: ${reasonNote} (3 strikes)`);
        }, 2000);
      } else {
        setProctorWarningModal({
          show: true,
          title,
          message: `${message} Recorded as Strike ${next} of 3. Three strikes will cause automatic submission.`,
          strike: next,
          isTerminated: false,
        });
      }
      return next;
    });
  };

  // In-Browser AI Proctoring: Load BlazeFace and COCO-SSD Models
  useEffect(() => {
    if (studentStep !== "taking") {
      setAiModelReady(false);
      return;
    }

    let isMounted = true;
    async function loadModels() {
      try {
        await tf.ready();
        if (!faceModelRef.current) {
          faceModelRef.current = await blazeface.load();
        }
        if (!objectModelRef.current) {
          objectModelRef.current = await cocoSsd.load();
        }
        if (isMounted) {
          setAiModelReady(true);
        }
      } catch (err) {
        console.warn("AI proctoring model init error:", err);
      }
    }

    loadModels();
    return () => {
      isMounted = false;
    };
  }, [studentStep]);

  // In-Browser AI Proctoring: Real-time Face Absence, Multiple Faces, and Object Detection
  useEffect(() => {
    if (studentStep !== "taking" || !aiModelReady || !mediaStream) return;

    let scanCycle = 0;
    const intervalId = setInterval(async () => {
      if (isTerminatedRef.current || hasSubmittedRef.current || isAutoSubmittingRef.current) return;
      const video = liveVideoRef.current;
      if (!video || video.readyState < 2) return;

      scanCycle++;

      try {
        // 1. Face Presence & Multiple People Verification (BlazeFace)
        if (faceModelRef.current) {
          const faces = await faceModelRef.current.estimateFaces(video, false);
          if (faces.length === 0) {
            absenceCounterRef.current += 1;
            setAiFaceStatus("absent");
            // If absent for 3 consecutive checks (~4.5 seconds)
            if (absenceCounterRef.current >= 3) {
              setFaceAbsenceCount((prev) => prev + 1);
              triggerAiViolation(
                "⚠️ Candidate Absent / No Face!",
                "No face detected in camera view! Candidate must remain seated and visible throughout the examination.",
                "Candidate absent from camera view"
              );
              absenceCounterRef.current = 0;
            }
          } else if (faces.length > 1) {
            absenceCounterRef.current = 0;
            setAiFaceStatus("multiple");
            setMultipleFacesCount((prev) => prev + 1);
            triggerAiViolation(
              "⚠️ Multiple People Detected!",
              `Detected ${faces.length} faces in camera view! Only the registered student is permitted in the exam area.`,
              `Multiple people detected (${faces.length} faces)`
            );
          } else {
            absenceCounterRef.current = 0;
            setAiFaceStatus("ok");
          }
        }

        // 2. Prohibited Object / Mobile Phone Detection (COCO-SSD, runs every second cycle)
        if (objectModelRef.current && scanCycle % 2 === 0) {
          const predictions = await objectModelRef.current.detect(video);
          const phone = predictions.find((p) => p.class === "cell phone" && p.score >= 0.55);
          if (phone) {
            setPhoneDetected(true);
            setAiObjectStatus("phone");
            triggerAiViolation(
              "⚠️ Mobile Phone Detected!",
              "A mobile phone was detected in camera view! Electronic devices are strictly prohibited during the exam.",
              "Mobile phone detected by AI proctor"
            );
          } else {
            setAiObjectStatus("ok");
          }
        }
      } catch {
        // Video processing transient error
      }
    }, 1500);

    return () => clearInterval(intervalId);
  }, [studentStep, aiModelReady, mediaStream]);

  // In-Browser AI Proctoring: Real-time Audio Frequency & Speech/Whisper Detection (Web Audio API)
  useEffect(() => {
    if (studentStep !== "taking" || !mediaStream) return;

    let audioCtx: AudioContext | null = null;
    let intervalId: any = null;

    try {
      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtxClass) {
        audioCtx = new AudioCtxClass();
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 256;
        const source = audioCtx.createMediaStreamSource(mediaStream);
        source.connect(analyser);

        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);

        intervalId = setInterval(() => {
          if (isTerminatedRef.current || hasSubmittedRef.current || isAutoSubmittingRef.current) return;
          analyser.getByteFrequencyData(dataArray);
          let sum = 0;
          for (let i = 0; i < bufferLength; i++) {
            sum += dataArray[i];
          }
          const avgVolume = sum / bufferLength;

          // Normal human speech or whispering typically averages > 42
          if (avgVolume > 42) {
            noiseCounterRef.current += 1;
            setAiAudioStatus("noisy");
            if (noiseCounterRef.current >= 4) { // Sustained speech for ~2.4 seconds
              setAudioAnomaliesCount((prev) => prev + 1);
              triggerAiViolation(
                "⚠️ Voice / Speech Detected!",
                "Continuous speech or acoustic noise was detected. Please maintain complete silence during the exam.",
                "Speech / acoustic noise anomaly detected"
              );
              noiseCounterRef.current = 0;
            }
          } else {
            noiseCounterRef.current = Math.max(0, noiseCounterRef.current - 1);
            setAiAudioStatus("ok");
          }
        }, 600);
      }
    } catch {}

    return () => {
      if (intervalId) clearInterval(intervalId);
      if (audioCtx && audioCtx.state !== "closed") {
        audioCtx.close().catch(() => {});
      }
    };
  }, [studentStep, mediaStream]);

  // Strict Anti-Cheating & Proctoring Event Listeners
  useEffect(() => {
    if (activeTab !== "Student View" || studentStep !== "taking") return;

    // 1. Block Context Menu (Right Click)
    const handleContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      showNotification("error", "Right-click is disabled during examination.");
    };

    // 2. Block Copy / Cut / Paste
    const handleCopy = (e: ClipboardEvent) => {
      e.preventDefault();
      showNotification("error", "Copying is prohibited during examination.");
    };
    const handleCut = (e: ClipboardEvent) => {
      e.preventDefault();
      showNotification("error", "Cutting content is prohibited during examination.");
    };
    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      showNotification("error", "Pasting external content is prohibited.");
    };

    // 3. Block DevTools & Inspection Shortcuts
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "F12" ||
        (e.ctrlKey && e.shiftKey && ["I", "i", "J", "j", "C", "c"].includes(e.key)) ||
        (e.ctrlKey && ["u", "U"].includes(e.key))
      ) {
        e.preventDefault();
        e.stopPropagation();
        showNotification("error", "Inspection shortcuts are disabled during examination.");
      }
    };

    // 4. Tab Switch & Visibility Change Detection
    const handleVisibilityChange = () => {
      if (isTerminatedRef.current || isAutoSubmittingRef.current || hasSubmittedRef.current) return;
      if (document.hidden) {
        setTabSwitchesCount((prev) => prev + 1);
        setViolationsCount((prev) => {
          const next = prev + 1;
          if (next >= 3) {
            isTerminatedRef.current = true;
            isAutoSubmittingRef.current = true;
            setProctorWarningModal({
              show: true,
              title: "Maximum Violations Exceeded!",
              message: "You switched tabs 3 times. Your exam is being automatically submitted for faculty review.",
              strike: next,
              isTerminated: true,
            });
            setTimeout(() => {
              submitStudentExamCore("Auto-submitted: Exceeded maximum tab switches (3 strikes)");
            }, 2000);
          } else {
            setProctorWarningModal({
              show: true,
              title: "⚠️ Tab Switch Detected!",
              message: `You navigated away from the exam window. This violation has been recorded as Strike ${next} of 3. Three strikes will cause automatic submission.`,
              strike: next,
              isTerminated: false,
            });
          }
          return next;
        });
      }
    };

    // 5. Fullscreen Exit Detection
    const handleFullscreenChange = () => {
      if (isTerminatedRef.current || isAutoSubmittingRef.current || hasSubmittedRef.current) return;
      if (!document.fullscreenElement && studentStep === "taking") {
        setFullscreenExitsCount((prev) => prev + 1);
        setViolationsCount((prev) => {
          const next = prev + 1;
          if (next >= 3) {
            isTerminatedRef.current = true;
            isAutoSubmittingRef.current = true;
            setProctorWarningModal({
              show: true,
              title: "Maximum Violations Exceeded!",
              message: "You exited fullscreen multiple times. Your exam is being automatically submitted for faculty review.",
              strike: next,
              isTerminated: true,
            });
            setTimeout(() => {
              submitStudentExamCore("Auto-submitted: Exceeded maximum fullscreen exits (3 strikes)");
            }, 2000);
          } else {
            setProctorWarningModal({
              show: true,
              title: "⚠️ Fullscreen Exited!",
              message: `Fullscreen mode is required for this examination. This has been logged as Strike ${next} of 3. Click below to return to fullscreen.`,
              strike: next,
              isTerminated: false,
            });
          }
          return next;
        });
      }
    };

    // 6. Navigation / Reload Prevention
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };

    // 7. Multiple Displays / Monitor Connection Detection
    let screenDetailsObj: any = null;
    const handleDisplayChange = () => {
      if (isTerminatedRef.current || isAutoSubmittingRef.current || hasSubmittedRef.current) return;
      // @ts-ignore
      const isExt = ("isExtended" in window.screen && window.screen.isExtended) || (screenDetailsObj && screenDetailsObj.screens && screenDetailsObj.screens.length > 1);
      if (isExt) {
        setMultipleDisplaysDetected(true);
        setViolationsCount((prev) => {
          const next = prev + 1;
          if (next >= 3) {
            isTerminatedRef.current = true;
            isAutoSubmittingRef.current = true;
            setProctorWarningModal({
              show: true,
              title: "Maximum Violations Exceeded!",
              message: "An external monitor was connected during the test. Your exam is being automatically submitted for faculty review.",
              strike: next,
              isTerminated: true,
            });
            setTimeout(() => {
              submitStudentExamCore("Auto-submitted: External monitor connection detected (3 strikes)");
            }, 2000);
          } else {
            setProctorWarningModal({
              show: true,
              title: "⚠️ Multiple Displays Connected!",
              message: "An external monitor / HDMI connection was detected during your active examination. External displays are strictly prohibited. Strike " + next + " of 3.",
              strike: next,
              isTerminated: false,
            });
          }
          return next;
        });
      }
    };

    if ("getScreenDetails" in window) {
      // @ts-ignore
      window.getScreenDetails().then((details: any) => {
        screenDetailsObj = details;
        if (details) {
          details.addEventListener("screenschange", handleDisplayChange);
        }
      }).catch(() => {});
    }

    // @ts-ignore
    if ("screen" in window && window.screen.addEventListener) {
      // @ts-ignore
      window.screen.addEventListener("change", handleDisplayChange);
    }

    document.addEventListener("contextmenu", handleContextMenu);
    document.addEventListener("copy", handleCopy);
    document.addEventListener("cut", handleCut);
    document.addEventListener("paste", handlePaste);
    window.addEventListener("keydown", handleKeyDown);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    window.addEventListener("beforeunload", handleBeforeUnload);

    return () => {
      document.removeEventListener("contextmenu", handleContextMenu);
      document.removeEventListener("copy", handleCopy);
      document.removeEventListener("cut", handleCut);
      document.removeEventListener("paste", handlePaste);
      window.removeEventListener("keydown", handleKeyDown);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      window.removeEventListener("beforeunload", handleBeforeUnload);
      if (screenDetailsObj) {
        screenDetailsObj.removeEventListener("screenschange", handleDisplayChange);
      }
      // @ts-ignore
      if ("screen" in window && window.screen.removeEventListener) {
        // @ts-ignore
        window.screen.removeEventListener("change", handleDisplayChange);
      }
    };
  }, [activeTab, studentStep, studentSelectedExam, studentQuestions, studentAnswers, candidateName, candidateRollNo, violationsCount]);

  const selectedExam = exams.find((e) => e._id === selectedExamId);

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans flex flex-col">
      {/* Simple, Clean Top Navigation Bar */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          {/* Logo / Brand */}
          <div className="flex items-center gap-6">
            <div className="flex items-center gap-2 cursor-pointer" onClick={() => setActiveTab("Dashboard")}>
              <span className="w-8 h-8 rounded-lg bg-yellow-400 flex items-center justify-center font-bold text-black text-lg shadow-sm">
                C
              </span>
              <span className="font-bold text-xl tracking-tight text-gray-900">CampusOS</span>
            </div>

            {/* Back button */}
            <button
              type="button"
              onClick={handleBack}
              disabled={
                !canGoBack ||
                (activeTab === "Student View" &&
                  (studentStep === "taking" || studentStep === "result"))
              }
              className="flex items-center gap-2 px-3 py-2 text-sm font-semibold rounded-lg
                text-gray-600 hover:text-gray-900 hover:bg-gray-100
                disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent
                transition-colors"
              aria-label="Go back to the previous screen"
            >
              <span aria-hidden="true">←</span>
              <span>Back</span>
            </button>

            {/* Main Clean Navigation Tabs */}
            <nav className="hidden md:flex items-center space-x-1">
              {[
                { id: "Dashboard", label: "Dashboard" },
                { id: "Exams", label: "Exams" },
                { id: "Question Bank", label: "Question Bank" },
                { id: "Results", label: "Results" },
              ].map((tab) => (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`px-3.5 py-2 text-sm font-semibold rounded-lg transition-colors ${
                    activeTab === tab.id
                      ? "bg-gray-100 text-gray-900"
                      : "text-gray-600 hover:text-gray-900 hover:bg-gray-50"
                  }`}
                >
                  {tab.label}
                  {tab.id === "Results" && attempts.length > 0 && (
                    <span className="ml-1.5 px-1.5 py-0.5 text-xs bg-gray-200 text-gray-700 rounded-full font-bold">
                      {attempts.length}
                    </span>
                  )}
                </button>
              ))}
            </nav>
          </div>

          {/* Student View Action Button */}
          <div className="flex items-center gap-3">
            <button
              onClick={() => {
                setActiveTab("Student View");
                setStudentStep("list");
              }}
              className={`px-4 py-2 text-sm font-bold rounded-lg transition-all flex items-center gap-2 ${
                activeTab === "Student View"
                  ? "bg-yellow-400 text-black shadow-sm"
                  : "bg-gray-900 text-white hover:bg-gray-800"
              }`}
            >
              <span>🎓</span>
              <span>Student Exam Portal</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
        {/* Simple Notification Toast */}
        {notification && (
          <div
            className={`mb-6 p-4 rounded-xl text-sm font-medium flex items-center justify-between shadow-sm border ${
              notification.type === "success"
                ? "bg-green-50 border-green-200 text-green-800"
                : "bg-red-50 border-red-200 text-red-800"
            }`}
          >
            <span>{notification.message}</span>
            <button onClick={() => setNotification(null)} className="ml-4 font-bold text-gray-400 hover:text-gray-700">
              ✕
            </button>
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* 1. DASHBOARD TAB */}
        {/* ------------------------------------------------------------ */}
        {activeTab === "Dashboard" && (
          <div className="space-y-8">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">Faculty Dashboard</h2>
              <p className="text-sm text-gray-500 mt-0.5">Overview of active exams, question bank, and student test submissions.</p>
            </div>

            {/* Clean Metric Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div
                onClick={() => setActiveTab("Exams")}
                className="bg-white p-5 rounded-xl border border-gray-200 hover:border-gray-300 cursor-pointer shadow-sm transition-all"
              >
                <div className="flex items-center justify-between text-gray-500 text-xs font-bold uppercase">
                  <span>Total Exams</span>
                  <span className="text-lg">📝</span>
                </div>
                <div className="text-3xl font-extrabold text-gray-900 mt-2">{exams.length}</div>
              </div>

              <div
                onClick={() => setActiveTab("Exams")}
                className="bg-white p-5 rounded-xl border border-gray-200 hover:border-gray-300 cursor-pointer shadow-sm transition-all"
              >
                <div className="flex items-center justify-between text-gray-500 text-xs font-bold uppercase">
                  <span>Live Exams</span>
                  <span className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse"></span>
                </div>
                <div className="text-3xl font-extrabold text-green-700 mt-2">
                  {exams.filter((e) => e.status !== "Closed").length}
                </div>
              </div>

              <div
                onClick={() => setActiveTab("Exams")}
                className="bg-white p-5 rounded-xl border border-gray-200 hover:border-gray-300 cursor-pointer shadow-sm transition-all"
              >
                <div className="flex items-center justify-between text-gray-500 text-xs font-bold uppercase">
                  <span>Closed Exams</span>
                  <span className="w-2.5 h-2.5 rounded-full bg-red-400"></span>
                </div>
                <div className="text-3xl font-extrabold text-gray-600 mt-2">
                  {exams.filter((e) => e.status === "Closed").length}
                </div>
              </div>

              <div
                onClick={() => setActiveTab("Results")}
                className="bg-white p-5 rounded-xl border border-gray-200 hover:border-gray-300 cursor-pointer shadow-sm transition-all"
              >
                <div className="flex items-center justify-between text-gray-500 text-xs font-bold uppercase">
                  <span>Submissions</span>
                  <span className="text-lg">🎓</span>
                </div>
                <div className="text-3xl font-extrabold text-gray-900 mt-2">{attempts.length}</div>
              </div>
            </div>

            {/* Quick Actions Bar */}
            <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div>
                <h3 className="font-bold text-gray-900">Quick Actions</h3>
                <p className="text-xs text-gray-500 mt-0.5">Create exams manually or use AI to extract questions from a question paper PDF.</p>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  onClick={() => setShowAiExamModal(true)}
                  className="bg-black text-white hover:bg-gray-800 px-4 py-2 text-sm font-bold rounded-lg transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <span>✨</span>
                  <span>AI Generate from PDF</span>
                </button>

                <button
                  onClick={() => setShowCreateExamModal(true)}
                  className="bg-yellow-400 text-black hover:bg-yellow-500 px-4 py-2 text-sm font-bold rounded-lg transition-colors"
                >
                  + Create Exam
                </button>

                <button
                  onClick={() => setActiveTab("Question Bank")}
                  className="border border-gray-300 hover:bg-gray-50 text-gray-700 px-4 py-2 text-sm font-semibold rounded-lg transition-colors"
                >
                  Manage Questions
                </button>
              </div>
            </div>

            {/* Recent Exams Table */}
            <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between">
                <h3 className="font-bold text-gray-900">Active Exams</h3>
                <button onClick={() => setActiveTab("Exams")} className="text-xs font-semibold text-blue-600 hover:underline">
                  View all →
                </button>
              </div>

              {exams.length === 0 ? (
                <div className="p-8 text-center text-gray-500 text-sm">
                  No exams yet. Click <b>"+ Create Exam"</b> or <b>"AI Generate from PDF"</b> above to get started.
                </div>
              ) : (
                <div className="divide-y divide-gray-100">
                  {exams.slice(0, 5).map((exam) => {
                    const isClosed = exam.status === "Closed";
                    return (
                      <div key={exam._id} className="p-4 sm:px-6 flex items-center justify-between hover:bg-gray-50 transition-colors">
                        <div>
                          <div className="flex items-center gap-2">
                            <h4 className="font-bold text-gray-900 text-sm">{exam.title}</h4>
                            {isClosed ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                                ● Closed
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700 border border-green-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span> Live
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-gray-500 mt-0.5">
                            {exam.course} • {exam.duration} mins • {exam.totalMarks} Marks
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          {isClosed ? (
                            <button
                              onClick={() => handleToggleExamStatus(exam)}
                              className="px-2.5 py-1 text-xs font-bold text-white bg-green-600 hover:bg-green-700 rounded-md transition-colors"
                              title="Make this exam live for students"
                            >
                              🟢 Make Live
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleExamStatus(exam)}
                              className="px-2.5 py-1 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-red-50 hover:text-red-700 border border-gray-200 rounded-md transition-colors"
                              title="Close this exam to prevent submissions"
                            >
                              🔴 Close
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setSelectedExamId(exam._id);
                              setActiveTab("Question Bank");
                            }}
                            className="px-3 py-1 text-xs font-bold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-md"
                          >
                            Questions
                          </button>
                          <button
                            onClick={() => {
                              handleStudentSelectExam(exam);
                              setActiveTab("Student View");
                            }}
                            disabled={isClosed}
                            className={`px-3 py-1 text-xs font-bold rounded-md ${
                              isClosed
                                ? "bg-gray-100 text-gray-400 cursor-not-allowed"
                                : "text-black bg-yellow-400 hover:bg-yellow-500"
                            }`}
                          >
                            {isClosed ? "Closed" : "Test as Student"}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* 2. EXAMS TAB */}
        {/* ------------------------------------------------------------ */}
        {activeTab === "Exams" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-gray-900">Exams</h2>
                <p className="text-sm text-gray-500 mt-0.5">Create, view, and organize examination papers.</p>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  onClick={() => setShowAiExamModal(true)}
                  className="bg-black text-white hover:bg-gray-800 px-4 py-2 text-sm font-bold rounded-lg transition-colors flex items-center gap-1.5 shadow-sm"
                >
                  <span>✨</span>
                  <span>AI Generate from PDF</span>
                </button>
                <button
                  onClick={() => setShowCreateExamModal(true)}
                  className="bg-yellow-400 hover:bg-yellow-500 text-black px-4 py-2 text-sm font-bold rounded-lg transition-colors"
                >
                  + Create Exam
                </button>
              </div>
            </div>

            {/* Simple Clean Exams Grid */}
            {exams.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm">
                <span className="text-4xl block mb-2">📝</span>
                <h3 className="font-bold text-gray-900 text-lg">No exams created yet</h3>
                <p className="text-sm text-gray-500 max-w-sm mx-auto mt-1 mb-4">
                  Create your first exam manually or upload a question paper PDF for instant AI extraction.
                </p>
                <button
                  onClick={() => setShowCreateExamModal(true)}
                  className="bg-yellow-400 hover:bg-yellow-500 text-black px-5 py-2 text-sm font-bold rounded-lg"
                >
                  Create New Exam
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {exams.map((exam) => {
                  const isClosed = exam.status === "Closed";
                  return (
                    <div
                      key={exam._id}
                      className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm flex flex-col justify-between hover:border-gray-300 transition-all"
                    >
                      <div>
                        <div className="flex items-center justify-between mb-2">
                          <span className="text-xs font-bold uppercase tracking-wider text-gray-500 bg-gray-100 px-2.5 py-0.5 rounded">
                            {exam.course || "General"}
                          </span>
                          <div className="flex items-center gap-2">
                            <span className="text-xs text-gray-400">{exam.duration} mins</span>
                            {isClosed ? (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-red-500"></span> Closed
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700 border border-green-200">
                                <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span> Live
                              </span>
                            )}
                          </div>
                        </div>

                        <h3 className="font-bold text-gray-900 text-base mb-1">{exam.title}</h3>
                        {exam.description && <p className="text-xs text-gray-500 line-clamp-2 mb-3">{exam.description}</p>}

                        <div className="text-xs text-gray-600 bg-gray-50 p-2.5 rounded-lg mb-4 flex items-center justify-between">
                          <span>Max Score: <b className="text-gray-900">{exam.totalMarks} Marks</b></span>
                          <span className={isClosed ? "text-red-600 font-bold" : "text-green-600 font-bold"}>
                            {isClosed ? "Submissions Closed" : "Open for Students"}
                          </span>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-gray-100 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2">
                          {isClosed ? (
                            <button
                              onClick={() => handleToggleExamStatus(exam)}
                              className="text-xs font-bold text-white bg-green-600 hover:bg-green-700 px-3 py-1.5 rounded-md flex-1 text-center flex items-center justify-center gap-1 shadow-sm transition-colors"
                              title="Make exam live for students"
                            >
                              <span>🟢</span> Make Live
                            </button>
                          ) : (
                            <button
                              onClick={() => handleToggleExamStatus(exam)}
                              className="text-xs font-bold text-gray-700 bg-gray-100 hover:bg-red-50 hover:text-red-700 border border-gray-200 px-3 py-1.5 rounded-md flex-1 text-center flex items-center justify-center gap-1 transition-colors"
                              title="Close exam to prevent new submissions"
                            >
                              <span>🔴</span> Close Exam
                            </button>
                          )}
                          <button
                            onClick={() => {
                              setSelectedExamId(exam._id);
                              setActiveTab("Question Bank");
                            }}
                            className="text-xs font-bold text-gray-800 bg-gray-100 hover:bg-gray-200 px-3 py-1.5 rounded-md text-center"
                          >
                            Questions
                          </button>
                          <button
                            onClick={() => handleDeleteExam(exam._id, exam.title)}
                            className="text-xs font-bold text-red-600 hover:bg-red-50 p-1.5 rounded-md"
                            title="Delete Exam"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* 3. QUESTION BANK TAB */}
        {/* ------------------------------------------------------------ */}
        {activeTab === "Question Bank" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-gray-900">Question Bank</h2>
                <p className="text-sm text-gray-500 mt-0.5">Manage questions associated with each exam.</p>
              </div>

              {selectedExamId && (
                <div className="flex items-center gap-2.5">
                  <button
                    onClick={() => setShowAiImportModal(true)}
                    className="bg-black text-white hover:bg-gray-800 px-3.5 py-2 text-xs font-bold rounded-lg flex items-center gap-1.5 shadow-sm"
                  >
                    <span>✨</span>
                    <span>AI Import from PDF</span>
                  </button>
                  <button
                    onClick={() => {
                      resetQuestionForm();
                      setShowAddQuestionModal(true);
                    }}
                    className="bg-yellow-400 hover:bg-yellow-500 text-black px-4 py-2 text-xs font-bold rounded-lg"
                  >
                    + Add Question
                  </button>
                </div>
              )}
            </div>

            {/* Exam Selector Dropdown Bar */}
            <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-1 min-w-[240px]">
                <label className="text-xs font-bold text-gray-700 whitespace-nowrap">Target Exam:</label>
                {exams.length === 0 ? (
                  <span className="text-xs text-gray-400">No exams created yet</span>
                ) : (
                  <select
                    value={selectedExamId}
                    onChange={(e) => {
                      setSelectedExamId(e.target.value);
                      resetQuestionForm();
                    }}
                    className="border border-gray-300 rounded-lg p-2 text-sm font-semibold bg-white text-gray-900 focus:outline-none focus:border-yellow-400 flex-1 max-w-md"
                  >
                    {exams.map((exam) => (
                      <option key={exam._id} value={exam._id}>
                        {exam.title} ({exam.course || "General"})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              {selectedExam && (
                <div className="text-xs text-gray-500 flex items-center gap-3">
                  <span>Questions: <b className="text-gray-900">{questions.length}</b></span>
                  <span>Duration: <b className="text-gray-900">{selectedExam.duration}m</b></span>
                  <span>Total: <b className="text-gray-900">{selectedExam.totalMarks} Marks</b></span>
                </div>
              )}
            </div>

            {/* Question List */}
            {selectedExamId ? (
              <div className="space-y-3">
                {loading ? (
                  <div className="p-8 text-center text-gray-500 text-sm">Loading questions...</div>
                ) : questions.length === 0 ? (
                  <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm">
                    <p className="font-bold text-gray-800 text-base mb-1">No questions added yet</p>
                    <p className="text-xs text-gray-500 mb-4">Click below to add a question or import directly from a PDF question paper.</p>
                    <div className="flex justify-center gap-2">
                      <button
                        onClick={() => setShowAddQuestionModal(true)}
                        className="bg-yellow-400 hover:bg-yellow-500 text-black px-4 py-2 text-xs font-bold rounded-lg"
                      >
                        + Add Question
                      </button>
                      <button
                        onClick={() => setShowAiImportModal(true)}
                        className="bg-black hover:bg-gray-800 text-white px-4 py-2 text-xs font-bold rounded-lg flex items-center gap-1"
                      >
                        <span>✨</span> AI Import PDF
                      </button>
                    </div>
                  </div>
                ) : (
                  questions.map((q, idx) => (
                    <div key={q._id} className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm hover:border-gray-300 transition-colors">
                      <div className="flex items-start justify-between gap-4">
                        <div className="space-y-2 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-xs text-gray-700 bg-gray-100 px-2 py-0.5 rounded">
                              Q{idx + 1}
                            </span>
                            <span className={`text-xs px-2 py-0.5 rounded font-semibold ${q.questionType === "MCQ" ? "bg-purple-50 text-purple-700" : "bg-amber-50 text-amber-700"}`}>
                              {q.questionType}
                            </span>
                            <span className="text-xs bg-blue-50 text-blue-700 px-2 py-0.5 rounded font-semibold">
                              {q.marks} {q.marks === 1 ? "Mark" : "Marks"}
                            </span>
                          </div>

                          <p className="text-sm font-semibold text-gray-900 whitespace-pre-wrap">{q.questionText}</p>

                          {q.questionType === "MCQ" && q.options && q.options.length > 0 && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                              {q.options.map((opt, optIdx) => {
                                const isCorrect = opt === q.correctAnswer;
                                return (
                                  <div
                                    key={optIdx}
                                    className={`px-3 py-1.5 rounded-lg text-xs flex items-center justify-between border ${
                                      isCorrect
                                        ? "bg-green-50 border-green-200 text-green-900 font-medium"
                                        : "bg-gray-50 border-gray-200 text-gray-700"
                                    }`}
                                  >
                                    <span><b>{String.fromCharCode(65 + optIdx)}.</b> {opt}</span>
                                    {isCorrect && <span className="text-[11px] font-bold text-green-700">✓ Correct</span>}
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => handleEditQuestion(q)}
                            className="text-xs text-gray-600 hover:text-gray-900 p-1.5 hover:bg-gray-100 rounded"
                            title="Edit"
                          >
                            ✏️
                          </button>
                          <button
                            onClick={() => handleDeleteQuestion(q._id)}
                            className="text-xs text-red-600 hover:text-red-800 p-1.5 hover:bg-red-50 rounded"
                            title="Delete"
                          >
                            ✕
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 p-12 text-center text-gray-500 text-sm">
                Create an exam first to manage its question bank.
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* 4. RESULTS TAB (Faculty Submissions View) */}
        {/* ------------------------------------------------------------ */}
        {activeTab === "Results" && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold text-gray-900">Student Results</h2>
                <p className="text-sm text-gray-500 mt-0.5">Candidate submissions and auto-evaluated test scores.</p>
              </div>

              <span className="text-xs font-bold text-gray-600 bg-white border border-gray-200 px-3 py-1.5 rounded-lg shadow-sm">
                Total Submissions: {attempts.length}
              </span>
            </div>

            {attempts.length === 0 ? (
              <div className="bg-white rounded-xl border border-gray-200 p-12 text-center shadow-sm">
                <span className="text-4xl block mb-2">📋</span>
                <h3 className="font-bold text-gray-900 text-base mb-1">No test submissions yet</h3>
                <p className="text-xs text-gray-500 max-w-sm mx-auto mb-4">
                  Switch to the Student Portal to test taking an exam. Submissions will immediately appear here.
                </p>
                <button
                  onClick={() => {
                    setActiveTab("Student View");
                    setStudentStep("list");
                  }}
                  className="bg-yellow-400 hover:bg-yellow-500 text-black px-4 py-2 text-xs font-bold rounded-lg"
                >
                  Open Student Exam Portal →
                </button>
              </div>
            ) : (
              <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs sm:text-sm">
                    <thead className="bg-gray-50 text-xs uppercase text-gray-600 border-b border-gray-100">
                      <tr>
                        <th className="px-5 py-3">Student Name</th>
                        <th className="px-5 py-3">Roll No</th>
                        <th className="px-5 py-3">Exam</th>
                        <th className="px-5 py-3">Score</th>
                        <th className="px-5 py-3">Percentage</th>
                        <th className="px-5 py-3">Proctoring</th>
                        <th className="px-5 py-3">Submitted</th>
                        <th className="px-5 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {attempts.map((att) => (
                        <tr key={att._id} className="hover:bg-gray-50 transition-colors">
                          <td className="px-5 py-3.5 font-bold text-gray-900">{att.studentName}</td>
                          <td className="px-5 py-3.5 font-mono text-xs text-gray-600">{att.studentRollNo}</td>
                          <td className="px-5 py-3.5 text-gray-800">
                            <span>{att.examTitle}</span>
                            <span className="block text-[11px] text-gray-400">{att.course}</span>
                          </td>
                          <td className="px-5 py-3.5 font-bold text-gray-900">
                            {att.totalScore} / {att.totalMaxMarks}
                          </td>
                          <td className="px-5 py-3.5">
                            <span
                              className={`px-2 py-0.5 rounded text-xs font-bold ${
                                att.percentage >= 75
                                  ? "bg-green-50 text-green-700"
                                  : att.percentage >= 50
                                  ? "bg-blue-50 text-blue-700"
                                  : "bg-red-50 text-red-700"
                              }`}
                            >
                              {att.percentage}%
                            </span>
                          </td>
                          <td className="px-5 py-3.5">
                            {att.isFlagged || (att.violationsCount && att.violationsCount > 0) || att.multipleDisplaysDetected || att.phoneDetected || (att.multipleFacesCount && att.multipleFacesCount > 0) ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold bg-red-100 text-red-800 border border-red-200">
                                ⚠️ Flagged ({att.violationsCount || 0} strikes{att.multipleDisplaysDetected ? " • Dual Screen" : ""}{att.phoneDetected ? " • Phone" : ""}{att.multipleFacesCount ? " • Multi-Face" : ""})
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold bg-green-50 text-green-700 border border-green-200">
                                ✓ Clean
                              </span>
                            )}
                          </td>
                          <td className="px-5 py-3.5 text-xs text-gray-500">
                            {new Date(att.submittedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="px-5 py-3.5 text-right">
                            <button
                              onClick={() => setSelectedAttemptForView(att)}
                              className="text-xs font-bold text-blue-600 hover:text-blue-800 bg-blue-50 hover:bg-blue-100 px-3 py-1.5 rounded-md"
                            >
                              View Answers
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* 5. STUDENT VIEW TAB (Simple, Clean Test Taking Flow) */}
        {/* ------------------------------------------------------------ */}
        {activeTab === "Student View" && (
          <div className="max-w-3xl mx-auto space-y-6">
            {/* Step 1: Exams List */}
            {studentStep === "list" && (
              <div className="space-y-4">
                <div>
                  <h2 className="text-2xl font-bold text-gray-900">Student Portal: Available Exams</h2>
                  <p className="text-sm text-gray-500 mt-0.5">Choose an exam to begin your test.</p>
                </div>

                {exams.length === 0 ? (
                  <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
                    <p className="text-sm text-gray-500">No exams available right now.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {exams.map((exam) => {
                      const isClosed = exam.status === "Closed";
                      return (
                        <div
                          key={exam._id}
                          className={`bg-white p-5 rounded-xl border shadow-sm flex items-center justify-between gap-4 transition-all ${
                            isClosed ? "border-gray-200 bg-gray-50/60" : "border-gray-200 hover:border-gray-300"
                          }`}
                        >
                          <div>
                            <div className="flex items-center gap-2 mb-1">
                              <span className="text-xs font-bold uppercase text-gray-400">{exam.course || "General"}</span>
                              {isClosed ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                                  ● CLOSED
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-700 border border-green-200">
                                  <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span> LIVE
                                </span>
                              )}
                            </div>
                            <h3 className="font-bold text-base text-gray-900">{exam.title}</h3>
                            <p className="text-xs text-gray-500 mt-0.5">
                              Duration: {exam.duration} Minutes • Total Marks: {exam.totalMarks}
                            </p>
                            {isClosed && (
                              <p className="text-xs text-red-600 font-medium mt-1">
                                Submissions are currently closed for this exam.
                              </p>
                            )}
                          </div>
                          <div>
                            {isClosed ? (
                              <button
                                disabled
                                className="bg-gray-200 text-gray-400 px-5 py-2 rounded-lg text-sm font-bold cursor-not-allowed"
                                title="Exam closed by faculty"
                              >
                                Closed
                              </button>
                            ) : (
                              <button
                                onClick={() => handleStudentSelectExam(exam)}
                                className="bg-yellow-400 hover:bg-yellow-500 text-black px-5 py-2 rounded-lg text-sm font-bold shadow-sm"
                              >
                                Start Exam →
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Step 2: Student Details Entry */}
            {studentStep === "details" && studentSelectedExam && (
              <div className="bg-white p-8 rounded-xl border border-gray-200 shadow-sm max-w-lg mx-auto">
                <button
                  onClick={() => setStudentStep("list")}
                  className="text-xs text-gray-500 hover:text-gray-900 mb-4 inline-block font-semibold"
                >
                  ← Back to exams
                </button>

                <h3 className="text-xl font-bold text-gray-900 mb-1">Enter Your Student Details</h3>
                <p className="text-xs text-gray-500 mb-6">Exam: <b>{studentSelectedExam.title}</b></p>

                <form onSubmit={handleStartExam} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                      Full Name <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. Alex Johnson"
                      value={candidateName}
                      onChange={(e) => setCandidateName(e.target.value)}
                      required
                      className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                      Roll Number / Reg ID <span className="text-red-500">*</span>
                    </label>
                    <input
                      type="text"
                      placeholder="e.g. CS2026-042"
                      value={candidateRollNo}
                      onChange={(e) => setCandidateRollNo(e.target.value)}
                      required
                      className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1">
                      Email Address (Optional)
                    </label>
                    <input
                      type="email"
                      placeholder="e.g. alex@campus.edu"
                      value={candidateEmail}
                      onChange={(e) => setCandidateEmail(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                    />
                  </div>

                  {/* Live Camera & Audio Proctoring Setup */}
                  <div className="p-4 rounded-xl border border-gray-200 bg-gray-50 space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-lg">🎥</span>
                        <div>
                          <h4 className="font-bold text-xs text-gray-900 uppercase">Live Video & Audio Proctoring</h4>
                          <p className="text-[11px] text-gray-500">Camera and microphone access is required</p>
                        </div>
                      </div>
                      {cameraPermission === "granted" && micPermission === "granted" ? (
                        <span className="inline-flex items-center gap-1 text-xs font-bold px-2 py-0.5 rounded-full bg-green-100 text-green-800 border border-green-200">
                          <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span> Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={requestMediaPermissions}
                          className="text-xs font-bold bg-black text-white hover:bg-gray-800 px-3 py-1 rounded-lg shadow-sm"
                        >
                          Enable Camera & Mic
                        </button>
                      )}
                    </div>

                    {/* Live Preview Box */}
                    {cameraPermission === "granted" ? (
                      <div className="relative w-full h-44 rounded-xl overflow-hidden bg-black border border-gray-300 shadow-inner">
                        <video
                          ref={previewVideoRef}
                          autoPlay
                          playsInline
                          muted
                          className="w-full h-full object-cover transform scale-x-[-1]"
                        />
                        <div className="absolute bottom-2 left-2 flex items-center gap-2 bg-black/60 backdrop-blur-sm px-2 py-1 rounded-md text-[11px] text-white">
                          <span className="text-green-400 font-bold">✓ Camera Active</span>
                          <span>•</span>
                          <span className="text-green-400 font-bold">✓ Audio Active</span>
                        </div>
                      </div>
                    ) : (
                      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 space-y-2">
                        <p className="font-semibold">⚠️ Camera and audio permissions are required to take this test.</p>
                        <p className="text-[11px] text-amber-700">Click below to allow camera & microphone access in your browser.</p>
                        <button
                          type="button"
                          onClick={requestMediaPermissions}
                          className="bg-yellow-400 hover:bg-yellow-500 text-black px-4 py-1.5 rounded-lg font-bold text-xs shadow-sm"
                        >
                          Allow Camera & Audio Access
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Pre-Exam Display / Monitor Check */}
                  <div
                    className={`p-3.5 rounded-xl border text-xs ${
                      multipleDisplaysDetected
                        ? "bg-red-50 border-red-300 text-red-900"
                        : "bg-green-50 border-green-200 text-green-900"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold flex items-center gap-1.5">
                        {multipleDisplaysDetected
                          ? "⚠️ Multiple Displays Detected!"
                          : "✓ Display Check: Single Screen Verified"}
                      </span>
                      <button
                        type="button"
                        onClick={performDisplayCheck}
                        disabled={displayChecking}
                        className="text-[11px] font-bold text-blue-700 hover:underline bg-white px-2.5 py-0.5 rounded border border-gray-200"
                      >
                        {displayChecking ? "Checking..." : "Re-scan Displays"}
                      </button>
                    </div>
                    {multipleDisplaysDetected ? (
                      <p className="mt-1 text-red-700 font-semibold leading-relaxed">
                        External monitors, HDMI screens, or dual-display setups are not permitted. Please disconnect secondary displays to start the exam.
                      </p>
                    ) : (
                      <p className="mt-1 text-gray-600">
                        Only 1 screen is detected. Secondary/extended displays are blocked.
                      </p>
                    )}
                  </div>

                  <div className="pt-2 flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setStudentStep("list")}
                      className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={loading || multipleDisplaysDetected || cameraPermission !== "granted"}
                      className="bg-yellow-400 hover:bg-yellow-500 text-black px-6 py-2 text-sm font-bold rounded-lg shadow-sm disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {loading
                        ? "Loading..."
                        : cameraPermission !== "granted"
                        ? "Enable Camera & Mic to Start"
                        : multipleDisplaysDetected
                        ? "Disconnect Screen to Start"
                        : "Start Test Now →"}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* Step 3: Taking Exam (Strict Anti-Cheating Mode) */}
            {studentStep === "taking" && studentSelectedExam && (
              <div className="space-y-6 select-none" onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()}>
                {/* Live Camera Face Stream in Top-Left Corner with Real-time AI Proctoring HUD */}
                <div className="fixed top-20 left-4 z-40 w-48 h-36 sm:w-56 sm:h-42 bg-black rounded-2xl shadow-2xl border-2 border-red-500 overflow-hidden flex flex-col select-none">
                  <div className="relative w-full h-full bg-black">
                    <video
                      ref={liveVideoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover transform scale-x-[-1]"
                    />

                    {/* Top Live Badges */}
                    <div className="absolute top-2 left-2 right-2 flex items-center justify-between pointer-events-none">
                      <div className="flex items-center gap-1.5 bg-black/80 backdrop-blur-md px-2 py-0.5 rounded-full border border-red-500/50">
                        <span className="w-2 h-2 rounded-full bg-red-500 animate-ping"></span>
                        <span className="text-[9px] font-extrabold text-white tracking-wider">LIVE PROCTOR</span>
                      </div>
                      <div className={`flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[9px] font-bold ${
                        aiModelReady ? "bg-emerald-950/80 text-emerald-300 border-emerald-500/50" : "bg-yellow-950/80 text-yellow-300 border-yellow-500/50"
                      }`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${aiModelReady ? "bg-emerald-400 animate-pulse" : "bg-yellow-400"}`}></span>
                        <span>{aiModelReady ? "AI GUARD" : "LOADING AI"}</span>
                      </div>
                    </div>

                    {/* AI Telemetry Real-time HUD */}
                    {aiModelReady && (
                      <div className="absolute top-9 left-2 right-2 flex items-center justify-between gap-1 pointer-events-none text-[8.5px] font-bold">
                        <span className={`px-1.5 py-0.5 rounded backdrop-blur-md ${
                          aiFaceStatus === "ok"
                            ? "bg-black/60 text-emerald-300 border border-emerald-500/30"
                            : "bg-red-600/90 text-white animate-pulse"
                        }`}>
                          {aiFaceStatus === "ok" ? "👤 1 Face" : aiFaceStatus === "absent" ? "⚠️ No Face" : "⚠️ Multi-Face"}
                        </span>

                        {aiObjectStatus === "phone" && (
                          <span className="px-1.5 py-0.5 rounded bg-red-600 text-white animate-bounce shadow">
                            📱 Phone!
                          </span>
                        )}

                        <span className={`px-1.5 py-0.5 rounded backdrop-blur-md ${
                          aiAudioStatus === "ok"
                            ? "bg-black/60 text-gray-300 border border-gray-600/30"
                            : "bg-amber-500/90 text-black font-extrabold"
                        }`}>
                          {aiAudioStatus === "ok" ? "🔇 Quiet" : "🗣️ Speech"}
                        </span>
                      </div>
                    )}

                    {/* Bottom Status Bar */}
                    <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between text-[10px] text-white bg-black/75 backdrop-blur-sm px-2 py-0.5 rounded-md border border-white/10">
                      <span className="font-semibold truncate max-w-[100px]">
                        👤 {candidateName || "Candidate"}
                      </span>
                      <span className="flex items-center gap-1 text-green-400 font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse"></span> 🎙️ Mic ON
                      </span>
                    </div>
                  </div>
                </div>

                {/* Clean Top Status Header */}
                <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-sm flex flex-wrap items-center justify-between gap-3 sticky top-20 z-10">
                  <div>
                    <h3 className="font-bold text-sm text-gray-900">{studentSelectedExam.title}</h3>
                    <p className="text-xs text-gray-500">{candidateName} ({candidateRollNo})</p>
                  </div>

                  <div className="flex items-center gap-3">
                    {/* Proctoring Status Pill */}
                    {violationsCount === 0 ? (
                      <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg bg-green-50 text-green-700 border border-green-200">
                        <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
                        🛡️ Clean Session (0/3 Strikes)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg bg-red-100 text-red-800 border border-red-300">
                        ⚠️ Strike {violationsCount} of 3
                      </span>
                    )}

                    <span className="font-mono text-sm font-bold px-3 py-1 bg-gray-100 rounded-lg text-gray-800">
                      ⏱️ {formatTimer(examTimeRemaining)}
                    </span>

                    <button
                      onClick={handleSubmitStudentExam}
                      disabled={studentSubmitting}
                      className="bg-yellow-400 hover:bg-yellow-500 text-black px-4 py-1.5 text-xs font-bold rounded-lg shadow-sm"
                    >
                      {studentSubmitting ? "Submitting..." : "Submit Exam"}
                    </button>
                  </div>
                </div>

                {/* Proctoring Warning Overlay Modal */}
                {proctorWarningModal.show && (
                  <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl max-w-md w-full p-6 text-center shadow-2xl border-2 border-red-500 space-y-4">
                      <span className="text-5xl block">⚠️</span>
                      <h3 className="text-xl font-extrabold text-red-600">{proctorWarningModal.title}</h3>
                      <p className="text-sm text-gray-700 leading-relaxed">{proctorWarningModal.message}</p>

                      <div className="bg-red-50 p-3 rounded-xl border border-red-200 text-xs text-red-800 font-bold">
                        Strike {proctorWarningModal.strike} of 3 • 3 Strikes = Instant Auto-Submission
                      </div>

                      {!proctorWarningModal.isTerminated ? (
                        <button
                          onClick={handleReEnterFullscreen}
                          className="w-full bg-red-600 hover:bg-red-700 text-white font-bold py-2.5 rounded-lg text-sm shadow-md transition-colors"
                        >
                          I Understand, Return to Fullscreen Exam →
                        </button>
                      ) : (
                        <p className="text-xs text-red-700 font-bold animate-pulse">
                          Submitting examination session now...
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {/* Questions */}
                <div className="space-y-4">
                  {studentQuestions.map((q, idx) => (
                    <div key={q._id} className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-gray-500">Question {idx + 1} of {studentQuestions.length}</span>
                        <span className="text-xs bg-gray-100 px-2 py-0.5 rounded font-semibold text-gray-700">{q.marks} Marks</span>
                      </div>

                      <p className="text-base font-semibold text-gray-900 whitespace-pre-wrap">{q.questionText}</p>

                      {/* MCQ Choices */}
                      {q.questionType === "MCQ" && q.options && (
                        <div className="space-y-2 pt-1">
                          {q.options.map((opt, optIdx) => {
                            const isSelected = studentAnswers[q._id] === opt;
                            return (
                              <label
                                key={optIdx}
                                className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer text-sm transition-colors ${
                                  isSelected
                                    ? "bg-yellow-50 border-yellow-400 font-semibold"
                                    : "border-gray-200 hover:bg-gray-50 text-gray-700"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name={`student_q_${q._id}`}
                                  value={opt}
                                  checked={isSelected}
                                  onChange={() => setStudentAnswers((prev) => ({ ...prev, [q._id]: opt }))}
                                  className="accent-yellow-500 h-4 w-4"
                                />
                                <span><b>{String.fromCharCode(65 + optIdx)}.</b> {opt}</span>
                              </label>
                            );
                          })}
                        </div>
                      )}

                      {/* Descriptive Answer */}
                      {q.questionType === "Descriptive" && (
                        <textarea
                          rows={3}
                          placeholder="Type your response here..."
                          value={studentAnswers[q._id] || ""}
                          onChange={(e) => setStudentAnswers((prev) => ({ ...prev, [q._id]: e.target.value }))}
                          className="w-full border border-gray-300 rounded-lg p-3 text-sm focus:outline-none focus:border-yellow-400"
                        />
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex justify-end pt-2">
                  <button
                    onClick={handleSubmitStudentExam}
                    disabled={studentSubmitting}
                    className="bg-yellow-400 hover:bg-yellow-500 text-black px-6 py-2.5 text-sm font-bold rounded-lg shadow-sm"
                  >
                    Finish & Submit Exam →
                  </button>
                </div>
              </div>
            )}

            {/* Step 4: Instant Result Card */}
            {studentStep === "result" && studentResult && (
              <div className="bg-white p-8 rounded-xl border border-gray-200 shadow-sm max-w-lg mx-auto text-center space-y-5">
                <span className="text-4xl block">🎉</span>
                <h3 className="text-xl font-bold text-gray-900">Exam Submitted Successfully!</h3>

                {/* Score Pill */}
                <div className="bg-gray-900 text-white p-5 rounded-xl">
                  <p className="text-xs uppercase tracking-wider text-gray-400 font-bold">Your Score</p>
                  <p className="text-3xl font-extrabold text-yellow-400 my-1">
                    {studentResult.totalScore} / {studentResult.totalMaxMarks}
                  </p>
                  <p className="text-xs text-gray-300">Percentage: {studentResult.percentage}%</p>
                </div>

                <div className="text-xs text-gray-600 bg-gray-50 p-3 rounded-lg text-left space-y-1">
                  <p>Candidate: <b>{studentResult.studentName}</b> ({studentResult.studentRollNo})</p>
                  <p>Exam: <b>{studentResult.examTitle}</b></p>
                </div>

                <button
                  onClick={() => {
                    setStudentStep("list");
                    setStudentResult(null);
                  }}
                  className="w-full bg-gray-100 hover:bg-gray-200 text-gray-800 font-bold py-2.5 rounded-lg text-sm"
                >
                  ← Back to Available Exams
                </button>
              </div>
            )}
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* MODAL 1: Create Exam Manually */}
        {/* ------------------------------------------------------------ */}
        {showCreateExamModal && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-gray-200">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h3 className="font-bold text-lg text-gray-900">Create New Exam</h3>
                <button onClick={() => setShowCreateExamModal(false)} className="text-gray-400 hover:text-gray-700">✕</button>
              </div>

              <form onSubmit={handleCreateExam} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-gray-700 mb-1">
                    Exam Title <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Midterm Examination 2026"
                    value={examTitle}
                    onChange={(e) => setExamTitle(e.target.value)}
                    required
                    className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                  />
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="col-span-1">
                    <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Course</label>
                    <input
                      type="text"
                      placeholder="e.g. CS101"
                      value={examCourse}
                      onChange={(e) => setExamCourse(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Duration (m)</label>
                    <input
                      type="number"
                      min="1"
                      value={examDuration}
                      onChange={(e) => setExamDuration(e.target.value)}
                      required
                      className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Total Marks</label>
                    <input
                      type="number"
                      min="1"
                      value={examTotalMarks}
                      onChange={(e) => setExamTotalMarks(e.target.value)}
                      required
                      className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Description (Optional)</label>
                  <textarea
                    rows={2}
                    placeholder="Instructions for students..."
                    value={examDescription}
                    onChange={(e) => setExamDescription(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Initial Status</label>
                  <select
                    value={examStatus}
                    onChange={(e) => setExamStatus(e.target.value)}
                    className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400 bg-white"
                  >
                    <option value="Live">🟢 Live (Open for students immediately)</option>
                    <option value="Closed">🔴 Closed (Submissions closed)</option>
                    <option value="Draft">⚪ Draft (In preparation)</option>
                  </select>
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateExamModal(false)}
                    className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={examSubmitting}
                    className="bg-yellow-400 hover:bg-yellow-500 text-black px-5 py-2 text-sm font-bold rounded-lg disabled:opacity-50"
                  >
                    {examSubmitting ? "Saving..." : "Save Exam"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* MODAL 2: AI Generate Exam from PDF */}
        {/* ------------------------------------------------------------ */}
        {showAiExamModal && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl border border-gray-200">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <div className="flex items-center gap-2">
                  <span className="text-xl">✨</span>
                  <h3 className="font-bold text-lg text-gray-900">AI Exam Generator (from PDF)</h3>
                </div>
                <button onClick={() => setShowAiExamModal(false)} className="text-gray-400 hover:text-gray-700">✕</button>
              </div>

              <div className="space-y-4">
                <p className="text-xs text-gray-500">
                  Upload a question paper in PDF. AI will automatically extract the exam title, questions, options, correct answers, and marks into MongoDB.
                </p>

                <div
                  onClick={() => fileInputRef.current?.click()}
                  className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition-colors ${
                    aiPdfFile ? "border-green-500 bg-green-50/50" : "border-gray-300 hover:border-gray-400 bg-gray-50"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,application/pdf"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files && e.target.files[0]) {
                        setAiPdfFile(e.target.files[0]);
                      }
                    }}
                  />
                  {aiPdfFile ? (
                    <div className="text-xs text-green-800 font-semibold">
                      📄 {aiPdfFile.name} ({(aiPdfFile.size / 1024).toFixed(1)} KB)
                    </div>
                  ) : (
                    <div>
                      <span className="text-2xl block mb-1">📄</span>
                      <span className="text-xs font-semibold text-gray-700">Click to select PDF question paper</span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-gray-500 mb-1">Custom Title (Optional)</label>
                    <input
                      type="text"
                      placeholder="Auto-detected if empty"
                      value={aiCustomTitle}
                      onChange={(e) => setAiCustomTitle(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg p-2 text-xs focus:outline-none focus:border-yellow-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-gray-500 mb-1">Course (Optional)</label>
                    <input
                      type="text"
                      placeholder="e.g. CS101"
                      value={aiCustomCourse}
                      onChange={(e) => setAiCustomCourse(e.target.value)}
                      className="w-full border border-gray-300 rounded-lg p-2 text-xs focus:outline-none focus:border-yellow-400"
                    />
                  </div>
                </div>

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAiExamModal(false)}
                    className="px-4 py-2 text-xs text-gray-600 hover:bg-gray-100 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!aiPdfFile || aiProcessing}
                    onClick={() => handleAiExamGenerate()}
                    className="bg-black hover:bg-gray-800 text-white px-5 py-2 text-xs font-bold rounded-lg disabled:opacity-50 flex items-center gap-1.5 shadow-sm"
                  >
                    {aiProcessing ? "Processing with AI..." : "Generate Exam →"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* MODAL 3: Add/Edit Question */}
        {/* ------------------------------------------------------------ */}
        {showAddQuestionModal && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-xl w-full p-6 shadow-xl border border-gray-200 max-h-[90vh] overflow-y-auto">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h3 className="font-bold text-lg text-gray-900">
                  {editingQuestionId ? "Edit Question" : "Add Question"}
                </h3>
                <button onClick={resetQuestionForm} className="text-gray-400 hover:text-gray-700">✕</button>
              </div>

              <form onSubmit={handleSaveQuestion} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold uppercase text-gray-700 mb-1">
                    Question Text <span className="text-red-500">*</span>
                  </label>
                  <textarea
                    rows={3}
                    placeholder="Enter question prompt..."
                    value={questionText}
                    onChange={(e) => setQuestionText(e.target.value)}
                    required
                    className="w-full border border-gray-300 rounded-lg p-2.5 text-sm focus:outline-none focus:border-yellow-400"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Type</label>
                    <select
                      value={questionType}
                      onChange={(e) => setQuestionType(e.target.value as "MCQ" | "Descriptive")}
                      className="w-full border border-gray-300 rounded-lg p-2 text-sm bg-white focus:outline-none focus:border-yellow-400"
                    >
                      <option value="MCQ">Multiple Choice (MCQ)</option>
                      <option value="Descriptive">Descriptive / Subjective</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase text-gray-700 mb-1">Marks</label>
                    <input
                      type="number"
                      min="1"
                      value={marks}
                      onChange={(e) => setMarks(e.target.value)}
                      required
                      className="w-full border border-gray-300 rounded-lg p-2 text-sm focus:outline-none focus:border-yellow-400"
                    />
                  </div>
                </div>

                {/* MCQ Options */}
                {questionType === "MCQ" && (
                  <div className="bg-gray-50 p-4 rounded-xl border border-gray-200 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-gray-700 uppercase">Options (Min 2)</span>
                      <button
                        type="button"
                        onClick={handleAddOption}
                        className="text-xs font-bold text-blue-600 hover:underline"
                      >
                        + Add Option
                      </button>
                    </div>

                    {options.map((opt, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <span className="text-xs font-bold text-gray-500 w-4">{String.fromCharCode(65 + idx)}</span>
                        <input
                          type="text"
                          placeholder={`Option ${String.fromCharCode(65 + idx)}`}
                          value={opt}
                          onChange={(e) => handleOptionChange(idx, e.target.value)}
                          required
                          className="flex-1 border border-gray-300 rounded-lg p-2 text-xs bg-white focus:outline-none focus:border-yellow-400"
                        />
                        <label className="flex items-center gap-1 text-[11px] font-semibold text-gray-600 bg-white border border-gray-200 px-2.5 py-1.5 rounded-lg cursor-pointer">
                          <input
                            type="radio"
                            name="correct_choice"
                            checked={correctAnswer === opt && opt.trim() !== ""}
                            onChange={() => setCorrectAnswer(opt)}
                            disabled={!opt.trim()}
                            className="accent-green-600"
                          />
                          Correct
                        </label>
                        {options.length > 2 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveOption(idx)}
                            className="text-gray-400 hover:text-red-600 text-sm px-1"
                          >
                            ✕
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={resetQuestionForm}
                    className="px-4 py-2 text-sm text-gray-600 hover:bg-gray-100 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={questionSubmitting}
                    className="bg-yellow-400 hover:bg-yellow-500 text-black px-5 py-2 text-sm font-bold rounded-lg disabled:opacity-50"
                  >
                    {questionSubmitting ? "Saving..." : "Save Question"}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* MODAL 4: AI Import into Existing Exam */}
        {/* ------------------------------------------------------------ */}
        {showAiImportModal && selectedExam && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-xl border border-gray-200">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-4">
                <h3 className="font-bold text-base text-gray-900">Import Questions into "{selectedExam.title}"</h3>
                <button onClick={() => setShowAiImportModal(false)} className="text-gray-400 hover:text-gray-700">✕</button>
              </div>

              <div className="space-y-4">
                <p className="text-xs text-gray-500">
                  Select a question paper PDF. AI will extract and append the questions into this exam.
                </p>

                <input
                  ref={importFileInputRef}
                  type="file"
                  accept=".pdf,application/pdf"
                  onChange={(e) => {
                    if (e.target.files && e.target.files[0]) {
                      setAiPdfFile(e.target.files[0]);
                    }
                  }}
                  className="w-full text-xs text-gray-700 file:mr-3 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-xs file:font-semibold file:bg-yellow-400 file:text-black hover:file:bg-yellow-500 cursor-pointer"
                />

                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAiImportModal(false)}
                    className="px-4 py-2 text-xs text-gray-600 hover:bg-gray-100 rounded-lg"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={!aiPdfFile || aiProcessing}
                    onClick={() => handleAiExamGenerate(selectedExam._id)}
                    className="bg-black hover:bg-gray-800 text-white px-5 py-2 text-xs font-bold rounded-lg disabled:opacity-50"
                  >
                    {aiProcessing ? "Importing..." : "Append Questions"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ------------------------------------------------------------ */}
        {/* MODAL 5: Student Answer Sheet View (Faculty) */}
        {/* ------------------------------------------------------------ */}
        {selectedAttemptForView && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl max-w-2xl w-full max-h-[85vh] flex flex-col shadow-2xl border border-gray-200 overflow-hidden">
              <div className="p-5 border-b border-gray-100 flex items-center justify-between">
                <div>
                  <h4 className="font-bold text-base text-gray-900">
                    {selectedAttemptForView.studentName} ({selectedAttemptForView.studentRollNo})
                  </h4>
                  <p className="text-xs text-gray-500">
                    Exam: {selectedAttemptForView.examTitle} • Score: <b>{selectedAttemptForView.totalScore}/{selectedAttemptForView.totalMaxMarks} ({selectedAttemptForView.percentage}%)</b>
                  </p>
                </div>
                <button
                  onClick={() => setSelectedAttemptForView(null)}
                  className="text-gray-400 hover:text-gray-700"
                >
                  ✕
                </button>
              </div>

              <div className="p-6 overflow-y-auto space-y-3">
                {/* Proctoring & Integrity Summary */}
                <div
                  className={`p-3.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                    selectedAttemptForView.isFlagged ||
                    (selectedAttemptForView.violationsCount && selectedAttemptForView.violationsCount > 0)
                      ? "bg-red-50 border-red-200 text-red-900"
                      : "bg-green-50 border-green-200 text-green-900"
                  }`}
                >
                  <div>
                    <span className="font-bold">
                      {selectedAttemptForView.isFlagged ||
                      (selectedAttemptForView.violationsCount && selectedAttemptForView.violationsCount > 0)
                        ? "⚠️ Proctoring Status: Flagged for Violations"
                        : "✓ Proctoring Status: Clean Session (No Violations)"}
                    </span>
                    <p className="text-[11px] text-gray-600 mt-0.5">
                      Tab Switches: <b>{selectedAttemptForView.tabSwitchesCount || 0}</b> • Fullscreen Exits:{" "}
                      <b>{selectedAttemptForView.fullscreenExitsCount || 0}</b> • Dual Screens:{" "}
                      <b>{selectedAttemptForView.multipleDisplaysDetected ? "⚠️ Detected" : "✓ None"}</b> • Total Strikes:{" "}
                      <b>{selectedAttemptForView.violationsCount || 0}</b>
                    </p>
                    <p className="text-[11px] text-gray-600 mt-1 pt-1 border-t border-gray-200/50">
                      🤖 <b>AI Vision & Audio Telemetry:</b> Face Absences: <b>{selectedAttemptForView.faceAbsenceCount || 0}</b> • Multiple Faces:{" "}
                      <b>{selectedAttemptForView.multipleFacesCount ? `⚠️ ${selectedAttemptForView.multipleFacesCount}` : "✓ None"}</b> • Phone Detected:{" "}
                      <b>{selectedAttemptForView.phoneDetected ? "⚠️ YES" : "✓ None"}</b> • Audio Anomalies: <b>{selectedAttemptForView.audioAnomaliesCount || 0}</b>
                    </p>
                  </div>
                  {selectedAttemptForView.proctorNotes && (
                    <span className="text-[11px] bg-white px-2.5 py-1 rounded-md border border-gray-200 font-medium">
                      {selectedAttemptForView.proctorNotes}
                    </span>
                  )}
                </div>

                {/* Proctored Candidate Face Photo */}
                {selectedAttemptForView.candidatePhoto && (
                  <div className="flex items-center gap-3.5 p-3.5 bg-white rounded-xl border border-gray-200 shadow-sm">
                    <img
                      src={selectedAttemptForView.candidatePhoto}
                      alt="Candidate Face"
                      className="w-16 h-16 rounded-xl object-cover border border-gray-300 shadow-sm transform scale-x-[-1]"
                    />
                    <div>
                      <span className="text-xs font-bold text-gray-900 block">Proctored Candidate Snapshot</span>
                      <p className="text-[11px] text-gray-500">Captured live via camera at session start</p>
                      <span className="inline-flex items-center gap-1 mt-1 text-[10px] bg-green-100 text-green-800 px-2 py-0.5 rounded font-bold">
                        <span className="w-1.5 h-1.5 rounded-full bg-green-500"></span> Verified Face & Audio
                      </span>
                    </div>
                  </div>
                )}

                {selectedAttemptForView.answers.map((ans, idx) => (
                  <div key={idx} className="p-3.5 rounded-xl border border-gray-200 text-xs space-y-1.5 bg-gray-50">
                    <div className="flex items-start justify-between gap-3">
                      <p className="font-bold text-gray-900">Q{idx + 1}. {ans.questionText}</p>
                      <span className={`px-2 py-0.5 rounded font-bold ${ans.isCorrect ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>
                        {ans.marksAwarded} / {ans.maxMarks} M
                      </span>
                    </div>

                    <p className="text-gray-600">
                      Candidate's Answer: <b className="text-gray-900 bg-white px-2 py-0.5 rounded border border-gray-200">{ans.selectedAnswer || "(No Answer)"}</b>
                    </p>

                    {ans.questionType === "MCQ" && (
                      <p className="text-gray-500 text-[11px]">
                        Correct Key: <b className="text-green-700">{ans.correctAnswer}</b>
                      </p>
                    )}
                  </div>
                ))}
              </div>

              <div className="p-4 border-t border-gray-100 flex justify-end">
                <button
                  onClick={() => setSelectedAttemptForView(null)}
                  className="bg-gray-900 text-white px-4 py-2 text-xs font-bold rounded-lg"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
