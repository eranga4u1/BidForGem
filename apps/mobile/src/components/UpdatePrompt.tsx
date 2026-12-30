import { updateStatus, type MobileVersion } from "@gem/contracts";
import Constants from "expo-constants";
import { useEffect, useState } from "react";
import {
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { api } from "@/lib/api";
import { PLAY_STORE_APP_URL, PLAY_STORE_WEB_URL } from "@/lib/config";
import { radius, space, theme } from "@/lib/theme";

const installed = Constants.expoConfig?.android?.versionCode;

function openStore(): void {
  Linking.openURL(PLAY_STORE_APP_URL)
    .catch(() => Linking.openURL(PLAY_STORE_WEB_URL))
    .catch(() => undefined);
}

/**
 * Asks Android users to update when Google Play has a newer version. Checked on
 * launch and whenever the app returns to the foreground. If the check fails the
 * app simply carries on.
 */
export function UpdatePrompt(): React.ReactElement | null {
  const [version, setVersion] = useState<MobileVersion | null>(null);
  const [dismissed, setDismissed] = useState<number | null>(null);

  useEffect(() => {
    if (Platform.OS !== "android" || installed === undefined) return;
    const check = (): void => {
      api.mobileVersion().then(setVersion, () => undefined);
    };
    check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => subscription.remove();
  }, []);

  if (installed === undefined || !version) return null;
  const status = updateStatus(installed, version);
  const required = status === "required";
  // "Later" lasts until the next launch, or until an even newer version is out.
  if (status === "current" || (!required && dismissed === version.latestVersionCode)) return null;
  const dismiss = (): void => {
    if (!required) setDismissed(version.latestVersionCode);
  };

  return (
    <Modal transparent animationType="fade" onRequestClose={dismiss}>
      <View style={styles.backdrop}>
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">
            {required ? "Update required" : "Update available"}
          </Text>
          <Text style={styles.body}>
            {required
              ? "This version of BidForGem no longer works. Update it to keep bidding and selling."
              : "A new version of BidForGem is ready, with new features and fixes."}
          </Text>
          <Pressable accessibilityRole="button" style={styles.button} onPress={openStore}>
            <Text style={styles.buttonText}>Update on Google Play</Text>
          </Pressable>
          {required ? null : (
            <Pressable accessibilityRole="button" style={styles.later} onPress={dismiss}>
              <Text style={styles.laterText}>Later</Text>
            </Pressable>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: "center",
    padding: space.xl,
    backgroundColor: "rgba(0,0,0,0.7)",
  },
  card: {
    backgroundColor: theme.card,
    borderColor: theme.cardBorder,
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  title: { color: theme.text, fontSize: 20, fontWeight: "800" },
  body: { color: theme.muted, fontSize: 15, lineHeight: 21 },
  button: {
    backgroundColor: theme.brand,
    borderRadius: radius.md,
    paddingVertical: space.md,
    alignItems: "center",
  },
  buttonText: { color: theme.ink, fontSize: 16, fontWeight: "800" },
  later: { alignItems: "center", paddingVertical: space.sm },
  laterText: { color: theme.muted, fontSize: 15, fontWeight: "700" },
});
