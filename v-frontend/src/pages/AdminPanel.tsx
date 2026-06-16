import React, { useState, useEffect, useCallback } from "react";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";
import { useNavigate } from "react-router-dom";
import {
  Users, FileText, HardDrive, Shield, Search, Trash2, CheckCircle,
  XCircle, ChevronLeft, Crown, BarChart3, RefreshCw, Eye, Download,
  Sun, Moon, LogOut
} from "lucide-react";
import { toast } from "sonner";

interface AdminStats {
  totalUsers: number;
  totalFiles: number;
  totalStorage: number;
  verifiedUsers: number;
  recentUsers: any[];
}

interface AdminUser {
  id: number;
  email: string;
  email_verified: boolean;
  is_admin: boolean;
  created_at: string;
  file_count: number;
  storage_used: number;
}

interface AdminFile {
  id: number;
  filename: string;
  filetype: string;
  size: number;
  upload_date: string;
  created_at: string;
  owner_email: string;
  owner_id: number;
  in_trash: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-IN", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

type Tab = "overview" | "users" | "files";

export default function AdminPanel() {
  const { token, user, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<Tab>("overview");
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [files, setFiles] = useState<AdminFile[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const headers = { Authorization: `Bearer ${token}` };

  const fetchStats = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/stats", { headers });
      if (res.ok) setStats(await res.json());
    } catch {}
  }, [token]);

  const fetchUsers = useCallback(async () => {
    try {
      const url = searchQuery
        ? `/api/admin/users?search=${encodeURIComponent(searchQuery)}`
        : "/api/admin/users";
      const res = await fetch(url, { headers });
      if (res.ok) setUsers(await res.json());
    } catch {}
  }, [token, searchQuery]);

