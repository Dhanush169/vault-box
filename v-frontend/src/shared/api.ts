/**
 * Shared code between client and server
 * Useful to share types between client and server
 * and/or small pure JS functions that can be used on both client and server
 */

// Auth types
export interface AuthResponse {
  token: string;
  user: {
    id: number;
    email: string;
  };
}

// File types
export interface VaultFile {
  id: number;
  filename: string;
  filetype: string;
  size: number;
  upload_date: string;
  tags: string[];
  folder_id: number | null;
}

export interface FileDetailsResponse {
  file: VaultFile;
}

export interface FilesListResponse {
  files: VaultFile[];
  total: number;
  page: number;
  limit: number;
}

// Folder types
export interface VaultFolder {
  id: number;
  name: string;
  owner_id: number;
  parent_id: number | null;
  created_at: string;
}

export interface FolderListResponse {
  folders: VaultFolder[];
}

// Share link types
export interface ShareLink {
  id: number;
  file_id: number;
  token: string;
  expires_at: string | null;
  max_downloads: number | null;
  download_count: number;
  created_at: string;
}

export interface ShareLinkResponse {
  token: string;
  url: string;
  expires_at: string | null;
}

export interface ShareLinksListResponse {
  links: ShareLink[];
}

// Storage stats
export interface StorageStatsResponse {
  total_files: number;
  total_bytes: number;
  trash_files: number;
  trash_bytes: number;
}
