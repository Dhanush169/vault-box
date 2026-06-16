import React, { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "../contexts/AuthContext";
import DashboardSidebar from "../components/DashboardSidebar";
import UploadDropzone from "../components/UploadDropzone";
import FileCard from "../components/FileCard";
import FolderCard from "../components/FolderCard";
import FilePreviewModal from "../components/FilePreviewModal";
import ShareModal from "../components/ShareModal";
import { VaultFile, VaultFolder, FilesListResponse, FolderListResponse } from "@shared/api";
import { formatFileSize } from "../lib/fileUtils";
import { Search, Grid3x3, List, Loader, ChevronRight, FolderPlus, LogOut, Sun, Moon, Share, CheckCircle2 } from "lucide-react";
import PartnerSelectionModal from "../components/PartnerSelectionModal";
import { toast } from "sonner";
import { useNavigate } from "react-router-dom";
import { useTheme } from "../contexts/ThemeContext";

interface Breadcrumb {
  id: number | null;
  name: string;
}

export default function Dashboard() {
  const { user, token, isLoading: authLoading, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate("/login");
  };

  // Files & folders state
  const [files, setFiles] = useState<VaultFile[]>([]);
  const [folders, setFolders] = useState<VaultFolder[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  // Folder navigation
  const [currentFolderId, setCurrentFolderId] = useState<number | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<Breadcrumb[]>([
    { id: null, name: "All Files" },
  ]);

  // New folder creation
  const [showNewFolderInput, setShowNewFolderInput] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const newFolderInputRef = useRef<HTMLInputElement>(null);

  // UI state
  const [activeFilter, setActiveFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [previewFile, setPreviewFile] = useState<VaultFile | null>(null);
  const [shareFile, setShareFile] = useState<VaultFile | null>(null);
  
  // Multi-select state
  const [isSelectionMode, setIsSelectionMode] = useState(false);
  const [selectedFileIds, setSelectedFileIds] = useState<number[]>([]);
  const [isPartnerModalOpen, setIsPartnerModalOpen] = useState(false);

  // Debounce search input (300ms)
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Auto-focus new folder input when shown
  useEffect(() => {
    if (showNewFolderInput) newFolderInputRef.current?.focus();
  }, [showNewFolderInput]);

  // ── Data fetching ─────────────────────────────────────────────────────────

  const fetchFolders = useCallback(async () => {
    if (!token) return;
    try {
      const params = new URLSearchParams();
      if (currentFolderId !== null) params.set("parent_id", String(currentFolderId));
      const res = await fetch(`/api/folders?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to fetch folders");
      const data: FolderListResponse = await res.json();
      setFolders(data.folders);
    } catch (error) {
      console.error("Failed to fetch folders:", error);
    }
  }, [token, currentFolderId]);

  const fetchFiles = useCallback(async () => {
    if (!token) return;
    setIsLoading(true);
    try {
      const params = new URLSearchParams();
      if (activeFilter !== "all") params.append("type", activeFilter);
      if (debouncedSearch) params.append("search", debouncedSearch);
      if (activeFilter !== "trash") {
        params.append("folder_id", currentFolderId === null ? "null" : String(currentFolderId));
      }

      const response = await fetch(`/api/files?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Failed to fetch files");
      const data: FilesListResponse = await response.json();
      setFiles(data.files);
    } catch (error) {
      console.error("Failed to fetch files:", error);
      toast.error("Failed to load files. Please try again.");
    } finally {
      setIsLoading(false);
    }
  }, [token, activeFilter, debouncedSearch, currentFolderId]);

  useEffect(() => {
    if (!token) return;
    fetchFolders();
    fetchFiles();
    setSelectedFileIds([]); // Reset selection on path/filter change
  }, [fetchFolders, fetchFiles, currentFolderId, activeFilter]);

  // ── Folder navigation ────────────────────────────────────────────────────

  const handleOpenFolder = (folder: VaultFolder) => {
    setCurrentFolderId(folder.id);
    setBreadcrumbs((prev) => [...prev, { id: folder.id, name: folder.name }]);
  };

  const handleBreadcrumbClick = (crumb: Breadcrumb, index: number) => {
    setCurrentFolderId(crumb.id);
    setBreadcrumbs((prev) => prev.slice(0, index + 1));
  };

  // ── Folder CRUD ──────────────────────────────────────────────────────────

  const commitNewFolder = async () => {
    const name = newFolderName.trim();
    setShowNewFolderInput(false);
    setNewFolderName("");
    if (!name || !token) return;

    try {
      const res = await fetch("/api/folders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name, parent_id: currentFolderId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to create folder");
      }
      await fetchFolders();
      toast.success(`Folder "${name}" created`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create folder");
    }
  };

  const handleDeleteFolder = async (folderId: number) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/folders/${folderId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to delete folder");
      }
      setFolders((prev) => prev.filter((f) => f.id !== folderId));
      toast.success("Folder deleted");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to delete folder");
    }
  };

  const handleRenameFolder = async (folderId: number, newName: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/folders/${folderId}/rename`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: newName }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to rename folder");
      }
      const data = await res.json();
      setFolders((prev) => prev.map((f) => (f.id === folderId ? data.folder : f)));
      toast.success("Folder renamed");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to rename folder");
    }
  };

  // ── File operations ──────────────────────────────────────────────────────

  const handleUpload = async (uploadFiles: File[]) => {
    if (!token) return;
    setIsUploading(true);
    try {
      const formData = new FormData();
      uploadFiles.forEach((file) => formData.append("files", file));
      if (currentFolderId !== null) formData.append("folder_id", String(currentFolderId));

      const response = await fetch("/api/files/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!response.ok) {
        const err = await response.json().catch(() => ({}));
        throw new Error(err.error || "Upload failed");
      }
      await fetchFiles();
      toast.success(`${uploadFiles.length} file(s) uploaded successfully`);
    } catch (error) {
      console.error("Upload failed:", error);
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setIsUploading(false);
    }
  };

  const handleMoveFile = async (fileId: number) => {
    // Simple prompt-based move — a full modal picker would be a separate component
    const targetInput = window.prompt("Enter folder ID to move to (leave blank for root):");
    if (targetInput === null) return; // cancelled
    const folderId = targetInput.trim() === "" ? null : parseInt(targetInput, 10);
    if (targetInput.trim() !== "" && isNaN(folderId as number)) {
      toast.error("Invalid folder ID");
      return;
    }

    if (!token) return;
    try {
      const res = await fetch(`/api/files/${fileId}/move`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ folder_id: folderId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Move failed");
      }
      setFiles((prev) => prev.filter((f) => f.id !== fileId));
      toast.success("File moved successfully");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to move file");
    }
  };

  const handleDownload = async (fileId: number) => {
    if (!token) return;
    try {
      const response = await fetch(`/api/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Download failed");
      const blob = await response.blob();
      const file = files.find((f) => f.id === fileId);
      if (file) {
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = file.filename;
        document.body.appendChild(a);
        a.click();
        URL.revokeObjectURL(url);
        document.body.removeChild(a);
      }
    } catch (error) {
      console.error("Download failed:", error);
      toast.error("Download failed. Please try again.");
    }
  };

  const handleDelete = async (fileId: number) => {
    if (!token) return;
    try {
      const response = await fetch(`/api/files/${fileId}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Delete failed");
      setFiles(files.filter((f) => f.id !== fileId));
      toast.success("File moved to trash");
    } catch (error) {
      console.error("Delete failed:", error);
      toast.error("Failed to delete file");
    }
  };

  const handlePermanentDelete = async (fileId: number) => {
    if (!token) return;
    try {
      const response = await fetch(`/api/files/${fileId}/permanent`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Permanent delete failed");
      setFiles(files.filter((f) => f.id !== fileId));
      toast.success("File permanently deleted");
    } catch (error) {
      console.error("Permanent delete failed:", error);
      toast.error("Failed to permanently delete file");
    }
  };

  const handleRestore = async (fileId: number) => {
    if (!token) return;
    try {
      const response = await fetch(`/api/files/${fileId}/restore`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Restore failed");
      setFiles(files.filter((f) => f.id !== fileId));
      toast.success("File restored successfully");
    } catch (error) {
      console.error("Restore failed:", error);
      toast.error("Failed to restore file");
    }
  };

  const toggleFileSelection = (fileId: number) => {
    setSelectedFileIds((prev) =>
      prev.includes(fileId) ? prev.filter((id) => id !== fileId) : [...prev, fileId]
    );
  };

  const selectAllFiles = () => {
    if (selectedFileIds.length === files.length) setSelectedFileIds([]);
    else setSelectedFileIds(files.map(f => f.id));
  };

  // ── Render ────────────────────────────────────────────────────────────────

  if (authLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader className="w-8 h-8 text-primary animate-spin" />
      </div>
    );
  }

  const isTrash = activeFilter === "trash";

  return (
    <div className="flex h-screen bg-background">
      {/* Sidebar */}
      <DashboardSidebar activeFilter={activeFilter} onFilterChange={(f) => {
        setActiveFilter(f);
        // Reset folder navigation when switching filters
        setCurrentFolderId(null);
        setBreadcrumbs([{ id: null, name: "All Files" }]);
      }} />

      {/* Main Content */}
      <div className="lg:ml-64 flex-1 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="border-b border-border/60 bg-card/80 backdrop-blur-sm p-4 sm:p-6 pt-14 lg:pt-6 shadow-sm">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 mb-4">
            <h1 className="text-2xl font-bold text-foreground">
              {isTrash
                ? "Trash"
                : activeFilter === "all" ? "All Files"
                  : activeFilter === "image" ? "Images"
                    : activeFilter === "video" ? "Videos"
                      : activeFilter === "application/pdf" ? "PDFs"
                        : activeFilter === "text" ? "Documents"
                          : "Files"}
            </h1>

            <div className="flex items-center gap-2">
              {/* New Folder button — only when not in trash */}
              {!isTrash && (
                <>
                  {showNewFolderInput ? (
                    <input
                      ref={newFolderInputRef}
                      value={newFolderName}
                      onChange={(e) => setNewFolderName(e.target.value)}
                      onBlur={commitNewFolder}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") commitNewFolder();
                        if (e.key === "Escape") {
                          setShowNewFolderInput(false);
                          setNewFolderName("");
                        }
                      }}
                      placeholder="Folder name…"
                      className="text-sm border border-primary rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-primary/40 w-40"
                    />
                  ) : (
                    <button
                      onClick={() => setShowNewFolderInput(true)}
                      className="flex items-center gap-2 px-3 py-2 text-sm bg-primary/10 text-primary rounded-lg hover:bg-primary/20 transition-all font-medium"
                    >
                      <FolderPlus className="w-4 h-4" />
                      New Folder
                    </button>
                  )}
                </>
              )}

              {/* View toggle */}
              <button
                onClick={() => setViewMode("grid")}
                className={`p-2 rounded-lg transition-all duration-150 ${
                  viewMode === "grid"
                    ? "bg-primary text-white shadow-md shadow-primary/20"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground icon-btn-glow"
                }`}
              >
                <Grid3x3 className="w-4.5 h-4.5" />
              </button>
              <button
                onClick={() => setViewMode("list")}
                className={`p-2 rounded-lg transition-all duration-150 ${
                  viewMode === "list"
                    ? "bg-primary text-white shadow-md shadow-primary/20"
                    : "bg-muted/60 text-muted-foreground hover:text-foreground icon-btn-glow"
                }`}
              >
                <List className="w-4.5 h-4.5" />
              </button>

              {/* Divider */}
              <div className="w-px h-6 bg-border mx-1" />

              {/* Theme toggle */}
              <button
                onClick={toggleTheme}
                className="p-2 rounded-lg icon-btn-glow transition-all duration-150"
                title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
              >
                {theme === "dark" ? (
                  <Sun className="w-4.5 h-4.5 text-amber-400" />
                ) : (
                  <Moon className="w-4.5 h-4.5 text-muted-foreground" />
                )}
              </button>

              {/* Logout */}
              <button
                onClick={handleLogout}
                className="p-2 rounded-lg hover:bg-destructive/10 transition-all duration-150"
                title="Logout"
              >
                <LogOut className="w-4.5 h-4.5 text-destructive/70 hover:text-destructive transition-colors" />
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between mb-4">
             <div className="flex items-center gap-2">
                {!isTrash && (
                  <button
                    onClick={() => setIsSelectionMode(!isSelectionMode)}
                    className={`flex items-center gap-2 px-4 py-2 text-sm font-bold rounded-xl transition-all ${
                      isSelectionMode 
                        ? "bg-primary text-white shadow-lg shadow-primary/20" 
                        : "bg-muted text-foreground hover:bg-muted/80"
                    }`}
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    {isSelectionMode ? "Exit Selection" : "Select Multiple"}
                  </button>
                )}
             </div>
             
             {/* Search Bar (Moved inside a flex container if needed, or keep separate) */}
          </div>

          {/* Bulk Action Bar */}
          {isSelectionMode && (
            <div className="mb-4 p-3 bg-primary/10 border border-primary/20 rounded-2xl flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in zoom-in duration-300 shadow-xl shadow-primary/5">
              <div className="flex items-center gap-3">
                <div className="bg-primary text-white px-3 py-1 rounded-full text-xs font-bold">
                  {selectedFileIds.length} Selected
                </div>
                <button
                  onClick={selectAllFiles}
                  className="text-sm font-bold text-primary hover:underline underline-offset-4"
                >
                  {selectedFileIds.length === files.length ? "Deselect All" : "Select All Available"}
                </button>
              </div>
              <div className="flex gap-2 w-full sm:w-auto">
                <button
                  onClick={() => setIsPartnerModalOpen(true)}
                  disabled={selectedFileIds.length === 0}
                  className="flex-1 sm:flex-initial flex items-center justify-center gap-2 px-6 py-2.5 bg-primary text-white rounded-xl hover:bg-primary/90 transition-all font-bold shadow-lg shadow-primary/20 disabled:opacity-50 disabled:shadow-none"
                >
                  <Share className="w-4 h-4" />
                  Share {selectedFileIds.length > 0 ? `(${selectedFileIds.length})` : ""}
                </button>
                <button
                  onClick={() => {
                    setSelectedFileIds([]);
                    setIsSelectionMode(false);
                  }}
                  className="px-4 py-2.5 text-sm font-bold text-muted-foreground hover:text-foreground transition-all hover:bg-muted rounded-xl"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Search Bar */}
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground/60" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search files by name, type, or tag..."
              className="w-full pl-9 pr-4 py-2.5 border border-border/60 rounded-xl bg-muted/40 text-foreground placeholder-muted-foreground/50 focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary/40 focus:bg-background transition-all duration-200 text-sm"
            />
          </div>
        </div>

        {/* Breadcrumb bar */}
        {!isTrash && breadcrumbs.length > 0 && (
          <div className="flex items-center gap-1 px-6 py-2.5 bg-muted/30 border-b border-border/50 text-sm flex-wrap">
            {breadcrumbs.map((crumb, index) => (
              <React.Fragment key={index}>
                {index > 0 && <ChevronRight className="w-3.5 h-3.5 text-muted-foreground/40 flex-shrink-0" />}
                <button
                  onClick={() => handleBreadcrumbClick(crumb, index)}
                  className={`hover:text-primary transition-colors duration-150 text-sm ${
                    index === breadcrumbs.length - 1
                      ? "text-foreground font-semibold cursor-default"
                      : "text-muted-foreground hover:underline"
                  }`}
                  disabled={index === breadcrumbs.length - 1}
                >
                  {crumb.name}
                </button>
              </React.Fragment>
            ))}
          </div>
        )}

        {/* Content */}
        <div className="flex-1 overflow-auto p-6">
          <div className="max-w-7xl mx-auto space-y-6">
            {/* Upload Area */}
            {!isTrash && (
              <UploadDropzone onFiles={handleUpload} isLoading={isUploading} />
            )}

            {/* Files & Folders */}
            <div>
              {isLoading ? (
                <div className="flex items-center justify-center py-12">
                  <Loader className="w-6 h-6 text-primary animate-spin" />
                </div>
              ) : folders.length === 0 && files.length === 0 ? (
                <div className="text-center py-12">
                  <p className="text-muted-foreground">No files found</p>
                </div>
              ) : viewMode === "grid" ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6">
                  {/* Folders first */}
                  {!isTrash && folders.map((folder) => (
                    <FolderCard
                      key={`folder-${folder.id}`}
                      folder={folder}
                      onOpen={handleOpenFolder}
                      onDelete={handleDeleteFolder}
                      onRename={handleRenameFolder}
                    />
                  ))}
                  {/* Then files */}
                  {files.map((file) => (
                    <FileCard
                      key={file.id}
                      file={file}
                      onDownload={handleDownload}
                      onDelete={isTrash ? handlePermanentDelete : handleDelete}
                      onPreview={setPreviewFile}
                      onRestore={handleRestore}
                      onMove={!isTrash ? handleMoveFile : undefined}
                      onShare={!isTrash ? setShareFile : undefined}
                      isInTrash={isTrash}
                      isSelected={selectedFileIds.includes(file.id)}
                      isSelectionMode={isSelectionMode}
                      onToggleSelect={!isTrash ? toggleFileSelection : undefined}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-2">
                  {/* Folders in list mode */}
                  {!isTrash && folders.map((folder) => (
                    <div
                      key={`folder-${folder.id}`}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-card rounded-lg border border-border hover:shadow-md transition-all cursor-pointer gap-3"
                      onClick={() => handleOpenFolder(folder)}
                    >
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-foreground truncate">📁 {folder.name}</h3>
                        <p className="text-sm text-muted-foreground">
                          {new Date(folder.created_at).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex gap-2 ml-4">
                        <button
                          onClick={(e) => { e.stopPropagation(); handleDeleteFolder(folder.id); }}
                          className="px-3 py-2 text-sm bg-destructive/10 text-destructive rounded-lg hover:bg-destructive/20 transition-all"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                  {/* Files in list mode */}
                  {files.map((file) => (
                    <div
                      key={file.id}
                      className="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-card rounded-lg border border-border hover:shadow-md transition-all gap-3"
                    >
                      <div className="flex-1 min-w-0">
                        <h3 className="font-semibold text-foreground truncate">{file.filename}</h3>
                        <p className="text-sm text-muted-foreground">
                          {formatFileSize(file.size)} • {new Date(file.upload_date).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex gap-2 sm:ml-4 flex-wrap">
                        {isTrash ? (
                          <>
                            <button
                              onClick={() => handleRestore(file.id)}
                              className="px-3 py-2 text-sm bg-primary text-white rounded-lg hover:shadow-md transition-all"
                            >
                              Restore
                            </button>
                            <button
                              onClick={() => handlePermanentDelete(file.id)}
                              className="px-3 py-2 text-sm bg-destructive text-white rounded-lg hover:shadow-md transition-all"
                            >
                              Delete Permanently
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              onClick={() => handleMoveFile(file.id)}
                              className="px-3 py-2 text-sm bg-muted text-foreground rounded-lg hover:bg-muted/80 transition-all"
                            >
                              Move
                            </button>
                            <button
                              onClick={() => handleDownload(file.id)}
                              className="px-3 py-2 text-sm bg-primary text-white rounded-lg hover:shadow-md transition-all"
                            >
                              Download
                            </button>
                            <button
                              onClick={() => handleDelete(file.id)}
                              className="px-3 py-2 text-sm bg-destructive/10 text-destructive rounded-lg hover:bg-destructive/20 transition-all"
                            >
                              Delete
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Preview Modal */}
      <FilePreviewModal
        file={previewFile}
        isOpen={previewFile !== null}
        onClose={() => setPreviewFile(null)}
        onDownload={handleDownload}
        token={token}
        onTagsUpdate={(fileId, tags) =>
          setFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, tags } : f)))
        }
      />

      {/* Share Modal */}
      <ShareModal
        file={shareFile}
        isOpen={shareFile !== null}
        onClose={() => setShareFile(null)}
        token={token}
      />

      {/* Partner Selection Modal (Bulk Share) */}
      <PartnerSelectionModal
        isOpen={isPartnerModalOpen}
        onClose={() => setIsPartnerModalOpen(false)}
        token={token}
        selectedFileIds={selectedFileIds}
        onSuccess={() => setSelectedFileIds([])}
      />
    </div>
  );
}