  const fetchFiles = useCallback(async () => {
    try {
      const url = searchQuery
        ? `/api/admin/files?search=${encodeURIComponent(searchQuery)}`
        : "/api/admin/files";
      const res = await fetch(url, { headers });
      if (res.ok) setFiles(await res.json());
    } catch {}
  }, [token, searchQuery]);

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchStats(), fetchUsers(), fetchFiles()]).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (activeTab === "users") fetchUsers();
    else if (activeTab === "files") fetchFiles();
  }, [searchQuery]);

  const toggleVerify = async (userId: number) => {
    try {
      const res = await fetch(`/api/admin/users/${userId}/verify`, { method: "PUT", headers });
      if (res.ok) {
        const updated = await res.json();
        setUsers(prev => prev.map(u => u.id === userId ? { ...u, email_verified: updated.email_verified } : u));
        toast.success(`User ${updated.email} ${updated.email_verified ? "verified" : "unverified"}`);
      }
    } catch { toast.error("Failed to update user"); }
  };

  const toggleAdmin = async (userId: number) => {
    try {
      const res = await fetch(`/api/admin/users/${userId}/admin`, { method: "PUT", headers });
      if (res.ok) {
        const updated = await res.json();
        setUsers(prev => prev.map(u => u.id === userId ? { ...u, is_admin: updated.is_admin } : u));
        toast.success(`User ${updated.email} ${updated.is_admin ? "promoted to admin" : "demoted from admin"}`);
      } else {
        const err = await res.json();
        toast.error(err.error);
      }
    } catch { toast.error("Failed to update user"); }
  };

  const deleteUser = async (userId: number, email: string) => {
    if (!confirm(`Are you sure you want to permanently delete ${email} and ALL their data?`)) return;
    try {
      const res = await fetch(`/api/admin/users/${userId}`, { method: "DELETE", headers });
      if (res.ok) {
        setUsers(prev => prev.filter(u => u.id !== userId));
        toast.success(`User ${email} deleted`);
        fetchStats();
      } else {
        const err = await res.json();
        toast.error(err.error);
      }
    } catch { toast.error("Failed to delete user"); }
  };

  const deleteFile = async (fileId: number, filename: string) => {
    if (!confirm(`Delete file "${filename}" permanently?`)) return;
    try {
      const res = await fetch(`/api/admin/files/${fileId}`, { method: "DELETE", headers });
      if (res.ok) {
        setFiles(prev => prev.filter(f => f.id !== fileId));
        toast.success(`File "${filename}" deleted`);
        fetchStats();
      }
    } catch { toast.error("Failed to delete file"); }
  };

  const fetchAdminFileBlob = async (fileId: number, view = false) => {
    const res = await fetch(`/api/admin/files/${fileId}/download${view ? "?view=inline" : ""}`, {
      headers,
    });
    if (!res.ok) throw new Error("Download failed");
    return res.blob();
  };

  const viewFile = async (fileId: number) => {
    try {
      const blob = await fetchAdminFileBlob(fileId, true);
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch {
      toast.error("Failed to open file");
    }
  };

  const downloadFile = async (fileId: number, filename: string) => {
    try {
      const blob = await fetchAdminFileBlob(fileId);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Failed to download file");
    }
  };

  const refreshAll = () => {
    setLoading(true);
    Promise.all([fetchStats(), fetchUsers(), fetchFiles()]).finally(() => setLoading(false));
  };

  if (loading && !stats) {
    return (
      <div className="flex items-center justify-center h-screen bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary"></div>
      </div>
    );
  }

  const tabs: { key: Tab; label: string; icon: React.ReactNode }[] = [
    { key: "overview", label: "Overview", icon: <BarChart3 className="w-4 h-4" /> },
    { key: "users", label: "Users", icon: <Users className="w-4 h-4" /> },
    { key: "files", label: "Files", icon: <FileText className="w-4 h-4" /> },
  ];

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="border-b border-border bg-card sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <button onClick={() => navigate("/dashboard")} className="p-2 rounded-lg hover:bg-muted transition-all">
                <ChevronLeft className="w-5 h-5 text-foreground" />
              </button>
              <div className="w-10 h-10 bg-gradient-to-br from-primary to-secondary rounded-lg flex items-center justify-center">
                <Shield className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-foreground">Admin Panel</h1>
                <p className="text-xs text-muted-foreground">Master Controller</p>
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                onClick={toggleTheme}
                className="p-2 rounded-lg hover:bg-muted transition-all"
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              >
                {theme === "dark" ? (
                  <Sun className="w-5 h-5 text-amber-400" />
                ) : (
                  <Moon className="w-5 h-5 text-muted-foreground" />
                )}
              </button>
              <button onClick={refreshAll} className="p-2 rounded-lg hover:bg-muted transition-all" title="Refresh">
                <RefreshCw className={`w-5 h-5 text-muted-foreground ${loading ? "animate-spin" : ""}`} />
              </button>
              <button
                onClick={handleLogout}
                className="p-2 rounded-lg hover:bg-destructive/10 transition-all"
                title="Logout"
              >
                <LogOut className="w-5 h-5 text-destructive" />
              </button>
            </div>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 mt-4">
            {tabs.map(tab => (
              <button
                key={tab.key}
                onClick={() => { setActiveTab(tab.key); setSearchQuery(""); }}
                className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all ${
                  activeTab === tab.key
                    ? "bg-primary text-white"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {tab.icon}
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Content */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
        {/* ── OVERVIEW TAB ── */}
        {activeTab === "overview" && stats && (
          <div className="space-y-6">
            {/* Stats Cards */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-card border border-border rounded-xl p-5">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                    <Users className="w-5 h-5 text-primary" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-foreground">{stats.totalUsers}</p>
                <p className="text-sm text-muted-foreground">Total Users</p>
              </div>
              <div className="bg-card border border-border rounded-xl p-5">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 bg-secondary/10 rounded-lg flex items-center justify-center">
                    <FileText className="w-5 h-5 text-secondary" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-foreground">{stats.totalFiles}</p>
                <p className="text-sm text-muted-foreground">Total Files</p>
              </div>
              <div className="bg-card border border-border rounded-xl p-5">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 bg-green-500/10 rounded-lg flex items-center justify-center">
                    <HardDrive className="w-5 h-5 text-green-500" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-foreground">{formatBytes(stats.totalStorage)}</p>
                <p className="text-sm text-muted-foreground">Total Storage</p>
              </div>
              <div className="bg-card border border-border rounded-xl p-5">
                <div className="flex items-center gap-3 mb-3">
                  <div className="w-10 h-10 bg-amber-500/10 rounded-lg flex items-center justify-center">
                    <CheckCircle className="w-5 h-5 text-amber-500" />
                  </div>
                </div>
                <p className="text-2xl font-bold text-foreground">
                  {stats.totalUsers > 0 ? Math.round((stats.verifiedUsers / stats.totalUsers) * 100) : 0}%
                </p>
                <p className="text-sm text-muted-foreground">Verified Users</p>
              </div>
            </div>

            {/* Recent Users */}
            <div className="bg-card border border-border rounded-xl p-5">
              <h3 className="text-lg font-semibold text-foreground mb-4">Recent Signups</h3>
              <div className="space-y-3">
                {stats.recentUsers.map(u => (
                  <div key={u.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                    <div className="flex items-center gap-3">
                      <div className="w-8 h-8 bg-primary/10 rounded-full flex items-center justify-center text-sm font-semibold text-primary">
                        {u.email[0].toUpperCase()}
                      </div>
                      <div>
                        <p className="text-sm font-medium text-foreground">{u.email}</p>
                        <p className="text-xs text-muted-foreground">{formatDate(u.created_at)}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {u.is_admin && (
                        <span className="text-xs bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-full font-medium">Admin</span>
                      )}
                      {u.email_verified ? (
                        <span className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-0.5 rounded-full font-medium">Verified</span>
                      ) : (
                        <span className="text-xs bg-red-500/10 text-red-500 px-2 py-0.5 rounded-full font-medium">Unverified</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── USERS TAB ── */}
        {activeTab === "users" && (
          <div className="space-y-4">
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search users by email..."
                className="w-full pl-10 pr-4 py-2.5 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              />
            </div>

            {/* Users Table */}
            <div className="bg-card border border-border rounded-xl overflow-hidden">
              <div className="overflow-x-auto scrollbar-thin">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50">
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground">User</th>
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Status</th>
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Files</th>
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Storage</th>
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden lg:table-cell">Joined</th>
                      <th className="text-right px-4 py-3 font-medium text-muted-foreground">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {users.map(u => (
                      <tr key={u.id} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <div className="w-7 h-7 bg-primary/10 rounded-full flex items-center justify-center text-xs font-semibold text-primary flex-shrink-0">
                              {u.email[0].toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="text-foreground font-medium truncate">{u.email}</p>
                              <div className="flex items-center gap-1 sm:hidden">
                                {u.is_admin && <span className="text-xs text-amber-500">Admin</span>}
                                {u.email_verified ? (
                                  <CheckCircle className="w-3 h-3 text-green-500" />
                                ) : (
                                  <XCircle className="w-3 h-3 text-red-500" />
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 hidden sm:table-cell">
                          <div className="flex items-center gap-2">
                            {u.is_admin && (
                              <span className="text-xs bg-amber-500/10 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-full font-medium">Admin</span>
                            )}
                            {u.email_verified ? (
                              <span className="text-xs bg-green-500/10 text-green-600 dark:text-green-400 px-2 py-0.5 rounded-full font-medium">Verified</span>
                            ) : (
                              <span className="text-xs bg-red-500/10 text-red-500 px-2 py-0.5 rounded-full font-medium">Unverified</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-foreground hidden md:table-cell">{u.file_count}</td>
                        <td className="px-4 py-3 text-foreground hidden md:table-cell">{formatBytes(u.storage_used)}</td>
                        <td className="px-4 py-3 text-muted-foreground hidden lg:table-cell">{formatDate(u.created_at)}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => toggleVerify(u.id)}
                              className={`p-1.5 rounded-lg transition-all ${
                                u.email_verified
                                  ? "text-green-500 hover:bg-green-500/10"
                                  : "text-red-500 hover:bg-red-500/10"
                              }`}
                              title={u.email_verified ? "Unverify user" : "Verify user"}
                            >
                              {u.email_verified ? <CheckCircle className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                            </button>
                            <button
                              onClick={() => toggleAdmin(u.id)}
                              className={`p-1.5 rounded-lg transition-all ${
                                u.is_admin
                                  ? "text-amber-500 hover:bg-amber-500/10"
                                  : "text-muted-foreground hover:bg-muted"
                              }`}
                              title={u.is_admin ? "Remove admin" : "Make admin"}
                            >
                              <Crown className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => deleteUser(u.id, u.email)}
                              className="p-1.5 rounded-lg text-destructive hover:bg-destructive/10 transition-all"
                              title="Delete user"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {users.length === 0 && (
                <div className="text-center py-8 text-muted-foreground">No users found</div>
              )}
            </div>
          </div>
        )}

        {/* ── FILES TAB ── */}
        {activeTab === "files" && (
          <div className="space-y-4">
            {/* Search */}
            <div className="relative">
              <Search className="absolute left-3 top-3 w-5 h-5 text-muted-foreground" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search files by name or owner email..."
                className="w-full pl-10 pr-4 py-2.5 border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
              />
            </div>

            {/* Files Table */}
            <div className="bg-card border border-border rounded-xl overflow-hidden">
              <div className="overflow-x-auto scrollbar-thin">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-border bg-muted/50">
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground">File</th>
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden sm:table-cell">Owner</th>
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Size</th>
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden md:table-cell">Type</th>
                      <th className="text-left px-4 py-3 font-medium text-muted-foreground hidden lg:table-cell">Uploaded</th>
                      <th className="text-right px-4 py-3 font-medium text-muted-foreground">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {files.map(f => (
                      <tr key={f.id} className="border-b border-border last:border-0 hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2 min-w-0">
                            <FileText className="w-4 h-4 text-primary flex-shrink-0" />
                            <span className="text-foreground font-medium truncate max-w-[200px]">{f.filename}</span>
                            {f.in_trash && (
                              <span className="text-xs bg-red-500/10 text-red-500 px-1.5 py-0.5 rounded font-medium flex-shrink-0">Trash</span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground hidden sm:table-cell truncate max-w-[180px]">{f.owner_email}</td>
                        <td className="px-4 py-3 text-foreground hidden md:table-cell">{formatBytes(f.size)}</td>
                        <td className="px-4 py-3 text-muted-foreground hidden md:table-cell">
                          <span className="text-xs bg-muted px-2 py-0.5 rounded">{f.filetype.split("/").pop()}</span>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground hidden lg:table-cell">{formatDate(f.upload_date || f.created_at)}</td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => viewFile(f.id)}
                              className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-500/10 transition-all"
                              title="View file"
                            >
                              <Eye className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => downloadFile(f.id, f.filename)}
                              className="p-1.5 rounded-lg text-green-500 hover:bg-green-500/10 transition-all inline-flex"
                              title="Download file"
                            >
                              <Download className="w-4 h-4" />
                            </button>
                            <button
                              onClick={() => deleteFile(f.id, f.filename)}
                              className="p-1.5 rounded-lg text-destructive hover:bg-destructive/10 transition-all"
                              title="Delete file permanently"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {files.length === 0 && (
                <div className="text-center py-8 text-muted-foreground">No files found</div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
