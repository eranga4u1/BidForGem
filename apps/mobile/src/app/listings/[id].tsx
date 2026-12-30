import { amountInMinorUnits, type PublicGemDetail } from "@gem/contracts";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { Alert, Button, StyleSheet, Text, TextInput, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import { MediaTiles } from "@/components/MediaTiles";
import { useAuctionSocket } from "@/lib/socket";
import { api, GemApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { radius, space, theme } from "@/lib/theme";
import { countMedia, pickGemMedia, uploadGemMedia } from "@/lib/upload";

function WatchAuction({
  auction,
  onChange,
}: {
  auction: NonNullable<PublicGemDetail["openAuction"]>;
  onChange: () => void;
}): null {
  useAuctionSocket(auction.id, { onSync: onChange, onBid: onChange, onClosed: onChange });
  const end = auction.endAt.getTime();
  useEffect(() => {
    const remaining = end - Date.now();
    if (remaining <= 0) return;
    // Long auctions exceed the maximum delay supported by setTimeout.
    let timeout: ReturnType<typeof setTimeout>;
    function schedule(): void {
      const delay = end - Date.now();
      if (delay <= 0) onChange();
      else timeout = setTimeout(schedule, Math.min(delay, 2147483647));
    }
    schedule();
    return () => clearTimeout(timeout);
  }, [end, onChange]);
  return null;
}

export default function ManageListing(): React.ReactElement {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { user, status } = useAuth();
  const [gem, setGem] = useState<PublicGemDetail | null>(null);
  const [error, setError] = useState(false);
  const refreshAuction = useCallback(() => {
    void api.gems
      .get(id)
      .then(setGem)
      .catch(() => undefined);
  }, [id]);
  useEffect(() => {
    if (status !== "authenticated") return;
    setError(false);
    setGem(null);
    let current = true;
    api.gems
      .get(id)
      .then((g) => {
        if (current) setGem(g);
      })
      .catch(() => {
        if (current) setError(true);
      });
    return () => {
      current = false;
    };
  }, [id, user?.id, status]);
  if (status === "anonymous" || error || (gem && gem.sellerId !== user?.id))
    return <Text style={styles.label}>Listing unavailable.</Text>;
  if (!gem) return <Text style={styles.label}>Loading…</Text>;
  return (
    <>
      {gem.openAuction && <WatchAuction auction={gem.openAuction} onChange={refreshAuction} />}
      <Editor key={gem.id} gem={gem} onChanged={refreshAuction} />
    </>
  );
}

const fields = [
  "title",
  "type",
  "carat",
  "color",
  "clarity",
  "cut",
  "origin",
  "description",
] as const;

function Editor({
  gem,
  onChanged,
}: {
  gem: PublicGemDetail;
  onChanged: () => void;
}): React.ReactElement {
  const router = useRouter();
  const auction = gem.openAuction;
  const [details, setDetails] = useState({
    title: gem.title,
    type: gem.type,
    carat: String(gem.carat),
    color: gem.color ?? "",
    clarity: gem.clarity ?? "",
    cut: gem.cut ?? "",
    origin: gem.origin ?? "",
    description: gem.description ?? "",
  });
  const [price, setPrice] = useState(String((auction?.startPrice ?? 0) / 100));
  const [bidArrived, setBidArrived] = useState(false);
  const priceLocked = bidArrived || auction?.hasBids;
  // Matches the API: once someone has bid, only the description can change.
  const detailsLocked = priceLocked || gem.status === "sold";
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const canDelete = !auction || auction.endAt.getTime() <= Date.now();
  async function save() {
    setBusy(true);
    try {
      const startPrice = amountInMinorUnits(price);
      if (auction && !priceLocked && !canDelete && startPrice === null) {
        setMessage("Enter a non-negative base price with up to two decimal places.");
        return;
      }
      await api.gems.update(gem.id, {
        ...(detailsLocked
          ? { description: details.description }
          : { ...details, carat: Number(details.carat) }),
        ...(auction &&
        !priceLocked &&
        !canDelete &&
        startPrice !== null &&
        startPrice !== auction.startPrice
          ? { auctionPrice: { auctionId: auction.id, startPrice } }
          : {}),
      });
      router.replace("/my-listings");
    } catch (e) {
      if (
        e instanceof GemApiError &&
        (e.code === "AUCTION_HAS_BIDS" || e.code === "GEM_DETAILS_LOCKED")
      ) {
        setBidArrived(true);
        setPrice(String((auction?.startPrice ?? 0) / 100));
      }
      setMessage(e instanceof GemApiError ? e.message : "Couldn’t save changes.");
    } finally {
      setBusy(false);
    }
  }
  async function addMedia() {
    setBusy(true);
    setMessage("");
    try {
      const { items, problem } = await pickGemMedia(countMedia(gem.media));
      if (problem) setMessage(problem);
      for (const [i, item] of items.entries()) {
        setMessage(`Uploading ${item.type} (${i + 1} of ${items.length})…`);
        await uploadGemMedia(gem.id, item);
      }
      if (items.length > 0) setMessage(problem ?? "Media added.");
    } catch (e) {
      setMessage(e instanceof GemApiError ? e.message : "Upload failed. Please try again.");
    } finally {
      onChanged();
      setBusy(false);
    }
  }
  async function removeMedia(mediaId: string) {
    setBusy(true);
    try {
      await api.media.remove(gem.id, mediaId);
    } catch (e) {
      setMessage(e instanceof GemApiError ? e.message : "Couldn’t remove that item.");
    } finally {
      onChanged();
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    try {
      await api.gems.remove(gem.id);
      router.replace("/my-listings");
    } catch (e) {
      setMessage(e instanceof GemApiError ? e.message : "Couldn’t delete listing.");
      setBusy(false);
    }
  }
  return (
    <KeyboardAwareScrollView
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.label}>Photos & videos</Text>
      <MediaTiles
        items={gem.media.flatMap((m) =>
          m.type !== "certificate" && m.url ? [{ key: m.id, type: m.type, uri: m.url }] : [],
        )}
        {...(detailsLocked ? {} : { onRemove: (mediaId) => void removeMedia(mediaId) })}
        onAdd={() => void addMedia()}
        disabled={busy}
      />
      {detailsLocked && (
        <Text style={styles.label}>
          Bidding has started, so only the description can be edited. You can still add photos and
          videos.
        </Text>
      )}
      {fields.map((field) => (
        <View key={field}>
          <Text style={styles.label}>{field[0]!.toUpperCase() + field.slice(1)}</Text>
          <TextInput
            accessibilityLabel={field}
            style={styles.input}
            value={details[field]}
            editable={!detailsLocked || field === "description"}
            keyboardType={field === "carat" ? "decimal-pad" : "default"}
            multiline={field === "description"}
            onChangeText={(value) => setDetails((previous) => ({ ...previous, [field]: value }))}
          />
        </View>
      ))}
      {auction && (
        <View>
          <Text style={styles.label}>Base price ({auction.currency})</Text>
          <TextInput
            accessibilityLabel="Base price"
            style={styles.input}
            value={priceLocked || canDelete ? String(auction.startPrice / 100) : price}
            editable={!priceLocked && !canDelete}
            keyboardType="decimal-pad"
            onChangeText={setPrice}
          />
          {priceLocked && (
            <Text style={styles.label}>The base price is locked after the first bid.</Text>
          )}
        </View>
      )}
      {!!message && <Text style={styles.label}>{message}</Text>}
      <Button title="Save changes" onPress={() => void save()} disabled={busy} />
      {canDelete && (
        <Button
          title="Delete listing"
          disabled={busy}
          onPress={() =>
            Alert.alert("Delete listing?", "It will remain in your My listings history.", [
              { text: "Cancel", style: "cancel" },
              { text: "Delete", style: "destructive", onPress: () => void remove() },
            ])
          }
        />
      )}
    </KeyboardAwareScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.md },
  label: { color: theme.text, marginBottom: 4 },
  input: {
    color: theme.text,
    backgroundColor: theme.card,
    borderRadius: radius.md,
    borderColor: theme.cardBorder,
    borderWidth: 1,
    padding: space.md,
  },
});
