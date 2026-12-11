import { useState, useEffect } from "react";
import { apiFetch, getStoredToken, setStoredToken } from "./api";
import AuthView from "./components/AuthView";
import AdminDashboard from "./components/AdminDashboard";
import FacultyDashboard from "./components/FacultyDashboard";
import StudentDashboard from "./components/StudentDashboard";
import type { User } from "./types";

function getInitials(name: string) {
  const parts = (name || "U").trim().split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
}

function App() {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [authChecking, setAuthChecking] = useState(true);
  const [notification, setNotification] = useState<{ type: "success" | "error"; message: string } | null>(null);
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);

  const showNotification = (type: "success" | "error", message: string) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 5000);
  };

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecking(false);
      return;
    }
    apiFetch<{ user: User }>("/auth/me")
      .then((res) => setCurrentUser(res.user))
      .catch(() => setStoredToken(""))
      .finally(() => setAuthChecking(false));
  }, []);

  const handleLogout = () => {
    setStoredToken("");
    setCurrentUser(null);
    setShowProfileModal(false);
  };

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      showNotification("error", "Please choose an image smaller than 1 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || "");
      setPhotoUploading(true);
      try {
        const res = await apiFetch<{ user: User }>("/auth/me/profile", {
          method: "PATCH",
          body: JSON.stringify({ profilePhoto: dataUrl }),
        });
        setCurrentUser(res.user);
        showNotification("success", "Profile picture updated.");
      } catch (err: any) {
        showNotification("error", err.message || "Failed to update profile picture");
      } finally {
        setPhotoUploading(false);
      }
    };
    reader.readAsDataURL(file);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center text-sm text-gray-600 font-medium">
        Verifying CampusOS session...
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthView
        onLoginSuccess={(user) => {
          setCurrentUser(user);
          showNotification("success", `Welcome back, ${user.name}!`);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-gray-50 text-gray-900 font-sans flex flex-col">
      <header className="bg-white border-b border-gray-200 sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="w-8 h-8 rounded-lg bg-yellow-400 flex items-center justify-center font-bold text-black text-lg shadow-sm">
              C
            </span>
            <div>
              <span className="font-bold text-xl tracking-tight text-gray-900">CampusOS</span>
              <span className="ml-2 px-2 py-0.5 text-xs font-bold rounded-full bg-gray-100 text-gray-700">
                {currentUser.role}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowProfileModal(true)}
              title="View Profile Details"
              className="flex items-center gap-2.5 px-2.5 py-1.5 rounded-xl hover:bg-gray-100 transition-colors text-left"
            >
              {currentUser.profilePhoto ? (
                <img
                  src={currentUser.profilePhoto}
                  alt={currentUser.name}
                  className="w-9 h-9 rounded-full object-cover border-2 border-yellow-400 shadow-sm"
                />
              ) : (
                <span className="w-9 h-9 rounded-full bg-yellow-400 text-black font-extrabold text-xs flex items-center justify-center border border-yellow-500 shadow-sm">
                  {getInitials(currentUser.name)}
                </span>
              )}
              <div className="hidden sm:block">
                <div className="text-sm font-semibold text-gray-900 leading-tight">{currentUser.name}</div>
                <div className="text-xs text-gray-500 leading-tight">
                  {currentUser.rollNumber || currentUser.employeeId || currentUser.email}
                </div>
              </div>
            </button>

            <button
              onClick={handleLogout}
              className="px-3.5 py-1.5 text-xs font-bold rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-100"
            >
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8">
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

        {currentUser.role === "Admin" && (
          <AdminDashboard currentUser={currentUser} onNotify={showNotification} />
        )}
        {currentUser.role === "Teacher" && (
          <FacultyDashboard currentUser={currentUser} onNotify={showNotification} />
        )}
        {currentUser.role === "Student" && (
          <StudentDashboard currentUser={currentUser} onNotify={showNotification} />
        )}
      </main>

      {/* Profile Details Modal (Available for Student, Teacher, and Admin) */}
      {showProfileModal && (
        <div
          className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
          onClick={() => setShowProfileModal(false)}
        >
          <div
            className="bg-white rounded-2xl max-w-md w-full p-6 space-y-5 shadow-xl border border-gray-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h3 className="text-lg font-bold text-gray-900">{currentUser.role} Profile</h3>
              <button onClick={() => setShowProfileModal(false)} className="text-gray-400 hover:text-gray-700 font-bold">
                ✕
              </button>
            </div>

            <div className="flex items-center gap-4">
              {currentUser.profilePhoto ? (
                <img
                  src={currentUser.profilePhoto}
                  alt={currentUser.name}
                  className="w-16 h-16 rounded-full object-cover border-2 border-yellow-400 shadow-sm"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-yellow-400 text-black font-extrabold text-xl flex items-center justify-center border-2 border-yellow-500">
                  {getInitials(currentUser.name)}
                </div>
              )}
              <div>
                <div className="text-lg font-bold text-gray-900">{currentUser.name}</div>
                <div className="text-xs text-gray-500">{currentUser.email}</div>
                <label className="inline-block mt-2 px-3 py-1 bg-gray-900 text-white text-xs font-bold rounded-lg cursor-pointer hover:bg-gray-800">
                  {photoUploading ? "Uploading..." : "Change Profile Photo"}
                  <input type="file" accept="image/*" onChange={handlePhotoChange} className="hidden" />
                </label>
              </div>
            </div>

            <div className="bg-gray-50 rounded-xl p-4 space-y-2 text-sm border border-gray-100">
              <div className="flex justify-between">
                <span className="text-gray-500">Role</span>
                <span className="font-bold text-gray-900">{currentUser.role}</span>
              </div>
              {currentUser.rollNumber && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Roll Number</span>
                  <span className="font-mono font-bold text-gray-900">{currentUser.rollNumber}</span>
                </div>
              )}
              {currentUser.employeeId && (
                <div className="flex justify-between">
                  <span className="text-gray-500">Employee ID</span>
                  <span className="font-mono font-bold text-gray-900">{currentUser.employeeId}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-gray-500">School</span>
                <span className="font-semibold text-gray-900">{currentUser.school || "—"}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-gray-500">Department</span>
                <span className="font-semibold text-gray-900">
                  {currentUser.department ? `${currentUser.department.name} (${currentUser.department.code})` : "—"}
                </span>
              </div>
              {currentUser.role === "Student" && (
                <>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Semester</span>
                    <span className="font-semibold text-gray-900">{currentUser.semester?.name || "—"}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-500">Section</span>
                    <span className="font-semibold text-gray-900">{currentUser.section?.name || "—"}</span>
                  </div>
                </>
              )}
              <div className="flex justify-between">
                <span className="text-gray-500">Status</span>
                <span className="font-bold text-green-700">{currentUser.isActive ? "Active" : "Inactive"}</span>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                onClick={() => setShowProfileModal(false)}
                className="px-4 py-2 bg-gray-900 text-white text-xs font-bold rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
