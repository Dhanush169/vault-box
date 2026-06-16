import { Link, Navigate } from "react-router-dom";
import { Lock, Cloud, Zap, Shield, Loader, Sun, Moon } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { useTheme } from "../contexts/ThemeContext";

export default function Index() {
  const { user, isLoading } = useAuth();
  const { theme, toggleTheme } = useTheme();

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <Loader className="w-8 h-8 text-primary animate-spin" />
      </div>
    );
  }

  if (user) {
    // Redirect to dashboard if already logged in
    return <Navigate to="/dashboard" />;
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-background via-background to-secondary/5">
      {/* Navigation */}
      <nav className="border-b border-border bg-card/80 backdrop-blur-sm sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-gradient-to-br from-primary to-secondary rounded-lg flex items-center justify-center">
              <Lock className="w-5 h-5 text-white" />
            </div>
            <span className="text-xl font-bold text-foreground">VaultBox</span>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={toggleTheme}
              className="p-2 rounded-lg hover:bg-muted transition-all"
              title={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            >
              {theme === "dark" ? (
                <Sun className="w-5 h-5 text-amber-400" />
              ) : (
                <Moon className="w-5 h-5 text-muted-foreground" />
              )}
            </button>
            <Link
              to="/login"
              className="px-6 py-2 text-foreground hover:bg-muted rounded-lg transition-all"
            >
              Log in
            </Link>
            <Link
              to="/signup"
              className="px-6 py-2.5 bg-gradient-to-r from-primary to-secondary text-white rounded-lg hover:shadow-lg transition-all font-semibold"
            >
              Sign up
            </Link>
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 sm:py-32">
        <div className="grid md:grid-cols-2 gap-12 items-center">
          <div>
            <h1 className="text-5xl sm:text-6xl font-bold text-foreground mb-6 leading-tight">
              Your secure cloud storage
            </h1>
            <p className="text-xl text-muted-foreground mb-8 leading-relaxed">
              Upload, organize, and access your files from anywhere. VaultBox is
              your personal cloud storage solution with modern security and
              powerful search capabilities.
            </p>
            <div className="flex flex-col sm:flex-row gap-4">
              <Link
                to="/signup"
                className="px-8 py-3 bg-gradient-to-r from-primary to-secondary text-white rounded-lg hover:shadow-lg transition-all font-semibold text-center"
              >
                Get started
              </Link>
              <Link
                to="/login"
                className="px-8 py-3 border border-border text-foreground rounded-lg hover:bg-muted transition-all font-semibold text-center"
              >
                Log in
              </Link>
            </div>
          </div>

          {/* Feature Preview */}
          <div className="grid grid-cols-2 gap-4">
            <div className="bg-card rounded-lg p-6 border border-border shadow-md hover:shadow-lg transition-all">
              <Cloud className="w-8 h-8 text-primary mb-3" />
              <h3 className="font-semibold text-foreground mb-2">Store</h3>
              <p className="text-sm text-muted-foreground">
                Multiple file types supported
              </p>
            </div>
            <div className="bg-card rounded-lg p-6 border border-border shadow-md hover:shadow-lg transition-all">
              <Zap className="w-8 h-8 text-secondary mb-3" />
              <h3 className="font-semibold text-foreground mb-2">Search</h3>
              <p className="text-sm text-muted-foreground">
                Find files instantly
              </p>
            </div>
            <div className="bg-card rounded-lg p-6 border border-border shadow-md hover:shadow-lg transition-all">
              <Shield className="w-8 h-8 text-primary mb-3" />
              <h3 className="font-semibold text-foreground mb-2">Secure</h3>
              <p className="text-sm text-muted-foreground">
                Protected with authentication
              </p>
            </div>
            <div className="bg-card rounded-lg p-6 border border-border shadow-md hover:shadow-lg transition-all">
              <Lock className="w-8 h-8 text-secondary mb-3" />
              <h3 className="font-semibold text-foreground mb-2">Private</h3>
              <p className="text-sm text-muted-foreground">
                Only you can access
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Features Section */}
      <div className="bg-card/50 backdrop-blur-sm border-t border-b border-border py-16 sm:py-24">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <h2 className="text-3xl sm:text-4xl font-bold text-foreground text-center mb-12">
            Everything you need
          </h2>

          <div className="grid md:grid-cols-3 gap-8">
            <div>
              <h3 className="text-xl font-semibold text-foreground mb-3">
                Easy Upload
              </h3>
              <p className="text-muted-foreground">
                Drag and drop files or use the file picker. Multiple uploads at
                once supported.
              </p>
            </div>
            <div>
              <h3 className="text-xl font-semibold text-foreground mb-3">
                Smart Organization
              </h3>
              <p className="text-muted-foreground">
                Organize with tags, filter by type, and find anything with
                powerful search.
              </p>
            </div>
            <div>
              <h3 className="text-xl font-semibold text-foreground mb-3">
                Preview Everything
              </h3>
              <p className="text-muted-foreground">
                Preview images, videos, PDFs, and documents before downloading.
              </p>
            </div>
            <div>
              <h3 className="text-xl font-semibold text-foreground mb-3">
                Access Anywhere
              </h3>
              <p className="text-muted-foreground">
                Access your files from any device through your web browser.
              </p>
            </div>
            <div>
              <h3 className="text-xl font-semibold text-foreground mb-3">
                Grid & List Views
              </h3>
              <p className="text-muted-foreground">
                Switch between grid and list views for your preferred browsing
                experience.
              </p>
            </div>
            <div>
              <h3 className="text-xl font-semibold text-foreground mb-3">
                Responsive Design
              </h3>
              <p className="text-muted-foreground">
                Optimized for desktop, tablet, and mobile devices.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* CTA Section */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20 text-center">
        <h2 className="text-3xl sm:text-4xl font-bold text-foreground mb-6">
          Ready to secure your files?
        </h2>
        <p className="text-lg text-muted-foreground mb-8">
          Create your account now and start uploading
        </p>
        <Link
          to="/signup"
          className="inline-block px-8 py-3 bg-gradient-to-r from-primary to-secondary text-white rounded-lg hover:shadow-lg transition-all font-semibold"
        >
          Get started free
        </Link>
      </div>
    </div>
  );
}
