import React, { useState, useEffect, useRef } from "react";
import { useAuth } from "../contexts/AuthContext";
import {
  FileText, Images, Video, File, Trash2, Files,
  Menu, X, Shield, Users, Loader2
} from "lucide-react";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { StorageStatsResponse } from "@shared/api";
import { formatFileSize } from "../lib/fileUtils";

interface DashboardSidebarProps {
  activeFilter?: string;
  onFilterChange?: (filter: string) => void;
  currentPath?: string;
}

const STORAGE_LIMIT_BYTES = 200 * 1024 * 1024; // 200 MB (Enforced by backend)

function ProfileAvatar({ userId, email, token }: { userId: number; email: string; token: string }) {
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [timestamp, setTimestamp] = useState(Date.now());
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let objectUrl: string | null = null;
    let mounted = true;

    async function loadAvatar() {
      try {
        const res = await fetch(`/api/users/${userId}/profile-photo?t=${timestamp}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (!res.ok) throw new Error("No custom avatar");
        
        const blob = await res.blob();
        if (mounted) {
          objectUrl = URL.createObjectURL(blob);
          setAvatarUrl(objectUrl);
        }
      } catch (e) {
        if (mounted) {
          setAvatarUrl(`https://ui-avatars.com/api/?name=${encodeURIComponent(email)}&background=random`);
        }
      }
    }
    
    loadAvatar();
    
    return () => {
      mounted = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [userId, email, token, timestamp]);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 2 * 1024 * 1024) {
      toast.error("Image exceeds 2MB limit");
      return;
    }
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Only JPEG, PNG, and WebP are allowed");
      return;
    }

    setIsUploading(true);
    const formData = new FormData();
    formData.append("photo", file);

    try {
      const res = await fetch("/api/users/profile-photo", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });

      if (res.ok) {
        toast.success("Profile photo updated");
        setTimestamp(Date.now());
      } else {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || "Failed to update profile photo");
      }
    } catch {
      toast.error("System error uploading photo");
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="px-4 py-3 mx-3 mt-3 bg-sidebar-accent/80 rounded-xl border border-sidebar-border/40 flex items-center gap-3">
      <div className="relative group cursor-pointer flex-shrink-0" onClick={() => !isUploading && fileInputRef.current?.click()}>
        {avatarUrl ? (
          <img 
            src={avatarUrl}
            className="w-10 h-10 rounded-full object-cover border-2 border-sidebar-primary/30 group-hover:opacity-50 transition-opacity"
            alt="Profile"
          />
        ) : (
          <div className="w-10 h-10 rounded-full bg-sidebar-background flex items-center justify-center border-2 border-sidebar-primary/30">
            <Loader2 className="w-4 h-4 animate-spin text-sidebar-primary/50" />
          </div>
        )}
        
        <div className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity rounded-full bg-black/50">
          {isUploading ? (
            <Loader2 className="w-4 h-4 animate-spin text-white" />
          ) : (
            <span className="text-[10px] text-white font-bold uppercase">Edit</span>
          )}
        </div>
        <input type="file" ref={fileInputRef} className="hidden" accept="image/jpeg,image/png,image/webp" onChange={handleUpload} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] font-bold text-sidebar-primary/90 mb-0.5 uppercase tracking-wider">Signed in as</p>
        <p className="text-sm font-medium text-sidebar-foreground truncate">{email}</p>
      </div>
    </div>
  );
}

