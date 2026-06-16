import React, { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Lock, CheckCircle2, XCircle, Loader } from "lucide-react";

type State = "loading" | "success" | "error";

export default function VerifyEmail() {
  const [searchParams] = useSearchParams();
  const [state, setState] = useState<State>("loading");
  const [errorMsg, setErrorMsg] = useState("");
  // Guard: prevent double-call in React Strict Mode (which mounts twice in dev)
  const calledRef = useRef(false);

  useEffect(() => {
    if (calledRef.current) return;
    calledRef.current = true;

    const token = searchParams.get("token");
    if (!token) {
      setState("error");
      setErrorMsg("No verification token found in the link.");
      return;
    }

    fetch(`/api/auth/verify-email?token=${encodeURIComponent(token)}`)
      .then(async (res) => {
        if (res.ok) {
          setState("success");
        } else {
          const data = await res.json().catch(() => ({}));
          setErrorMsg(data.error || "Verification failed.");
          setState("error");
        }
      })
      .catch(() => {
        setErrorMsg("Network error. Please try again.");
        setState("error");
      });
  }, []);

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-primary/5 via-background to-secondary/5 px-4">
      <div className="w-full max-w-md">
        {/* Header */}
        <div className="text-center mb-8">
          <div className="flex items-center justify-center mb-4">
            <div className="w-12 h-12 bg-gradient-to-br from-primary to-secondary rounded-lg flex items-center justify-center">
              <Lock className="w-6 h-6 text-white" />
            </div>
          </div>
          <h1 className="text-3xl font-bold text-foreground">VaultBox</h1>
          <p className="text-muted-foreground mt-2">Your secure cloud storage</p>
        </div>

        {/* Card */}
        <div className="bg-card rounded-xl shadow-lg p-8 border border-border text-center">
          {state === "loading" && (
            <>
              <Loader className="w-10 h-10 text-primary animate-spin mx-auto mb-4" />
              <p className="text-foreground font-medium">Verifying your email…</p>
            </>
          )}

          {state === "success" && (
            <>
              <CheckCircle2 className="w-12 h-12 text-green-500 mx-auto mb-4" />
              <h2 className="text-xl font-semibold text-foreground mb-2">
                Email verified!
              </h2>
              <p className="text-muted-foreground mb-6">
                Your email has been verified. You can now log in.
              </p>
              <Link
                to="/login"
                className="inline-block bg-gradient-to-r from-primary to-secondary text-white font-semibold py-2.5 px-6 rounded-lg hover:shadow-lg transition-all"
              >
                Go to Login
              </Link>
            </>
          )}

          {state === "error" && (
            <>
              <XCircle className="w-12 h-12 text-destructive mx-auto mb-4" />
              <h2 className="text-xl font-semibold text-foreground mb-2">
                Verification failed
              </h2>
              <p className="text-muted-foreground mb-6">{errorMsg}</p>
              <Link
                to="/login"
                className="inline-block text-sm text-primary hover:underline font-medium"
              >
                Back to Login
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
