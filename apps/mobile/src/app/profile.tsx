import { phoneSchema } from "@gem/contracts";
import { Link, useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import { AppState, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { api } from "@/lib/api";
import { SellerVerificationCard } from "@/components/SellerVerificationCard";
import { GemApiError, useAuth } from "@/lib/auth";
import { PRIVACY_POLICY_URL } from "@/lib/config";
import { getGoogleCredential, googleAuthError, googleSignInEnabled } from "@/lib/google-auth";
import { radius, space, theme } from "@/lib/theme";

/** Same rule the API enforces; blank is allowed (the field is optional). */
function isValidPhone(value: string): boolean {
  return !value.trim() || phoneSchema.safeParse(value).success;
}

export default function ProfileScreen(): React.ReactElement {
  const router = useRouter();
  const { user, logout, deleteAccount, linkGoogle, updateProfile, refreshEmailVerification } =
    useAuth();
  const [phone, setPhone] = useState("");
  const [phone2, setPhone2] = useState("");
  const [saving, setSaving] = useState(false);
  const [contactMsg, setContactMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmLink, setConfirmLink] = useState(false);
  const [linkPassword, setLinkPassword] = useState("");
  const [linking, setLinking] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [sendingVerification, setSendingVerification] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  const needsVerification = user?.emailVerified === false;
  useFocusEffect(
    useCallback(() => {
      if (!needsVerification) return;
      const checkVerification = () => void refreshEmailVerification().catch(() => undefined);
      checkVerification();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") checkVerification();
      });
      return () => subscription.remove();
    }, [needsVerification, refreshEmailVerification]),
  );

  async function onRequestVerification(): Promise<void> {
    setSendingVerification(true);
    setVerificationMessage(null);
    try {
      await api.auth.requestEmailVerification();
      setVerificationMessage({
        ok: true,
        text: "Open the verification link in your email, confirm your address, then return to BidForGem.",
      });
      void refreshEmailVerification().catch(() => undefined);
    } catch (err) {
      setVerificationMessage({
        ok: false,
        text:
          err instanceof GemApiError && err.code === "RATE_LIMITED"
            ? "Wait a minute before requesting another link."
            : "Couldn’t send the verification email. Please try again later.",
      });
    } finally {
      setSendingVerification(false);
    }
  }

  // Prefill with the saved numbers (and re-sync after each save).
  useEffect(() => {
    setPhone(user?.phone ?? "");
    setPhone2(user?.phone2 ?? "");
  }, [user?.phone, user?.phone2]);

  async function onSaveContact(): Promise<void> {
    if (!user) return;
    if (!isValidPhone(phone) || !isValidPhone(phone2)) {
      setContactMsg({ ok: false, text: "Use a number like 077 123 4567 or +94 77 123 4567." });
      return;
    }
    setContactMsg(null);
    setSaving(true);
    try {
      await updateProfile({ name: user.name, phone: phone.trim(), phone2: phone2.trim() });
      setContactMsg({ ok: true, text: "Contact numbers saved." });
    } catch {
      setContactMsg({ ok: false, text: "Couldn’t save your numbers. Please try again." });
    } finally {
      setSaving(false);
    }
  }
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const confirmDeletionWithGoogle = user?.hasPassword === false && user.googleLinked === true;

  async function onSignOut(): Promise<void> {
    await logout();
    router.replace("/");
  }

  async function onLinkGoogle(): Promise<void> {
    if (linking || !linkPassword) return;
    setLinkError(null);
    setLinking(true);
    try {
      const credential = await getGoogleCredential("link");
      if (!credential) return;
      await linkGoogle({ ...credential, password: linkPassword });
      setConfirmLink(false);
      setLinkPassword("");
    } catch (err) {
      setLinkError(googleAuthError(err));
    } finally {
      setLinking(false);
    }
  }

  async function onDelete(): Promise<void> {
    setError(null);
    setBusy(true);
    try {
      const proof = confirmDeletionWithGoogle ? await getGoogleCredential("delete") : password;
      if (proof === null) return;
      await deleteAccount(proof);
      router.replace("/");
    } catch (err) {
      setError(
        err instanceof GemApiError && err.code === "INVALID_CREDENTIALS"
          ? "Incorrect password."
          : confirmDeletionWithGoogle
            ? googleAuthError(err)
            : "Couldn’t delete your account. Please try again.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{(user?.name?.trim()[0] ?? "?").toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>{user?.name ?? "—"}</Text>
          <Text style={styles.email}>{user?.email ?? ""}</Text>
          {user?.emailVerified && <Text style={styles.success}>Email verified</Text>}
        </View>
      </View>

      {needsVerification && (
        <View style={styles.contactCard}>
          <Text style={styles.contactTitle}>Verify your email</Text>
          {verificationMessage && (
            <Text
              accessibilityLiveRegion="polite"
              style={verificationMessage.ok ? styles.contactHint : styles.error}
            >
              {verificationMessage.text}
            </Text>
          )}
          <Pressable
            accessibilityRole="button"
            style={[styles.primaryBtn, sendingVerification && styles.disabled]}
            disabled={sendingVerification}
            onPress={() => void onRequestVerification()}
          >
            <Text style={styles.primaryText}>
              {sendingVerification ? "Sending…" : "Send verification link"}
            </Text>
          </Pressable>
        </View>
      )}

      {user && <SellerVerificationCard />}
      <View style={styles.contactCard}>
        <Text style={styles.contactTitle}>Contact numbers</Text>
        <Text style={styles.contactHint}>
          Signed-in buyers see these on your listings. You need at least one to sell.
        </Text>
        <Text style={styles.label}>Contact number</Text>
        <TextInput
          style={styles.input}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          autoComplete="tel"
          placeholder="077 123 4567"
          placeholderTextColor={theme.faint}
        />
        <Text style={[styles.label, { marginTop: space.md }]}>Second number (optional)</Text>
        <TextInput
          style={styles.input}
          value={phone2}
          onChangeText={setPhone2}
          keyboardType="phone-pad"
          placeholder="WhatsApp or land line"
          placeholderTextColor={theme.faint}
        />
        {contactMsg ? (
          <Text style={contactMsg.ok ? styles.success : styles.error}>{contactMsg.text}</Text>
        ) : null}
        <Pressable
          style={({ pressed }) => [
            styles.primaryBtn,
            saving && styles.disabled,
            pressed && !saving && styles.pressed,
          ]}
          onPress={() => void onSaveContact()}
          disabled={saving}
        >
          <Text style={styles.primaryText}>{saving ? "Saving…" : "Save numbers"}</Text>
        </Pressable>
      </View>

      {googleSignInEnabled && user ? (
        <View style={styles.contactCard}>
          <Text style={styles.contactTitle}>Google Sign-In</Text>
          {user.googleLinked ? (
            <Text style={styles.contactHint}>Your Google account is linked.</Text>
          ) : confirmLink ? (
            <>
              <Text style={styles.contactHint}>
                Confirm your BidForGem password and choose the Google account with the same email.
              </Text>
              <TextInput
                style={styles.input}
                accessibilityLabel="BidForGem password"
                value={linkPassword}
                onChangeText={setLinkPassword}
                secureTextEntry
                editable={!linking}
              />
              {linkError ? <Text style={styles.error}>{linkError}</Text> : null}
              <Pressable
                accessibilityRole="button"
                style={[styles.primaryBtn, (linking || !linkPassword) && styles.disabled]}
                disabled={linking || !linkPassword}
                onPress={() => void onLinkGoogle()}
              >
                <Text style={styles.primaryText}>
                  {linking ? "Linking…" : "Choose Google account"}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={styles.secondaryBtn}
                disabled={linking}
                onPress={() => {
                  setConfirmLink(false);
                  setLinkPassword("");
                  setLinkError(null);
                }}
              >
                <Text style={styles.secondaryText}>Cancel</Text>
              </Pressable>
            </>
          ) : (
            <Pressable
              accessibilityRole="button"
              style={styles.secondaryBtn}
              onPress={() => setConfirmLink(true)}
            >
              <Text style={styles.secondaryText}>Link Google account</Text>
            </Pressable>
          )}
        </View>
      ) : null}

      <Pressable
        style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
        onPress={() => router.push("/my-listings")}
      >
        <Text style={styles.secondaryText}>My listings</Text>
      </Pressable>
      <Pressable
        style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
        onPress={() => router.push("/my-bids")}
      >
        <Text style={styles.secondaryText}>My bids</Text>
      </Pressable>
      <Link href={PRIVACY_POLICY_URL} asChild>
        <Pressable style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}>
          <Text style={styles.secondaryText}>Privacy Policy</Text>
        </Pressable>
      </Link>

      <Pressable
        style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
        onPress={() => void onSignOut()}
      >
        <Text style={styles.secondaryText}>Sign out</Text>
      </Pressable>

      <Text style={styles.dangerHeading}>Danger zone</Text>
      <View style={styles.dangerCard}>
        <Text style={styles.dangerTitle}>Delete account</Text>
        <Text style={styles.dangerBody}>
          This removes your account contact details and disables sign-in. Published listings and
          past bids can remain under “Deleted user”. This can’t be undone.
        </Text>

        {!confirming ? (
          <Pressable
            style={({ pressed }) => [styles.dangerBtn, pressed && styles.pressed]}
            onPress={() => setConfirming(true)}
          >
            <Text style={styles.dangerBtnText}>Delete account</Text>
          </Pressable>
        ) : (
          <View>
            {confirmDeletionWithGoogle ? (
              <Text style={styles.label}>Confirm your linked Google account to continue.</Text>
            ) : (
              <>
                <Text style={styles.label}>Confirm your password to continue</Text>
                <TextInput
                  style={styles.input}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry
                  placeholder="••••••••"
                  placeholderTextColor={theme.faint}
                  autoFocus
                />
              </>
            )}
            {error ? <Text style={styles.error}>{error}</Text> : null}
            <View style={styles.confirmRow}>
              <Pressable
                style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
                onPress={() => {
                  setConfirming(false);
                  setPassword("");
                  setError(null);
                }}
                disabled={busy}
              >
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.dangerBtn,
                  { flex: 1 },
                  (busy || (!confirmDeletionWithGoogle && !password)) && styles.disabled,
                  pressed && styles.pressed,
                ]}
                onPress={() => void onDelete()}
                disabled={busy || (!confirmDeletionWithGoogle && !password)}
              >
                <Text style={styles.dangerBtnText}>
                  {busy
                    ? "Deleting…"
                    : confirmDeletionWithGoogle
                      ? "Confirm with Google"
                      : "Permanently delete"}
                </Text>
              </Pressable>
            </View>
          </View>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: theme.bg },
  content: { padding: space.lg, gap: space.lg },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.cardBorder,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: theme.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: { color: theme.ink, fontSize: 22, fontWeight: "900" },
  name: { color: theme.text, fontSize: 18, fontWeight: "800" },
  email: { color: theme.muted, fontSize: 14, marginTop: 2 },
  secondaryBtn: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.cardBorder,
    borderRadius: radius.md,
    paddingVertical: space.md + 2,
    alignItems: "center",
  },
  secondaryText: { color: theme.text, fontWeight: "800", fontSize: 15 },
  pressed: { opacity: 0.7 },
  disabled: { opacity: 0.5 },
  dangerHeading: {
    color: theme.faint,
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 1,
    textTransform: "uppercase",
    marginTop: space.sm,
  },
  dangerCard: {
    backgroundColor: "rgba(255,107,107,0.06)",
    borderWidth: 1,
    borderColor: "rgba(255,107,107,0.35)",
    borderRadius: radius.lg,
    padding: space.lg,
    gap: space.md,
  },
  dangerTitle: { color: theme.danger, fontSize: 16, fontWeight: "800" },
  dangerBody: { color: theme.muted, fontSize: 13, lineHeight: 19 },
  label: { color: theme.muted, fontSize: 13, marginBottom: 6 },
  input: {
    backgroundColor: theme.bgElev,
    borderWidth: 1,
    borderColor: theme.cardBorder,
    borderRadius: radius.md,
    color: theme.text,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    fontSize: 16,
  },
  error: { color: theme.danger, marginTop: space.sm, fontSize: 14 },
  success: { color: theme.brand, marginTop: space.sm, fontSize: 14 },
  contactCard: {
    backgroundColor: theme.card,
    borderWidth: 1,
    borderColor: theme.cardBorder,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  contactTitle: { color: theme.text, fontSize: 16, fontWeight: "800" },
  contactHint: { color: theme.muted, fontSize: 13, lineHeight: 19, marginVertical: space.sm },
  primaryBtn: {
    backgroundColor: theme.brand,
    borderRadius: radius.md,
    paddingVertical: space.md + 2,
    alignItems: "center",
    marginTop: space.md,
  },
  primaryText: { color: theme.ink, fontWeight: "900", fontSize: 15 },
  confirmRow: { flexDirection: "row", gap: space.md, marginTop: space.md },
  cancelBtn: {
    borderWidth: 1,
    borderColor: theme.cardBorder,
    borderRadius: radius.md,
    paddingVertical: space.md + 2,
    paddingHorizontal: space.lg,
    alignItems: "center",
  },
  cancelText: { color: theme.text, fontWeight: "700", fontSize: 15 },
  dangerBtn: {
    backgroundColor: theme.danger,
    borderRadius: radius.md,
    paddingVertical: space.md + 2,
    alignItems: "center",
  },
  dangerBtnText: { color: "#2a0a0a", fontWeight: "900", fontSize: 15 },
});
