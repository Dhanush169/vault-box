import React, { useState, useEffect } from "react";
import { VaultFile, ShareLink } from "@shared/api";
import { X, Trash2, Copy, Link2, Loader } from "lucide-react";
import { toast } from "sonner";

interface ShareModalProps {
  file: VaultFile | null;
  isOpen: boolean;
  onClose: () => void;
  token: string | null;
}

const EXPIRY_OPTIONS = [
  { label: "1 hour", hours: 1 },
  { label: "24 hours", hours: 24 },
  { label: "7 days", hours: 168 },
  { label: "30 days", hours: 720 },
  { label: "Never", hours: null },
];

export default function ShareModal({
  file,
  isOpen,
  onClose,
  token,
}: ShareModalProps) {
  const [links, setLinks] = useState<ShareLink[]>([]);
  const [isFetchingLinks, setIsFetchingLinks] = useState(false);
  const [isCreating, setIsCreating] = useState(false);

  // Form state
  const [selectedExpiry, setSelectedExpiry] = useState<number | null>(24);
  const [maxDownloads, setMaxDownloads] = useState<string>("");

  // Newly created link URL
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);

  // ── Fetch existing links on open ─────────────────────────────────────────

  useEffect(() => {
    if (!isOpen || !file || !token) return;
    setCreatedUrl(null);
    fetchLinks();
  }, [isOpen, file?.id]);

  const fetchLinks = async () => {
    if (!file || !token) return;
    setIsFetchingLinks(true);
    try {
      const res = await fetch(`/api/files/${file.id}/shares`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to fetch links");
      const data = await res.json();
      setLinks(data.links);
    } catch {
      toast.error("Failed to load share links");
    } finally {
      setIsFetchingLinks(false);
    }
  };

  // ── Create new link ──────────────────────────────────────────────────────

  const handleCreate = async () => {
    if (!file || !token) return;
    setIsCreating(true);
    try {
      const body: Record<string, unknown> = {};
      if (selectedExpiry !== null) body.expires_in_hours = selectedExpiry;
      else body.expires_in_hours = null;
      if (maxDownloads.trim()) body.max_downloads = parseInt(maxDownloads, 10);

      const res = await fetch(`/api/files/${file.id}/share`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Failed to create link");
      }
      const data = await res.json();
      const newUrl = data.url.startsWith('/') ? `${window.location.origin}${data.url}` : data.url;
      setCreatedUrl(newUrl);
      await fetchLinks();
      toast.success("Share link created");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to create link");
    } finally {
      setIsCreating(false);
    }
  };

  // ── Copy URL ─────────────────────────────────────────────────────────────

  const handleCopy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied!");
    } catch {
      toast.error("Failed to copy link");
    }
  };

  // ── Revoke link ──────────────────────────────────────────────────────────

  const handleRevoke = async (linkToken: string) => {
    if (!token) return;
    try {
      const res = await fetch(`/api/shares/${linkToken}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error("Failed to revoke link");
      setLinks((prev) => prev.filter((l) => l.token !== linkToken));
      if (createdUrl?.includes(linkToken)) setCreatedUrl(null);
      toast.success("Link revoked");
    } catch {
      toast.error("Failed to revoke link");
    }
  };

  // ── Helpers ──────────────────────────────────────────────────────────────

  const formatExpiry = (expiresAt: string | null) => {
    if (!expiresAt) return "Never";
    const date = new Date(expiresAt);
    const now = new Date();
    if (date < now) return "Expired";
    return date.toLocaleString();
  };

  const formatDownloads = (count: number, max: number | null) =>
    max === null ? `${count} / ∞` : `${count} / ${max}`;

  if (!isOpen || !file) return null;

  return (
    <div
      className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
      onClick={onClose}
    >
      <div
        className="bg-card rounded-lg max-w-lg w-full flex flex-col overflow-hidden shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-6 border-b border-border">
          <div className="flex items-center gap-2">
            <Link2 className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-semibold text-foreground">
              Share "{file.filename}"
            </h2>
          </div>
          <button
            onClick={onClose}
            className="p-2 hover:bg-muted rounded-lg transition-all"
          >
            <X className="w-5 h-5 text-foreground" />
          </button>
        </div>

        <div className="p-6 space-y-6 overflow-auto max-h-[80vh]">
          {/* ── Section 1: Create new link ─────────────────────────────── */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">Create Link</h3>

            <div className="flex gap-3">
              {/* Expiry dropdown */}
              <div className="flex-1">
                <label className="text-xs text-muted-foreground mb-1 block">Expires in</label>
                <select
                  value={selectedExpiry ?? "never"}
                  onChange={(e) =>
                    setSelectedExpiry(
                      e.target.value === "never" ? null : parseInt(e.target.value, 10)
                    )
                  }
                  className="w-full border border-border rounded-lg px-3 py-2 text-sm bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                >
                  {EXPIRY_OPTIONS.map((opt) => (
                    <option key={opt.label} value={opt.hours ?? "never"}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Max downloads */}
              <div className="flex-1">
                <label className="text-xs text-muted-foreground mb-1 block">Max downloads</label>
                <input
                  type="number"
                  min={1}
                  value={maxDownloads}
                  onChange={(e) => setMaxDownloads(e.target.value)}
                  placeholder="Unlimited"
                  className="w-full border border-border rounded-lg px-3 py-2 text-sm bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            <button
              onClick={handleCreate}
              disabled={isCreating}
              className="w-full flex items-center justify-center gap-2 px-4 py-2.5 bg-primary text-white rounded-lg hover:bg-primary/90 transition-all font-medium text-sm disabled:opacity-60"
            >
              {isCreating ? (
                <Loader className="w-4 h-4 animate-spin" />
              ) : (
                <Link2 className="w-4 h-4" />
              )}
              {isCreating ? "Creating…" : "Create Link"}
            </button>

            {/* Newly created URL */}
            {createdUrl && (
              <div className="flex gap-2 mt-2">
                <input
                  readOnly
                  value={createdUrl}
                  className="flex-1 border border-border rounded-lg px-3 py-2 text-sm bg-muted/40 text-foreground focus:outline-none"
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                />
                <button
                  onClick={() => handleCopy(createdUrl)}
                  className="flex items-center gap-1.5 px-3 py-2 bg-primary text-white rounded-lg hover:bg-primary/90 transition-all text-sm font-medium flex-shrink-0"
                >
                  <Copy className="w-4 h-4" />
                  Copy
                </button>
              </div>
            )}
          </div>

          {/* ── Section 2: Existing links ───────────────────────────────── */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-foreground">Active Links</h3>

            {isFetchingLinks ? (
              <div className="flex items-center justify-center py-6">
                <Loader className="w-5 h-5 text-primary animate-spin" />
              </div>
            ) : links.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                No active links
              </p>
            ) : (
              <div className="space-y-2">
                {links.map((link) => (
                  <div
                    key={link.id}
                    className="flex items-center justify-between gap-3 p-3 bg-muted/30 rounded-lg border border-border"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-mono text-foreground truncate">
                        {link.token.slice(0, 12)}…
                      </p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        Expires: {formatExpiry(link.expires_at)} ·{" "}
                        Downloads: {formatDownloads(link.download_count, link.max_downloads)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        onClick={() => handleCopy(`${window.location.origin}/api/public/${link.token}`)}
                        className="p-1.5 hover:bg-muted rounded transition-all"
                        title="Copy link"
                      >
                        <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                      </button>
                      <button
                        onClick={() => handleRevoke(link.token)}
                        className="p-1.5 hover:bg-destructive/10 rounded transition-all"
                        title="Revoke link"
                      >
                        <Trash2 className="w-3.5 h-3.5 text-destructive" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