export default function DashboardSidebar({
  activeFilter = "all",
  onFilterChange = () => {},
  currentPath = "/dashboard",
}: DashboardSidebarProps) {
  const { user, token } = useAuth();
  const navigate = useNavigate();
  const [stats, setStats] = useState<StorageStatsResponse | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (!token) return;
    fetch("/api/files/stats", {
      headers: { Authorization: `Bearer ${token}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setStats(data))
      .catch(() => {/* fail silently */});
  }, [token]);

  // Close sidebar on navigation (mobile)
  const handleFilterClick = (filter: string) => {
    if (currentPath !== "/dashboard") {
      navigate("/dashboard");
    }
    // Need a tiny delay so the navigation fully registers before filter applies inside Dashboard if they are totally decoupled,
    // but usually onFilterChange is enough if Dashboard is rendering.
    // If Dashboard loses state, it might need query params, but Dashboard is controlled by state here.
    // Let's call onFilterChange after a tick or just rely on the component mounting with default.
    setTimeout(() => onFilterChange(filter), 0);
    setMobileOpen(false);
  };

  const filters = [
    { id: "all", label: "All Files", icon: Files },
    { id: "image", label: "Images", icon: Images },
    { id: "video", label: "Videos", icon: Video },
    { id: "application/pdf", label: "PDFs", icon: File },
    { id: "text", label: "Documents", icon: FileText },
  ];

  // Storage bar calculations
  const usedBytes = stats?.total_bytes ?? 0;
  const pct = Math.min(100, (usedBytes / STORAGE_LIMIT_BYTES) * 100);
  const barColor =
    pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-400" : "bg-green-500";

  const sidebarContent = (
    <>
      {/* Header */}
      <div className="p-6 border-b border-sidebar-border/60 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold bg-gradient-to-r from-sidebar-primary to-sidebar-primary/70 bg-clip-text text-transparent tracking-tight">
            VaultBox
          </h1>
          <p className="text-xs text-sidebar-foreground/50 mt-0.5 font-medium tracking-wide uppercase">Secure Storage</p>
        </div>
        {/* Close button on mobile */}
        <button
          onClick={() => setMobileOpen(false)}
          className="lg:hidden p-1.5 rounded-lg hover:bg-sidebar-accent transition-colors"
        >
          <X className="w-4.5 h-4.5 text-sidebar-foreground/70" />
        </button>
      </div>

      {/* User Info with Avatar */}
      {user && token && <ProfileAvatar userId={user.id} email={user.email} token={token} />}

      {/* Navigation */}
      <nav className="flex-1 px-3 py-5 space-y-1">
        {filters.map((filter) => {
          const Icon = filter.icon;
          const isActive = activeFilter === filter.id;
          return (
            <button
              key={filter.id}
              onClick={() => handleFilterClick(filter.id)}
              className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-150 ${
                isActive
                  ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-lg shadow-sidebar-primary/20"
                  : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
              }`}
            >
              <Icon className={`w-4.5 h-4.5 ${isActive ? "" : "opacity-70"}`} />
              <span className="font-medium text-sm">{filter.label}</span>
            </button>
          );
        })}

        {/* Memories & Connections */}
        <div className="pt-3 mt-3 border-t border-sidebar-border/60 space-y-1">
          <p className="px-4 text-[10px] font-bold text-sidebar-foreground/35 uppercase tracking-widest mb-2">Smart Features</p>
          <button
            onClick={() => { navigate("/memories"); setMobileOpen(false); }}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-150 ${
              currentPath === "/memories"
                ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-lg shadow-sidebar-primary/20"
                : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            }`}
          >
            <Images className="w-4.5 h-4.5 opacity-80" />
            <span className="font-medium text-sm">Memories</span>
          </button>
          <button
            onClick={() => { navigate("/connections"); setMobileOpen(false); }}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-150 ${
              currentPath === "/connections"
                ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-lg shadow-sidebar-primary/20"
                : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            }`}
          >
            <Users className="w-4.5 h-4.5 opacity-80" />
            <span className="font-medium text-sm">Connections</span>
          </button>
        </div>

        {/* Trash */}
        <div className="pt-3 mt-3 border-t border-sidebar-border/60 space-y-1">
          <button
            onClick={() => handleFilterClick("trash")}
            className={`w-full flex items-center gap-3 px-4 py-2.5 rounded-xl transition-all duration-150 ${
              activeFilter === "trash"
                ? "bg-sidebar-primary text-sidebar-primary-foreground shadow-lg shadow-sidebar-primary/20"
                : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground"
            }`}
          >
            <Trash2 className="w-4.5 h-4.5 opacity-80" />
            <span className="font-medium text-sm">Trash</span>
          </button>
        </div>

        {/* Admin Panel — only for admins */}
        {user?.is_admin && (
          <button
            onClick={() => { navigate("/admin"); setMobileOpen(false); }}
            className="w-full flex items-center gap-3 px-4 py-2.5 rounded-xl text-amber-400/90 hover:bg-sidebar-accent transition-all duration-150 mt-1"
          >
            <Shield className="w-4.5 h-4.5 opacity-80" />
            <span className="font-medium text-sm">Admin Panel</span>
          </button>
        )}
      </nav>

      {/* Storage usage bar */}
      {stats && (
        <div className="px-3 pb-4">
          <div className="bg-sidebar-accent/60 rounded-xl p-3.5 border border-sidebar-border/40 space-y-2.5">
            <div className="flex items-center justify-between mb-1">
              <p className="text-[10px] font-bold text-sidebar-foreground/40 uppercase tracking-widest">Storage</p>
              <span className="text-[10px] font-semibold text-sidebar-foreground/50">{Math.round(pct)}%</span>
            </div>
            <div className="w-full h-1 bg-sidebar-border/60 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-700 ${
                  pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-400" : "bg-sidebar-primary"
                }`}
                style={{ width: `${pct}%` }}
              />
            </div>
            <p className="text-xs font-medium text-sidebar-foreground/70">
              {formatFileSize(usedBytes)}{" "}
              <span className="text-sidebar-foreground/40">/ {formatFileSize(STORAGE_LIMIT_BYTES)}</span>
            </p>
            <p className="text-[11px] text-sidebar-foreground/40">
              {stats.total_files} {stats.total_files === 1 ? "file" : "files"}
              {stats.trash_files > 0 && (
                <> · <span className="text-amber-400/80">{stats.trash_files} in trash</span></>
              )}
            </p>
          </div>
        </div>
      )}


    </>
  );

  return (
    <>
      {/* — Mobile hamburger button (visible < lg) — */}
      <button
        onClick={() => setMobileOpen(true)}
        className="lg:hidden fixed top-4 left-4 z-40 p-2 bg-card border border-border rounded-lg shadow-md hover:bg-muted transition-all"
        aria-label="Open menu"
      >
        <Menu className="w-5 h-5 text-foreground" />
      </button>

      {/* — Mobile overlay backdrop — */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 bg-black/40 z-40"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* — Sidebar — */}
      <div
        className={`
          fixed left-0 top-0 h-screen z-50 flex flex-col overflow-y-auto
          bg-sidebar-background border-r border-sidebar-border/60
          w-64 transition-transform duration-300 ease-in-out
          ${mobileOpen ? "translate-x-0" : "-translate-x-full"}
          lg:translate-x-0 lg:z-auto
        `}
        style={{
          boxShadow: "4px 0 24px hsl(215 28% 4% / 0.35)"
        }}
      >
        {sidebarContent}
      </div>
    </>
  );
}
