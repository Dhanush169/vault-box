import React, { useState, useEffect, useRef } from "react";
import { VaultFile } from "@shared/api";
import { X, Download, Loader } from "lucide-react";
import { getFileTypeLabel, formatFileSize } from "../lib/fileUtils";
import TagEditor from "./TagEditor";

interface FilePreviewModalProps {
  file: VaultFile | null;
  isOpen: boolean;
  onClose: () => void;
  onDownload: (fileId: number) => void;
  token: string | null;
  onTagsUpdate?: (fileId: number, tags: string[]) => void;
}

export default function FilePreviewModal({
  file,
  isOpen,
  onClose,
  onDownload,
  token,
  onTagsUpdate,
}: FilePreviewModalProps) {
  const [contentUrl, setContentUrl] = useState<string | null>(null);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const urlRef = useRef<string | null>(null);

  useEffect(() => {
    if (!file || !isOpen || !token) return;

    const loadContent = async () => {
      setIsLoading(true);
      setTextContent(null);

      // Revoke any existing blob URL before creating a new one (handles rapid file switching)
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
      setContentUrl(null);

      try {
        // Fetch file with auth token and create a blob URL
        const response = await fetch(`/api/files/${file.id}/download`, {
          headers: { Authorization: `Bearer ${token}` },
        });

        if (!response.ok) return;

        if (file.filetype === "text/plain") {
          // For text files, display as text
          const text = await response.text();
          setTextContent(text);
        } else if (
          file.filetype.startsWith("image/") ||
          file.filetype.startsWith("video/") ||
          file.filetype === "application/pdf"
        ) {
          // For binary preview types, create an authenticated blob URL
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          urlRef.current = url;
          setContentUrl(url);
        }
      } catch (error) {
        console.error("Error loading file content:", error);
      } finally {
        setIsLoading(false);
      }
    };

    loadContent();

    // Cleanup blob URL on unmount or when file changes
    return () => {
      if (urlRef.current) {
        URL.revokeObjectURL(urlRef.current);
        urlRef.current = null;
      }
    };
  }, [file, isOpen, token]);

  if (!isOpen || !file) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-card rounded-lg max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-border">
          <div>
            <h2 className="text-lg font-semibold text-foreground truncate">
              {file.filename}
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              {getFileTypeLabel(file.filetype)} • {formatFileSize(file.size)}
            </p>
            {/* Tags section */}
            {token && (
              <div className="mt-3">
                <p className="text-xs text-muted-foreground font-medium mb-1.5">Tags</p>
                <TagEditor
                  fileId={file.id}
                  initialTags={file.tags ?? []}
                  token={token}
                  onUpdate={(tags) => onTagsUpdate?.(file.id, tags)}
                />
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => onDownload(file.id)}
              className="p-2 hover:bg-muted rounded-lg transition-all"
              title="Download"
            >
              <Download className="w-5 h-5 text-foreground" />
            </button>
            <button
              onClick={onClose}
              className="p-2 hover:bg-muted rounded-lg transition-all"
            >
              <X className="w-5 h-5 text-foreground" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-auto p-6">
          {isLoading ? (
            <div className="flex items-center justify-center h-96">
              <Loader className="w-6 h-6 text-primary animate-spin" />
            </div>
          ) : file.filetype.startsWith("image/") && contentUrl ? (
            <img
              src={contentUrl}
              alt={file.filename}
              className="max-w-full max-h-full mx-auto rounded-lg"
            />
          ) : file.filetype === "application/pdf" && contentUrl ? (
            <iframe
              src={contentUrl}
              className="w-full h-96 border border-border rounded-lg"
            />
          ) : file.filetype.startsWith("video/") && contentUrl ? (
            <video
              src={contentUrl}
              controls
              className="max-w-full max-h-96 mx-auto rounded-lg"
            />
          ) : file.filetype === "text/plain" && textContent ? (
            <pre className="bg-muted p-4 rounded-lg overflow-auto max-h-96 text-sm font-mono">
              {textContent}
            </pre>
          ) : (
            <div className="flex items-center justify-center h-96 text-muted-foreground">
              <p>Preview not available for this file type</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
