import {
  FileText,
  Image as ImageIcon,
  Video as VideoIcon,
  File as FileIcon,
} from "lucide-react";

export function formatFileSize(bytes: number): string {
  if (bytes === 0) return "0 Bytes";
  const k = 1024;
  const sizes = ["Bytes", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return Math.round((bytes / Math.pow(k, i)) * 100) / 100 + " " + sizes[i];
}

export function getFileIcon(
  mimetype: string
): React.FC<{ className?: string }> {
  if (mimetype.startsWith("image/")) return ImageIcon;
  if (mimetype.startsWith("video/")) return VideoIcon;
  if (mimetype === "application/pdf") return FileText;
  if (mimetype === "text/plain") return FileText;
  if (
    mimetype ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  )
    return FileText;
  return FileIcon;
}

export function getFileTypeLabel(mimetype: string): string {
  if (mimetype.startsWith("image/")) return "Image";
  if (mimetype.startsWith("video/")) return "Video";
  if (mimetype === "application/pdf") return "PDF";
  if (mimetype === "text/plain") return "Text";
  if (
    mimetype ===
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  )
    return "Document";
  return "File";
}
