import React, { useRef, useState } from "react";
import { Upload, X } from "lucide-react";

interface UploadDropzoneProps {
  onFiles: (files: File[]) => void;
  isLoading?: boolean;
}

export default function UploadDropzone({ onFiles, isLoading = false }: UploadDropzoneProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };

  const handleDragLeave = () => {
    setIsDragOver(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);

    const files = Array.from(e.dataTransfer.files);
    onFiles(files);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const files = Array.from(e.target.files);
      onFiles(files);
    }
  };

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={`border-2 border-dashed rounded-lg p-8 text-center transition-all ${
        isDragOver
          ? "border-primary bg-primary/5"
          : "border-border hover:border-primary/50"
      }`}
    >
      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFileSelect}
        className="hidden"
        accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,application/pdf,text/plain,.docx"
        disabled={isLoading}
      />

      <Upload className="w-12 h-12 text-primary mx-auto mb-4" />
      <h3 className="text-lg font-semibold text-foreground mb-2">Upload files</h3>
      <p className="text-sm text-muted-foreground mb-4">
        Drag and drop files here or{" "}
        <button
          onClick={() => fileInputRef.current?.click()}
          disabled={isLoading}
          className="text-primary font-semibold hover:underline disabled:opacity-50"
        >
          click to browse
        </button>
      </p>
      <p className="text-xs text-muted-foreground">
        Supported: Images, Videos, PDFs, Text, Documents (up to 100MB)
      </p>
    </div>
  );
}
