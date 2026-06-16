import React, { useState, useEffect } from "react";
import { X, Users, Check, Loader } from "lucide-react";
import { toast } from "sonner";

interface Partner {
  id: number;
  email: string;
}

interface Connection {
  id: number;
  status: 'pending' | 'accepted';
  partner: Partner;
}

interface PartnerSelectionModalProps {
  isOpen: boolean;
  onClose: () => void;
  token: string | null;
  selectedFileIds: number[];
  onSuccess: () => void;
}

export default function PartnerSelectionModal({
  isOpen,
  onClose,
  token,
  selectedFileIds,
  onSuccess,
}: PartnerSelectionModalProps) {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [selectedPartnerId, setSelectedPartnerId] = useState<number | null>(null);

  useEffect(() => {
    if (isOpen && token) {
      fetchConnections();
    }
  }, [isOpen, token]);

  const fetchConnections = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/connections", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = await res.json();
        const accepted = data.filter((c: Connection) => c.status === 'accepted');
        setConnections(accepted);
      }
    } catch (e) {
      console.error(e);
      toast.error("Failed to load connections");
    } finally {
      setLoading(false);
    }
  };

  const handleShare = async () => {
    if (!selectedPartnerId || !token) return;
    setSharing(true);
    try {
      const res = await fetch("/api/memories/share", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          file_ids: selectedFileIds,
          target_user_ids: [selectedPartnerId],
        }),
      });

      if (res.ok) {
        toast.success(`Successfully shared ${selectedFileIds.length} file(s)!`);
        onSuccess();
        onClose();
      } else {
        const data = await res.json();
        toast.error(data.error || "Failed to share files");
      }
    } catch (e) {
      toast.error("System error during sharing");
    } finally {
      setSharing(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4" onClick={onClose}>
      <div className="bg-card border rounded-xl max-w-md w-full shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="p-6 border-b flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            <h2 className="text-xl font-bold">Share with Partner</h2>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-muted rounded-full">
            <X className="w-6 h-6" />
          </button>
        </div>

        <div className="p-6">
          <p className="text-sm text-muted-foreground mb-4">
            Select a partner to share {selectedFileIds.length} selected file(s) with.
          </p>

          {loading ? (
            <div className="flex justify-center py-8">
              <Loader className="w-8 h-8 animate-spin text-primary" />
            </div>
          ) : connections.length === 0 ? (
            <div className="text-center py-8 bg-muted/30 rounded-lg border border-dashed">
              <p className="text-sm text-muted-foreground">No accepted connections found.</p>
              <p className="text-xs text-muted-foreground mt-1">Connect with someone in the Network tab first.</p>
            </div>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-2 custom-scrollbar">
              {connections.map((conn) => (
                <button
                  key={conn.id}
                  onClick={() => setSelectedPartnerId(conn.partner.id)}
                  className={`w-full p-4 rounded-xl border flex items-center justify-between transition-all ${
                    selectedPartnerId === conn.partner.id
                      ? "border-primary bg-primary/10 shadow-sm"
                      : "border-border bg-card hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-primary/20 text-primary flex items-center justify-center font-bold">
                      {conn.partner.email[0].toUpperCase()}
                    </div>
                    <span className="font-medium truncate max-w-[200px]">{conn.partner.email}</span>
                  </div>
                  {selectedPartnerId === conn.partner.id && (
                    <div className="w-6 h-6 rounded-full bg-primary text-white flex items-center justify-center">
                      <Check className="w-4 h-4" />
                    </div>
                  )}
                </button>
              ))}
            </div>
          )}

          <div className="mt-8 flex gap-3">
            <button
              onClick={onClose}
              className="flex-1 px-4 py-2 border rounded-lg hover:bg-muted transition-colors font-medium"
            >
              Cancel
            </button>
            <button
              onClick={handleShare}
              disabled={!selectedPartnerId || sharing || selectedFileIds.length === 0}
              className="flex-2 px-6 py-2 bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 disabled:opacity-50 transition-all font-bold flex items-center justify-center gap-2"
            >
              {sharing && <Loader className="w-4 h-4 animate-spin" />}
              {sharing ? "Sharing..." : "Confirm Share"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
