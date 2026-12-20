"use client";

import type { SellerVerificationReview, SellerVerificationStatus } from "@gem/contracts";
import { useState } from "react";
import { api, GemApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";

export default function SellerVerificationAdmin(): React.ReactElement {
  const { user, status } = useAuth();
  const [id, setId] = useState("");
  const [seller, setSeller] = useState<SellerVerificationStatus | null>(null);
  const [kind, setKind] = useState<SellerVerificationReview["kind"]>("identity");
  const [decision, setDecision] = useState<SellerVerificationReview["decision"]>("approved");
  const [evidence, setEvidence] = useState("");
  const [payment, setPayment] = useState("");
  const [fee, setFee] = useState("");
  const [expiry, setExpiry] = useState("");
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function lookup(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setSeller(null);
    setMessage("");
    try {
      const result = await api.admin.sellerVerification(id.trim());
      setSeller(result);
      setFee(result.feeMinorUnits === null ? "" : String(result.feeMinorUnits / 100));
    } catch {
      setMessage("Couldn’t find this seller. Check the seller ID.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!seller) return;
    setBusy(true);
    setMessage("");
    try {
      const result = await api.admin.reviewSellerVerification(seller.sellerId, {
        kind,
        decision,
        ...(decision === "approved"
          ? {
              evidenceReference: evidence.trim(),
              paymentReference: payment.trim(),
              feeMinorUnits: Math.round(Number(fee) * 100),
              ...(kind === "licence" && expiry
                ? { licenceExpiresAt: new Date(`${expiry}T23:59:59+05:30`).toISOString() }
                : {}),
            }
          : { reason: reason.trim() }),
      });
      setSeller(result);
      setEvidence("");
      setPayment("");
      setExpiry("");
      setReason("");
      setMessage("Review recorded.");
    } catch (error) {
      setMessage(error instanceof GemApiError ? error.message : "Couldn’t record the review.");
    } finally {
      setBusy(false);
    }
  }

  if (status === "loading") return <p>Loading…</p>;
  if (user?.role !== "admin") return <p>Administrator access required.</p>;
  return (
    <div className="stack narrow">
      <h1>Seller verification</h1>
      <form className="card stack" onSubmit={(event) => void lookup(event)}>
        <label htmlFor="seller-id">Seller ID</label>
        <input id="seller-id" value={id} onChange={(event) => setId(event.target.value)} required />
        <button className="btn" disabled={busy}>
          Find seller
        </button>
      </form>
      {seller && (
        <form className="card stack" onSubmit={(event) => void submit(event)}>
          <p>
            {seller.sellerName} ({seller.sellerEmail})
          </p>
          <p>Seller ID: {seller.sellerId}</p>
          <p>Identity: {seller.identityVerified ? "Verified" : "Unverified"}</p>
          <p>Dealer licence: {seller.licensedDealer ? "Verified" : "Unverified"}</p>
          <label htmlFor="kind">Verification type</label>
          <select
            id="kind"
            value={kind}
            onChange={(event) => setKind(event.target.value as typeof kind)}
          >
            <option value="identity">Identity</option>
            <option value="licence">Dealer licence</option>
          </select>
          <label htmlFor="decision">Decision</label>
          <select
            id="decision"
            value={decision}
            onChange={(event) => setDecision(event.target.value as typeof decision)}
          >
            <option value="approved">Approve</option>
            <option value="rejected">Reject or revoke</option>
          </select>
          {decision === "approved" ? (
            <>
              <p className="muted">
                Confirm you have reviewed the documents and independently confirmed receipt of the
                processing fee. Enter internal case references only.
              </p>
              <label htmlFor="evidence">Evidence case reference</label>
              <input
                id="evidence"
                value={evidence}
                onChange={(event) => setEvidence(event.target.value)}
                required
              />
              <label htmlFor="payment">Confirmed payment reference</label>
              <input
                id="payment"
                value={payment}
                onChange={(event) => setPayment(event.target.value)}
                required
              />
              <label htmlFor="fee">Processing fee received (LKR)</label>
              <input
                id="fee"
                type="number"
                min="0.01"
                step="0.01"
                value={fee}
                onChange={(event) => setFee(event.target.value)}
                required
              />
              {kind === "licence" && (
                <>
                  <label htmlFor="expiry">Licence expiry date (Sri Lanka)</label>
                  <input
                    id="expiry"
                    type="date"
                    value={expiry}
                    onChange={(event) => setExpiry(event.target.value)}
                    required
                  />
                </>
              )}
            </>
          ) : (
            <>
              <label htmlFor="reason">Reason to share with seller</label>
              <textarea
                id="reason"
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
              />
            </>
          )}
          <button className="btn" disabled={busy}>
            Record decision
          </button>
        </form>
      )}
      <p role="status">{message}</p>
    </div>
  );
}
