"use client";

import type { SellerRating } from "@gem/contracts";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export function SellerRatingCard({ auctionId }: { auctionId: string }): React.ReactElement | null {
  const [rating, setRating] = useState<SellerRating>();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void api.auctions
      .sellerRating(auctionId, { signal: controller.signal })
      .then(setRating)
      .catch(() => undefined);
    return () => controller.abort();
  }, [auctionId]);

  async function rate(score: number): Promise<void> {
    setSaving(true);
    setMessage("");
    try {
      setRating(await api.auctions.rateSeller(auctionId, score));
      setMessage("Rating saved.");
    } catch {
      setMessage("Couldn’t save your rating. Try again.");
    } finally {
      setSaving(false);
    }
  }

  if (!rating) return null;
  return (
    <section className="card">
      <h2>Seller rating</h2>
      <p className="muted">
        {rating.average === null
          ? "No ratings yet"
          : `${rating.average.toFixed(1)} out of 5 · ${rating.count} rating${rating.count === 1 ? "" : "s"}`}
      </p>
      {rating.canRate && (
        <div className="stack">
          <div className="row wrap" role="group" aria-label="Rate this seller">
            {[1, 2, 3, 4, 5].map((score) => (
              <button
                key={score}
                type="button"
                className="btn"
                disabled={saving}
                aria-label={`Rate seller ${score} out of 5`}
                aria-pressed={rating.myScore === score}
                onClick={() => void rate(score)}
              >
                {score} ★
              </button>
            ))}
          </div>
          {rating.myScore !== null && <span>Your rating: {rating.myScore} out of 5</span>}
          <span role="status">{message}</span>
        </div>
      )}
    </section>
  );
}
