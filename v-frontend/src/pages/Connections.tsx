import { useState, useEffect } from "react";
import DashboardSidebar from "../components/DashboardSidebar";
import { useAuth } from "../contexts/AuthContext";
import { toast } from "sonner";
import { UserPlus, UserCheck, X, Link as LinkIcon, Users, Check } from "lucide-react";

type Connection = {
  id: number;
  status: 'pending' | 'accepted';
  created_at: string;
  partner: {
    id: number;
    email: string;
  };
};

export default function Connections() {
  const { user, token } = useAuth();
  const [connections, setConnections] = useState<Connection[]>([]);
  const [emailToInvite, setEmailToInvite] = useState("");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchConnections();
  }, []);

  const fetchConnections = async () => {
    try {
      const res = await fetch("/api/connections", { headers: { Authorization: `Bearer ${token}` } });
      if (res.ok) {
        setConnections(await res.json());
      }
    } catch (e) {
      console.error(e);
    }
  };

  const handleSendRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailToInvite) return;
    setLoading(true);
    try {
      const res = await fetch("/api/connections/request", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ target_email: emailToInvite }),
      });
      const data = await res.json();
      if (res.ok) {
        toast.success("Connection request sent successfully!");
        setEmailToInvite("");
        fetchConnections();
      } else {
        toast.error(data.error || "Failed to send request");
      }
    } catch (e) {
      toast.error("An error occurred");
    } finally {
      setLoading(false);
    }
  };

  const handleAction = async (id: number, action: 'accept' | 'reject') => {
    try {
      if (action === 'accept') {
        const res = await fetch("/api/connections/accept", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ connection_id: id }),
        });
        if (res.ok) {
          toast.success("Connection accepted!");
          fetchConnections();
        } else {
          toast.error("Failed to accept");
        }
      } else {
        const res = await fetch(`/api/connections/${id}`, {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          toast.success("Connection removed");
          fetchConnections();
        } else {
          toast.error("Failed to remove connection");
        }
      }
    } catch (e) {
      toast.error("An error occurred");
    }
  };

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden">
      <DashboardSidebar currentPath="/connections" />
      <div className="lg:ml-64 flex-1 flex flex-col overflow-hidden">
        <div className="p-4 sm:p-8 max-w-4xl mx-auto w-full overflow-y-auto pt-14 lg:pt-8">
          
          <div className="mb-8">
            <h1 className="text-3xl font-bold mb-2 flex items-center gap-3">
              <Users className="w-8 h-8 text-primary" /> Network
            </h1>
            <p className="text-muted-foreground">Manage your trusted connections for smart memory sharing.</p>
          </div>

          <div className="bg-card border rounded-lg p-6 shadow-sm mb-8">
            <h2 className="text-xl font-semibold mb-4 flex items-center gap-2"><UserPlus className="w-5 h-5"/> Add Connection</h2>
            <form onSubmit={handleSendRequest} className="flex gap-4 items-end">
              <div className="flex-1">
                <label className="block text-sm font-medium mb-1">Partner Email Address</label>
                <input
                  type="email"
                  value={emailToInvite}
                  onChange={(e) => setEmailToInvite(e.target.value)}
                  className="w-full flex h-10 rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background"
                  placeholder="alice@example.com"
                  required
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="inline-flex items-center justify-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none disabled:pointer-events-none disabled:opacity-50 bg-primary text-primary-foreground hover:bg-primary/90 h-10 px-4 py-2"
              >
                Send Request
              </button>
            </form>
          </div>

          <div className="space-y-6">
            <h2 className="text-xl font-semibold">Your Connections</h2>
            {connections.length === 0 ? (
              <p className="text-muted-foreground italic">You haven't connected with anyone yet.</p>
            ) : (
              <div className="grid gap-4">
                {connections.map((conn) => (
                  <div key={conn.id} className="bg-card border rounded-lg p-4 flex items-center justify-between shadow-sm">
                    <div className="flex flex-col">
                      <span className="font-semibold text-lg">{conn.partner.email}</span>
                      <span className="text-sm text-muted-foreground capitalize flex items-center gap-1">
                        Status: 
                        {conn.status === 'accepted' ? (
                          <span className="text-green-500 font-medium flex items-center gap-1"><Check className="w-3 h-3"/> Active</span>
                        ) : (
                          <span className="text-amber-500 font-medium flex items-center gap-1">Pending</span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      {conn.status === 'pending' && (
                        <button
                          onClick={() => handleAction(conn.id, 'accept')}
                          className="bg-green-600 hover:bg-green-700 text-white px-3 py-1.5 rounded-md text-sm font-medium transition-colors"
                        >
                          Accept
                        </button>
                      )}
                      <button
                        onClick={() => handleAction(conn.id, 'reject')}
                        className="bg-destructive hover:bg-destructive/90 text-destructive-foreground px-3 py-1.5 rounded-md text-sm font-medium transition-colors"
                      >
                        {conn.status === 'pending' ? 'Reject' : 'Remove'}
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
