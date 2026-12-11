import { useState, useEffect } from "react";
import { apiFetch, downloadWithAuth } from "../api";
import type {
  User,
  Department,
  Semester,
  Section,
  Exam,
  ExamAttempt,
  AuditLog,
  SystemSettings,
  Role,
} from "../types";

interface AdminDashboardProps {
  currentUser: User;
  onNotify: (type: "success" | "error", message: string) => void;
}

type AdminTab = "Overview" | "Users" | "Academic" | "BulkImport" | "ExamsResults" | "Settings" | "AuditLogs";

export default function AdminDashboard({ onNotify }: AdminDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>("Overview");
  const [users, setUsers] = useState<User[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [semesters, setSemesters] = useState<Semester[]>([]);
  const [sections, setSections] = useState<Section[]>([]);
  const [exams, setExams] = useState<Exam[]>([]);
  const [attempts, setAttempts] = useState<ExamAttempt[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [settings, setSettings] = useState<SystemSettings | null>(null);
  const [loading, setLoading] = useState(false);

  // User creation form
  const [userForm, setUserForm] = useState({
    name: "",
    email: "",
    password: "",
    role: "Student" as Role,
    rollNumber: "",
    employeeId: "",
    school: "",
    customSchool: "",
    department: "",
    semester: "",
    section: "",
  });
  const [roleFilter, setRoleFilter] = useState("");
  const [searchQuery, setSearchQuery] = useState("");

  // Academic forms
  const [deptForm, setDeptForm] = useState({ name: "", code: "", description: "" });
  const [semForm, setSemForm] = useState({ name: "", number: "1", department: "" });
  const [secForm, setSecForm] = useState({ name: "", department: "", semester: "" });

  // Bulk import
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    skippedCount: number;
    errors: { row: number; rollNumber: string; email: string; reason: string }[];
  } | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [usersRes, acadRes, examsRes, attemptsRes, settingsRes, logsRes] = await Promise.all([
        apiFetch<User[]>("/admin/users"),
        apiFetch<{ departments: Department[]; semesters: Semester[]; sections: Section[] }>("/academic/structure"),
        apiFetch<Exam[]>("/exams"),
        apiFetch<ExamAttempt[]>("/attempts"),
        apiFetch<SystemSettings>("/admin/settings"),
        apiFetch<AuditLog[]>("/admin/audit-logs?limit=100"),
      ]);
      setUsers(usersRes);
      setDepartments(acadRes.departments);
      setSemesters(acadRes.semesters);
      setSections(acadRes.sections);
      setExams(examsRes);
      setAttempts(attemptsRes);
      setSettings(settingsRes);
      setAuditLogs(logsRes);
    } catch (err: any) {
      onNotify("error", err.message || "Failed to load admin data");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const resolvedSchool = userForm.school === "Other" ? userForm.customSchool.trim() : userForm.school;
      await apiFetch("/admin/users", {
        method: "POST",
        body: JSON.stringify({
          ...userForm,
          school: resolvedSchool,
          department: userForm.department || null,
          semester: userForm.semester || null,
          section: userForm.section || null,
        }),
      });
      onNotify("success", `${userForm.role} account created successfully.`);
      setUserForm({
        name: "",
        email: "",
        password: "",
        role: "Student",
        rollNumber: "",
        employeeId: "",
        school: "",
        customSchool: "",
        department: "",
        semester: "",
        section: "",
      });
      loadAll();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleToggleActive = async (u: User) => {
    try {
      await apiFetch(`/admin/users/${u._id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !u.isActive }),
      });
      onNotify("success", `User ${u.isActive ? "deactivated" : "activated"}.`);
      loadAll();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleChangeRole = async (u: User, role: Role) => {
    try {
      await apiFetch(`/admin/users/${u._id}`, {
        method: "PATCH",
        body: JSON.stringify({ role }),
      });
      onNotify("success", `Updated ${u.name}'s role to ${role}.`);
      loadAll();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/academic/departments", { method: "POST", body: JSON.stringify(deptForm) });
      setDeptForm({ name: "", code: "", description: "" });
      onNotify("success", "Department created.");
      loadAll();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleCreateSem = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/academic/semesters", {
        method: "POST",
        body: JSON.stringify({ ...semForm, number: Number(semForm.number), department: semForm.department || null }),
      });
      setSemForm({ name: "", number: "1", department: "" });
      onNotify("success", "Semester created.");
      loadAll();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleCreateSec = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch("/academic/sections", { method: "POST", body: JSON.stringify(secForm) });
      setSecForm({ name: "", department: "", semester: "" });
      onNotify("success", "Section created.");
      loadAll();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) return;
    try {
      const formData = new FormData();
      formData.append("file", importFile);
      const res = await apiFetch<typeof importResult & { message: string }>("/students/bulk-import", {
        method: "POST",
        body: formData,
      });
      setImportResult(res);
      onNotify("success", res.message);
      loadAll();
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!settings) return;
    try {
      await apiFetch("/admin/settings", { method: "PATCH", body: JSON.stringify(settings) });
      onNotify("success", "System settings saved.");
    } catch (err: any) {
      onNotify("error", err.message);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (roleFilter && u.role !== roleFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (
        u.name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.rollNumber || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const tabs: { id: AdminTab; label: string }[] = [
    { id: "Overview", label: "Overview" },
    { id: "Users", label: "Users & Roles" },
    { id: "Academic", label: "Departments & Classes" },
    { id: "BulkImport", label: "Bulk Student Import" },
    { id: "ExamsResults", label: "All Exams & Results" },
    { id: "Settings", label: "System Settings" },
    { id: "AuditLogs", label: "Audit Logs" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 border-b border-gray-200 pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            onClick={() => setActiveTab(t.id)}
            className={`px-3.5 py-2 text-sm font-semibold rounded-lg transition-colors ${
              activeTab === t.id ? "bg-gray-900 text-white" : "bg-white border border-gray-200 text-gray-700 hover:bg-gray-50"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading && <div className="text-sm text-gray-500">Loading administration data...</div>}

      {activeTab === "Overview" && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-2xl font-bold text-gray-900">Administrator Dashboard</h2>
              <p className="text-sm text-gray-500">System-wide governance, accounts, academic structure, and auditability.</p>
            </div>
            <button
              onClick={() => downloadWithAuth("/admin/backup", `campusos_backup_${Date.now()}.json`)}
              className="px-4 py-2 bg-gray-900 text-white text-sm font-bold rounded-lg hover:bg-gray-800"
            >
              Export Database Backup (JSON)
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
              <div className="text-xs font-bold text-gray-500 uppercase">Total Users</div>
              <div className="text-3xl font-extrabold text-gray-900 mt-2">{users.length}</div>
              <div className="text-xs text-gray-500 mt-1">
                {users.filter((u) => u.role === "Teacher").length} Faculty · {users.filter((u) => u.role === "Student").length} Students
              </div>
            </div>
            <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
              <div className="text-xs font-bold text-gray-500 uppercase">Departments</div>
              <div className="text-3xl font-extrabold text-gray-900 mt-2">{departments.length}</div>
              <div className="text-xs text-gray-500 mt-1">{semesters.length} Semesters · {sections.length} Sections</div>
            </div>
            <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
              <div className="text-xs font-bold text-gray-500 uppercase">Examinations</div>
              <div className="text-3xl font-extrabold text-gray-900 mt-2">{exams.length}</div>
              <div className="text-xs text-gray-500 mt-1">{attempts.length} Submissions</div>
            </div>
            <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm">
              <div className="text-xs font-bold text-gray-500 uppercase">Audit Events</div>
              <div className="text-3xl font-extrabold text-gray-900 mt-2">{auditLogs.length}</div>
              <div className="text-xs text-gray-500 mt-1">Recent tracked actions</div>
            </div>
          </div>
        </div>
      )}

      {activeTab === "Users" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateUser} className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-3">
            <h3 className="text-lg font-bold text-gray-900">Create Account</h3>
            <input
              type="text"
              required
              placeholder="Full Name"
              value={userForm.name}
              onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
            <input
              type="email"
              required
              placeholder="College Email"
              value={userForm.email}
              onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
            <input
              type="password"
              required
              minLength={6}
              placeholder="Initial Password (min 6 chars)"
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
            <select
              value={userForm.role}
              onChange={(e) => setUserForm({ ...userForm, role: e.target.value as Role })}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            >
              <option value="Student">Student</option>
              <option value="Teacher">Teacher / Faculty</option>
              <option value="Admin">Admin</option>
            </select>
            {userForm.role === "Student" ? (
              <input
                type="text"
                required
                placeholder="Roll Number (e.g. CS2026-001)"
                value={userForm.rollNumber}
                onChange={(e) => setUserForm({ ...userForm, rollNumber: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            ) : (
              <input
                type="text"
                placeholder="Employee ID (optional)"
                value={userForm.employeeId}
                onChange={(e) => setUserForm({ ...userForm, employeeId: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            )}
            <select
              value={userForm.school}
              onChange={(e) => setUserForm({ ...userForm, school: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            >
              <option value="">Select School (Optional)</option>
              <option value="School of Engineering">School of Engineering</option>
              <option value="School of Business">School of Business</option>
              <option value="School of Computer Applications">School of Computer Applications</option>
              <option value="School of Sciences">School of Sciences</option>
              <option value="School of Humanities & Social Sciences">School of Humanities & Social Sciences</option>
              <option value="School of Law">School of Law</option>
              <option value="School of Design">School of Design</option>
              <option value="Other">Other (Specify)</option>
            </select>
            {userForm.school === "Other" && (
              <input
                type="text"
                required
                placeholder="Enter School Name"
                value={userForm.customSchool}
                onChange={(e) => setUserForm({ ...userForm, customSchool: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            )}
            <select
              value={userForm.department}
              onChange={(e) => setUserForm({ ...userForm, department: e.target.value })}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
            >
              <option value="">Department (Optional)</option>
              {departments.map((d) => (
                <option key={d._id} value={d._id}>{d.name} ({d.code})</option>
              ))}
            </select>
            {userForm.role === "Student" && (
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={userForm.semester}
                  onChange={(e) => setUserForm({ ...userForm, semester: e.target.value })}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="">Semester</option>
                  {semesters.map((s) => (
                    <option key={s._id} value={s._id}>{s.name}</option>
                  ))}
                </select>
                <select
                  value={userForm.section}
                  onChange={(e) => setUserForm({ ...userForm, section: e.target.value })}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="">Section</option>
                  {sections.map((sec) => (
                    <option key={sec._id} value={sec._id}>{sec.name}</option>
                  ))}
                </select>
              </div>
            )}
            <button type="submit" className="w-full py-2.5 bg-gray-900 text-white font-bold rounded-lg text-sm hover:bg-gray-800">
              Create User
            </button>
          </form>

          <div className="lg:col-span-2 bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4">
            <div className="flex flex-wrap gap-3 items-center justify-between">
              <h3 className="text-lg font-bold text-gray-900">User Accounts ({filteredUsers.length})</h3>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Search name, email, roll..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                />
                <select
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="">All Roles</option>
                  <option value="Admin">Admin</option>
                  <option value="Teacher">Teacher</option>
                  <option value="Student">Student</option>
                </select>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                  <tr>
                    <th className="p-3">User</th>
                    <th className="p-3">Role</th>
                    <th className="p-3">Department / Class</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredUsers.map((u) => (
                    <tr key={u._id}>
                      <td className="p-3">
                        <div className="font-semibold text-gray-900">{u.name}</div>
                        <div className="text-xs text-gray-500">{u.email} {u.rollNumber ? `· ${u.rollNumber}` : ""}</div>
                      </td>
                      <td className="p-3">
                        <select
                          value={u.role}
                          onChange={(e) => handleChangeRole(u, e.target.value as Role)}
                          className="px-2 py-1 border border-gray-200 rounded text-xs font-semibold"
                        >
                          <option value="Admin">Admin</option>
                          <option value="Teacher">Teacher</option>
                          <option value="Student">Student</option>
                        </select>
                      </td>
                      <td className="p-3 text-xs text-gray-600">
                        {u.school ? <div className="font-semibold text-gray-800">{u.school}</div> : null}
                        {u.department?.code || "—"} {u.semester ? `· ${u.semester.name}` : ""} {u.section ? `· Sec ${u.section.name}` : ""}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${u.isActive ? "bg-green-100 text-green-800" : "bg-red-100 text-red-700"}`}>
                          {u.isActive ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="p-3">
                        <button
                          onClick={() => handleToggleActive(u)}
                          className="text-xs font-semibold text-blue-600 hover:underline"
                        >
                          {u.isActive ? "Deactivate" : "Activate"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeTab === "Academic" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
            <h3 className="font-bold text-gray-900">Departments</h3>
            <form onSubmit={handleCreateDept} className="space-y-2">
              <input required placeholder="Department Name" value={deptForm.name} onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              <input required placeholder="Code (e.g. CSE)" value={deptForm.code} onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              <button className="w-full py-2 bg-gray-900 text-white text-sm font-bold rounded-lg">Add Department</button>
            </form>
            <ul className="divide-y divide-gray-100 text-sm">
              {departments.map((d) => (
                <li key={d._id} className="py-2 flex justify-between">
                  <span><strong>{d.code}</strong> — {d.name}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
            <h3 className="font-bold text-gray-900">Semesters</h3>
            <form onSubmit={handleCreateSem} className="space-y-2">
              <input required placeholder="Semester Name (e.g. Semester 1)" value={semForm.name} onChange={(e) => setSemForm({ ...semForm, name: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              <input required type="number" min={1} max={12} placeholder="Number" value={semForm.number} onChange={(e) => setSemForm({ ...semForm, number: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              <select value={semForm.department} onChange={(e) => setSemForm({ ...semForm, department: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm">
                <option value="">All Departments</option>
                {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
              </select>
              <button className="w-full py-2 bg-gray-900 text-white text-sm font-bold rounded-lg">Add Semester</button>
            </form>
            <ul className="divide-y divide-gray-100 text-sm">
              {semesters.map((s) => (
                <li key={s._id} className="py-2">{s.name} (Sem {s.number})</li>
              ))}
            </ul>
          </div>

          <div className="bg-white p-5 rounded-xl border border-gray-200 shadow-sm space-y-4">
            <h3 className="font-bold text-gray-900">Sections</h3>
            <form onSubmit={handleCreateSec} className="space-y-2">
              <input required placeholder="Section Name (e.g. A)" value={secForm.name} onChange={(e) => setSecForm({ ...secForm, name: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm" />
              <select required value={secForm.department} onChange={(e) => setSecForm({ ...secForm, department: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm">
                <option value="">Select Department</option>
                {departments.map((d) => <option key={d._id} value={d._id}>{d.name}</option>)}
              </select>
              <select required value={secForm.semester} onChange={(e) => setSecForm({ ...secForm, semester: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm">
                <option value="">Select Semester</option>
                {semesters.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}
              </select>
              <button className="w-full py-2 bg-gray-900 text-white text-sm font-bold rounded-lg">Add Section</button>
            </form>
            <ul className="divide-y divide-gray-100 text-sm">
              {sections.map((sec) => (
                <li key={sec._id} className="py-2">
                  Section <strong>{sec.name}</strong> ({typeof sec.department === "object" ? sec.department.code : ""})
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {activeTab === "BulkImport" && (
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4 max-w-2xl">
          <h3 className="text-lg font-bold text-gray-900">Bulk Student Import (Excel / CSV)</h3>
          <p className="text-sm text-gray-600">
            Upload a <code>.xlsx</code>, <code>.xls</code>, or <code>.csv</code> file with columns:{" "}
            <strong>name</strong>, <strong>email</strong>, <strong>rollNumber</strong>, and optional{" "}
            <strong>school</strong>, <strong>department</strong>, <strong>semester</strong>, <strong>section</strong>, <strong>password</strong>.
          </p>
          <form onSubmit={handleBulkImport} className="space-y-3">
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(e) => setImportFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-gray-700"
            />
            <button
              type="submit"
              disabled={!importFile}
              className="px-5 py-2.5 bg-gray-900 text-white font-bold rounded-lg text-sm disabled:opacity-50"
            >
              Validate & Import Students
            </button>
          </form>

          {importResult && (
            <div className="mt-4 space-y-3">
              <div className="p-3 bg-gray-50 border rounded-lg text-sm">
                Imported: <strong className="text-green-700">{importResult.importedCount}</strong> | Skipped:{" "}
                <strong className="text-red-700">{importResult.skippedCount}</strong>
              </div>
              {importResult.errors.length > 0 && (
                <div className="max-h-60 overflow-y-auto border rounded-lg">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-red-50 text-red-800">
                      <tr>
                        <th className="p-2">Row</th>
                        <th className="p-2">Roll No</th>
                        <th className="p-2">Email</th>
                        <th className="p-2">Validation Error</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {importResult.errors.map((err, i) => (
                        <tr key={i}>
                          <td className="p-2">{err.row}</td>
                          <td className="p-2">{err.rollNumber || "—"}</td>
                          <td className="p-2">{err.email || "—"}</td>
                          <td className="p-2 text-red-700">{err.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {activeTab === "ExamsResults" && (
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-gray-900">All Examinations & Submissions</h3>
            <div className="flex gap-2">
              <button
                onClick={() => downloadWithAuth("/results/export/excel", "campusos_results.xlsx")}
                className="px-3 py-1.5 bg-green-700 text-white text-xs font-bold rounded-lg"
              >
                Export Excel
              </button>
              <button
                onClick={() => downloadWithAuth("/results/export/pdf", "campusos_results.pdf")}
                className="px-3 py-1.5 bg-gray-900 text-white text-xs font-bold rounded-lg"
              >
                Export PDF
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-gray-50 text-xs uppercase text-gray-500">
                <tr>
                  <th className="p-3">Student</th>
                  <th className="p-3">Exam</th>
                  <th className="p-3">Score</th>
                  <th className="p-3">Risk Score</th>
                  <th className="p-3">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {attempts.map((a) => (
                  <tr key={a._id}>
                    <td className="p-3">
                      <div className="font-semibold">{a.studentName}</div>
                      <div className="text-xs text-gray-500">{a.studentRollNo}</div>
                    </td>
                    <td className="p-3">{a.examTitle}</td>
                    <td className="p-3 font-bold">{a.totalScore}/{a.totalMaxMarks} ({a.percentage}%)</td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${(a.riskScore || 0) >= 50 ? "bg-red-100 text-red-700" : "bg-gray-100 text-gray-700"}`}>
                        {a.riskScore || 0}/100
                      </span>
                    </td>
                    <td className="p-3 text-xs text-gray-500">{new Date(a.submittedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {activeTab === "Settings" && settings && (
        <form onSubmit={handleSaveSettings} className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4 max-w-xl">
          <h3 className="text-lg font-bold text-gray-900">System Settings</h3>
          <div>
            <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Institution Name</label>
            <input
              value={settings.collegeName}
              onChange={(e) => setSettings({ ...settings, collegeName: e.target.value })}
              className="w-full px-3 py-2 border rounded-lg text-sm"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Pass Percentage (%)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={settings.passPercentage}
                onChange={(e) => setSettings({ ...settings, passPercentage: Number(e.target.value) })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Default Fullscreen Policy</label>
              <select
                value={settings.defaultFullscreenPolicy}
                onChange={(e) => setSettings({ ...settings, defaultFullscreenPolicy: e.target.value as any })}
                className="w-full px-3 py-2 border rounded-lg text-sm"
              >
                <option value="warn">Warn & Log</option>
                <option value="strike_limit">Strike Limit</option>
                <option value="auto_submit_on_exit">Auto-Submit on Exit</option>
              </select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.allowStudentSelfRegistration}
              onChange={(e) => setSettings({ ...settings, allowStudentSelfRegistration: e.target.checked })}
            />
            Allow Student Self-Registration on Login Page
          </label>
          <button type="submit" className="px-5 py-2.5 bg-gray-900 text-white font-bold rounded-lg text-sm">
            Save Settings
          </button>
        </form>
      )}

      {activeTab === "AuditLogs" && (
        <div className="bg-white p-6 rounded-xl border border-gray-200 shadow-sm space-y-4">
          <h3 className="text-lg font-bold text-gray-900">System Audit Logs</h3>
          <div className="overflow-x-auto max-h-[500px] overflow-y-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-gray-50 uppercase text-gray-500 sticky top-0">
                <tr>
                  <th className="p-2.5">Time</th>
                  <th className="p-2.5">Actor</th>
                  <th className="p-2.5">Action</th>
                  <th className="p-2.5">Target</th>
                  <th className="p-2.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {auditLogs.map((log) => (
                  <tr key={log._id}>
                    <td className="p-2.5 text-gray-500">{new Date(log.createdAt).toLocaleString()}</td>
                    <td className="p-2.5 font-semibold">{log.actorName} ({log.actorRole})</td>
                    <td className="p-2.5 font-mono font-bold text-gray-800">{log.action}</td>
                    <td className="p-2.5">{log.targetType}</td>
                    <td className="p-2.5 text-gray-600">{JSON.stringify(log.details)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
