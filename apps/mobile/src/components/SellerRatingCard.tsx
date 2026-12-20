import type { SellerRating } from "@gem/contracts";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { radius, space, theme } from "@/lib/theme";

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
    <View style={styles.card}>
      <Text style={styles.title}>Seller rating</Text>
      <Text style={styles.text}>
        {rating.average === null
          ? "No ratings yet"
          : `${rating.average.toFixed(1)} out of 5 · ${rating.count} rating${rating.count === 1 ? "" : "s"}`}
      </Text>
      {rating.canRate && (
        <>
          <View style={styles.options}>
            {[1, 2, 3, 4, 5].map((score) => (
              <Pressable
                key={score}
                accessibilityRole="button"
                accessibilityLabel={`Rate seller ${score} out of 5`}
                accessibilityState={{ selected: rating.myScore === score, disabled: saving }}
                style={[styles.option, rating.myScore === score && styles.selected]}
                disabled={saving}
                onPress={() => void rate(score)}
              >
                <Text style={styles.title}>{score} ★</Text>
              </Pressable>
            ))}
          </View>
          {rating.myScore !== null && (
            <Text style={styles.text}>Your rating: {rating.myScore} out of 5</Text>
          )}
          {!!message && (
            <Text style={styles.text} accessibilityLiveRegion="polite">
              {message}
            </Text>
          )}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.card,
    borderColor: theme.cardBorder,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.md,
    gap: space.sm,
  },
  title: { color: theme.text, fontWeight: "800" },
  text: { color: theme.muted },
  options: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  option: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: space.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    borderColor: theme.cardBorder,
  },
  selected: { borderColor: theme.brand },
});
