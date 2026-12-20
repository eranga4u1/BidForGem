"use client";

import type { SellerVerificationStatus } from "@gem/contracts";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export function SellerVerificationCard(): React.ReactElement {
  const [state, setState] = useState<SellerVerificationStatus | null>(null);
  const [error, setError] = useState(false);
  async function load() {
    try {
      setState(await api.sellerVerification.me());
      setError(false);
    } catch {
      setError(true);
    }
  }
  useEffect(() => {
    void load();
  }, []);
  return (
    <section className="card stack" style={{ marginTop: 16 }}>
      <h2>Seller verification</h2>
      <p>
        Seller verification is optional. You can list and auction gems without a verification badge.
        If you want a badge, contact the administrator to submit documents securely and arrange the
        processing fee.
      </p>
      {state && (
        <>
          <p>
            Identity:{" "}
            {state.identityVerified
              ? "Verified"
              : state.identityDecision === "rejected"
                ? "Rejected"
                : "Not verified"}
          </p>
          {state.identityReason && <p className="muted">{state.identityReason}</p>}
          <p>
            Dealer licence:{" "}
            {state.licensedDealer
              ? "Verified"
              : state.licenceDecision === "approved"
                ? "Expired"
                : state.licenceDecision === "rejected"
                  ? "Rejected"
                  : "Not verified"}
          </p>
          {state.licenceReason && <p className="muted">{state.licenceReason}</p>}
          <p>Contact: {state.contact ?? "Contact details have not been configured."}</p>
          <p>
            Processing fee:{" "}
            {state.feeMinorUnits === null
              ? "Confirm with the administrator"
              : `LKR ${(state.feeMinorUnits / 100).toFixed(2)}`}
          </p>
          <p>
            Seller ID: <code>{state.sellerId}</code>
          </p>
        </>
      )}
      {error && <p role="alert">Couldn’t load verification status.</p>}
      <button type="button" className="btn btn-ghost" onClick={() => void load()}>
        Refresh status
      </button>
    </section>
  );
}
