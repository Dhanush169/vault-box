import React, { useState } from "react";
import { VaultFile } from "@shared/api";
import {
  Download,
  Trash2,
  FolderInput,
  Share2,
} from "lucide-react";
import { formatFileSize, getFileIcon } from "../lib/fileUtils";

interface FileCardProps {
  file: VaultFile;
  onDownload: (fileId: number) => void;
  onDelete: (fileId: number) => void;
  onPreview: (file: VaultFile) => void;
  onRestore?: (fileId: number) => void;
  onMove?: (fileId: number) => void;
  onShare?: (file: VaultFile) => void;
  isInTrash?: boolean;
  isSelected?: boolean;
  isSelectionMode?: boolean;
  onToggleSelect?: (fileId: number) => void;
}

export default function FileCard({
  file,
  onDownload,
  onDelete,
  onPreview,
  onRestore,
  onMove,
  onShare,
  isInTrash = false,
  isSelected = false,
  isSelectionMode = false,
  onToggleSelect,
}: FileCardProps) {
  const [showMenu, setShowMenu] = useState(false);
  const Icon = getFileIcon(file.filetype);

  return (
    <div className="bg-card rounded-xl border border-border card-depth overflow-hidden group">
      {/* File Preview Area */}
      <div
        className={`aspect-square bg-gradient-to-br from-muted/60 to-muted/30 flex items-center justify-center ${isInTrash ? "" : "cursor-pointer"} hover:from-primary/8 hover:to-primary/4 transition-all duration-200 relative`}
        onClick={() => !isInTrash && onPreview(file)}
      >
        {!isInTrash && isSelectionMode && onToggleSelect && (
          <div
            className="absolute top-2.5 left-2.5 z-10"
            onClick={(e) => e.stopPropagation()}
          >
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => onToggleSelect(file.id)}
              className="w-4.5 h-4.5 rounded border-border text-primary focus:ring-primary/40 cursor-pointer accent-primary"
            />
          </div>
        )}
        {/* File icon — teal color restrained to icon only */}
        <Icon className="w-11 h-11 text-primary/80 drop-shadow-sm transition-transform duration-200 group-hover:scale-105" />

        {/* Quick-action overlay buttons — appear on hover */}
        {!isInTrash && (
          <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-200">
            {onShare && (
              <button
                onClick={(e) => { e.stopPropagation(); onShare(file); }}
                className="bg-card/90 backdrop-blur-sm rounded-lg p-1.5 shadow-md hover:bg-primary hover:text-white transition-all duration-150"
                title="Share"
              >
                <Share2 className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              onClick={(e) => { e.stopPropagation(); onDownload(file.id); }}
              className="bg-card/90 backdrop-blur-sm rounded-lg p-1.5 shadow-md hover:bg-primary hover:text-white transition-all duration-150"
              title="Download"
            >
              <Download className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* File Info */}
      <div className="p-3.5">
        <h3 className="font-semibold text-sm text-foreground truncate leading-snug" title={file.filename}>
          {file.filename}
        </h3>
        <div className="flex items-center gap-2 mt-1">
          <p className="text-xs text-muted-foreground">{formatFileSize(file.size)}</p>
          <span className="text-muted-foreground/40 text-xs">·</span>
          <p className="text-xs text-muted-foreground">{new Date(file.upload_date).toLocaleDateString()}</p>
        </div>

        {/* Tags — teal used sparingly */}
        {file.tags && file.tags.length > 0 && (
          <div className="flex flex-wrap gap-1 mt-2">
            {file.tags.slice(0, 2).map((tag, i) => (
              <span key={i} className="text-[11px] font-medium bg-primary/8 text-primary/80 px-2 py-0.5 rounded-full border border-primary/12">
                {tag}
              </span>
            ))}
            {file.tags.length > 2 && (
              <span className="text-[11px] text-muted-foreground">+{file.tags.length - 2}</span>
            )}
          </div>
        )}
      </div>

      {/* Actions — slide up on hover */}
      <div className="px-3.5 pb-3.5 flex gap-2 opacity-0 group-hover:opacity-100 translate-y-1 group-hover:translate-y-0 transition-all duration-200">
        {isInTrash ? (
          <>
            <button
              onClick={() => onRestore?.(file.id)}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs bg-primary text-white rounded-lg btn-glow font-semibold"
            >
              Restore
            </button>
            <button
              onClick={() => onDelete(file.id)}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs bg-destructive/10 text-destructive rounded-lg hover:bg-destructive/20 font-semibold"
            >
              <Trash2 className="w-3 h-3" />
              Delete
            </button>
          </>
        ) : (
          <>
            {onMove && (
              <button
                onClick={() => onMove(file.id)}
                className="flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs bg-muted text-muted-foreground rounded-lg hover:bg-muted/70 font-medium"
                title="Move to folder"
              >
                <FolderInput className="w-3 h-3" />
                Move
              </button>
            )}
            <button
              onClick={() => onDelete(file.id)}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs bg-destructive/8 text-destructive rounded-lg hover:bg-destructive/16 font-semibold"
            >
              <Trash2 className="w-3 h-3" />
              Delete
            </button>
          </>
        )}
      </div>
    </div>
  );
}
