import React, { useState } from "react";
import { VaultFolder } from "@shared/api";
import { FolderOpen, Pencil, Trash2 } from "lucide-react";

interface FolderCardProps {
  folder: VaultFolder;
  onOpen: (folder: VaultFolder) => void;
  onDelete: (folderId: number) => void;
  onRename: (folderId: number, currentName: string) => void;
}

export default function FolderCard({
  folder,
  onOpen,
  onDelete,
  onRename,
}: FolderCardProps) {
  const [isRenaming, setIsRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState(folder.name);

  const commitRename = () => {
    const trimmed = renameValue.trim();
    if (trimmed && trimmed !== folder.name) {
      onRename(folder.id, trimmed);
    } else {
      setRenameValue(folder.name);
    }
    setIsRenaming(false);
  };

  return (
    <div
      className="bg-card rounded-xl border border-border card-depth overflow-hidden group cursor-pointer"
      onClick={() => !isRenaming && onOpen(folder)}
    >
      {/* Folder icon area */}
      <div className="aspect-square bg-gradient-to-br from-amber-50/80 to-amber-100/60 dark:from-amber-900/15 dark:to-yellow-900/10 flex items-center justify-center relative transition-all duration-200 hover:from-amber-100 hover:to-amber-50 dark:hover:from-amber-900/25 dark:hover:to-yellow-900/18">
        <FolderOpen className="w-13 h-13 text-amber-400/90 drop-shadow-sm transition-transform duration-200 group-hover:scale-105" />

        {/* Hover action buttons — slide down from top */}
        <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 -translate-y-1 group-hover:translate-y-0 transition-all duration-200">
          <button
            onClick={(e) => {
              e.stopPropagation();
              setIsRenaming(true);
              setRenameValue(folder.name);
            }}
            className="bg-card/90 backdrop-blur-sm rounded-lg p-1.5 shadow-md hover:bg-primary hover:text-white transition-all duration-150"
            title="Rename"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onDelete(folder.id);
            }}
            className="bg-card/90 backdrop-blur-sm rounded-lg p-1.5 shadow-md hover:bg-destructive hover:text-white transition-all duration-150"
            title="Delete"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Folder info */}
      <div className="p-3.5" onClick={(e) => isRenaming && e.stopPropagation()}>
        {isRenaming ? (
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitRename();
              if (e.key === "Escape") {
                setRenameValue(folder.name);
                setIsRenaming(false);
              }
            }}
            className="w-full text-sm font-semibold border border-primary rounded-lg px-2 py-0.5 bg-background focus:outline-none focus:ring-2 focus:ring-primary/30"
            onClick={(e) => e.stopPropagation()}
          />
        ) : (
          <h3 className="font-semibold text-sm text-foreground truncate" title={folder.name}>
            {folder.name}
          </h3>
        )}
        <p className="text-xs text-muted-foreground mt-1">
          {new Date(folder.created_at).toLocaleDateString()}
        </p>
      </div>
    </div>
  );
}
