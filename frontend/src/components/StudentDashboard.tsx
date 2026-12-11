import { useState, useEffect, useRef } from "react";
import * as tf from "@tensorflow/tfjs";
import * as blazeface from "@tensorflow-models/blazeface";
import * as cocoSsd from "@tensorflow-models/coco-ssd";
import { apiFetch } from "../api";
import {
  estimateGazeFromFace,
  preprocessFrameForDetection,
  TemporalPhoneTracker,
  detectPhoneInFrame,
  classifyAudioFrame,
} from "../proctoring/proctoringAI";
import type { User, Exam, Question, ExamAttempt } from "../types";

interface StudentDashboardProps {
  currentUser: User;
  onNotify: (type: "success" | "error", message: string) => void;
}

type StudentTab =
  | "Overview"
  | "Available Examinations"
  | "Upcoming Examinations"
  | "Completed Examinations"
  | "My Results"
  | "Examination History"
  | "My Profile";

const STUDENT_TABS: StudentTab[] = [
  "Overview",
  "Available Examinations",
  "Upcoming Examinations",
  "Completed Examinations",
  "My Results",
  "Examination History",
  "My Profile",
];

export default function StudentDashboard({ currentUser, onNotify }: StudentDashboardProps) {
  const [activeTab, setActiveTab] = useState<StudentTab>("Overview");
  const [exams, setExams] = useState<Exam[]>([]);
  const [myAttempts, setMyAttempts] = useState<ExamAttempt[]>([]);

  // Password change
  const [pwdForm, setPwdForm] = useState({ currentPassword: "", newPassword: "" });

  // Exam Runner State
  const [runnerExam, setRunnerExam] = useState<Exam | null>(null);
  const [runnerStep, setRunnerStep] = useState<"idle" | "setup" | "taking" | "submitted">("idle");
  const [accessCodeInput, setAccessCodeInput] = useState("");
  const [attemptId, setAttemptId] = useState("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [timeRemaining, setTimeRemaining] = useState(0);
  const [lastSubmission, setLastSubmission] = useState<ExamAttempt | null>(null);

  // Proctoring & Media State
  const [mediaStream, setMediaStream] = useState<MediaStream | null>(null);
  const [cameraOk, setCameraOk] = useState(false);
  const [aiReady, setAiReady] = useState(false);
  const [aiStatus, setAiStatus] = useState({ face: "ok", object: "ok", audio: "ok", gaze: "center" });
  const [warningBanner, setWarningBanner] = useState<string>("");

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const faceModelRef = useRef<blazeface.BlazeFaceModel | null>(null);
  const objectModelRef = useRef<cocoSsd.ObjectDetection | null>(null);
  const phoneTrackerRef = useRef(new TemporalPhoneTracker(4, 2));

  const isLockedRef = useRef(false);
  const countersRef = useRef({
    violations: 0,
    tabSwitches: 0,
    fullscreenExits: 0,
    faceAbsence: 0,
    multipleFaces: 0,
    gazeAway: 0,
    audioAnomalies: 0,
    phoneDetected: false,
    multipleDisplays: false,
  });

  const loadStudentData = async () => {
    try {
      const [examsRes, attemptsRes] = await Promise.all([
        apiFetch<Exam[]>("/exams"),
        apiFetch<ExamAttempt[]>("/student/my-attempts"),
      ]);
      setExams(examsRes);
      setMyAttempts(attemptsRes);
    } catch (err: any) {
      onNotify("error", err.message || "Failed to load student data");
    }
  };

  useEffect(() => {
    loadStudentData();
  }, [activeTab]);

  const stopMedia = () => {
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      setMediaStream(null);
    }
    setCameraOk(false);
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    }
  };

  const captureSnapshot = (): string => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return "";
    const c = document.createElement("canvas");
    c.width = 320;
    c.height = 240;
    const ctx = c.getContext("2d");
    if (!ctx) return "";
    ctx.drawImage(video, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.6);
  };

  const logIncident = async (
    incidentType: string,
    severity: "low" | "medium" | "high" | "critical",
    description: string,
    triggeredAutoSubmit = false,
    includeSnapshot = false
  ) => {
    if (!runnerExam) return;
    try {
      await apiFetch("/proctoring/incidents", {
        method: "POST",
        body: JSON.stringify({
          examId: runnerExam._id,
          attemptId: attemptId || null,
          incidentType,
          severity,
          description,
          triggeredAutoSubmit,
          evidenceSnapshot: includeSnapshot ? captureSnapshot() : "",
        }),
      });
    } catch {
      // Non-blocking telemetry
    }
  };

  const submitExamCore = async (isAutoSubmit = false, autoSubmitReason = "") => {
    if (!runnerExam || isLockedRef.current) return;
    isLockedRef.current = true;
    try {
      const payloadAnswers = questions.map((q) => ({
        questionId: q._id,
        answer: answers[q._id || ""] || "",
      }));
      const c = countersRef.current;
      const res = await apiFetch<{ attempt: ExamAttempt }>(`/exams/${runnerExam._id}/attempts`, {
        method: "POST",
        body: JSON.stringify({
          attemptId,
          answers: payloadAnswers,
          violationsCount: c.violations,
          tabSwitchesCount: c.tabSwitches,
          fullscreenExitsCount: c.fullscreenExits,
          multipleDisplaysDetected: c.multipleDisplays,
          candidatePhoto: captureSnapshot(),
          isLiveProctored: true,
          faceAbsenceCount: c.faceAbsence,
          multipleFacesCount: c.multipleFaces,
          gazeAwayCount: c.gazeAway,
          phoneDetected: c.phoneDetected,
          audioAnomaliesCount: c.audioAnomalies,
          isAutoSubmit,
          autoSubmitReason,
          proctorNotes: autoSubmitReason || "Submitted by student",
        }),
      });
      setLastSubmission(res.attempt);
      setRunnerStep("submitted");
      stopMedia();
      loadStudentData();
      onNotify(
        isAutoSubmit ? "error" : "success",
        isAutoSubmit ? `Exam automatically submitted: ${autoSubmitReason}` : "Examination submitted successfully."
      );
    } catch (err: any) {
      isLockedRef.current = false;
      onNotify("error", err.message || "Submission failed");
    }
  };

  const handleRequestPermissions = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      setMediaStream(stream);
      setCameraOk(true);
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch {
      onNotify("error", "Camera and microphone permissions are required for proctored examinations.");
    }
  };

  const handleStartExam = async () => {
    if (!runnerExam) return;
    try {
      const res = await apiFetch<{
        attemptId: string;
        expiresAt: string;
        exam: Exam;
        questions: Question[];
      }>(`/student/exams/${runnerExam._id}/start`, {
        method: "POST",
        body: JSON.stringify({ accessCode: accessCodeInput }),
      });

      isLockedRef.current = false;
      phoneTrackerRef.current.reset();
      countersRef.current = {
        violations: 0,
        tabSwitches: 0,
        fullscreenExits: 0,
        faceAbsence: 0,
        multipleFaces: 0,
        gazeAway: 0,
        audioAnomalies: 0,
        phoneDetected: false,
        multipleDisplays: false,
      };
      setAttemptId(res.attemptId);
      setQuestions(res.questions);
      setAnswers({});
      const secs = Math.max(10, Math.floor((new Date(res.expiresAt).getTime() - Date.now()) / 1000));
      setTimeRemaining(secs);
      setRunnerStep("taking");
      if (document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen().catch(() => {});
      }
    } catch (err: any) {
      onNotify("error", err.message || "Unable to start examination");
    }
  };

  // Attach stream to video element when taking
  useEffect(() => {
    if (runnerStep === "taking" && mediaStream && videoRef.current) {
      videoRef.current.srcObject = mediaStream;
    }
  }, [runnerStep, mediaStream]);

  // Countdown timer + auto-submit on expiry
  useEffect(() => {
    if (runnerStep !== "taking") return;
    if (timeRemaining <= 0) {
      submitExamCore(true, "Permitted examination time expired");
      return;
    }
    const id = setInterval(() => setTimeRemaining((prev) => prev - 1), 1000);
    return () => clearInterval(id);
  }, [runnerStep, timeRemaining]);

  // Load AI models
  useEffect(() => {
    if (runnerStep !== "taking") {
      setAiReady(false);
      return;
    }
    let mounted = true;
    (async () => {
      try {
        await tf.ready();
        if (!faceModelRef.current) faceModelRef.current = await blazeface.load();
        if (!objectModelRef.current) objectModelRef.current = await cocoSsd.load();
        if (mounted) setAiReady(true);
      } catch {}
    })();
    return () => {
      mounted = false;
    };
  }, [runnerStep]);

  // Real-time Face, Gaze & Confirmed Multi-Frame Mobile Phone Detection
  useEffect(() => {
    if (runnerStep !== "taking" || !aiReady || !mediaStream) return;
    if (!canvasRef.current) canvasRef.current = document.createElement("canvas");

    let absenceStreak = 0;
    let gazeStreak = 0;

    const id = setInterval(async () => {
      if (isLockedRef.current || !videoRef.current || videoRef.current.readyState < 2) return;

      try {
        // 1. Face & Gaze Monitoring (BlazeFace)
        if (faceModelRef.current) {
          const faces = await faceModelRef.current.estimateFaces(videoRef.current, false);
          if (faces.length === 0) {
            absenceStreak++;
            setAiStatus((s) => ({ ...s, face: "absent" }));
            if (absenceStreak >= 3) {
              absenceStreak = 0;
              countersRef.current.faceAbsence++;
              countersRef.current.violations++;
              setWarningBanner("Face not visible in camera. Please remain seated.");
              logIncident("face_absence", "medium", "Candidate face absent from camera view");
            }
          } else if (faces.length > 1) {
            absenceStreak = 0;
            setAiStatus((s) => ({ ...s, face: "multiple" }));
            countersRef.current.multipleFaces++;
            countersRef.current.violations++;
            setWarningBanner(`Multiple faces detected (${faces.length}).`);
            logIncident("multiple_faces", "high", `Detected ${faces.length} faces in camera view`, false, true);
          } else {
            absenceStreak = 0;
            const gaze = estimateGazeFromFace(faces[0]);
            setAiStatus((s) => ({ ...s, face: "ok", gaze: gaze.direction }));
            if (gaze.isLookingAway) {
              gazeStreak++;
              if (gazeStreak >= 3) {
                gazeStreak = 0;
                countersRef.current.gazeAway++;
                setWarningBanner(`Suspicious looking-away detected (${gaze.direction}).`);
                logIncident("gaze_away", "low", `Candidate looking away (${gaze.direction})`);
              }
            } else {
              gazeStreak = 0;
            }
          }
        }

        // 2. Confirmed Mobile Phone Detection on every cycle with low-light preprocessing
        if (objectModelRef.current && canvasRef.current) {
          const enhanced = preprocessFrameForDetection(videoRef.current, canvasRef.current);
          const { detected, score } = await detectPhoneInFrame(objectModelRef.current, enhanced);
          const { confirmed, hits } = phoneTrackerRef.current.record(detected);

          if (confirmed) {
            countersRef.current.phoneDetected = true;
            countersRef.current.violations++;
            setAiStatus((s) => ({ ...s, object: "phone" }));
            await logIncident(
              "mobile_phone",
              "critical",
              `Confirmed mobile phone detection (confidence ${(score * 100).toFixed(0)}%, ${hits} frames verified)`,
              true,
              true
            );
            submitExamCore(true, "Confirmed mobile phone detection");
          } else {
            setAiStatus((s) => ({ ...s, object: detected ? "phone detected (verifying...)" : "ok" }));
            if (detected) {
              setWarningBanner("Prohibited device (mobile phone) detected in camera view!");
            }
          }
        }
      } catch {}
    }, 1200);

    return () => clearInterval(id);
  }, [runnerStep, aiReady, mediaStream]);

  // Spectral Audio Speech vs Environmental Noise Monitoring
  useEffect(() => {
    if (runnerStep !== "taking" || !mediaStream) return;
    let audioCtx: AudioContext | null = null;
    let id: any = null;
    let speechStreak = 0;

    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const analyser = audioCtx.createAnalyser();
        analyser.fftSize = 1024;
        const src = audioCtx.createMediaStreamSource(mediaStream);
        src.connect(analyser);
        const data = new Uint8Array(analyser.frequencyBinCount);

        id = setInterval(() => {
          if (isLockedRef.current || !audioCtx) return;
          analyser.getByteFrequencyData(data);
          const { isSpeech } = classifyAudioFrame(data, audioCtx.sampleRate, analyser.fftSize);
          if (isSpeech) {
            speechStreak++;
            setAiStatus((s) => ({ ...s, audio: "speech" }));
            if (speechStreak >= 4) {
              speechStreak = 0;
              countersRef.current.audioAnomalies++;
              setWarningBanner("Sustained speech detected. Maintain silence.");
              logIncident("audio_speech", "medium", "Sustained speech-band audio anomaly detected");
            }
          } else {
            speechStreak = Math.max(0, speechStreak - 1);
            setAiStatus((s) => ({ ...s, audio: "ok" }));
          }
        }, 600);
      }
    } catch {}

    return () => {
      if (id) clearInterval(id);
      if (audioCtx && audioCtx.state !== "closed") audioCtx.close().catch(() => {});
    };
  }, [runnerStep, mediaStream]);

  // Strict Tab Switching (Immediate Submit on 1st Genuine document.hidden) & Configurable Fullscreen Policy
  useEffect(() => {
    if (runnerStep !== "taking" || !runnerExam) return;

    const handleVisibilityChange = () => {
      if (isLockedRef.current) return;
      // Genuine tab-hidden check: document.hidden && visibilityState === "hidden" (ignores window blur/focus loss)
      if (document.hidden && document.visibilityState === "hidden") {
        countersRef.current.tabSwitches++;
        countersRef.current.violations++;
        logIncident("tab_hidden", "critical", "Browser tab hidden during active examination", true, false);
        submitExamCore(true, "Browser tab switched / hidden during examination");
      }
    };

    const handleFullscreenChange = () => {
      if (isLockedRef.current || document.fullscreenElement) return;
      countersRef.current.fullscreenExits++;
      countersRef.current.violations++;
      const policy = runnerExam.fullscreenPolicy || "warn";
      const maxExits = runnerExam.maxFullscreenExits || 3;

      if (policy === "auto_submit_on_exit") {
        logIncident("fullscreen_exit", "critical", "Exited fullscreen (policy: auto-submit)", true);
        submitExamCore(true, "Fullscreen exited");
      } else if (policy === "strike_limit" && countersRef.current.fullscreenExits >= maxExits) {
        logIncident("fullscreen_exit", "critical", `Exited fullscreen ${maxExits} times`, true);
        submitExamCore(true, `Exceeded fullscreen exit limit (${maxExits})`);
      } else {
        setWarningBanner(`Fullscreen exited (${countersRef.current.fullscreenExits}). Please return to fullscreen.`);
        logIncident("fullscreen_exit", "medium", "Fullscreen mode exited");
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
    };
  }, [runnerStep, runnerExam, answers, questions, attemptId]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/auth/me/password", { method: "PATCH", body: JSON.stringify(pwdForm) });
      onNotify("success", "Password updated successfully.");
      setPwdForm({ currentPassword: "", newPassword: "" });
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  // Categorize exams
  const now = new Date();
  const availableExams = exams.filter(
    (e) =>
      ["Live", "Published"].includes(e.status) &&
      (!e.scheduledStart || new Date(e.scheduledStart) <= now) &&
      (!e.scheduledEnd || new Date(e.scheduledEnd) >= now)
  );
  const upcomingExams = exams.filter(
    (e) => e.status === "Scheduled" || (e.scheduledStart && new Date(e.scheduledStart) > now)
  );
  const completedExamIds = new Set(
    myAttempts.map((a) => (typeof a.exam === "object" ? a.exam._id : a.exam))
  );
  const completedExams = exams.filter((e) => completedExamIds.has(e._id) || e.status === "Completed");

  // LIVE EXAM RUNNER VIEW
  if (runnerStep !== "idle" && runnerExam) {
    return (
      <div className="space-y-6">
        {runnerStep === "setup" && (
          <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm max-w-xl mx-auto space-y-4">
            <h2 className="text-xl font-bold text-gray-900">{runnerExam.title}</h2>
            <p className="text-sm text-gray-600">{runnerExam.course} · {runnerExam.duration} mins · {runnerExam.totalMarks} marks</p>
            <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 space-y-1">
              <p><strong>Proctoring Rules:</strong></p>
              <p>• Switching browser tabs will immediately submit and lock your examination.</p>
              <p>• Camera & microphone monitoring (face, gaze, phone, speech) is active throughout.</p>
            </div>
            {runnerExam.accessCodeRequired && (
              <input
                placeholder="Enter Exam Access Code"
                value={accessCodeInput}
                onChange={(e) => setAccessCodeInput(e.target.value)}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            )}
            <div className="flex items-center gap-3">
              <button onClick={handleRequestPermissions} className="px-4 py-2 bg-blue-600 text-white text-sm font-bold rounded-lg">
                {cameraOk ? "✓ Camera & Mic Ready" : "Enable Camera & Microphone"}
              </button>
              <button
                onClick={handleStartExam}
                disabled={!cameraOk}
                className="px-5 py-2 bg-gray-900 text-white text-sm font-bold rounded-lg disabled:opacity-50"
              >
                Start Examination
              </button>
              <button
                onClick={() => {
                  stopMedia();
                  setRunnerStep("idle");
                  setRunnerExam(null);
                }}
                className="px-4 py-2 border rounded-lg text-sm"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {runnerStep === "taking" && (
          <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
            <div className="lg:col-span-3 space-y-4">
              <div className="bg-white p-4 rounded-xl border flex items-center justify-between">
                <div>
                  <h2 className="font-bold text-gray-900">{runnerExam.title}</h2>
                  <p className="text-xs text-gray-500">{questions.length} Questions</p>
                </div>
                <div className="text-lg font-mono font-extrabold text-red-600">
                  {Math.floor(timeRemaining / 60)}:{String(timeRemaining % 60).padStart(2, "0")}
                </div>
              </div>

              {warningBanner && (
                <div className="p-3 bg-red-50 border border-red-200 text-red-800 rounded-lg text-xs font-bold flex justify-between">
                  <span>⚠️ {warningBanner}</span>
                  <button onClick={() => setWarningBanner("")}>✕</button>
                </div>
              )}

              {questions.map((q, idx) => (
                <div key={q._id} className="bg-white p-5 rounded-xl border border-gray-200 space-y-3">
                  <div className="font-semibold text-gray-900">
                    Q{idx + 1}. {q.questionText} <span className="text-xs text-gray-500">({q.marks}m)</span>
                  </div>
                  {q.questionType === "MCQ" ? (
                    <div className="space-y-2">
                      {q.options.map((opt, oi) => (
                        <label key={oi} className="flex items-center gap-2 text-sm cursor-pointer p-2 rounded border hover:bg-gray-50">
                          <input
                            type="radio"
                            name={`q-${q._id}`}
                            checked={answers[q._id || ""] === opt}
                            onChange={() => setAnswers({ ...answers, [q._id || ""]: opt })}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <textarea
                      rows={4}
                      placeholder="Write your answer..."
                      value={answers[q._id || ""] || ""}
                      onChange={(e) => setAnswers({ ...answers, [q._id || ""]: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg text-sm"
                    />
                  )}
                </div>
              ))}

              <button
                onClick={() => submitExamCore(false, "")}
                className="px-6 py-3 bg-gray-900 text-white font-bold rounded-xl text-sm"
              >
                Submit Examination
              </button>
            </div>

            <div className="space-y-4">
              <div className="bg-white p-4 rounded-xl border space-y-2">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold uppercase text-gray-500">Live AI Proctor</div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${aiReady ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>
                    {aiReady ? "Active" : "Loading AI..."}
                  </span>
                </div>
                <video ref={videoRef} autoPlay muted playsInline className="w-full rounded-lg bg-black aspect-video object-cover" />
                <div className="text-xs space-y-1 pt-1">
                  <div>Face: <strong>{aiStatus.face}</strong> · Gaze: <strong>{aiStatus.gaze}</strong></div>
                  <div>Device Check: <strong className={aiStatus.object !== "ok" ? "text-red-600" : ""}>{aiStatus.object}</strong></div>
                  <div>Audio: <strong>{aiStatus.audio}</strong></div>
                </div>
              </div>
            </div>
          </div>
        )}

        {runnerStep === "submitted" && lastSubmission && (
          <div className="bg-white p-6 rounded-xl border border-gray-200 max-w-lg mx-auto space-y-4 text-center">
            <h2 className="text-xl font-bold text-gray-900">Examination Submitted</h2>
            <p className="text-sm text-gray-600">
              {lastSubmission.resultsPending
                ? "Your answers have been recorded. Results will be visible once published by faculty."
                : `Score: ${lastSubmission.totalScore}/${lastSubmission.totalMaxMarks} (${lastSubmission.percentage}%)`}
            </p>
            <button
              onClick={() => {
                setRunnerStep("idle");
                setRunnerExam(null);
              }}
              className="px-5 py-2 bg-gray-900 text-white text-sm font-bold rounded-lg"
            >
              Return to Student Dashboard
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-1.5 border-b border-gray-200 pb-3">
        {STUDENT_TABS.map((tab) => (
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

      {activeTab === "Overview" && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
          <div onClick={() => setActiveTab("Available Examinations")} className="bg-white p-5 rounded-xl border shadow-sm cursor-pointer">
            <div className="text-xs font-bold text-gray-500 uppercase">Available Now</div>
            <div className="text-3xl font-extrabold text-green-700 mt-2">{availableExams.length}</div>
          </div>
          <div onClick={() => setActiveTab("Upcoming Examinations")} className="bg-white p-5 rounded-xl border shadow-sm cursor-pointer">
            <div className="text-xs font-bold text-gray-500 uppercase">Upcoming</div>
            <div className="text-3xl font-extrabold text-gray-900 mt-2">{upcomingExams.length}</div>
          </div>
          <div onClick={() => setActiveTab("Examination History")} className="bg-white p-5 rounded-xl border shadow-sm cursor-pointer">
            <div className="text-xs font-bold text-gray-500 uppercase">Attempted</div>
            <div className="text-3xl font-extrabold text-gray-900 mt-2">{myAttempts.length}</div>
          </div>
        </div>
      )}

      {activeTab === "Available Examinations" && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-gray-900">Available Examinations ({availableExams.length})</h3>
            <button onClick={loadStudentData} className="px-3 py-1.5 text-xs font-bold border border-gray-300 rounded-lg bg-white hover:bg-gray-50">
              ↻ Refresh
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {availableExams.length === 0 ? (
            <div className="bg-white p-6 rounded-xl border text-sm text-gray-500">No examinations are currently open for your class.</div>
          ) : (
            availableExams.map((ex) => {
              const attemptsForExam = myAttempts.filter(
                (a) => (typeof a.exam === "object" ? a.exam._id : a.exam) === ex._id
              ).length;
              const isSubmitted = attemptsForExam >= (ex.maxAttempts || 1) && !ex.retakeAuthorized;

              return (
                <div key={ex._id} className="bg-white p-5 rounded-xl border shadow-sm flex flex-col justify-between space-y-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="font-bold text-lg text-gray-900">{ex.title}</div>
                      {isSubmitted && (
                        <span className="px-2.5 py-0.5 bg-green-100 text-green-800 text-xs font-bold rounded-full">
                          ✓ Submitted
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-500">{ex.course} · {ex.duration} mins · {ex.totalMarks} marks</div>
                    {ex.description && <p className="text-xs text-gray-600 mt-2">{ex.description}</p>}
                  </div>
                  {isSubmitted ? (
                    <button
                      disabled
                      className="px-4 py-2 bg-gray-200 text-gray-600 text-sm font-bold rounded-lg self-start cursor-not-allowed"
                    >
                      Already Submitted
                    </button>
                  ) : (
                    <button
                      onClick={() => {
                        setRunnerExam(ex);
                        setRunnerStep("setup");
                      }}
                      className="px-4 py-2 bg-gray-900 text-white text-sm font-bold rounded-lg self-start hover:bg-gray-800"
                    >
                      Enter Exam Room →
                    </button>
                  )}
                </div>
              );
            })
          )}
          </div>
        </div>
      )}

      {activeTab === "Upcoming Examinations" && (
        <div className="bg-white p-6 rounded-xl border shadow-sm space-y-3">
          <h3 className="font-bold text-gray-900">Upcoming Scheduled Examinations</h3>
          {upcomingExams.length === 0 ? (
            <p className="text-sm text-gray-500">No upcoming scheduled exams.</p>
          ) : (
            upcomingExams.map((ex) => (
              <div key={ex._id} className="p-3 border rounded-lg flex justify-between items-center">
                <div>
                  <div className="font-semibold">{ex.title}</div>
                  <div className="text-xs text-gray-500">{ex.course} · Starts: {ex.scheduledStart ? new Date(ex.scheduledStart).toLocaleString() : "TBA"}</div>
                </div>
                <span className="px-2.5 py-1 bg-blue-50 text-blue-700 text-xs font-bold rounded-full">{ex.status}</span>
              </div>
            ))
          )}
        </div>
      )}

      {activeTab === "Completed Examinations" && (
        <div className="bg-white p-6 rounded-xl border shadow-sm space-y-3">
          <h3 className="font-bold text-gray-900">Completed Examinations</h3>
          {completedExams.map((ex) => (
            <div key={ex._id} className="p-3 border rounded-lg flex justify-between">
              <span className="font-semibold">{ex.title}</span>
              <span className="text-xs text-gray-500">{ex.course}</span>
            </div>
          ))}
        </div>
      )}

      {(activeTab === "My Results" || activeTab === "Examination History") && (
        <div className="bg-white p-6 rounded-xl border shadow-sm space-y-4">
          <h3 className="font-bold text-gray-900">{activeTab}</h3>
          <table className="w-full text-sm text-left">
            <thead className="bg-gray-50 text-xs uppercase text-gray-500">
              <tr>
                <th className="p-3">Examination</th>
                <th className="p-3">Status</th>
                <th className="p-3">Score</th>
                <th className="p-3">Submitted</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {myAttempts.map((a) => (
                <tr key={a._id}>
                  <td className="p-3 font-semibold">{a.examTitle}</td>
                  <td className="p-3 text-xs">{a.status}</td>
                  <td className="p-3 font-bold">
                    {a.resultsPending ? (
                      <span className="text-amber-700 text-xs">Pending Publication</span>
                    ) : (
                      `${a.totalScore}/${a.totalMaxMarks} (${a.percentage}%)`
                    )}
                  </td>
                  <td className="p-3 text-xs text-gray-500">{new Date(a.submittedAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {activeTab === "My Profile" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="bg-white p-6 rounded-xl border shadow-sm space-y-2 text-sm">
            <h3 className="font-bold text-lg text-gray-900 mb-3">Student Profile</h3>
            <div><strong>Name:</strong> {currentUser.name}</div>
            <div><strong>Roll Number:</strong> {currentUser.rollNumber || "—"}</div>
            <div><strong>Email:</strong> {currentUser.email}</div>
            <div><strong>School:</strong> {currentUser.school || "—"}</div>
            <div><strong>Department:</strong> {currentUser.department?.name || "—"}</div>
            <div><strong>Semester:</strong> {currentUser.semester?.name || "—"}</div>
            <div><strong>Section:</strong> {currentUser.section?.name || "—"}</div>
          </div>
          <form onSubmit={handleChangePassword} className="bg-white p-6 rounded-xl border shadow-sm space-y-3">
            <h3 className="font-bold text-lg text-gray-900">Change Password</h3>
            <input type="password" required placeholder="Current Password" value={pwdForm.currentPassword} onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            <input type="password" required minLength={6} placeholder="New Password" value={pwdForm.newPassword} onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
            <button type="submit" className="px-4 py-2 bg-gray-900 text-white text-sm font-bold rounded-lg">Update Password</button>
          </form>
        </div>
      )}
    </div>
  );
}
