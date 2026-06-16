// Shared types used by both frontend and backend

// Auth
export interface AuthResponse {
  token: string;
  user: {
    id: number;
    email: string;
    is_admin?: boolean;
  };
}

// Files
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

// Folders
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

// Share links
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
