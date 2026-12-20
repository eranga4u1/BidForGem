"use client";

import Link from "next/link";
import { useState } from "react";
import { api, GemApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function VerifyEmailPage(): React.ReactElement {
  const { status, refreshUser } = useAuth();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function verify(): Promise<void> {
    setBusy(true);
    setError("");
    try {
      await api.auth.confirmEmailVerification(window.location.hash.slice(1));
      window.history.replaceState(window.history.state, "", window.location.pathname);
      setDone(true);
      if (status === "authenticated") void refreshUser().catch(() => undefined);
    } catch (cause) {
      setError(
        cause instanceof GemApiError && cause.code === "EMAIL_VERIFICATION_INVALID"
          ? "This link is invalid or expired. Request a new link from your profile."
          : "Couldn’t confirm your email. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card narrow">
      <h1>{done ? "Email verified" : "Verify your email"}</h1>
      {done ? (
        <Link href="/profile">Go to your profile</Link>
      ) : (
        <button className="btn" type="button" disabled={busy} onClick={() => void verify()}>
          {busy ? "Verifying…" : "Confirm email address"}
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
