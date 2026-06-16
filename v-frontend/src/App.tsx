import "./global.css";

import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import Login from "./pages/Login";
import Signup from "./pages/Signup";
import Dashboard from "./pages/Dashboard";
import Index from "./pages/Index";
import NotFound from "./pages/NotFound";
import VerifyEmail from "./pages/VerifyEmail";
import ForgotPassword from "./pages/ForgotPassword";
import ResetPassword from "./pages/ResetPassword";
import AdminPanel from "./pages/AdminPanel";
import Connections from "./pages/Connections";
import Memories from "./pages/Memories";

const queryClient = new QueryClient();

// ── Loading spinner (shared) ──────────────────────────────────────────────────
const LoadingScreen = () => (
  <div className="flex items-center justify-center h-screen bg-background">
    <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-b-2 border-primary" />
  </div>
);

// ── ProtectedRoute ────────────────────────────────────────────────────────────
// Requires: valid session (user + token). Redirects to /login if not.
const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, token, isLoading } = useAuth();
  if (isLoading) return <LoadingScreen />;
  if (!user || !token) return <Navigate to="/login" replace />;
  return <>{children}</>;
};

// ── AdminRoute ────────────────────────────────────────────────────────────────
// Requires: valid session + is_admin flag. Redirects to /dashboard if not.
const AdminRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, token, isLoading } = useAuth();
  if (isLoading) return <LoadingScreen />;
  if (!user || !token) return <Navigate to="/login" replace />;
  if (!user.is_admin) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
};

// ── GuestRoute ────────────────────────────────────────────────────────────────
// Requires: no active session. Redirects to /dashboard if already logged in.
const GuestRoute = ({ children }: { children: React.ReactNode }) => {
  const { user, token, isLoading } = useAuth();
  if (isLoading) return <LoadingScreen />;
  if (user && token) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
};

// ── App ───────────────────────────────────────────────────────────────────────
const App = () => (
  <ThemeProvider>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <AuthProvider>
          <BrowserRouter>
            <Routes>
              {/* Redirect root to login (or dashboard if already logged in) */}
              <Route path="/" element={<GuestRoute><Navigate to="/login" replace /></GuestRoute>} />

              {/* Guest-only pages: redirect to /dashboard if already logged in */}
              <Route path="/login" element={<GuestRoute><Login /></GuestRoute>} />
              <Route path="/signup" element={<GuestRoute><Signup /></GuestRoute>} />
              <Route path="/forgot-password" element={<GuestRoute><ForgotPassword /></GuestRoute>} />
              <Route path="/reset-password" element={<GuestRoute><ResetPassword /></GuestRoute>} />

              {/* Email verification is always public (token comes from email link) */}
              <Route path="/verify-email" element={<VerifyEmail />} />

              {/* Protected: must be logged in */}
              <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />

              {/* Admin only: must be logged in AND is_admin */}
              <Route path="/admin" element={<AdminRoute><AdminPanel /></AdminRoute>} />
          
          <Route path="/connections" element={
            <ProtectedRoute>
              <Connections />
            </ProtectedRoute>
          } />

          <Route path="/memories" element={
            <ProtectedRoute>
              <Memories />
            </ProtectedRoute>
          } />

          {/* Catch-all — 404 */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </BrowserRouter>
        </AuthProvider>
      </TooltipProvider>
    </QueryClientProvider>
  </ThemeProvider>
);

export default App;
