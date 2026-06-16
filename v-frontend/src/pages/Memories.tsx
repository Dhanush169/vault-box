import { useState, useEffect } from "react";
import DashboardSidebar from "../components/DashboardSidebar";
import AuthenticatedImage from "../components/AuthenticatedImage";
import { useAuth } from "../contexts/AuthContext";
import { toast } from "sonner";
import { Cpu, Users, Eye, X, Image as ImageIcon, CheckSquare, ChevronDown, ChevronRight, Download, Trash2 } from "lucide-react";

export default function Memories() {
  const { token, user } = useAuth();
  const [suggestions, setSuggestions] = useState<any[]>([]);
  const [sharedWithMe, setSharedWithMe] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isScanning, setIsScanning] = useState(false);
  const [expandedPartners, setExpandedPartners] = useState<number[]>([]);
  const [hasProfilePhoto, setHasProfilePhoto] = useState<boolean | null>(null);

  useEffect(() => {
    fetchMemories();
    if (user?.id) {
      checkProfilePhoto();
    }
  }, [user]);

  const checkProfilePhoto = async () => {
    if (!user?.id || !token) return;
    try {
      const res = await fetch(`/api/users/${user.id}/profile-photo`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setHasProfilePhoto(res.ok);
    } catch {
      setHasProfilePhoto(false);
    }
  };

  const fetchMemories = async () => {
    setLoading(true);
    try {
      const [suggRes, sharedRes] = await Promise.all([
        fetch("/api/memories/suggestions", { headers: { Authorization: `Bearer ${token}` } }),
        fetch("/api/memories/shared-with-me", { headers: { Authorization: `Bearer ${token}` } })
      ]);
      if (suggRes.ok) setSuggestions(await suggRes.json());
      if (sharedRes.ok) setSharedWithMe(await sharedRes.json());
    } catch (e) {
      console.error(e);
      toast.error("Failed to load memories view");
    } finally {
      setLoading(false);
    }
  };

  const handleShare = async (targetUserId: number, fileIds: number[]) => {
    try {
      const res = await fetch("/api/memories/share", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ file_ids: fileIds, target_user_ids: [targetUserId] }),
      });
      if (res.ok) {
        toast.success("Successfully shared!");
        fetchMemories(); // Refresh to move from 'Suggestions' to 'Shared'
      } else {
        toast.error("Failed to share.");
      }
    } catch (e) {
      toast.error("System error during sharing.");
    }
  };

  const handleRevoke = async (targetUserId: number, fileId: number) => {
    try {
      const res = await fetch("/api/memories/revoke", {
        method: "DELETE",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ file_id: fileId, target_user_id: targetUserId }),
      });
      if (res.ok) {
        toast.success("Access revoked");
        fetchMemories();
      } else {
        toast.error("Failed to revoke access.");
      }
    } catch (e) {
      toast.error("System error revoking access.");
    }
  };

  const handleDownload = async (fileId: number, filename: string) => {
    try {
      const res = await fetch(`/api/files/${fileId}/download`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) throw new Error("Download failed");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename || "download";
      document.body.appendChild(a);
      a.click();
      URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch (e) {
      toast.error("Failed to download file");
    }
  };


  const togglePartnerExpand = (connectionId: number) => {
    setExpandedPartners(prev => 
      prev.includes(connectionId) 
        ? prev.filter(id => id !== connectionId) 
        : [...prev, connectionId]
    );
  };

  const handleScanNow = async () => {
    setIsScanning(true);
    try {
      const res = await fetch("/api/memories/scan-all", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        toast.success(data.message || "Scanning started in background!");
        // Periodically refresh suggestions while scanning is likely happening
        setTimeout(fetchMemories, 5000);
        setTimeout(fetchMemories, 15000);
      } else {
        toast.error("Failed to start AI scan.");
      }
    } catch (e) {
      toast.error("Network error starting scan.");
    } finally {
      setIsScanning(false);
    }
  };

  return (
    <div className="flex h-screen bg-background text-foreground overflow-hidden">
      <DashboardSidebar currentPath="/memories" />
      <div className="lg:ml-64 flex-1 flex flex-col overflow-hidden">
        <div className="p-4 sm:p-8 max-w-6xl mx-auto w-full overflow-y-auto pt-14 lg:pt-8">
          
          <div className="mb-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold mb-2 flex items-center gap-3">
              <Cpu className="w-8 h-8 text-primary" /> Smart Memories
              <button 
                onClick={handleScanNow}
                disabled={isScanning}
                className={`text-xs ml-4 px-3 py-1 rounded-full border border-primary/30 hover:bg-primary/10 transition-all flex items-center gap-2 ${isScanning ? 'opacity-50' : ''}`}
                title="Scan all your photos for face recognition suggestions"
              >
                <Cpu className={`w-3 h-3 ${isScanning ? 'animate-spin' : ''}`} />
                {isScanning ? 'Scanning...' : 'Scan My Photos'}
              </button>
            </h1>
            <p className="text-muted-foreground flex-1">AI-assisted privacy-first multi-partner sharing.</p>
            </div>

            {hasProfilePhoto === false && (
              <div className="bg-destructive/10 p-4 rounded-xl border border-destructive/20 flex flex-col gap-2 shadow-sm min-w-64 max-w-sm ml-auto animate-in fade-in slide-in-from-right-4 duration-500">
                <p className="text-sm font-bold text-destructive flex items-center gap-2">
                  <span className="w-2 h-2 rounded-full bg-destructive animate-ping"></span>
                  AI Setup Incomplete 
                </p>
                <p className="text-xs text-muted-foreground leading-relaxed">
                  To let AI find you in photos and suggest memories, please <b>click your initial avatar in the sidebar</b> and upload a clear picture of your face.
                </p>
              </div>
            )}
          </div>

          <div className="space-y-12">
            
            <section>
              <h2 className="text-2xl font-semibold mb-6 pb-2 border-b flex items-center gap-2">
                <Users className="w-6 h-6"/> Partner Suggestions
              </h2>
              {suggestions.length === 0 ? (
                <div className="bg-muted/30 border border-dashed rounded-xl p-10 text-center flex flex-col items-center">
                  <ImageIcon className="w-12 h-12 text-muted-foreground mb-4 opacity-50"/>
                  <p className="text-lg font-medium text-foreground mb-1">No AI suggestions yet</p>
                  <p className="text-muted-foreground text-sm max-w-sm">
                    Connect with partners and upload photos to see AI suggestions and shared files here.
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {suggestions.map((partnerGroup) => {
                    const filesFromThisPartner = sharedWithMe.filter(f => f.owner_id === partnerGroup.partner.id);
                    const isExpanded = expandedPartners.includes(partnerGroup.connection_id);
                    
                    return (
                      <div key={partnerGroup.connection_id} className="bg-card border rounded-2xl overflow-hidden shadow-md hover:shadow-lg transition-all border-primary/10">
                        <div 
                          className="bg-muted/30 p-5 px-6 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer hover:bg-muted/50 transition-colors"
                          onClick={() => togglePartnerExpand(partnerGroup.connection_id)}
                        >
                          <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-2xl bg-primary/10 text-primary flex items-center justify-center font-bold text-xl uppercase shadow-inner">
                              {partnerGroup.partner.name[0]}
                            </div>
                            <div>
                              <h3 className="font-bold text-xl text-foreground flex items-center gap-2">
                                {partnerGroup.partner.name}
                                {isExpanded ? <ChevronDown className="w-5 h-5 text-muted-foreground" /> : <ChevronRight className="w-5 h-5 text-muted-foreground" />}
                              </h3>
                              <p className="text-sm text-muted-foreground flex items-center gap-1.5">
                                <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
                                Active Connection • {filesFromThisPartner.length} Shared Files
                              </p>
                            </div>
                          </div>
                          
                          <div className="flex gap-2" onClick={(e) => e.stopPropagation()}>
                             {partnerGroup.shared.length > 0 && (
                                <button 
                                  onClick={() => handleShare(partnerGroup.partner.id, partnerGroup.shared.map((f:any) => f.file_id))}
                                  className="bg-primary text-primary-foreground hover:bg-primary/90 font-bold rounded-xl text-sm px-5 py-2.5 flex items-center gap-2 shadow-lg shadow-primary/20 transition-all active:scale-95"
                                >
                                  <CheckSquare className="w-4 h-4" /> Share {partnerGroup.shared.length} Suggested
                                </button>
                             )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="p-6 space-y-10 animate-in fade-in slide-in-from-top-2 duration-300">
                            {/* 1. Shared with Me (Files FROM them) */}
                            <div>
                               <div className="flex items-center justify-between mb-4">
                                 <h4 className="font-bold text-sm text-foreground/80 uppercase tracking-widest flex items-center gap-2">
                                   <Eye className="w-4 h-4 text-primary" /> Photos Shared by {partnerGroup.partner.name}
                                 </h4>
                                 <span className="text-xs bg-muted px-2 py-1 rounded-full text-muted-foreground font-medium">
                                   {filesFromThisPartner.length} Files
                                 </span>
                               </div>
                               
                               {filesFromThisPartner.length === 0 ? (
                                 <div className="bg-muted/20 border border-dashed rounded-xl py-8 text-center">
                                   <p className="text-sm italic text-muted-foreground">Nothing shared by {partnerGroup.partner.name} yet.</p>
                                 </div>
                               ) : (
                                 <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
                                   {filesFromThisPartner.map((file: any) => (
                                     <div key={file.id} 
                                          className="aspect-square bg-muted rounded-xl border border-border/50 flex items-center justify-center relative group overflow-hidden"
                                     >
                                       <AuthenticatedImage
                                         src={`/api/files/${file.id}/download?view=inline`}
                                         token={token}
                                         className="object-cover w-full h-full transform group-hover:scale-110 transition-transform duration-500 cursor-pointer"
                                         alt="Shared"
                                         onClick={(url) => window.open(url, "_blank", "noopener,noreferrer")}
                                       />
                                       
                                       {/* Hover Actions */}
                                       <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-between">
                                         
                                         {/* Top Actions: Download */}
                                         <div className="p-2 flex justify-end">
                                            <button 
                                              onClick={(e) => { e.stopPropagation(); handleDownload(file.id, file.filename); }}
                                              className="bg-black/50 hover:bg-black/80 text-white rounded-lg p-1.5 backdrop-blur-sm transition-all shadow-sm"
                                              title="Download file"
                                            >
                                              <Download className="w-4 h-4" />
                                            </button>
                                         </div>

                                         {/* Bottom Actions: Name & Delete */}
                                         <div className="p-2 flex items-center justify-between gap-2">
                                           <p className="text-white text-[10px] truncate font-medium flex-1">{file.filename}</p>
                                           <button 
                                             onClick={(e) => { e.stopPropagation(); handleRevoke(partnerGroup.partner.id, file.id); }}
                                             className="bg-destructive/80 hover:bg-destructive text-white rounded-lg p-1.5 backdrop-blur-sm transition-all shadow-sm"
                                             title="Remove from my view"
                                           >
                                             <Trash2 className="w-4 h-4" />
                                           </button>
                                         </div>
                                       </div>
                                     </div>
                                   ))}
                                 </div>
                               )}
                            </div>

                            {/* 2. Suggested (AI Found You Both) */}
                            {partnerGroup.shared.length > 0 && (
                              <div>
                                <h4 className="font-bold text-sm text-foreground/80 uppercase tracking-widest mb-4 flex items-center gap-2">
                                  <Users className="w-4 h-4 text-primary" /> Memories of Both of You
                                </h4>
                                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
                                  {partnerGroup.shared.map((file: any) => (
                                     <div key={file.file_id} className="aspect-square bg-muted rounded-xl border border-border/50 flex items-center justify-center relative group overflow-hidden shadow-sm">
                                       <AuthenticatedImage
                                         src={`/api/files/${file.file_id}/download?view=inline`}
                                         token={token}
                                         className="object-cover w-full h-full"
                                         alt="Memory"
                                       />
                                     </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {/* 3. AI Suggestions (Partner Only) */}
                            <div>
                              <div className="flex items-center justify-between mb-4">
                                <div>
                                  <h4 className="font-bold text-sm text-foreground/80 uppercase tracking-widest flex items-center gap-2">
                                    <Cpu className="w-4 h-4 text-primary" /> AI Suggested for {partnerGroup.partner.name}
                                  </h4>
                                  <p className="text-[11px] text-muted-foreground mt-0.5">AI found only your partner in these photos.</p>
                                </div>
                                {partnerGroup.personal_them.length > 0 && (
                                  <button 
                                    onClick={() => handleShare(partnerGroup.partner.id, partnerGroup.personal_them.map((f:any) => f.file_id))}
                                    className="text-primary hover:text-primary-foreground hover:bg-primary text-[10px] font-bold px-3 py-1 rounded-full border border-primary transition-all"
                                  >
                                    Share All {partnerGroup.personal_them.length}
                                  </button>
                                )}
                              </div>
                              
                              {partnerGroup.personal_them.length === 0 ? (
                                <p className="text-xs italic text-muted-foreground py-2">No new AI suggestions for this partner.</p>
                              ) : (
                                <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4">
                                  {partnerGroup.personal_them.map((file: any) => (
                                    <div key={file.file_id} className="aspect-square bg-muted rounded-xl border border-border/50 flex items-center justify-center relative group overflow-hidden shadow-sm">
                                      <AuthenticatedImage
                                        src={`/api/files/${file.file_id}/download?view=inline`}
                                        token={token}
                                        className="object-cover w-full h-full opacity-80 group-hover:opacity-100 transition-all"
                                        alt="Memory"
                                      />
                                      <div className="absolute inset-0 bg-black/0 group-hover:bg-black/50 transition-all flex flex-col justify-between p-2">
                                        <div className="flex justify-end opacity-0 group-hover:opacity-100 transition-opacity">
                                          <button 
                                            onClick={(e) => { e.stopPropagation(); handleDownload(file.file_id, "suggestion.jpg"); }}
                                            className="bg-black/50 hover:bg-black/80 text-white rounded-lg p-1.5 backdrop-blur-sm transition-all"
                                            title="Download file"
                                          >
                                            <Download className="w-4 h-4" />
                                          </button>
                                        </div>
                                        <div className="flex items-center justify-center pb-2">
                                          <button 
                                            onClick={() => handleShare(partnerGroup.partner.id, [file.file_id])}
                                            className="bg-white text-primary rounded-lg p-2.5 opacity-0 group-hover:opacity-100 transition-all shadow-xl hover:scale-110 active:scale-90"
                                            title="Share this memory"
                                          >
                                            <Users className="w-4 h-4" />
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
