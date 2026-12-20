import type { SellerVerificationStatus } from "@gem/contracts";
import { useFocusEffect } from "expo-router";
import { useCallback, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { api } from "@/lib/api";
import { radius, space, theme } from "@/lib/theme";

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
  useFocusEffect(
    useCallback(() => {
      void load();
    }, []),
  );
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Seller verification</Text>
      <Text style={styles.text}>
        Seller verification is optional. You can list and auction gems without a verification badge.
        If you want a badge, contact the administrator to submit documents securely and arrange the
        processing fee.
      </Text>
      {state && (
        <>
          <Text style={styles.text}>
            Identity:{" "}
            {state.identityVerified
              ? "Verified"
              : state.identityDecision === "rejected"
                ? "Rejected"
                : "Not verified"}
          </Text>
          {state.identityReason && <Text style={styles.text}>{state.identityReason}</Text>}
          <Text style={styles.text}>
            Dealer licence:{" "}
            {state.licensedDealer
              ? "Verified"
              : state.licenceDecision === "approved"
                ? "Expired"
                : state.licenceDecision === "rejected"
                  ? "Rejected"
                  : "Not verified"}
          </Text>
          {state.licenceReason && <Text style={styles.text}>{state.licenceReason}</Text>}
          <Text selectable style={styles.text}>
            Contact: {state.contact ?? "Contact details have not been configured."}
          </Text>
          <Text style={styles.text}>
            Processing fee:{" "}
            {state.feeMinorUnits === null
              ? "Confirm with the administrator"
              : `LKR ${(state.feeMinorUnits / 100).toFixed(2)}`}
          </Text>
          <Text selectable style={styles.text}>
            Seller ID: {state.sellerId}
          </Text>
        </>
      )}
      {error && <Text style={styles.text}>Couldn’t load verification status.</Text>}
      <Pressable accessibilityRole="button" style={styles.button} onPress={() => void load()}>
        <Text style={styles.title}>Refresh status</Text>
      </Pressable>
    </View>
  );
}
const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.card,
    borderColor: theme.cardBorder,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.sm,
  },
  title: { color: theme.text, fontSize: 16, fontWeight: "800" },
  text: { color: theme.muted, lineHeight: 19 },
  button: {
    padding: space.md,
    borderColor: theme.cardBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    alignItems: "center",
  },
});
